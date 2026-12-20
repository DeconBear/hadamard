import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  cleanupTempDirs,
  gitSync,
  initTestRepo,
  isolateGitConfig,
  makeRepoWithCommit,
  makeTempDir,
  newService,
  writeRepoFile,
} from './hcanvas-git-helpers.js';

vi.setConfig({ testTimeout: 60_000 });

let restoreGitConfig: () => Promise<void>;

beforeAll(async () => {
  restoreGitConfig = await isolateGitConfig();
});
afterAll(async () => {
  await restoreGitConfig();
});
afterEach(async () => {
  await cleanupTempDirs();
});

function posixPath(value: string): string {
  return value.replace(/\\/gu, '/');
}

async function makeBareRemote(): Promise<string> {
  const dir = await makeTempDir('hcanvas-git-bare-');
  gitSync(dir, ['init', '--bare', '-b', 'main']);
  return dir;
}

async function cloneRemote(remote: string, name: string): Promise<string> {
  const parent = await makeTempDir('hcanvas-git-clone-');
  const dest = path.join(parent, name);
  gitSync(parent, ['clone', '-q', posixPath(remote), dest]);
  gitSync(dest, ['config', 'user.name', 'Remote Tester']);
  gitSync(dest, ['config', 'user.email', 'remote-tester@example.test']);
  gitSync(dest, ['config', 'core.autocrlf', 'false']);
  gitSync(dest, ['config', 'commit.gpgsign', 'false']);
  return dest;
}

describe('HcGitService remote sync', () => {
  it('pushes with upstream, fetches, pulls a fast-forward and pushes again', async () => {
    const remote = await makeBareRemote();
    const { dir, sha, service } = await makeRepoWithCommit();
    gitSync(dir, ['remote', 'add', 'origin', posixPath(remote)]);

    let action = await service.push({ setUpstream: true });
    expect(action.ok).toBe(true);
    expect(action.message).toContain('Pushed main');
    expect(action.state.repo).toMatchObject({ branch: 'main', upstream: 'origin/main', ahead: 0, behind: 0, headPushed: true });
    expect(action.state.remoteBranches).toEqual(['origin/main']);
    expect(action.state.remotes[0]).toMatchObject({ name: 'origin', fetchUrl: posixPath(remote) });
    expect(gitSync(remote, ['rev-parse', 'refs/heads/main']).trim()).toBe(sha);

    // A second clone pushes a new commit to the bare remote.
    const other = await cloneRemote(remote, 'other');
    await writeRepoFile(other, 'other.txt', 'from other\n');
    gitSync(other, ['add', '-A']);
    gitSync(other, ['commit', '-m', 'other clone work']);
    const otherSha = gitSync(other, ['rev-parse', 'HEAD']).trim();
    gitSync(other, ['push', '-q', 'origin', 'main']);

    // Without a fetch the local remote-tracking ref is stale.
    let state = await service.state();
    expect(state.repo).toMatchObject({ ahead: 0, behind: 0 });

    action = await service.fetch();
    expect(action.ok).toBe(true);
    expect(action.message).toContain('Fetched');
    expect(action.state.repo).toMatchObject({ ahead: 0, behind: 1, upstream: 'origin/main' });
    expect(action.state.remoteBranches).toEqual(['origin/main']);

    action = await service.fetch({ remote: 'origin' });
    expect(action.message).toContain('origin');

    const pulled = await service.pull();
    expect(pulled.ok).toBe(true);
    expect(pulled.conflict).toBeUndefined();
    expect(pulled.state.repo?.sha).toBe(otherSha);
    expect(pulled.state.repo).toMatchObject({ ahead: 0, behind: 0 });
    expect(await readFile(path.join(dir, 'other.txt'), 'utf8')).toBe('from other\n');

    // Make a local commit and push through the configured upstream.
    await writeRepoFile(dir, 'local.txt', 'local\n');
    await service.stage({ paths: ['local.txt'] });
    const committed = await service.commit({ message: 'local work' });
    expect(committed.state.repo?.ahead).toBe(1);
    expect(committed.state.repo?.headPushed).toBe(false);
    const pushed = await service.push();
    expect(pushed.ok).toBe(true);
    expect(pushed.state.repo).toMatchObject({ ahead: 0, behind: 0, headPushed: true });
    expect(gitSync(remote, ['rev-parse', 'refs/heads/main']).trim()).toBe(committed.state.repo?.sha);
    expect(gitSync(remote, ['show', 'main:local.txt']).trim()).toBe('local');
  });

  it('rejects a non-fast-forward push, merges a conflicting pull, continues and pushes', async () => {
    const remote = await makeBareRemote();
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'shared.txt', 'base\n');
    gitSync(dir, ['add', '-A']);
    gitSync(dir, ['commit', '-m', 'base']);
    gitSync(dir, ['remote', 'add', 'origin', posixPath(remote)]);
    const service = newService(dir);
    await service.push({ setUpstream: true });

    const other = await cloneRemote(remote, 'other');
    await writeRepoFile(other, 'shared.txt', 'other version\n');
    gitSync(other, ['add', '-A']);
    gitSync(other, ['commit', '-m', 'other version']);
    gitSync(other, ['push', '-q', 'origin', 'main']);

    await writeRepoFile(dir, 'shared.txt', 'local version\n');
    await service.stage({ paths: ['shared.txt'] });
    const localCommit = await service.commit({ message: 'local version' });

    const fetched = await service.fetch();
    expect(fetched.state.repo).toMatchObject({ ahead: 1, behind: 1 });

    await expect(service.push()).rejects.toMatchObject({ code: 'non_fast_forward', status: 409 });
    expect(localCommit.state.repo?.sha).toBe(gitSync(dir, ['rev-parse', 'HEAD']).trim());

    const pulled = await service.pull();
    expect(pulled.ok).toBe(true);
    expect(pulled.conflict).toBe(true);
    expect(pulled.state.operation).toMatchObject({ kind: 'merge', inProgress: true });
    expect(pulled.state.counts.conflicted).toBe(1);

    await writeRepoFile(dir, 'shared.txt', 'resolved\n');
    await service.stage({ paths: ['shared.txt'] });
    const continued = await service.continueOperation();
    expect(continued.conflict).toBeUndefined();
    expect(continued.state.operation).toBeNull();
    // local commit + merge commit are both ahead of origin/main now
    expect(continued.state.repo?.ahead).toBe(2);
    expect(continued.state.repo?.behind).toBe(0);

    const pushed = await service.push();
    expect(pushed.ok).toBe(true);
    expect(pushed.state.repo).toMatchObject({ ahead: 0, behind: 0, headPushed: true });
    expect(gitSync(remote, ['show', 'main:shared.txt']).trim()).toBe('resolved');
  });

  it('warns when amending a pushed commit and a rewritten history is refused non-fast-forward', async () => {
    const remote = await makeBareRemote();
    const { dir, service } = await makeRepoWithCommit();
    gitSync(dir, ['remote', 'add', 'origin', posixPath(remote)]);
    const pushed = await service.push({ setUpstream: true });
    expect(pushed.state.repo?.headPushed).toBe(true);
    const beforeSha = pushed.state.repo!.sha!;

    const amended = await service.commit({ message: 'amended after push', amend: true });
    expect(amended.commit?.sha).not.toBe(beforeSha);
    expect(amended.message).toContain('warning');
    expect(amended.message).toContain('already pushed');
    expect(amended.state.repo?.headPushed).toBe(false);
    expect(amended.state.repo?.ahead).toBe(1);
    await expect(service.push()).rejects.toMatchObject({ code: 'non_fast_forward', status: 409 });
  });

  it('reports missing remotes and upstreams and supports an explicit remote push', async () => {
    const { dir, service } = await makeRepoWithCommit();
    await expect(service.fetch()).rejects.toMatchObject({ code: 'no_remote', status: 400 });
    await expect(service.pull()).rejects.toMatchObject({ code: 'no_remote', status: 400 });
    await expect(service.push()).rejects.toMatchObject({ code: 'no_remote', status: 400 });

    const remote = await makeBareRemote();
    gitSync(dir, ['remote', 'add', 'origin', posixPath(remote)]);
    await expect(service.fetch({ remote: 'no-such-remote' })).rejects.toMatchObject({ code: 'no_remote' });
    await expect(service.pull({ remote: 'no-such-remote' })).rejects.toMatchObject({ code: 'no_remote' });
    await expect(service.push({ remote: 'no-such-remote' })).rejects.toMatchObject({ code: 'no_remote' });
    await expect(service.pull()).rejects.toMatchObject({ code: 'no_upstream', status: 409 });
    await expect(service.push()).rejects.toMatchObject({ code: 'no_upstream', status: 409 });

    // An explicit remote pushes without configuring an upstream unless asked.
    const explicit = await service.push({ remote: 'origin' });
    expect(explicit.ok).toBe(true);
    expect(explicit.state.repo?.upstream).toBeNull();
    expect(gitSync(remote, ['rev-parse', 'refs/heads/main']).trim()).toBe(explicit.state.repo?.sha);
    await expect(service.push()).rejects.toMatchObject({ code: 'no_upstream' });

    const withUpstream = await service.push({ remote: 'origin', setUpstream: true });
    expect(withUpstream.state.repo?.upstream).toBe('origin/main');
    expect(withUpstream.state.repo?.ahead).toBe(0);
    expect(withUpstream.state.repo?.headPushed).toBe(true);
  });

  it('fetches tags and remote branches and supports pulling from an explicit remote', async () => {
    const remote = await makeBareRemote();
    const { dir, service } = await makeRepoWithCommit();
    gitSync(dir, ['remote', 'add', 'origin', posixPath(remote)]);
    await service.push({ setUpstream: true });

    const other = await cloneRemote(remote, 'other');
    await writeRepoFile(other, 'later.txt', 'later\n');
    gitSync(other, ['add', '-A']);
    gitSync(other, ['commit', '-m', 'later']);
    gitSync(other, ['tag', 'v9']);
    gitSync(other, ['checkout', '-q', '-b', 'topic']);
    await writeRepoFile(other, 'topic.txt', 'topic\n');
    gitSync(other, ['add', '-A']);
    gitSync(other, ['commit', '-m', 'topic']);
    gitSync(other, ['push', '-q', 'origin', 'main', 'topic', '--tags']);

    const fetched = await service.fetch();
    expect(fetched.state.remoteBranches).toEqual(['origin/main', 'origin/topic']);
    expect(fetched.state.tags).toEqual(['v9']);
    expect(fetched.state.repo?.behind).toBe(1);

    const pulled = await service.pull({ remote: 'origin' });
    expect(pulled.ok).toBe(true);
    expect(pulled.state.repo?.behind).toBe(0);
    expect(await readFile(path.join(dir, 'later.txt'), 'utf8')).toBe('later\n');
  });
});
