import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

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

// Git spawns are slow on Windows; these integration tests use real temp repos.
vi.setConfig({ testTimeout: 60_000 });

beforeAll(async () => {
  restoreGitConfig = await isolateGitConfig();
});
afterAll(async () => {
  await restoreGitConfig();
});
afterEach(async () => {
  await cleanupTempDirs();
});

/** Stage all changes and commit with an explicit author/committer date (deterministic log order). */
function commitAt(dir: string, message: string, isoDate: string): string {
  gitSync(dir, ['add', '-A']);
  gitSync(dir, ['commit', '-m', message], {
    env: { GIT_AUTHOR_DATE: isoDate, GIT_COMMITTER_DATE: isoDate },
  });
  return gitSync(dir, ['rev-parse', 'HEAD']).trim();
}

const PNG_A = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x01, 0x02, 0x03, 0x04]);
const PNG_B = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x05, 0x06, 0x07, 0x08]);

describe('HcGitService log', () => {
  it('returns full messages, parents, branches, remote refs, tags and paginates', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'a.txt', 'a\n');
    const c1 = commitAt(dir, 'Initial work\n\nInitial body.', '2026-12-01T10:00:00Z');
    gitSync(dir, ['tag', '-a', 'v1', '-m', 'release v1', c1]);
    gitSync(dir, ['checkout', '-q', '-b', 'feature']);
    await writeRepoFile(dir, 'feature.txt', 'f\n');
    const c2 = commitAt(dir, 'Feature work', '2026-12-02T10:00:00Z');
    gitSync(dir, ['tag', 'light', c2]);
    gitSync(dir, ['switch', '-q', 'main']);
    await writeRepoFile(dir, 'main.txt', 'm\n');
    const c3 = commitAt(dir, 'Main work\n\nMain body line.', '2026-12-03T10:00:00Z');
    const service = newService(dir);

    const all = await service.log();
    expect(all.ok).toBe(true);
    expect(all.scope).toBe('all');
    expect(all.limit).toBe(200);
    expect(all.skip).toBe(0);
    expect(all.hasMore).toBe(false);
    expect(all.commits.map((commit) => commit.sha)).toEqual([c3, c2, c1]);

    const head = all.commits[0]!;
    expect(head).toMatchObject({
      sha: c3,
      shortSha: c3.slice(0, 7),
      parents: [c1],
      author: 'Hc Git Tester',
      email: 'git-tester@example.test',
      subject: 'Main work',
      message: 'Main work\n\nMain body line.',
    });
    expect(head.refs).toEqual({ head: true, branches: ['main'], remoteBranches: [], tags: [] });
    expect(all.commits[1]!.refs).toEqual({ head: false, branches: ['feature'], remoteBranches: [], tags: ['light'] });
    expect(all.commits[2]!.refs).toEqual({ head: false, branches: [], remoteBranches: [], tags: ['v1'] });
    expect(all.commits[2]!.message).toBe('Initial work\n\nInitial body.');
    expect(all.commits[2]!.parents).toEqual([]);
    expect(Number.isNaN(Date.parse(all.commits[0]!.date))).toBe(false);

    const page1 = await service.log({ limit: 1 });
    expect(page1.commits.map((commit) => commit.sha)).toEqual([c3]);
    expect(page1.hasMore).toBe(true);
    const page2 = await service.log({ limit: 1, skip: 1 });
    expect(page2.commits.map((commit) => commit.sha)).toEqual([c2]);
    expect(page2.hasMore).toBe(true);
    const page3 = await service.log({ limit: 1, skip: 2 });
    expect(page3.commits.map((commit) => commit.sha)).toEqual([c1]);
    expect(page3.hasMore).toBe(false);
    const pastEnd = await service.log({ limit: 10, skip: 10 });
    expect(pastEnd.commits).toEqual([]);
    expect(pastEnd.hasMore).toBe(false);

    const current = await service.log({ scope: 'current' });
    expect(current.scope).toBe('current');
    expect(current.commits.map((commit) => commit.sha)).toEqual([c3, c1]);
    expect((await service.log({ limit: 9999 })).limit).toBe(500);
    await expect(service.log({ scope: 'bogus' })).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('returns an empty log for a repository with no commits', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    const service = newService(dir);
    const all = await service.log();
    expect(all).toEqual({ ok: true, commits: [], hasMore: false, scope: 'all', limit: 200, skip: 0 });
    expect((await service.log({ scope: 'current' })).commits).toEqual([]);
  });
});

interface DiffFixture {
  dir: string;
  service: ReturnType<typeof newService>;
  c1: string;
  c2: string;
  appOld: string;
  appNew: string;
}

async function setupDiffFixture(): Promise<DiffFixture> {
  const dir = await makeTempDir();
  await initTestRepo(dir);
  const appOld = 'line1\nline2\nline3\nline4\nline5\n';
  await writeRepoFile(dir, 'src/app.ts', appOld);
  await writeRepoFile(dir, 'rename-me.txt', 'rename me\nline a\nline b\nline c\nline d\n');
  await writeRepoFile(dir, 'delete-me.txt', 'bye\n');
  await writeRepoFile(dir, '.hcanvas/docs/doc_abc123.json', JSON.stringify({ id: 'doc_abc123', title: 'Old', pages: [] }) + '\n');
  await writeRepoFile(dir, 'notes/plan.hnb.md', '# Plan\n\ncell one\n');
  await writeRepoFile(dir, 'img.png', PNG_A);
  const c1 = commitAt(dir, 'base commit', '2026-12-01T10:00:00Z');

  const appNew = 'line1\nline2 changed\nline3\nline4\nline5\nline6\n';
  await writeRepoFile(dir, 'src/app.ts', appNew);
  await writeRepoFile(dir, 'added.txt', 'added\n');
  gitSync(dir, ['rm', '-q', 'delete-me.txt']);
  gitSync(dir, ['mv', 'rename-me.txt', 'renamed.txt']);
  await writeRepoFile(dir, 'renamed.txt', 'rename me\nline a\nline b\nline c\nline d\nrenamed content\n');
  await writeRepoFile(dir, '.hcanvas/docs/doc_abc123.json', JSON.stringify({ id: 'doc_abc123', title: 'New', pages: [] }) + '\n');
  await writeRepoFile(dir, 'notes/plan.hnb.md', '# Plan\n\ncell one changed\n');
  await writeRepoFile(dir, 'img.png', PNG_B);
  const c2 = commitAt(dir, 'change everything', '2026-12-02T10:00:00Z');
  return { dir, service: newService(dir), c1, c2, appOld, appNew };
}

describe('HcGitService compare', () => {
  it('compares a commit against its first parent and a root commit against the empty tree', async () => {
    const { service, c1, c2 } = await setupDiffFixture();
    const comparison = await service.compare({ commit: c2 });
    expect(comparison.ok).toBe(true);
    expect(comparison.mode).toBe('commit');
    expect(comparison.base).toBe(c1);
    expect(comparison.head).toBe(c2);
    expect(comparison.truncated).toBe(false);

    const byPath = new Map(comparison.files.map((file) => [file.path, file]));
    expect(byPath.get('added.txt')).toMatchObject({ status: 'added', additions: 1, deletions: 0, binary: false });
    expect(byPath.get('delete-me.txt')).toMatchObject({ status: 'deleted', additions: 0, deletions: 1 });
    expect(byPath.get('renamed.txt')).toMatchObject({ oldPath: 'rename-me.txt', status: 'renamed', additions: 1, deletions: 0 });
    expect(byPath.has('rename-me.txt')).toBe(false);
    expect(byPath.get('src/app.ts')).toMatchObject({ status: 'modified', additions: 2, deletions: 1 });
    expect(byPath.get('img.png')).toMatchObject({ status: 'modified', binary: true, additions: 0, deletions: 0 });
    expect(comparison.additions).toBe(comparison.files.reduce((sum, file) => sum + file.additions, 0));
    expect(comparison.deletions).toBe(comparison.files.reduce((sum, file) => sum + file.deletions, 0));

    const root = await service.compare({ commit: c1 });
    expect(root.mode).toBe('commit');
    expect(root.base).toBeNull();
    expect(root.head).toBe(c1);
    expect(root.files.every((file) => file.status === 'added')).toBe(true);
    expect(root.files.map((file) => file.path).sort()).toEqual([
      '.hcanvas/docs/doc_abc123.json', 'delete-me.txt', 'img.png', 'notes/plan.hnb.md', 'rename-me.txt', 'src/app.ts',
    ]);
  });

  it('resolves range, worktree and head-only compare variants', async () => {
    const { dir, service, c1, c2, appNew } = await setupDiffFixture();

    const range = await service.compare({ base: c1, head: c2 });
    expect(range.mode).toBe('range');
    expect(range.base).toBe(c1);
    expect(range.head).toBe(c2);
    expect(range.files.map((file) => file.path)).toContain('added.txt');

    const withHeadWorktree = await service.compare({ base: c1, head: 'WORKTREE' });
    expect(withHeadWorktree.mode).toBe('range');
    expect(withHeadWorktree.base).toBe(c1);
    expect(withHeadWorktree.head).toBe('WORKTREE');

    const cleanWorktree = await service.compare({});
    expect(cleanWorktree.mode).toBe('worktree');
    expect(cleanWorktree.base).toBe(c2);
    expect(cleanWorktree.head).toBe('WORKTREE');
    expect(cleanWorktree.files).toEqual([]);

    await writeRepoFile(dir, 'src/app.ts', appNew.replace('line1', 'line1 edited'));
    await writeRepoFile(dir, 'brand-new.txt', 'first\nsecond\n');
    const worktree = await service.compare({});
    expect(worktree.files.map((file) => file.path)).toContain('brand-new.txt');
    expect(worktree.files.find((file) => file.path === 'brand-new.txt')).toMatchObject({
      status: 'added', additions: 2, deletions: 0, binary: false,
    });
    expect(worktree.files.find((file) => file.path === 'src/app.ts')?.status).toBe('modified');

    const headOnly = await service.compare({ head: 'WORKTREE' });
    expect(headOnly.mode).toBe('worktree');
    expect(headOnly.base).toBe(c2);

    await expect(service.compare({ base: 'no-such-ref' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.compare({ base: c1, head: 'no-such-ref' })).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('uses the first parent for merge commits', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'base.txt', 'base\n');
    const base = commitAt(dir, 'base', '2026-12-01T10:00:00Z');
    gitSync(dir, ['checkout', '-q', '-b', 'side']);
    await writeRepoFile(dir, 'side.txt', 'side\n');
    commitAt(dir, 'side', '2026-12-02T10:00:00Z');
    gitSync(dir, ['switch', '-q', 'main']);
    await writeRepoFile(dir, 'main.txt', 'main\n');
    const mainCommit = commitAt(dir, 'main', '2026-12-02T11:00:00Z');
    gitSync(dir, ['merge', '--no-edit', 'side']);
    const mergeSha = gitSync(dir, ['rev-parse', 'HEAD']).trim();
    const service = newService(dir);

    const mergeCompare = await service.compare({ commit: mergeSha });
    expect(mergeCompare.base).toBe(mainCommit);
    expect(mergeCompare.head).toBe(mergeSha);
    expect(mergeCompare.files.map((file) => file.path)).toEqual(['side.txt']);
    expect(mergeCompare.files[0]).toMatchObject({ status: 'added', additions: 1 });
    expect(base).not.toBe(mainCommit);
  });

  it('caps long compare file lists at 500 while retaining full totals', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    await writeRepoFile(dir, 'base.txt', 'base\n');
    commitAt(dir, 'base', '2026-12-01T10:00:00Z');
    await mkdir(path.join(dir, 'bulk'), { recursive: true });
    await Promise.all(Array.from({ length: 505 }, (_, index) =>
      writeFile(path.join(dir, 'bulk', 'file-' + String(index).padStart(3, '0') + '.txt'), 'x\n')));
    const bulk = commitAt(dir, 'bulk', '2026-12-03T10:00:00Z');
    const capped = await newService(dir).compare({ commit: bulk });
    expect(capped.truncated).toBe(true);
    expect(capped.files).toHaveLength(500);
    expect(capped.additions).toBe(505);
    expect(capped.deletions).toBe(0);
  });
});

describe('HcGitService diff', () => {
  it('returns text content, stats and patch for modified, added, deleted and renamed files', async () => {
    const { service, c1, c2, appOld, appNew } = await setupDiffFixture();

    const modified = await service.diff({ mode: 'commit', commit: c2, path: 'src/app.ts' });
    expect(modified.ok).toBe(true);
    expect(modified.path).toBe('src/app.ts');
    expect(modified.status).toBe('modified');
    expect(modified.binary).toBe(false);
    expect(modified.oldExists).toBe(true);
    expect(modified.newExists).toBe(true);
    expect(modified.oldText).toBe(appOld);
    expect(modified.newText).toBe(appNew);
    expect(modified.oldLines).toBe(5);
    expect(modified.newLines).toBe(6);
    expect(modified.additions).toBe(2);
    expect(modified.deletions).toBe(1);
    expect(modified.patch).toContain('@@');
    expect(modified.patch).toContain('-line2');
    expect(modified.patch).toContain('+line2 changed');
    expect(modified.patchTruncated).toBe(false);
    expect(modified.contentTruncated).toBe(false);
    expect(modified.isHcanvasDocument).toBe(false);
    expect(modified.isNotebook).toBe(false);

    const added = await service.diff({ mode: 'commit', commit: c2, path: 'added.txt' });
    expect(added).toMatchObject({ status: 'added', oldExists: false, newExists: true, additions: 1, deletions: 0 });
    expect(added.oldText).toBeUndefined();
    expect(added.newText).toBe('added\n');
    expect(added.patch).toContain('new file mode');
    expect(added.patch).toContain('+added');

    const deleted = await service.diff({ mode: 'commit', commit: c2, path: 'delete-me.txt' });
    expect(deleted).toMatchObject({ status: 'deleted', oldExists: true, newExists: false, additions: 0, deletions: 1 });
    expect(deleted.oldText).toBe('bye\n');
    expect(deleted.newText).toBeUndefined();
    expect(deleted.patch).toContain('deleted file mode');

    const renamed = await service.diff({ mode: 'commit', commit: c2, path: 'renamed.txt' });
    expect(renamed).toMatchObject({ status: 'renamed', oldPath: 'rename-me.txt', oldExists: true, newExists: true });
    expect(renamed.oldText).toBe('rename me\nline a\nline b\nline c\nline d\n');
    expect(renamed.newText).toBe('rename me\nline a\nline b\nline c\nline d\nrenamed content\n');
    expect(renamed.patch).toContain('rename from rename-me.txt');
    expect(renamed.patch).toContain('rename to renamed.txt');

    // Default mode is inferred from commit/base parameters.
    const inferred = await service.diff({ commit: c2, path: 'src/app.ts' });
    expect(inferred.oldText).toBe(appOld);
    const ranged = await service.diff({ mode: 'range', base: c1, head: c2, path: 'src/app.ts' });
    expect(ranged.oldText).toBe(appOld);
    expect(ranged.newText).toBe(appNew);

    await expect(service.diff({ mode: 'commit', commit: c2, path: 'no/such/file.txt' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.diff({ mode: 'commit', path: 'src/app.ts' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.diff({ mode: 'commit', commit: c2, path: '../outside' })).rejects.toMatchObject({ code: 'validation_error' });
    await expect(service.diff({ mode: 'bogus', path: 'src/app.ts' })).rejects.toMatchObject({ code: 'validation_error' });
  });

  it('diffs the working tree (tracked edits and untracked files) and supports a base override', async () => {
    const { dir, service, c1, c2, appNew } = await setupDiffFixture();

    await writeRepoFile(dir, 'src/app.ts', appNew.replace('line1', 'line1 edited'));
    const worktree = await service.diff({ mode: 'worktree', path: 'src/app.ts' });
    expect(worktree.status).toBe('modified');
    expect(worktree.oldText).toBe(appNew);
    expect(worktree.newText).toContain('line1 edited');
    expect(worktree.patch).toContain('+line1 edited');
    expect(worktree.oldExists).toBe(true);
    expect(worktree.newExists).toBe(true);

    const overridden = await service.diff({ mode: 'worktree', path: 'src/app.ts', base: c1, head: 'WORKTREE' });
    expect(overridden.oldText).not.toBe(appNew);
    expect(overridden.oldText).toContain('line1\nline2\nline3');
    expect(overridden.newText).toContain('line1 edited');
    const rangedWorktree = await service.diff({ mode: 'range', base: c1, head: 'WORKTREE', path: 'src/app.ts' });
    expect(rangedWorktree.newText).toBe(overridden.newText);

    await writeRepoFile(dir, 'untracked/new file.txt', 'first\nsecond\n');
    const untracked = await service.diff({ mode: 'worktree', path: 'untracked/new file.txt' });
    expect(untracked).toMatchObject({ status: 'added', oldExists: false, newExists: true, additions: 2, deletions: 0, binary: false });
    expect(untracked.oldText).toBeUndefined();
    expect(untracked.newText).toBe('first\nsecond\n');
    expect(untracked.oldLines).toBeUndefined();
    expect(untracked.newLines).toBe(2);
    expect(untracked.patch).toContain('diff --git a/untracked/new file.txt b/untracked/new file.txt');
    expect(untracked.patch).toContain('+first');
    expect(untracked.patch).toContain('+second');
    expect(c2).not.toBe(c1);
  });

  it('exposes image data URLs, binary metadata and semantic Hcanvas flags', async () => {
    const { service, c2 } = await setupDiffFixture();

    const image = await service.diff({ mode: 'commit', commit: c2, path: 'img.png' });
    expect(image.binary).toBe(true);
    expect(image.oldText).toBeUndefined();
    expect(image.newText).toBeUndefined();
    expect(image.oldImage?.mime).toBe('image/png');
    expect(image.newImage?.mime).toBe('image/png');
    expect(image.oldImage?.dataUrl.startsWith('data:image/png;base64,')).toBe(true);
    expect(image.newImage?.dataUrl).not.toBe(image.oldImage?.dataUrl);
    expect(image.patch).toContain('Binary files');
    expect(image.additions).toBe(0);
    expect(image.deletions).toBe(0);

    const doc = await service.diff({ mode: 'commit', commit: c2, path: '.hcanvas/docs/doc_abc123.json' });
    expect(doc.isHcanvasDocument).toBe(true);
    expect(doc.isNotebook).toBe(false);
    expect(doc.binary).toBe(false);
    expect(doc.oldText).toContain('"Old"');
    expect(doc.newText).toContain('"New"');
    expect(doc.patch).toContain('@@');

    const notebook = await service.diff({ mode: 'commit', commit: c2, path: 'notes/plan.hnb.md' });
    expect(notebook.isNotebook).toBe(true);
    expect(notebook.isHcanvasDocument).toBe(false);
    expect(notebook.oldText).toContain('cell one');
    expect(notebook.newText).toContain('cell one changed');
  });

  it('truncates large patches at 2000 lines / 1 MiB and large text content unless full=1', async () => {
    const dir = await makeTempDir();
    await initTestRepo(dir);
    const original = Array.from({ length: 5 }, (_, index) => 'row ' + (index + 1)).join('\n') + '\n';
    await writeRepoFile(dir, 'big.txt', original);
    const c1 = commitAll(dir, 'small');
    const manyLines = Array.from({ length: 3000 }, (_, index) => 'row ' + (index + 1)).join('\n') + '\n';
    await writeRepoFile(dir, 'big.txt', manyLines);
    const huge = 'x'.repeat(1024 * 1024 + 500);
    await writeRepoFile(dir, 'huge.txt', huge);
    await writeRepoFile(dir, 'huge.txt', huge + '\n');
    const c2 = commitAll(dir, 'huge');
    const service = newService(dir);

    const truncated = await service.diff({ mode: 'commit', commit: c2, path: 'big.txt' });
    expect(truncated.patchTruncated).toBe(true);
    expect(truncated.contentTruncated).toBe(false);
    expect(truncated.patch.split('\n').length).toBeLessThanOrEqual(2000);
    expect(truncated.newLines).toBe(3000);
    expect(truncated.newText).toBe(manyLines);

    const full = await service.diff({ mode: 'commit', commit: c2, path: 'big.txt', full: '1' });
    expect(full.patchTruncated).toBe(false);
    expect(full.patch).toContain('+row 3000');
    expect(full.patch.split('\n').length).toBeGreaterThan(2000);

    const hugeDiff = await service.diff({ mode: 'commit', commit: c2, path: 'huge.txt' });
    expect(hugeDiff.contentTruncated).toBe(true);
    expect(hugeDiff.newText?.length).toBe(1024 * 1024);
    expect(hugeDiff.patchTruncated).toBe(true);

    const hugeFull = await service.diff({ mode: 'commit', commit: c2, path: 'huge.txt', full: '1' });
    expect(hugeFull.contentTruncated).toBe(false);
    expect(hugeFull.newText).toBe(huge + '\n');
    expect(c1).not.toBe(c2);
  });
});
