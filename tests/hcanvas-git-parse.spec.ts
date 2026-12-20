import { describe, expect, it } from 'vitest';

import {
  countTextLines,
  imageMimeForPath,
  isBinaryBuffer,
  isHcanvasDocumentPath,
  isHcanvasNotebookPath,
  parseGitStatusV2,
  parseGitVersion,
  parseLogOutput,
  parseNameStatus,
  parseNumstat,
  parseRefList,
  parseRemotes,
} from '../src/hcanvas/git/parse.js';

const SHA_A = '1111111111111111111111111111111111111111';
const SHA_B = '2222222222222222222222222222222222222222';
const SHA_C = '3333333333333333333333333333333333333333';

describe('git status --porcelain=v2 parsing', () => {
  it('parses branch headers and every change kind with -z records', () => {
    const tokens = [
      '# branch.oid ' + SHA_A,
      '# branch.head main',
      '# branch.upstream origin/main',
      '# branch.ab +2 -1',
      '1 M. N... 100644 100644 100644 aaaa bbbb src/modified-staged.ts',
      '1 .M N... 100644 100644 100644 aaaa aaaa src/modified-worktree.ts',
      '1 MM N... 100644 100644 100644 aaaa bbbb src/both.ts',
      '1 A. N... 000000 100644 100644 0000 aaaa src/added.ts',
      '1 .D N... 100644 100644 000000 aaaa aaaa src/deleted.txt',
      '1 D. N... 100644 000000 000000 aaaa 0000 src/deleted-staged.txt',
      '1 T. N... 100644 100644 100644 aaaa bbbb src/typechange.ts',
      '2 R. N... 100644 100644 100644 aaaa aaaa R100 src/new name.ts',
      'src/old name.ts',
      '2 C. N... 100644 100644 100644 aaaa aaaa C075 src/copied.ts',
      'src/original.ts',
      '? docs/new note.md',
      'u UU N... 100644 100644 100644 100644 aaa bbb ccc conflict.txt',
      '',
    ];
    const parsed = parseGitStatusV2(tokens.join('\0'));
    expect(parsed.branch).toEqual({
      oid: SHA_A,
      head: 'main',
      detached: false,
      upstream: 'origin/main',
      ahead: 2,
      behind: 1,
    });
    expect(parsed.files).toHaveLength(11);

    const byPath = new Map(parsed.files.map((file) => [file.path, file]));
    const staged = byPath.get('src/modified-staged.ts')!;
    expect(staged).toMatchObject({ x: 'M', y: '.', staged: true, unstaged: false, untracked: false, conflicted: false, kind: 'modified' });
    const worktree = byPath.get('src/modified-worktree.ts')!;
    expect(worktree).toMatchObject({ x: '.', y: 'M', staged: false, unstaged: true, kind: 'modified' });
    expect(byPath.get('src/both.ts')).toMatchObject({ staged: true, unstaged: true, kind: 'modified' });
    expect(byPath.get('src/added.ts')).toMatchObject({ staged: true, unstaged: false, kind: 'added' });
    expect(byPath.get('src/deleted.txt')).toMatchObject({ staged: false, unstaged: true, kind: 'deleted' });
    expect(byPath.get('src/deleted-staged.txt')).toMatchObject({ staged: true, unstaged: false, kind: 'deleted' });
    expect(byPath.get('src/typechange.ts')).toMatchObject({ kind: 'typechange', staged: true });
    expect(byPath.get('src/new name.ts')).toMatchObject({
      oldPath: 'src/old name.ts',
      kind: 'renamed',
      staged: true,
      unstaged: false,
    });
    expect(byPath.get('src/copied.ts')).toMatchObject({ oldPath: 'src/original.ts', kind: 'copied' });
    expect(byPath.get('docs/new note.md')).toMatchObject({
      x: '?', y: '?', untracked: true, staged: false, unstaged: false, kind: 'untracked',
    });
    expect(byPath.get('conflict.txt')).toMatchObject({
      x: 'U', y: 'U', conflicted: true, staged: false, unstaged: false, kind: 'conflicted',
    });
  });

  it('handles detached, unborn, empty and line-ending variants', () => {
    const detached = parseGitStatusV2(['# branch.oid ' + SHA_B, '# branch.head (detached)', ''].join('\0'));
    expect(detached.branch).toMatchObject({ oid: SHA_B, head: null, detached: true, upstream: null, ahead: 0, behind: 0 });
    expect(detached.files).toEqual([]);

    const unborn = parseGitStatusV2(['# branch.oid (initial)', '# branch.head main', '? first.txt', ''].join('\0'));
    expect(unborn.branch).toMatchObject({ oid: null, head: 'main', detached: false });
    expect(unborn.files).toHaveLength(1);
    expect(unborn.files[0]).toMatchObject({ path: 'first.txt', untracked: true, kind: 'untracked' });

    const empty = parseGitStatusV2('');
    expect(empty.branch).toEqual({ oid: null, head: null, detached: false, upstream: null, ahead: 0, behind: 0 });
    expect(empty.files).toEqual([]);

    // Header lines are trimmed even when a caller feeds CRLF-terminated lines.
    const crlf = parseGitStatusV2(['# branch.head main\r', '? spaced name.txt', ''].join('\0'));
    expect(crlf.branch.head).toBe('main');
    expect(crlf.files[0]?.path).toBe('spaced name.txt');

    // Ignored records, if ever present, are skipped.
    const ignored = parseGitStatusV2(['! build/out.js', ''].join('\0'));
    expect(ignored.files).toEqual([]);
  });
});

describe('git diff parsers', () => {
  it('parses --name-status -z including renames, copies and deletions', () => {
    const output = ['M', 'a.txt', 'R100', 'old name.txt', 'new name.txt', 'A', 'added.txt', 'D', 'gone.txt', 'T', 'weird', 'C080', 'from.txt', 'to.txt', ''].join('\0');
    expect(parseNameStatus(output)).toEqual([
      { status: 'modified', path: 'a.txt' },
      { status: 'renamed', path: 'new name.txt', oldPath: 'old name.txt' },
      { status: 'added', path: 'added.txt' },
      { status: 'deleted', path: 'gone.txt' },
      { status: 'typechange', path: 'weird' },
      { status: 'copied', path: 'to.txt', oldPath: 'from.txt' },
    ]);
    expect(parseNameStatus('')).toEqual([]);
  });

  it('parses --numstat -z for text, binary and rename records', () => {
    const output = ['1\t2\tsrc/a.ts', '-\t-\timg.png', '3\t0\tdir/a\tb.txt', '2\t1\t', 'old.txt', 'new.txt', ''].join('\0');
    expect(parseNumstat(output)).toEqual([
      { path: 'src/a.ts', additions: 1, deletions: 2, binary: false },
      { path: 'img.png', additions: 0, deletions: 0, binary: true },
      { path: 'dir/a\tb.txt', additions: 3, deletions: 0, binary: false },
      { path: 'new.txt', oldPath: 'old.txt', additions: 2, deletions: 1, binary: false },
    ]);
    expect(parseNumstat('')).toEqual([]);
  });
});

describe('refs, remotes, version and log parsing', () => {
  it('parses for-each-ref output and peels annotated tags', () => {
    const lines = [
      ['refs/heads/main', SHA_A, 'commit', '', ''].join('\0'),
      ['refs/heads/feature/x', SHA_A, 'commit', '', ''].join('\0'),
      ['refs/remotes/origin/main', SHA_A, 'commit', '', ''].join('\0'),
      ['refs/remotes/origin/HEAD', SHA_A, 'commit', '', ''].join('\0'),
      ['refs/tags/v1', SHA_B, 'tag', SHA_A, 'commit'].join('\0'),
      ['refs/tags/lw', SHA_A, 'commit', '', ''].join('\0'),
      ['refs/tags/blobtag', SHA_B, 'tag', SHA_C, 'blob'].join('\0'),
    ];
    const refs = parseRefList(lines.join('\n'));
    expect(refs.branches).toEqual([
      { name: 'main', sha: SHA_A },
      { name: 'feature/x', sha: SHA_A },
    ]);
    expect(refs.remoteBranches).toEqual([{ name: 'origin/main', sha: SHA_A }]);
    expect(refs.tags).toEqual([
      { name: 'v1', sha: SHA_A },
      { name: 'lw', sha: SHA_A },
    ]);
  });

  it('parses git remote -v and falls back to the fetch url for push', () => {
    const output = [
      'origin\t/path/to/repo (fetch)',
      'origin\t/path/to/repo (push)',
      'backup\thttps://user@example.test/backup.git (fetch)',
      'backup\thttps://example.test/push-backup.git (push)',
      'readonly\t/path with space/repo.git (fetch)',
      '',
    ].join('\n');
    expect(parseRemotes(output)).toEqual([
      { name: 'origin', fetchUrl: '/path/to/repo', pushUrl: '/path/to/repo' },
      { name: 'backup', fetchUrl: 'https://user@example.test/backup.git', pushUrl: 'https://example.test/push-backup.git' },
      { name: 'readonly', fetchUrl: '/path with space/repo.git', pushUrl: '/path with space/repo.git' },
    ]);
    expect(parseRemotes('')).toEqual([]);
  });

  it('extracts the git version string', () => {
    expect(parseGitVersion('git version 2.51.1.windows.1\n')).toBe('2.51.1.windows.1');
    expect(parseGitVersion('git version 2.43.0\n')).toBe('2.43.0');
    expect(parseGitVersion('')).toBeUndefined();
  });

  it('parses NUL-framed git log records including multiline messages and empty parents', () => {
    const frame = (fields: string[]): string => fields.join('\0') + '\0';
    const output = frame([
      SHA_B, SHA_B.slice(0, 7), SHA_A, 'Alice Example', 'alice@example.test',
      '2026-12-20T10:00:00+08:00', 'Second commit', 'Second commit\n\nBody line one\nBody line two\n',
    ]) + frame([
      SHA_A, SHA_A.slice(0, 7), '', 'Bob Example', 'bob@example.test',
      '2026-12-19T09:00:00+08:00', 'Initial commit', 'Initial commit\n',
    ]);
    const commits = parseLogOutput(output);
    expect(commits).toHaveLength(2);
    expect(commits[0]).toEqual({
      sha: SHA_B,
      shortSha: SHA_B.slice(0, 7),
      parents: [SHA_A],
      author: 'Alice Example',
      email: 'alice@example.test',
      date: '2026-12-20T10:00:00+08:00',
      subject: 'Second commit',
      message: 'Second commit\n\nBody line one\nBody line two',
    });
    expect(commits[1]).toMatchObject({ sha: SHA_A, parents: [], subject: 'Initial commit', message: 'Initial commit' });
    expect(parseLogOutput('')).toEqual([]);
    expect(parseLogOutput('\0')).toEqual([]);
  });
});

describe('path classification helpers', () => {
  it('recognises Hcanvas semantic documents and notebooks', () => {
    expect(isHcanvasDocumentPath('.hcanvas/docs/doc_abc123.json')).toBe(true);
    expect(isHcanvasDocumentPath('project/.hcanvas/docs/doc_abc123.json')).toBe(true);
    expect(isHcanvasDocumentPath('docs/doc_abc123.json')).toBe(true);
    expect(isHcanvasDocumentPath('.hcanvas/docs/readme.txt')).toBe(false);
    expect(isHcanvasDocumentPath('src/docs/notes.json')).toBe(false);
    expect(isHcanvasNotebookPath('notes/plan.hnb.md')).toBe(true);
    expect(isHcanvasNotebookPath('notes/plan.HNB.MD')).toBe(true);
    expect(isHcanvasNotebookPath('notes/plan.md')).toBe(false);
  });

  it('maps image extensions and detects binary buffers', () => {
    expect(imageMimeForPath('a/b/pic.PNG')).toBe('image/png');
    expect(imageMimeForPath('a/pic.jpeg')).toBe('image/jpeg');
    expect(imageMimeForPath('a/pic.svg')).toBe('image/svg+xml');
    expect(imageMimeForPath('a/pic.webp')).toBe('image/webp');
    expect(imageMimeForPath('a/pic.txt')).toBeNull();
    expect(isBinaryBuffer(Buffer.from([0x61, 0x62, 0x63]))).toBe(false);
    expect(isBinaryBuffer(Buffer.from([0x61, 0x00, 0x62]))).toBe(true);
    expect(isBinaryBuffer(Buffer.alloc(9000))).toBe(true);
  });

  it('counts lines the way git does', () => {
    expect(countTextLines('')).toBe(0);
    expect(countTextLines('one\n')).toBe(1);
    expect(countTextLines('one')).toBe(1);
    expect(countTextLines('one\ntwo\n')).toBe(2);
    expect(countTextLines('one\ntwo')).toBe(2);
  });
});
