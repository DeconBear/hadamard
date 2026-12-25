import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { HcGitError } from '../src/hcanvas/git/errors.js';
import {
  cleanupTempDirs,
  commitAll,
  gitSync,
  initTestRepo,
  isolateGitConfig,
  makeRepoWithCommit,
  makeTempDir,
  newService,
  writeRepoFile,
} from './hcanvas-git-helpers.js';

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

describe('HcGitService state and initialization', () => {
  it('reports repo:null before init and initializes without staging existing files', async () => {
    const dir = await makeTempDir();
    await writeRepoFile(dir, 'draft.md', '# draft before init\n');
    const service = newService(dir);

    const before = await service.state();
    expect(before.ok).toBe(true);
    expect(before.available).toBe(true);
    expect(before.gitVersion).toMatch(/\d+\.\d+/u);
    expect(before.repo).toBeNull();
    expect(before.operation).toBeNull();
    expect(before.files).toEqual([]);
    expect(before.guides).toEqual([]);
    expect(before.identity.complete).toBe(false);
    expect(before.projectRoot).toBe(path.resolve(dir));
    expect(before.workspace).toBe(path.resolve(dir));

    const initialized = await service.init();
    expect(initialized.ok).toBe(true);
    expect(path.resolve(initialized.state.repo!.root)).toBe(path.resolve(dir));
    expect(initialized.state.repo!.sha).toBeNull();
    expect(initialized.state.repo!.branch).toBeNull();
    expect(initialized.state.repo!.detached).toBe(false);
    expect(initialized.state.repo!.name).toBe(path.basename(dir));
    expect(initialized.state.files.map((file) => file.path)).toContain('draft.md');
    expect(initialized.state.files.find((file) => file.path === 'draft.md')).toMatchObject({
      untracked: true,
      staged: false,
      unstaged: false,
      kind: 'untracked',
    });
    expect(initialized.state.counts).toEqual({ staged: 0, unstaged: 0, untracked: 1, conflicted: 0 });
    expect(existsSync(path.join(dir, '.git'))).toBe(true);

    const again = await service.init();
    expect(again.message).toContain('already exists');
    expect(again.state.repo!.sha).toBeNull();
  });

  it('deletes only Git metadata after exact confirmation and blocks an in-progress operation', async () => {
    const { dir, sha, service } = await makeRepoWithCommit();
    await writeRepoFile(dir, 'notes.txt', 'keep this file\n');
    const confirmation = { repoRoot: dir, confirmation: path.basename(dir) };

    await expect(service.deleteRepository({ ...confirmation, confirmation: 'wrong-name' })).rejects.toMatchObject({ code: 'validation_error', status: 400 });
    expect(existsSync(path.join(dir, '.git'))).toBe(true);
    await expect(service.deleteRepository({ ...confirmation, repoRoot: path.join(dir, 'other') })).rejects.toMatchObject({ code: 'validation_error', status: 409 });
    expect(existsSync(path.join(dir, '.git'))).toBe(true);

    await writeFile(path.join(dir, '.git', 'MERGE_HEAD'), sha + '\n', 'utf8');
    await expect(service.deleteRepository(confirmation)).rejects.toMatchObject({ code: 'operation_in_progress', status: 409 });
    expect(existsSync(path.join(dir, '.git'))).toBe(true);
    await rm(path.join(dir, '.git', 'MERGE_HEAD'));

    const deleted = await service.deleteRepository(confirmation);
    expect(deleted.ok).toBe(true);
    expect(deleted.state.repo).toBeNull();
    expect(existsSync(path.join(dir, '.git'))).toBe(false);
    expect(await readFile(path.join(dir, 'README.md'), 'utf8')).toBe('# test repo\n');
    expect(await readFile(path.join(dir, 'notes.txt'), 'utf8')).toBe('keep this file\n');

    const reinitialized = await service.init();
    expect(path.resolve(reinitialized.state.repo!.root)).toBe(path.resolve(dir));
    expect(existsSync(path.join(dir, '.git'))).toBe(true);
  });

  it('refuses to delete linked-worktree metadata', async () => {
    const { dir } = await makeRepoWithCommit();
    const parent = await makeTempDir('hcanvas-git-linked-');
    const linked = path.join(parent, 'linked');
    gitSync(dir, ['worktree', 'add', '-b', 'review-worktree', linked, 'HEAD']);
    const service = newService(linked);

    await expect(service.deleteRepository({ repoRoot: linked, confirmation: 'linked' })).rejects.toMatchObject({ code: 'unsupported_repo_layout', status: 409 });
    expect(existsSync(path.join(linked, '.git'))).toBe(true);
    expect(existsSync(path.join(dir, '.git'))).toBe(true);
  });

  it('throws not_a_repo for repository operations before init', async () => {
    const dir = await makeTempDir();
    const service = newService(dir);
    await expect(service.commit({ message: 'x' })).rejects.toMatchObject({ code: 'not_a_repo', status: 400 });
    await expect(service.log()).rejects.toMatchObject({ code: 'not_a_repo' });
    await expect(service.compare({})).rejects.toMatchObject({ code: 'not_a_repo' });
    await expect(service.diff({ path: 'a.txt' })).rejects.toMatchObject({ code: 'not_a_repo' });
    await expect(service.branchCreate({ name: 'feature' })).rejects.toMatchObject({ code: 'not_a_repo' });
  });

  it('handles a missing git executable gracefully', async () => {
    const dir = await makeTempDir();
    await writeRepoFile(dir, 'a.txt', 'hello\n');
    const service = newService(dir, 'hcanvas-git-executable-that-does-not-exist');
    const state = await service.state();
    expect(state.ok).toBe(true);
    expect(state.available).toBe(false);
    expect(state.repo).toBeNull();
    expect(state.error).toMatch(/Git/i);
    expect(state.files).toEqual([]);
    await expect(service.init()).rejects.toMatchObject({ code: 'git_missing', status: 400 });
    await expect(service.stage({ paths: ['a.txt'] })).rejects.toMatchObject({ code: 'git_missing' });
  });

  it('resolves project roots from workspace.json, .hcanvas directories and enclosing worktrees', async () => {
    const projectDir = await makeTempDir();
    await initTestRepo(projectDir);
    await writeRepoFile(projectDir, 'README.md', '# project\n');
    const sha = commitAll(projectDir, 'project commit');

    const ws = await makeTempDir('hcanvas-git-ws-');
    await writeFile(path.join(ws, 'workspace.json'), JSON.stringify({ schema: 'hadamard-canvas-workspace/1', project: projectDir }), 'utf8');
    const viaWorkspaceJson = await newService(ws).state();
    expect(viaWorkspaceJson.projectRoot).toBe(path.resolve(projectDir));
    expect(viaWorkspaceJson.repo?.sha).toBe(sha);
    expect(path.resolve(viaWorkspaceJson.repo!.root)).toBe(path.resolve(projectDir));

    const hcDir = path.join(projectDir, '.hcanvas');
    await mkdir(hcDir, { recursive: true });
    const viaHcanvas = await newService(hcDir).state();
    expect(viaHcanvas.projectRoot).toBe(path.resolve(projectDir));
    expect(viaHcanvas.repo?.sha).toBe(sha);

    const nested = path.join(projectDir, 'nested', 'deep');
    await mkdir(nested, { recursive: true });
    const viaNested = await newService(nested).state();
    expect(viaNested.projectRoot).toBe(path.resolve(nested));
    expect(path.resolve(viaNested.repo!.root)).toBe(path.resolve(projectDir));

    // A workspace.json pointing at a missing project falls back to the workspace itself.
    const missingWs = await makeTempDir('hcanvas-git-ws-missing-');
    await writeFile(path.join(missingWs, 'workspace.json'), JSON.stringify({ project: path.join(missingWs, 'does-not-exist') }), 'utf8');
    const fallback = await newService(missingWs).state();
    expect(fallback.projectRoot).toBe(path.resolve(missingWs));
    expect(fallback.repo).toBeNull();
  });

  it('lists existing commit guidance files as repo-relative guides', async () => {
    const { dir, service } = await makeRepoWithCommit({ 'README.md': '# r\n' });
    await writeRepoFile(dir, 'CONTRIBUTING.md', 'guide\n');
    await writeRepoFile(dir, 'AGENTS.md', 'agents\n');
    await writeRepoFile(dir, '.github/CONTRIBUTING.md', 'nested guide\n');
    const state = await service.state();
    expect(state.guides).toEqual(['CONTRIBUTING.md', 'AGENTS.md', '.github/CONTRIBUTING.md']);
  });
});

describe('HcGitService status classification', () => {
  it('reports staged, unstaged, untracked, renamed and conflicted files with accurate counts', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'a.txt', 'a\n');
    await writeRepoFile(dir, 'b.txt', 'b\n');
    await writeRepoFile(dir, 'c.txt', 'c\n');
    await writeRepoFile(dir, 'd.txt', 'd\n');
    const baseSha = commitAll(dir, 'base');
    const service = newService(dir);

    // a.txt: staged and then modified again (MM)
    await writeRepoFile(dir, 'a.txt', 'a staged\n');
    gitSync(dir, ['add', 'a.txt']);
    await writeRepoFile(dir, 'a.txt', 'a staged then unstaged\n');
    // b.txt: staged only
    await writeRepoFile(dir, 'b.txt', 'b staged\n');
    gitSync(dir, ['add', 'b.txt']);
    // d.txt: unstaged only
    await writeRepoFile(dir, 'd.txt', 'd unstaged\n');
    // rename c.txt (staged)
    gitSync(dir, ['mv', 'c.txt', 'c-renamed.txt']);
    // untracked directory file
    await writeRepoFile(dir, 'new dir/untracked.txt', 'new\n');

    const state = await service.state();
    expect(state.repo).toMatchObject({ branch: 'main', sha: baseSha, detached: false, upstream: null, ahead: 0, behind: 0 });
    expect(state.branches).toEqual(['main']);
    expect(state.remoteBranches).toEqual([]);
    expect(state.tags).toEqual([]);

    const files = new Map(state.files.map((file) => [file.path, file]));
    expect(files.get('a.txt')).toMatchObject({ x: 'M', y: 'M', staged: true, unstaged: true, kind: 'modified' });
    expect(files.get('b.txt')).toMatchObject({ staged: true, unstaged: false, kind: 'modified' });
    expect(files.get('d.txt')).toMatchObject({ staged: false, unstaged: true, kind: 'modified' });
    expect(files.get('c-renamed.txt')).toMatchObject({
      oldPath: 'c.txt',
      staged: true,
      unstaged: false,
      kind: 'renamed',
    });
    expect(files.get('new dir/untracked.txt')).toMatchObject({
      untracked: true,
      staged: false,
      unstaged: false,
      kind: 'untracked',
    });
    expect(files.has('c.txt')).toBe(false);
    expect(state.counts).toEqual({ staged: 3, unstaged: 2, untracked: 1, conflicted: 0 });
  });

  it('reports conflicted files separately from staged counts', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'm.txt', 'base\n');
    commitAll(dir, 'base');
    gitSync(dir, ['checkout', '-q', '-b', 'side']);
    await writeRepoFile(dir, 'm.txt', 'side\n');
    commitAll(dir, 'side');
    gitSync(dir, ['switch', '-q', 'main']);
    await writeRepoFile(dir, 'm.txt', 'main\n');
    commitAll(dir, 'main');
    gitSync(dir, ['merge', '--no-edit', 'side'], { allowFailure: true });

    const state = await newService(dir).state();
    expect(state.operation).toMatchObject({ kind: 'merge', inProgress: true });
    expect(state.counts.conflicted).toBe(1);
    expect(state.counts.staged).toBe(0);
    const conflicted = state.files.find((file) => file.path === 'm.txt')!;
    expect(conflicted).toMatchObject({ conflicted: true, staged: false, unstaged: false, kind: 'conflicted' });
    expect(conflicted.x).not.toBe('.');
    expect(conflicted.y).not.toBe('.');
  });
});

describe('HcGitService identity', () => {
  it('requires a configured identity for commits and stores a local identity', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir, { identity: false });
    await writeRepoFile(dir, 'a.txt', 'a\n');
    gitSync(dir, ['add', 'a.txt']);
    const service = newService(dir);

    const before = await service.state();
    expect(before.identity).toEqual({ name: '', email: '', complete: false });
    await expect(service.commit({ message: 'first commit' })).rejects.toMatchObject({
      code: 'identity_missing',
      status: 400,
    });

    await expect(service.identity({ name: 'Ada Lovelace', email: 'not-an-email' })).rejects.toMatchObject({
      code: 'validation_error',
      status: 400,
    });
    await expect(service.identity({ name: '   ', email: 'ada@example.test' })).rejects.toMatchObject({
      code: 'validation_error',
    });

    const set = await service.identity({ name: 'Ada Lovelace', email: 'ada@example.test' });
    expect(set.ok).toBe(true);
    expect(set.state.identity).toEqual({ name: 'Ada Lovelace', email: 'ada@example.test', complete: true });
    expect(gitSync(dir, ['config', '--local', '--get', 'user.name']).trim()).toBe('Ada Lovelace');
    expect(gitSync(dir, ['config', '--local', '--get', 'user.email']).trim()).toBe('ada@example.test');

    const committed = await service.commit({ message: 'first commit' });
    expect(committed.commit?.sha).toMatch(/^[0-9a-f]{40}$/u);
    expect(committed.commit?.subject).toBe('first commit');
  });
});

describe('HcGitService staging, commits and discard', () => {
  it('stages and unstages specific paths and all changes, commits, amends and rejects empty commits', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    const service = newService(dir);
    await service.identity({ name: 'Hc Git Tester', email: 'git-tester@example.test' });
    await writeRepoFile(dir, 'a.txt', 'a\n');
    await writeRepoFile(dir, 'b.txt', 'b\n');
    await writeRepoFile(dir, 'c.txt', 'c\n');

    expect((await service.state()).counts.untracked).toBe(3);
    await expect(service.commit({ message: 'nothing staged' })).rejects.toMatchObject({ code: 'no_staged_changes' });
    await expect(service.commit({ message: '   ' })).rejects.toMatchObject({ code: 'validation_error' });

    let action = await service.stage({ paths: ['a.txt'] });
    expect(action.state.counts.staged).toBe(1);
    expect(action.state.counts.untracked).toBe(2);
    expect(action.state.files.find((file) => file.path === 'a.txt')).toMatchObject({ staged: true, kind: 'added' });

    action = await service.stage({ paths: ['.'] });
    expect(action.state.counts).toEqual({ staged: 3, unstaged: 0, untracked: 0, conflicted: 0 });

    action = await service.unstage({ paths: ['b.txt'] });
    expect(action.state.counts.staged).toBe(2);
    expect(action.state.files.find((file) => file.path === 'b.txt')).toMatchObject({ untracked: true });

    action = await service.stage({ paths: ['b.txt'] });
    expect(action.state.counts.staged).toBe(3);

    action = await service.unstage({ paths: ['.'] });
    expect(action.state.counts.staged).toBe(0);
    expect(action.state.counts.untracked).toBe(3);

    await expect(service.stage({ paths: ['does-not-exist.txt'] })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.stage({ paths: ['../outside.txt'] })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.stage({ paths: ['/absolute.txt'] })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.stage({ paths: [] })).rejects.toMatchObject({ code: 'validation_error' });

    await service.stage({ paths: ['.'] });
    await expect(service.commit({ message: '   \n  ' })).rejects.toMatchObject({ code: 'validation_error' });

    const committed = await service.commit({ message: 'Initial commit\n\nWith a body.' });
    expect(committed.ok).toBe(true);
    expect(committed.commit?.sha).toMatch(/^[0-9a-f]{40}$/u);
    expect(committed.commit?.subject).toBe('Initial commit');
    expect(committed.state.repo?.sha).toBe(committed.commit?.sha);
    expect(committed.state.repo?.branch).toBe('main');
    expect(committed.state.counts).toEqual({ staged: 0, unstaged: 0, untracked: 0, conflicted: 0 });
    expect(committed.message).toContain('Committed');

    const log = await service.log({ scope: 'current' });
    expect(log.commits).toHaveLength(1);
    expect(log.commits[0]).toMatchObject({
      sha: committed.commit?.sha,
      subject: 'Initial commit',
      message: 'Initial commit\n\nWith a body.',
      parents: [],
    });
    expect(log.commits[0]!.refs).toMatchObject({ head: true, branches: ['main'] });

    await expect(service.commit({ message: 'nothing new' })).rejects.toMatchObject({ code: 'no_staged_changes' });

    await writeRepoFile(dir, 'a.txt', 'a amended\n');
    await service.stage({ paths: ['a.txt'] });
    await expect(service.commit({ message: '   ', amend: true })).rejects.toMatchObject({ code: 'validation_error' });
    const amended = await service.commit({ message: 'Amended commit message', amend: true });
    expect(amended.commit?.sha).not.toBe(committed.commit?.sha);
    expect(amended.commit?.subject).toBe('Amended commit message');
    const afterAmend = await service.log();
    expect(afterAmend.commits).toHaveLength(1);
    expect(afterAmend.commits[0]?.message).toBe('Amended commit message');
    expect(afterAmend.commits[0]?.parents).toEqual([]);
  });

  it('restores tracked files to HEAD and refuses to discard untracked files', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'a.txt', 'a\n');
    await writeRepoFile(dir, 'b.txt', 'b\n');
    await writeRepoFile(dir, 'c.txt', 'c\n');
    commitAll(dir, 'base');
    const service = newService(dir);

    await writeRepoFile(dir, 'a.txt', 'changed a\n');
    await writeRepoFile(dir, 'b.txt', 'changed b\n');
    gitSync(dir, ['add', 'b.txt']);
    await writeRepoFile(dir, 'new.txt', 'new\n');
    gitSync(dir, ['add', 'new.txt']);
    await writeRepoFile(dir, 'u.txt', 'untracked\n');

    await expect(service.discard({ paths: ['u.txt'] })).rejects.toMatchObject({ code: 'validation_error' });

    let action = await service.discard({ paths: ['a.txt'] });
    expect(await readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('a\n');
    expect(await readFile(path.join(dir, 'b.txt'), 'utf8')).toBe('changed b\n');
    expect(action.state.files.find((file) => file.path === 'a.txt')).toBeUndefined();
    expect(action.state.files.find((file) => file.path === 'b.txt')?.staged).toBe(true);

    // Discarding a staged-new file restores it to HEAD (it is removed from index and worktree).
    action = await service.discard({ paths: ['new.txt'] });
    expect(existsSync(path.join(dir, 'new.txt'))).toBe(false);
    expect(action.state.files.find((file) => file.path === 'new.txt')).toBeUndefined();

    action = await service.discard({ paths: ['b.txt'] });
    expect(await readFile(path.join(dir, 'b.txt'), 'utf8')).toBe('b\n');
    expect(action.state.counts).toMatchObject({ staged: 0, unstaged: 0 });

    // Discard all restores tracked changes and leaves untracked files alone.
    await writeRepoFile(dir, 'a.txt', 'changed again\n');
    await writeRepoFile(dir, 'c.txt', 'c changed\n');
    gitSync(dir, ['add', 'c.txt']);
    action = await service.discard({ paths: ['.'] });
    expect(await readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('a\n');
    expect(await readFile(path.join(dir, 'c.txt'), 'utf8')).toBe('c\n');
    expect(await readFile(path.join(dir, 'u.txt'), 'utf8')).toBe('untracked\n');
    expect(action.state.files.map((file) => file.path)).toEqual(['u.txt']);
    expect(action.state.counts.untracked).toBe(1);
  });

  it('unstages and un-discards safely on an unborn branch (no HEAD)', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    const service = newService(dir);
    await service.identity({ name: 'Hc Git Tester', email: 'git-tester@example.test' });
    await writeRepoFile(dir, 'only.txt', 'only content\n');

    await service.stage({ paths: ['only.txt'] });
    expect((await service.state()).counts.staged).toBe(1);

    let action = await service.unstage({ paths: ['only.txt'] });
    expect(action.state.counts.staged).toBe(0);
    expect(action.state.files.find((file) => file.path === 'only.txt')?.untracked).toBe(true);
    expect(await readFile(path.join(dir, 'only.txt'), 'utf8')).toBe('only content\n');

    await service.stage({ paths: ['only.txt'] });
    action = await service.discard({ paths: ['only.txt'] });
    expect(action.state.counts.staged).toBe(0);
    expect(action.state.files.find((file) => file.path === 'only.txt')?.untracked).toBe(true);
    expect(await readFile(path.join(dir, 'only.txt'), 'utf8')).toBe('only content\n');
    expect(action.message).toContain('left on disk');

    await service.stage({ paths: ['.'] });
    const committed = await service.commit({ message: 'first commit' });
    expect(committed.state.repo?.branch).toBe('main');
    expect(committed.state.branches).toEqual(['main']);
    expect(committed.state.files).toEqual([]);
  });

  it('never accepts option-like or traversal paths', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'a.txt', 'a\n');
    commitAll(dir, 'base');
    const service = newService(dir);
    for (const bad of ['--cached', '-A', '../a.txt', 'a/../../b', '.git/config', 'C:/Windows', '\\\\server\\share']) {
      await expect(service.stage({ paths: [bad] })).rejects.toMatchObject({ code: 'validation_error' });
    }
    await expect(service.stage({ paths: 'a.txt' as never })).rejects.toBeInstanceOf(HcGitError);
    await expect(service.restore({ path: 'a.txt', ref: '--help' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.merge({ source: '--no-edit' })).rejects.toMatchObject({ code: 'validation_error' });
  });
});
