// Pure parsers for the system git CLI output used by the Hcanvas Git v1 backend.
// Everything here is synchronous and side-effect free so it can be unit-tested
// without creating repositories.
import path from 'node:path';

import type { HcGitCompareFile, HcGitFileKind, HcGitFileStatus, HcGitRemote } from './types.js';

/** Branch header fields from `git status --porcelain=v2 --branch`. */
export interface HcGitStatusBranchInfo {
  /** Commit at HEAD; null for an unborn branch. */
  oid: string | null;
  /** Branch name (also present for an unborn branch); null when detached. */
  head: string | null;
  detached: boolean;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface HcGitParsedStatus {
  branch: HcGitStatusBranchInfo;
  files: HcGitFileStatus[];
}

function kindFromXY(x: string, y: string): HcGitFileKind {
  if (x === '?' || y === '?') return 'untracked';
  if (x === 'U' || y === 'U') return 'conflicted';
  if (x === 'R' || y === 'R') return 'renamed';
  if (x === 'C' || y === 'C') return 'copied';
  if (x === 'A' || y === 'A') return 'added';
  if (x === 'D' || y === 'D') return 'deleted';
  if (x === 'T' || y === 'T') return 'typechange';
  if (x === 'M' || y === 'M') return 'modified';
  return 'unknown';
}

/**
 * Parse `git status --porcelain=v2 --branch -z` output.
 * Record types handled: `# branch.*`, `1` (ordinary), `2` (rename/copy),
 * `u` (unmerged) and `?` (untracked). Ignored (`!`) records are skipped.
 */
export function parseGitStatusV2(output: string): HcGitParsedStatus {
  const branch: HcGitStatusBranchInfo = {
    oid: null,
    head: null,
    detached: false,
    upstream: null,
    ahead: 0,
    behind: 0,
  };
  const files: HcGitFileStatus[] = [];
  const tokens = output.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    if (token.startsWith('# branch.oid ')) {
      const value = token.slice('# branch.oid '.length).trim();
      branch.oid = value && value !== '(initial)' ? value : null;
      continue;
    }
    if (token.startsWith('# branch.head ')) {
      const value = token.slice('# branch.head '.length).trim();
      if (value === '(detached)') {
        branch.detached = true;
        branch.head = null;
      } else {
        branch.head = value || null;
      }
      continue;
    }
    if (token.startsWith('# branch.upstream ')) {
      const value = token.slice('# branch.upstream '.length).trim();
      branch.upstream = value || null;
      continue;
    }
    if (token.startsWith('# branch.ab ')) {
      const match = /^\+(\d+) -(\d+)$/u.exec(token.slice('# branch.ab '.length).trim());
      if (match) {
        branch.ahead = Number(match[1]);
        branch.behind = Number(match[2]);
      }
      continue;
    }
    if (token.startsWith('# ')) continue;

    if (token.startsWith('1 ')) {
      // 1 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <path>
      const parts = token.split(' ');
      const xy = parts[1] ?? '..';
      const x = xy[0] ?? '.';
      const y = xy[1] ?? '.';
      const filePath = parts.slice(8).join(' ');
      if (!filePath) continue;
      files.push({
        path: filePath,
        x,
        y,
        staged: x !== '.',
        unstaged: y !== '.',
        untracked: false,
        conflicted: false,
        kind: kindFromXY(x, y),
      });
      continue;
    }

    if (token.startsWith('2 ')) {
      // 2 <XY> <sub> <mH> <mI> <mW> <hH> <hI> <X><score> <path>\0<origPath>\0
      const parts = token.split(' ');
      const xy = parts[1] ?? '..';
      const x = xy[0] ?? '.';
      const y = xy[1] ?? '.';
      const filePath = parts.slice(9).join(' ');
      const oldPath = tokens[i + 1] ?? '';
      if (oldPath) i += 1;
      if (!filePath) continue;
      files.push({
        path: filePath,
        ...(oldPath ? { oldPath } : {}),
        x,
        y,
        staged: x !== '.',
        unstaged: y !== '.',
        untracked: false,
        conflicted: false,
        kind: x === 'C' || y === 'C' ? 'copied' : 'renamed',
      });
      continue;
    }

    if (token.startsWith('u ')) {
      // u <XY> <sub> <m1> <m2> <m3> <mW> <h1> <h2> <h3> <path>
      const parts = token.split(' ');
      const xy = parts[1] ?? 'UU';
      const x = xy[0] ?? 'U';
      const y = xy[1] ?? 'U';
      const filePath = parts.slice(10).join(' ');
      if (!filePath) continue;
      files.push({
        path: filePath,
        x,
        y,
        staged: false,
        unstaged: false,
        untracked: false,
        conflicted: true,
        kind: 'conflicted',
      });
      continue;
    }

    if (token.startsWith('? ')) {
      const filePath = token.slice(2);
      if (!filePath) continue;
      files.push({
        path: filePath,
        x: '?',
        y: '?',
        staged: false,
        unstaged: false,
        untracked: true,
        conflicted: false,
        kind: 'untracked',
      });
      continue;
    }
    // '!' ignored records are not requested and are ignored if present.
  }
  return { branch, files };
}

export type HcGitCompareStatus = HcGitCompareFile['status'];

export interface HcGitNameStatusEntry {
  status: HcGitCompareStatus;
  path: string;
  oldPath?: string;
}

const NAME_STATUS_MAP: Record<string, HcGitCompareStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  T: 'typechange',
};

/** Parse `git diff --name-status -z -M` output (rename/copy include both paths). */
export function parseNameStatus(output: string): HcGitNameStatusEntry[] {
  const entries: HcGitNameStatusEntry[] = [];
  const tokens = output.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const raw = tokens[i];
    if (!raw) continue;
    const code = raw[0] ?? '';
    if (code === 'R' || code === 'C') {
      const oldPath = tokens[i + 1] ?? '';
      const newPath = tokens[i + 2] ?? '';
      i += 2;
      if (!newPath && !oldPath) continue;
      entries.push({
        status: code === 'R' ? 'renamed' : 'copied',
        path: newPath || oldPath,
        ...(oldPath ? { oldPath } : {}),
      });
      continue;
    }
    const filePath = tokens[i + 1] ?? '';
    i += 1;
    if (!filePath) continue;
    entries.push({ status: NAME_STATUS_MAP[code] ?? 'unknown', path: filePath });
  }
  return entries;
}

export interface HcGitNumstatEntry {
  path: string;
  oldPath?: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

/**
 * Parse `git diff --numstat -z -M` output.
 * For renames the first token ends with an empty path field and is followed by
 * two NUL-terminated path tokens: `<add>\t<del>\t\0<old>\0<new>\0`.
 */
export function parseNumstat(output: string): HcGitNumstatEntry[] {
  const entries: HcGitNumstatEntry[] = [];
  const tokens = output.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    const firstTab = token.indexOf('\t');
    const secondTab = firstTab < 0 ? -1 : token.indexOf('\t', firstTab + 1);
    if (firstTab < 0 || secondTab < 0) continue;
    const addText = token.slice(0, firstTab);
    const delText = token.slice(firstTab + 1, secondTab);
    const pathPart = token.slice(secondTab + 1);
    const binary = addText === '-' || delText === '-';
    const additions = binary ? 0 : Number.parseInt(addText, 10) || 0;
    const deletions = binary ? 0 : Number.parseInt(delText, 10) || 0;
    if (pathPart) {
      entries.push({ path: pathPart, additions, deletions, binary });
      continue;
    }
    const oldPath = tokens[i + 1] ?? '';
    const newPath = tokens[i + 2] ?? '';
    i += 2;
    if (!newPath && !oldPath) continue;
    entries.push({
      path: newPath || oldPath,
      ...(oldPath ? { oldPath } : {}),
      additions,
      deletions,
      binary,
    });
  }
  return entries;
}

export interface HcGitNamedRef {
  name: string;
  sha: string;
}

export interface HcGitRefs {
  branches: HcGitNamedRef[];
  remoteBranches: HcGitNamedRef[];
  tags: HcGitNamedRef[];
}

/**
 * Parse the five-field NUL-separated output produced by
 * `git for-each-ref --format=%(refname)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)`
 * for refs/heads, refs/remotes and refs/tags. Annotated tags are peeled to
 * their commit, and the `origin/HEAD` symbolic ref is skipped.
 */
export function parseRefList(output: string): HcGitRefs {
  const branches: HcGitNamedRef[] = [];
  const remoteBranches: HcGitNamedRef[] = [];
  const tags: HcGitNamedRef[] = [];
  for (const line of output.split(/\r?\n/u)) {
    if (!line) continue;
    const fields = line.split('\0');
    const refname = fields[0] ?? '';
    const objectname = fields[1] ?? '';
    const objecttype = fields[2] ?? '';
    const peeledName = fields[3] ?? '';
    const peeledType = fields[4] ?? '';
    if (!refname) continue;
    if (refname.startsWith('refs/heads/')) {
      const name = refname.slice('refs/heads/'.length);
      if (name && objectname) branches.push({ name, sha: objectname });
      continue;
    }
    if (refname.startsWith('refs/remotes/')) {
      const name = refname.slice('refs/remotes/'.length);
      if (!name || name.endsWith('/HEAD')) continue;
      if (objectname) remoteBranches.push({ name, sha: objectname });
      continue;
    }
    if (refname.startsWith('refs/tags/')) {
      const name = refname.slice('refs/tags/'.length);
      if (!name) continue;
      let sha = '';
      if (objecttype === 'commit') sha = objectname;
      else if (objecttype === 'tag' && peeledType === 'commit') sha = peeledName;
      if (sha) tags.push({ name, sha });
    }
  }
  return { branches, remoteBranches, tags };
}

/** Parse `git remote -v` output. Push URL falls back to the fetch URL. */
export function parseRemotes(output: string): HcGitRemote[] {
  const byName = new Map<string, HcGitRemote>();
  for (const line of output.split(/\r?\n/u)) {
    if (!line) continue;
    const tab = line.indexOf('\t');
    if (tab <= 0) continue;
    const name = line.slice(0, tab);
    const rest = line.slice(tab + 1);
    const match = /^(.*) \((fetch|push)\)$/u.exec(rest);
    if (!match) continue;
    const url = match[1] ?? '';
    const kind = match[2];
    const existing = byName.get(name) ?? { name, fetchUrl: '', pushUrl: '' };
    if (kind === 'fetch') existing.fetchUrl = url;
    else existing.pushUrl = url;
    byName.set(name, existing);
  }
  return [...byName.values()].map(remote => ({
    ...remote,
    pushUrl: remote.pushUrl || remote.fetchUrl,
  }));
}

/** Extract the plain version string (e.g. `2.51.1.windows.1`) from `git --version`. */
export function parseGitVersion(output: string): string | undefined {
  const trimmed = output.trim();
  const match = /^git version\s+(.+)$/u.exec(trimmed);
  if (match?.[1]) return match[1].trim();
  return trimmed || undefined;
}

/**
 * Parse \`git config -z --list\` (records are \`key\\nvalue\\0\`) and return the
 * last (most specific) user.name / user.email values.
 */
export function parseConfigListIdentity(output: string): { name: string; email: string } {
  let name = '';
  let email = '';
  for (const record of output.split('\0')) {
    if (!record) continue;
    const newline = record.indexOf('\n');
    const key = newline < 0 ? record : record.slice(0, newline);
    const value = newline < 0 ? '' : record.slice(newline + 1);
    if (key === 'user.name') name = value;
    else if (key === 'user.email') email = value;
  }
  return { name, email };
}

export interface HcGitRawLogCommit {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  email: string;
  date: string;
  subject: string;
  message: string;
}

/**
 * Parse the NUL-framed log used by the service
 * (`git log -z --format=%H%x00%h%x00%P%x00%an%x00%ae%x00%aI%x00%s%x00%B`).
 * Commit messages cannot contain NUL, so the framing is unambiguous.
 */
export function parseLogOutput(output: string): HcGitRawLogCommit[] {
  if (!output) return [];
  const tokens = output.split('\0');
  // git log -z terminates the final record with a NUL too.
  if (tokens.length && tokens[tokens.length - 1] === '') tokens.pop();
  const commits: HcGitRawLogCommit[] = [];
  for (let i = 0; i + 7 < tokens.length; i += 8) {
    const sha = tokens[i] ?? '';
    if (!sha) continue;
    const parentsText = tokens[i + 2] ?? '';
    const rawMessage = tokens[i + 7] ?? '';
    commits.push({
      sha,
      shortSha: tokens[i + 1] ?? sha.slice(0, 7),
      parents: parentsText ? parentsText.split(' ').filter(Boolean) : [],
      author: tokens[i + 3] ?? '',
      email: tokens[i + 4] ?? '',
      date: tokens[i + 5] ?? '',
      subject: tokens[i + 6] ?? '',
      message: rawMessage.replace(/[\r\n]+$/u, ''),
    });
  }
  return commits;
}

const IMAGE_MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.avif': 'image/avif',
};

/** Return an image MIME type for a repo path, or null when it is not an image. */
export function imageMimeForPath(filePath: string): string | null {
  return IMAGE_MIME_BY_EXTENSION[path.posix.extname(filePath).toLowerCase()] ?? null;
}

/** Git's heuristic: a NUL byte in the first 8000 bytes means binary. */
export function isBinaryBuffer(buffer: Uint8Array): boolean {
  const limit = Math.min(buffer.length, 8000);
  for (let i = 0; i < limit; i += 1) if (buffer[i] === 0) return true;
  return false;
}

/** Count text lines the way git does: newline count plus an unterminated tail. */
export function countTextLines(text: string): number {
  if (!text) return 0;
  let lines = 0;
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) lines += 1;
  if (!text.endsWith('\n')) lines += 1;
  return lines;
}

/** Path classification used by the diff endpoint for semantic diff hints. */
export function isHcanvasDocumentPath(filePath: string): boolean {
  const normalized = filePath.replace(/\\/gu, '/');
  if (/(^|\/)\.hcanvas\/docs\/[^/]+\.json$/iu.test(normalized)) return true;
  return /(^|\/)docs\/doc_[A-Za-z0-9]+\.json$/u.test(normalized);
}

export function isHcanvasNotebookPath(filePath: string): boolean {
  return /\.hnb\.md$/iu.test(filePath);
}
