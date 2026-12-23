import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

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

async function branchAndCommit(dir: string, service: ReturnType<typeof newService>, branch: string): Promise<string> {
  await service.branchCreate({ name: branch });
  const result = await service.commit({ message: 'work on ' + branch });
  return result.state.repo!.sha!;
}

describe('HcGitService branches', () => {
  it('creates, switches, renames and safely deletes branches', async () => {
    const { dir, sha, service } = await makeRepoWithCommit();
    await writeRepoFile(dir, 'feature.txt', 'feature\n');

    let action = await service.branchCreate({ name: 'feature' });
    expect(action.state.repo?.branch).toBe('feature');
    expect(action.state.repo?.sha).toBe(sha);
    expect(action.state.branches).toEqual(['feature', 'main']);
    expect(action.message).toContain('feature');

    await service.stage({ paths: ['feature.txt'] });
    action = await service.commit({ message: 'feature work' });
    const featureSha = action.state.repo!.sha!;
    expect(featureSha).not.toBe(sha);

    action = await service.branchSwitch({ name: 'main' });
    expect(action.state.repo?.branch).toBe('main');
    expect(action.state.repo?.sha).toBe(sha);

    action = await service.branchCreate({ name: 'from-main', startPoint: 'main' });
    expect(action.state.repo?.branch).toBe('from-main');
    expect(action.state.repo?.sha).toBe(sha);

    await expect(service.branchCreate({ name: 'bad-start', startPoint: 'no-such-ref' })).rejects.toMatchObject({
      code: 'validation_error',
    });
    await expect(service.branchCreate({ name: 'main' })).rejects.toMatchObject({ code: 'branch_exists', status: 409 });
    await expect(service.branchCreate({ name: 'bad name' })).rejects.toMatchObject({ code: 'branch_invalid' });
    await expect(service.branchCreate({ name: 'a..b' })).rejects.toMatchObject({ code: 'branch_invalid' });
    await expect(service.branchCreate({ name: '--force' })).rejects.toMatchObject({ code: 'branch_invalid' });
    await expect(service.branchSwitch({ name: 'no-such-branch' })).rejects.toMatchObject({ code: 'branch_invalid' });
    await expect(service.branchSwitch({ name: 'bad name' })).rejects.toMatchObject({ code: 'branch_invalid' });

    action = await service.branchRename({ oldName: 'from-main', newName: 'renamed' });
    expect(action.state.repo?.branch).toBe('renamed');
    expect(action.state.branches).toContain('renamed');
    expect(action.state.branches).not.toContain('from-main');

    await expect(service.branchRename({ oldName: 'renamed', newName: 'feature' })).rejects.toMatchObject({
      code: 'branch_exists',
    });
    await expect(service.branchRename({ oldName: 'missing', newName: 'x' })).rejects.toMatchObject({ code: 'branch_invalid' });

    await service.branchSwitch({ name: 'main' });
    await expect(service.branchDelete({ name: 'feature' })).rejects.toMatchObject({ code: 'branch_unmerged', status: 409 });
    await expect(service.branchDelete({ name: 'main' })).rejects.toMatchObject({ code: 'branch_invalid' });
    await expect(service.branchDelete({ name: 'nope' })).rejects.toMatchObject({ code: 'branch_invalid' });

    // Fast-forward merge then delete the merged branches with git branch -d.
    action = await service.merge({ source: 'feature' });
    expect(action.state.repo?.branch).toBe('main');
    expect(action.state.repo?.sha).toBe(featureSha);
    action = await service.branchDelete({ name: 'feature' });
    expect(action.state.branches).not.toContain('feature');
    action = await service.branchDelete({ name: 'renamed' });
    expect(action.state.branches).toEqual(['main']);
  }, 60_000);

  it('creates a branch on an unborn repository and switches after the first commit', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    const service = newService(dir);
    await service.identity({ name: 'Hc Git Tester', email: 'git-tester@example.test' });

    let action = await service.branchCreate({ name: 'feature' });
    // Repo contract: branch is null before the first commit.
    expect(action.state.repo?.branch).toBeNull();
    expect(action.state.repo?.sha).toBeNull();
    expect(action.state.branches).toEqual([]);

    await writeRepoFile(dir, 'a.txt', 'a\n');
    await service.stage({ paths: ['a.txt'] });
    action = await service.commit({ message: 'first commit on feature' });
    expect(action.state.repo?.branch).toBe('feature');
    expect(action.state.branches).toEqual(['feature']);
    expect(action.state.repo?.sha).toMatch(/^[0-9a-f]{40}$/u);
  });

  it('refuses a dirty switch that would overwrite local changes and allows no-op switching', async () => {
    const { dir, service } = await makeRepoWithCommit({ 'a.txt': 'base\n' });
    await service.branchCreate({ name: 'other' });
    await writeRepoFile(dir, 'a.txt', 'other\n');
    await service.stage({ paths: ['a.txt'] });
    await service.commit({ message: 'other change' });
    await service.branchSwitch({ name: 'main' });

    await writeRepoFile(dir, 'a.txt', 'main dirty\n');
    await expect(service.branchSwitch({ name: 'other' })).rejects.toMatchObject({ code: 'git_failed', status: 409 });
    const state = await service.state();
    expect(state.repo?.branch).toBe('main');
    expect(state.files[0]).toMatchObject({ path: 'a.txt', unstaged: true });

    // Switching to the current branch is a valid no-op.
    const same = await service.branchSwitch({ name: 'main' });
    expect(same.state.repo?.branch).toBe('main');
  });
});

describe('HcGitService merge, conflict continue and abort', () => {
  it('reports a merge conflict with state.operation, blocks unresolved continue and completes after resolution', async () => {
    const { dir, service } = await makeRepoWithCommit({ 'm.txt': 'base\n' });
    await service.branchCreate({ name: 'side' });
    await writeRepoFile(dir, 'm.txt', 'side\n');
    await service.stage({ paths: ['m.txt'] });
    await service.commit({ message: 'side change' });
    await service.branchSwitch({ name: 'main' });
    await writeRepoFile(dir, 'm.txt', 'main\n');
    await service.stage({ paths: ['m.txt'] });
    const mainCommit = await service.commit({ message: 'main change' });

    const merged = await service.merge({ source: 'side' });
    expect(merged.ok).toBe(true);
    expect(merged.conflict).toBe(true);
    expect(merged.state.operation).toMatchObject({ kind: 'merge', inProgress: true });
    expect(merged.state.operation?.summary).toContain('side');
    expect(merged.state.counts.conflicted).toBe(1);
    expect(merged.state.files.find((file) => file.path === 'm.txt')?.conflicted).toBe(true);

    const unresolved = await service.continueOperation();
    expect(unresolved.ok).toBe(true);
    expect(unresolved.conflict).toBe(true);
    expect(unresolved.state.operation?.kind).toBe('merge');

    // While a merge is in progress, other operations are refused.
    await expect(service.merge({ source: 'main' })).rejects.toMatchObject({ code: 'operation_in_progress', status: 409 });
    await expect(service.branchSwitch({ name: 'side' })).rejects.toMatchObject({ code: 'operation_in_progress' });

    await writeRepoFile(dir, 'm.txt', 'resolved\n');
    const staged = await service.stage({ paths: ['m.txt'] });
    expect(staged.state.counts.conflicted).toBe(0);
    expect(staged.state.operation?.kind).toBe('merge');

    const done = await service.continueOperation();
    expect(done.conflict).toBeUndefined();
    expect(done.state.operation).toBeNull();
    expect(done.state.repo?.sha).not.toBe(mainCommit.state.repo?.sha);
    expect(await readFile(path.join(dir, 'm.txt'), 'utf8')).toBe('resolved\n');
    const log = await service.log({ scope: 'current' });
    expect(log.commits[0]?.parents).toHaveLength(2);
    expect(log.commits[0]?.subject).toContain('Merge branch');
    expect(log.commits[0]?.refs.head).toBe(true);
  });

  it('aborts a conflicted merge and restores the pre-merge state', async () => {
    const { dir, sha, service } = await makeRepoWithCommit({ 'm.txt': 'base\n' });
    await service.branchCreate({ name: 'side' });
    await writeRepoFile(dir, 'm.txt', 'side\n');
    await service.stage({ paths: ['m.txt'] });
    await service.commit({ message: 'side change' });
    await service.branchSwitch({ name: 'main' });
    await writeRepoFile(dir, 'm.txt', 'main\n');
    await service.stage({ paths: ['m.txt'] });
    const mainCommit = await service.commit({ message: 'main change' });

    const merged = await service.merge({ source: 'side' });
    expect(merged.conflict).toBe(true);
    const beforeAbort = await service.state();
    expect(beforeAbort.operation?.kind).toBe('merge');

    const aborted = await service.abortOperation();
    expect(aborted.ok).toBe(true);
    expect(aborted.state.operation).toBeNull();
    expect(aborted.state.counts.conflicted).toBe(0);
    expect(aborted.state.repo?.sha).toBe(mainCommit.state.repo?.sha);
    expect(await readFile(path.join(dir, 'm.txt'), 'utf8')).toBe('main\n');
    expect(aborted.state.files).toEqual([]);
    expect(sha).not.toBe(mainCommit.state.repo?.sha);
  });

  it('supports fast-forward merges and rejects invalid sources; continue/abort need an operation', async () => {
    const { dir, sha, service } = await makeRepoWithCommit({ 'a.txt': 'a\n' });
    await service.branchCreate({ name: 'feature' });
    await writeRepoFile(dir, 'feature.txt', 'f\n');
    await service.stage({ paths: ['feature.txt'] });
    const featureCommit = await service.commit({ message: 'feature commit' });
    await service.branchSwitch({ name: 'main' });

    await expect(service.merge({ source: 'no-such-ref' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.merge({ source: '--no-edit' })).rejects.toMatchObject({ code: 'validation_error' });

    const merged = await service.merge({ source: 'feature' });
    expect(merged.conflict).toBeUndefined();
    expect(merged.state.repo?.sha).toBe(featureCommit.state.repo?.sha);
    expect(merged.state.repo?.sha).not.toBe(sha);
    const log = await service.log();
    expect(log.commits[0]?.subject).toBe('feature commit');
    expect(log.commits[0]?.parents).toEqual([sha]);

    await expect(service.continueOperation()).rejects.toMatchObject({ code: 'no_operation', status: 409 });
    await expect(service.abortOperation()).rejects.toMatchObject({ code: 'no_operation', status: 409 });
  });
});

describe('HcGitService revert', () => {
  it('reverts a clean commit and creates a revert commit', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'a.txt', 'a\n');
    commitAll(dir, 'base');
    await writeRepoFile(dir, 'b.txt', 'b\n');
    const revertTarget = commitAll(dir, 'add b');
    await writeRepoFile(dir, 'c.txt', 'c\n');
    commitAll(dir, 'add c');
    const service = newService(dir);

    const result = await service.revert({ commit: revertTarget });
    expect(result.ok).toBe(true);
    expect(result.conflict).toBeUndefined();
    expect(result.state.operation).toBeNull();
    expect(result.state.files).toEqual([]);
    const log = await service.log();
    expect(log.commits[0]?.subject).toContain('Revert "add b"');
    // b.txt was created by the reverted commit and removed from the worktree.
    expect(await readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('a\n');
    await expect(readFile(path.join(dir, 'b.txt'), 'utf8')).rejects.toThrow();
    await expect(service.revert({ commit: 'no-such-commit' })).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('handles revert conflicts with continue and abort', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'r.txt', 'one\n');
    commitAll(dir, 'one');
    await writeRepoFile(dir, 'r.txt', 'two\n');
    const two = commitAll(dir, 'two');
    await writeRepoFile(dir, 'r.txt', 'three\n');
    commitAll(dir, 'three');
    const service = newService(dir);

    let result = await service.revert({ commit: two });
    expect(result.conflict).toBe(true);
    expect(result.state.operation).toMatchObject({ kind: 'revert', inProgress: true });
    expect(result.state.counts.conflicted).toBe(1);

    const unresolved = await service.continueOperation();
    expect(unresolved.conflict).toBe(true);

    await writeRepoFile(dir, 'r.txt', 'resolved\n');
    await service.stage({ paths: ['r.txt'] });
    result = await service.continueOperation();
    expect(result.conflict).toBeUndefined();
    expect(result.state.operation).toBeNull();
    expect(await readFile(path.join(dir, 'r.txt'), 'utf8')).toBe('resolved\n');
    const log = await service.log();
    expect(log.commits[0]?.subject).toContain('Revert "two"');

    // Another conflicting revert, this time aborted.
    await writeRepoFile(dir, 'r.txt', 'four\n');
    commitAll(dir, 'four');
    await writeRepoFile(dir, 'r.txt', 'five\n');
    commitAll(dir, 'five');
    result = await service.revert({ commit: 'HEAD~2' });
    expect(result.conflict).toBe(true);
    const aborted = await service.abortOperation();
    expect(aborted.state.operation).toBeNull();
    expect(aborted.state.counts.conflicted).toBe(0);
    expect(await readFile(path.join(dir, 'r.txt'), 'utf8')).toBe('five\n');
  });
});

describe('HcGitService ignore', () => {
  it('dry-runs and applies file, directory and extension patterns in the root .gitignore', async () => {
    const { dir, service } = await makeRepoWithCommit({ 'README.md': '# r\n' });
    await writeRepoFile(dir, 'notes/keep.txt', 'keep\n');
    await writeRepoFile(dir, 'logs/app.log', 'log\n');
    await writeRepoFile(dir, 'src/deep/a.log', 'log2\n');
    await writeRepoFile(dir, 'src/deep/b.tmp', 'tmp\n');

    let state = await service.state();
    expect(state.files.map((file) => file.path).sort()).toEqual([
      'logs/app.log', 'notes/keep.txt', 'src/deep/a.log', 'src/deep/b.tmp',
    ]);

    const dry = await service.ignore({ path: 'notes/keep.txt', scope: 'file', dryRun: true });
    expect(dry.ignored).toEqual({ pattern: '/notes/keep.txt', added: true, file: '.gitignore' });
    expect(dry.state.files.some((file) => file.path === 'notes/keep.txt')).toBe(true);
    await expect(readFile(path.join(dir, '.gitignore'), 'utf8')).rejects.toThrow();

    let applied = await service.ignore({ path: 'notes/keep.txt', scope: 'file' });
    expect(applied.ignored).toEqual({ pattern: '/notes/keep.txt', added: true, file: '.gitignore' });
    expect(applied.state.files.some((file) => file.path === 'notes/keep.txt')).toBe(false);
    expect(await readFile(path.join(dir, '.gitignore'), 'utf8')).toContain('/notes/keep.txt\n');

    const repeated = await service.ignore({ path: 'notes/keep.txt', scope: 'file', dryRun: true });
    expect(repeated.ignored?.added).toBe(false);

    applied = await service.ignore({ path: 'logs', scope: 'directory' });
    expect(applied.ignored?.pattern).toBe('/logs/');
    expect(applied.state.files.some((file) => file.path === 'logs/app.log')).toBe(false);

    applied = await service.ignore({ path: 'src/deep/a.log', scope: 'extension' });
    expect(applied.ignored?.pattern).toBe('*.log');
    expect(applied.state.files.some((file) => file.path === 'src/deep/a.log')).toBe(false);
    const sameExt = await service.ignore({ path: 'other/another.log', scope: 'extension', dryRun: true });
    expect(sameExt.ignored).toEqual({ pattern: '*.log', added: false, file: '.gitignore' });

    const gitignore = await readFile(path.join(dir, '.gitignore'), 'utf8');
    expect(gitignore).toBe('/notes/keep.txt\n/logs/\n*.log\n');

    await expect(service.ignore({ path: 'src/deep/b.tmp', scope: 'bogus' as never })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.ignore({ path: 'README', scope: 'extension' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.ignore({ path: '.gitignore', scope: 'file' })).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('appends to an existing .gitignore without a trailing newline and escapes glob characters', async () => {
    const { dir, service } = await makeRepoWithCommit({ 'README.md': '# r\n' });
    await writeRepoFile(dir, '.gitignore', 'daemon.json\nexports/');
    await writeRepoFile(dir, 'weird [x].txt', 'x\n');
    await service.ignore({ path: 'weird [x].txt', scope: 'file' });
    await service.ignore({ path: 'notes.txt', scope: 'file' });
    expect(await readFile(path.join(dir, '.gitignore'), 'utf8')).toBe('daemon.json\nexports/\n/weird \\[x\\].txt\n/notes.txt\n');
  });
});

describe('HcGitService restore', () => {
  it('restores a single file from an older commit into the working tree without staging it', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'old.txt', 'old\n');
    await writeRepoFile(dir, 'keep.txt', 'keep\n');
    const first = commitAll(dir, 'first');
    await writeRepoFile(dir, 'old.txt', 'new\n');
    const second = commitAll(dir, 'second');
    const service = newService(dir);

    const result = await service.restore({ path: 'old.txt', ref: first });
    expect(result.ok).toBe(true);
    expect(await readFile(path.join(dir, 'old.txt'), 'utf8')).toBe('old\n');
    expect(result.state.repo?.sha).toBe(second);
    expect(result.state.files.find((file) => file.path === 'old.txt')).toMatchObject({
      staged: false,
      unstaged: true,
      kind: 'modified',
    });
    const diff = await service.diff({ mode: 'worktree', path: 'old.txt' });
    expect(diff.oldText).toBe('new\n');
    expect(diff.newText).toBe('old\n');
    expect(result.message).toContain('old.txt');
  });

  it('restores a file that was deleted in HEAD and validates refs and paths', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'gone.txt', 'from the past\n');
    const first = commitAll(dir, 'first');
    gitSync(dir, ['rm', '-q', 'gone.txt']);
    commitAll(dir, 'delete gone');
    const service = newService(dir);

    const result = await service.restore({ path: 'gone.txt', ref: first });
    expect(await readFile(path.join(dir, 'gone.txt'), 'utf8')).toBe('from the past\n');
    expect(result.state.files.find((file) => file.path === 'gone.txt')).toMatchObject({ untracked: true });

    await expect(service.restore({ path: 'missing.txt', ref: first })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.restore({ path: 'gone.txt', ref: 'no-such-ref' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.restore({ path: 'gone.txt', ref: '--help' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.restore({ path: '../gone.txt', ref: first })).rejects.toMatchObject({ code: 'validation_error' });
  });
});
