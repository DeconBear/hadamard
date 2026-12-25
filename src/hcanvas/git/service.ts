// HcGitService: the Hcanvas Git v1 backend. It shells out to the system git
// CLI through spawn (never a shell), validates every path/ref before it reaches
// argv, and maps git failures to user-actionable HcGitError values.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { HcGitError, type HcGitErrorCode } from './errors.js';
import {
  countTextLines,
  imageMimeForPath,
  isBinaryBuffer,
  isHcanvasDocumentPath,
  isHcanvasNotebookPath,
  parseGitStatusV2,
  parseGitVersion,
  parseConfigListIdentity,
  parseLogOutput,
  parseNameStatus,
  parseNumstat,
  parseRefList,
  parseRemotes,
  type HcGitNameStatusEntry,
  type HcGitNumstatEntry,
} from './parse.js';
import type {
  HcGitActionResponse,
  HcGitCompareFile,
  HcGitCompareMode,
  HcGitCompareResponse,
  HcGitDiffImage,
  HcGitDiffResponse,
  HcGitFileStatus,
  HcGitIdentity,
  HcGitLogCommit,
  HcGitLogResponse,
  HcGitOperation,
  HcGitRemote,
  HcGitRepoSummary,
  HcGitState,
} from './types.js';
import {
  normalizeBranchName,
  normalizeFilePath,
  normalizeRefInput,
  normalizeRemoteName,
  normalizeRepoPathList,
  validateCommitMessage,
} from './validate.js';

export const HC_GIT_LIMITS = {
  stateFiles: 500,
  compareFiles: 500,
  patchBytes: 1024 * 1024,
  patchLines: 2000,
  contentBytes: 1024 * 1024,
  imageBytes: 8 * 1024 * 1024,
  logLimitDefault: 200,
  logLimitMax: 500,
} as const;

export interface HcGitServiceOptions {
  workspace: string;
  /** Override the git executable (mainly for tests that simulate a missing git). */
  gitCommand?: string;
}

const COMMON_GIT_ARGS = [
  '--literal-pathspecs',
  '-c', 'core.quotepath=false',
  '-c', 'color.ui=false',
  '-c', 'color.diff=false',
  '-c', 'color.status=false',
  '-c', 'color.branch=false',
];

const DEFAULT_TIMEOUT_MS = 30_000;
const NETWORK_TIMEOUT_MS = 120_000;
const MAX_CAPTURE_BYTES = 64 * 1024 * 1024;
const EMPTY_TREE_FALLBACK = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
const GUIDE_CANDIDATES = [
  'CONTRIBUTING.md',
  'CONTRIBUTING.txt',
  'AGENTS.md',
  'CLAUDE.md',
  '.github/CONTRIBUTING.md',
  'docs/CONTRIBUTING.md',
  'docs/contributing.md',
];
const SHA_RE = /^[0-9a-f]{40,64}$/i;

function emptyCounts(): HcGitState['counts'] {
  return { staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
}

function countStatusFiles(files: HcGitFileStatus[]): HcGitState['counts'] {
  const counts = emptyCounts();
  for (const file of files) {
    if (file.conflicted) counts.conflicted += 1;
    else if (file.untracked) counts.untracked += 1;
    else {
      if (file.staged) counts.staged += 1;
      if (file.unstaged) counts.unstaged += 1;
    }
  }
  return counts;
}

function isWorktreeToken(value: string | undefined): boolean {
  return Boolean(value) && (value as string).toUpperCase() === 'WORKTREE';
}

function truthy(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

function optionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') throw new HcGitError(label + ' must be a string', 400, 'validation_error');
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function boundedInt(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined || value === null || value === '') return fallback;
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(numeric)));
}

function validateIdentityName(value: unknown): string {
  if (typeof value !== 'string') throw new HcGitError('name is required', 400, 'validation_error');
  const name = value.trim();
  if (!name) throw new HcGitError('name is required', 400, 'validation_error');
  if (name.length > 200) throw new HcGitError('name is too long', 400, 'validation_error');
  if (/[\u0000-\u001f\u007f]/u.test(name)) throw new HcGitError('name must not contain control characters', 400, 'validation_error');
  return name;
}

function validateIdentityEmail(value: unknown): string {
  if (typeof value !== 'string') throw new HcGitError('email is required', 400, 'validation_error');
  const email = value.trim();
  if (!email) throw new HcGitError('email is required', 400, 'validation_error');
  if (email.length > 320) throw new HcGitError('email is too long', 400, 'validation_error');
  if (/[\u0000-\u001f\u007f\s]/u.test(email) || !/^[^@<>]+@[^@<>]+$/u.test(email)) {
    throw new HcGitError('Enter a valid email address', 400, 'validation_error');
  }
  return email;
}

/** Escape a path so that .gitignore treats every character literally. */
function escapeGitignorePath(value: string): string {
  let escaped = value.replace(/[\\*?[\]]/gu, (character) => '\\' + character);
  escaped = escaped.replace(/ +$/u, (spaces) => spaces.replace(/ /gu, '\\ '));
  return escaped;
}

interface GitExecResult {
  code: number;
  stdout: string;
  stderr: string;
  stdoutBuffer: Buffer;
  truncated: boolean;
}

interface GitRunOptions {
  allowFailure?: boolean;
  cwd?: string;
  timeoutMs?: number;
  input?: string;
  maxBytes?: number;
}

interface RawGitResult {
  code: number | null;
  stdoutBuffer: Buffer;
  stderr: string;
  error?: NodeJS.ErrnoException;
  timedOut?: boolean;
  truncated?: boolean;
}

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  delete env.GIT_INDEX_FILE;
  delete env.GIT_PREFIX;
  delete env.GIT_COMMON_DIR;
  delete env.GIT_OBJECT_DIRECTORY;
  delete env.GIT_ALTERNATE_OBJECT_DIRECTORIES;
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_EDITOR = 'true';
  env.GIT_SEQUENCE_EDITOR = 'true';
  env.GIT_MERGE_AUTOEDIT = 'no';
  env.GIT_PAGER = 'cat';
  env.PAGER = 'cat';
  env.LC_ALL = 'C';
  env.LANG = 'C';
  return env;
}

function spawnGit(
  gitCommand: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; input?: string; maxBytes: number },
): Promise<RawGitResult> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: RawGitResult): void => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(gitCommand, args, {
        cwd: options.cwd,
        env: gitEnv(),
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (error) {
      finish({ code: null, stdoutBuffer: Buffer.alloc(0), stderr: '', error: error as NodeJS.ErrnoException });
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let truncated = false;
    const errorChunks: Buffer[] = [];
    let errorTotal = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* already gone */ }
    }, options.timeoutMs);
    child.stdout?.on('data', (chunk: Buffer) => {
      const remaining = options.maxBytes - total;
      if (remaining > 0) {
        chunks.push(remaining >= chunk.length ? chunk : chunk.subarray(0, remaining));
        total += Math.min(remaining, chunk.length);
      }
      if (chunk.length > Math.max(0, remaining)) truncated = true;
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      if (errorTotal < 1024 * 1024) {
        errorChunks.push(chunk);
        errorTotal += chunk.length;
      }
    });
    child.stdin?.on('error', () => { /* git exited before reading stdin */ });
    child.once('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      finish({ code: null, stdoutBuffer: Buffer.alloc(0), stderr: '', error });
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      finish({
        code,
        stdoutBuffer: Buffer.concat(chunks),
        stderr: Buffer.concat(errorChunks).toString('utf8'),
        timedOut,
        truncated,
      });
    });
    try {
      if (options.input !== undefined) child.stdin?.end(options.input);
      else child.stdin?.end();
    } catch { /* ignore */ }
  });
}

interface FailureInfo {
  code: HcGitErrorCode;
  status: number;
  hint?: string;
}

function classifyGitFailure(text: string): FailureInfo | null {
  const lower = text.toLowerCase();
  if (/author identity unknown|committer identity unknown|unable to auto-detect email address|please tell me who you are|empty ident name|empty ident email|no email was given and auto-detection is disabled/u.test(lower)) {
    return {
      code: 'identity_missing',
      status: 400,
      hint: 'Set your Git name and email in Hcanvas (or with git config --global user.name / user.email), then try again.',
    };
  }
  if (/non-fast-forward|non-fast forward|updates were rejected because the remote contains work|updates were rejected because the tip of your current branch is behind|tip of your current branch is behind|fetch first/u.test(lower)) {
    return {
      code: 'non_fast_forward',
      status: 409,
      hint: 'Fetch and merge the remote changes before pushing. Hcanvas never force-pushes.',
    };
  }
  if (/no tracking information for the current branch|has no upstream branch|no upstream configured for branch|there is no tracking information/u.test(lower)) {
    return {
      code: 'no_upstream',
      status: 409,
      hint: 'Push with "set upstream" to configure a tracking branch, or set one with git branch --set-upstream-to.',
    };
  }
  if (/is not fully merged|not fully merged/u.test(lower)) {
    return {
      code: 'branch_unmerged',
      status: 409,
      hint: 'Merge the branch before deleting it. Hcanvas only runs git branch -d (safe delete).',
    };
  }
  if (/already exists/u.test(lower) && /branch|ref/u.test(lower)) {
    return { code: 'branch_exists', status: 409, hint: 'Choose another name or switch to the existing branch.' };
  }
  if (/you have not concluded your merge|you are in the middle of a (merge|revert|cherry-pick|rebase)|merge_head exists|revert in progress|cherry-pick is already in progress|rebase in progress/u.test(lower)) {
    return {
      code: 'operation_in_progress',
      status: 409,
      hint: 'Continue or abort the current operation first.',
    };
  }
  if (/committing is not possible because you have unmerged files|unresolved conflict|fix them up in the work tree/u.test(lower)) {
    return {
      code: 'conflict',
      status: 409,
      hint: 'Resolve the conflicted files, stage them, then continue the operation.',
    };
  }
  if (/nothing to commit|nothing added to commit|no changes added to commit/u.test(lower)) {
    return { code: 'no_staged_changes', status: 409, hint: 'Stage at least one change before committing.' };
  }
  if (/your local changes .* would be overwritten|your local changes to the following files would be overwritten|please commit your changes or stash them|untracked working tree files would be overwritten/u.test(lower)) {
    return {
      code: 'git_failed',
      status: 409,
      hint: 'Commit or discard your local changes before continuing.',
    };
  }
  if (/refusing to merge unrelated histories/u.test(lower)) {
    return {
      code: 'git_failed',
      status: 409,
      hint: 'This branch has an unrelated history. Merge it with the git CLI if that is intended.',
    };
  }
  if (/is a merge but no -m option was given/u.test(lower)) {
    return {
      code: 'git_failed',
      status: 409,
      hint: 'Reverting a merge commit is not supported here; use the git CLI with -m if that is intended.',
    };
  }
  if (/did not match any file|did not match any files|pathspec .* did not match|matches no files/u.test(lower)) {
    return {
      code: 'validation_error',
      status: 400,
      hint: 'Check the file path and try again. Refresh Git state to see the current files.',
    };
  }
  if (/src refspec .* does not match any/u.test(lower)) {
    return { code: 'validation_error', status: 400, hint: 'The branch has no commits to push yet.' };
  }
  if (/is not a valid branch name|not a valid ref name/u.test(lower)) {
    return { code: 'branch_invalid', status: 400, hint: 'Choose a valid Git branch name.' };
  }
  if (/authentication failed|could not read username|could not read password|terminal prompts disabled|permission denied \(publickey|host key verification failed|unable to access|could not resolve host|failed to connect|connection timed out|connection refused|operation timed out|network is unreachable|the requested url returned error|returned error: (40[13]|500)/u.test(lower)) {
    return {
      code: 'git_failed',
      status: 400,
      hint: 'Configure an SSH key or the system Git credential helper. Hcanvas never stores tokens or passwords.',
    };
  }
  return null;
}

function compactGitMessage(stderr: string, args: string[], code: number): string {
  const lines = stderr.replace(/\r\n/gu, '\n').split('\n').map((line) => line.trim()).filter(Boolean);
  const meaningful = lines.filter((line) => !line.startsWith('hint:') && !line.startsWith('warning:'));
  const chosen = (meaningful.length ? meaningful : lines).slice(0, 4).join(' ');
  const cleaned = chosen.replace(/^(?:fatal|error):\s*/iu, '').trim();
  return cleaned.slice(0, 600) || ('git ' + (args[0] || '') + ' failed with exit code ' + code + '.');
}

interface RepoContext {
  projectRoot: string;
  repoRoot: string;
}

interface ResolvedDiffSpec {
  mode: HcGitCompareMode;
  /** Resolved left commit sha, or null for the empty tree (root commit / unborn HEAD). */
  base: string | null;
  /** Resolved right commit sha, or 'WORKTREE'. */
  head: string;
}

interface CompareListing {
  entries: HcGitCompareFile[];
  additions: number;
  deletions: number;
}

export class HcGitService {
  readonly workspace: string;
  private readonly gitCommand: string;
  private readonly emptyTreeCache = new Map<string, string>();
  private repoRootCache: string | null = null;
  private readonly gitDirCache = new Map<string, string>();
  private probeCache: { available: boolean; version?: string; error?: string } | null = null;

  constructor(options: HcGitServiceOptions) {
    this.workspace = path.resolve(options.workspace);
    this.gitCommand = options.gitCommand || 'git';
  }

  // ---------------------------------------------------------------------------
  // Low-level process + repo helpers
  // ---------------------------------------------------------------------------

  private async probeGit(): Promise<{ available: boolean; version?: string; error?: string }> {
    if (this.probeCache?.available) return this.probeCache;
    const raw = await spawnGit(this.gitCommand, ['--version'], {
      cwd: this.workspace,
      timeoutMs: 10_000,
      maxBytes: 64 * 1024,
    });
    if (raw.error) {
      const error = raw.error.code === 'ENOENT'
        ? 'Git is not installed or is not on PATH.'
        : 'Could not run Git: ' + raw.error.message;
      this.probeCache = { available: false, error };
      return this.probeCache;
    }
    if (raw.timedOut || raw.code !== 0) {
      this.probeCache = { available: false, error: 'Could not run Git.' };
      return this.probeCache;
    }
    const version = parseGitVersion(raw.stdoutBuffer.toString('utf8'));
    this.probeCache = { available: true, ...(version ? { version } : {}) };
    return this.probeCache;
  }

  private async git(args: string[], options: GitRunOptions = {}): Promise<GitExecResult> {
    const raw = await spawnGit(this.gitCommand, [...COMMON_GIT_ARGS, ...args], {
      cwd: options.cwd ?? this.workspace,
      timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      ...(options.input !== undefined ? { input: options.input } : {}),
      maxBytes: options.maxBytes ?? MAX_CAPTURE_BYTES,
    });
    if (raw.error) {
      if (raw.error.code === 'ENOENT') {
        throw new HcGitError(
          'Git is not installed or is not on PATH.',
          400,
          'git_missing',
          'Install Git, make sure the git executable is on PATH, then reload Hcanvas.',
        );
      }
      throw new HcGitError('Could not run Git: ' + raw.error.message, 500, 'git_failed');
    }
    if (raw.timedOut) {
      throw new HcGitError(
        'Git command timed out.',
        500,
        'git_failed',
        'Check that the remote is reachable and try again.',
      );
    }
    const result: GitExecResult = {
      code: raw.code ?? 1,
      stdout: raw.stdoutBuffer.toString('utf8'),
      stderr: raw.stderr,
      stdoutBuffer: raw.stdoutBuffer,
      truncated: Boolean(raw.truncated),
    };
    if (result.code !== 0 && !options.allowFailure) throw this.failure(args, result);
    return result;
  }

  private failure(args: string[], result: GitExecResult): HcGitError {
    const text = (result.stderr || result.stdout || '').trim();
    const info = classifyGitFailure(text);
    const message = compactGitMessage(result.stderr, args, result.code);
    if (info) return new HcGitError(message, info.status, info.code, info.hint);
    return new HcGitError(message, 500, 'git_failed');
  }

  /** Resolve the workspace project root: workspace.json project, else .hcanvas parent, else workspace. */
  private async projectRoot(): Promise<string> {
    let configured: string | null = null;
    try {
      const raw = await readFile(path.join(this.workspace, 'workspace.json'), 'utf8');
      const parsed = JSON.parse(raw) as { project?: unknown };
      if (typeof parsed.project === 'string' && parsed.project.trim()) configured = path.resolve(parsed.project);
    } catch { /* optional */ }
    if (configured && existsSync(configured)) return configured;
    if (path.basename(this.workspace) === '.hcanvas') return path.dirname(this.workspace);
    return this.workspace;
  }

  /** Nearest enclosing git worktree from the project root, or null. */
  private async detectRepoRoot(projectRoot: string): Promise<string | null> {
    if (this.repoRootCache) return this.repoRootCache;
    if (!existsSync(projectRoot)) return null;
    const result = await this.git(['rev-parse', '--show-toplevel'], { cwd: projectRoot, allowFailure: true });
    if (result.code !== 0) return null;
    const root = result.stdout.replace(/\r/gu, '').trim();
    if (!root) return null;
    this.repoRootCache = root;
    return root || null;
  }

  private async requireRepo(): Promise<RepoContext> {
    const projectRoot = await this.projectRoot();
    const repoRoot = await this.detectRepoRoot(projectRoot);
    if (!repoRoot) {
      throw new HcGitError(
        'This project is not a Git repository.',
        400,
        'not_a_repo',
        'Initialize Git for this project first.',
      );
    }
    return { projectRoot, repoRoot };
  }

  private async gitDir(repoRoot: string): Promise<string | null> {
    const cached = this.gitDirCache.get(repoRoot);
    if (cached) return cached;
    const result = await this.git(['rev-parse', '--absolute-git-dir'], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return null;
    const dir = result.stdout.replace(/\r/gu, '').trim();
    if (!dir) return null;
    const resolved = path.resolve(repoRoot, dir);
    this.gitDirCache.set(repoRoot, resolved);
    return resolved;
  }

  private async readIdentity(cwd: string): Promise<HcGitIdentity> {
    const result = await this.git(['config', '-z', '--list'], { cwd, allowFailure: true });
    const parsed = result.code === 0 ? parseConfigListIdentity(result.stdout) : { name: '', email: '' };
    const name = parsed.name.trim();
    const email = parsed.email.trim();
    return { name, email, complete: name.length > 0 && email.length > 0 };
  }

  private async detectOperation(gitDir: string): Promise<HcGitOperation | null> {
    const has = (name: string): boolean => existsSync(path.join(gitDir, name));
    const readSummary = async (names: string[]): Promise<string | undefined> => {
      for (const name of names) {
        try {
          const text = await readFile(path.join(gitDir, name), 'utf8');
          const line = text.split(/\r?\n/gu).map((item) => item.trim()).find(Boolean);
          if (line) return line.slice(0, 200);
        } catch { /* optional */ }
      }
      return undefined;
    };
    if (has('rebase-merge') || has('rebase-apply')) {
      return { kind: 'rebase', inProgress: true };
    }
    if (has('MERGE_HEAD')) {
      const summary = await readSummary(['MERGE_MSG']);
      return { kind: 'merge', inProgress: true, ...(summary ? { summary } : {}) };
    }
    if (has('CHERRY_PICK_HEAD')) {
      const summary = await readSummary(['MERGE_MSG']);
      return { kind: 'cherry-pick', inProgress: true, ...(summary ? { summary } : {}) };
    }
    if (has('REVERT_HEAD')) {
      const summary = await readSummary(['REVERT_MSG', 'MERGE_MSG']);
      return { kind: 'revert', inProgress: true, ...(summary ? { summary } : {}) };
    }
    return null;
  }

  private async listGuides(repoRoot: string): Promise<string[]> {
    return GUIDE_CANDIDATES.filter((candidate) => existsSync(path.join(repoRoot, candidate)));
  }

  private async readStatus(repoRoot: string): Promise<ReturnType<typeof parseGitStatusV2>> {
    const result = await this.git(
      ['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'],
      { cwd: repoRoot, allowFailure: true },
    );
    if (result.code !== 0) throw this.failure(['status'], result);
    return parseGitStatusV2(result.stdout);
  }

  private async resolveHeadSha(repoRoot: string): Promise<string | null> {
    const result = await this.git(['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return null;
    const sha = (result.stdout.trim().split(/\r?\n/u)[0] ?? '').trim();
    return SHA_RE.test(sha) ? sha : null;
  }

  private async resolveCommit(repoRoot: string, ref: string, label: string): Promise<string> {
    const value = normalizeRefInput(ref, label);
    const result = await this.git(['rev-parse', '--verify', '--quiet', value + '^{commit}'], {
      cwd: repoRoot,
      allowFailure: true,
    });
    const sha = (result.stdout.trim().split(/\r?\n/u)[0] ?? '').trim();
    if (result.code !== 0 || !SHA_RE.test(sha)) {
      throw new HcGitError(
        'Could not resolve ' + label + ': ' + value,
        400,
        'validation_error',
        'Check that the branch, tag or commit exists and try again.',
      );
    }
    return sha;
  }

  private async firstParent(repoRoot: string, sha: string): Promise<string | null> {
    const result = await this.git(['rev-list', '--parents', '-n', '1', sha], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return null;
    const parts = result.stdout.trim().split(/\s+/u).filter(Boolean);
    return parts[1] ?? null;
  }

  private async emptyTree(repoRoot: string): Promise<string> {
    const cached = this.emptyTreeCache.get(repoRoot);
    if (cached) return cached;
    const result = await this.git(['mktree'], { cwd: repoRoot, allowFailure: true, input: '' });
    const sha = result.stdout.trim();
    if (result.code === 0 && SHA_RE.test(sha)) {
      this.emptyTreeCache.set(repoRoot, sha);
      return sha;
    }
    return EMPTY_TREE_FALLBACK;
  }

  private async upstreamInfo(repoRoot: string, branch: string): Promise<{ remote: string; remoteRef: string } | null> {
    const result = await this.git(
      ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads/' + branch],
      { cwd: repoRoot, allowFailure: true },
    );
    if (result.code !== 0) return null;
    const line = result.stdout.replace(/\r?\n$/u, '');
    const [remote = '', remoteRef = ''] = line.split('\0');
    if (!remote || !remoteRef) return null;
    return { remote, remoteRef };
  }

  private async validateBranchNameArg(repoRoot: string, name: string, label = 'branch name'): Promise<void> {
    const result = await this.git(['check-ref-format', '--branch', name], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) {
      throw new HcGitError(
        'Invalid ' + label + ': ' + name,
        400,
        'branch_invalid',
        'Choose a valid Git branch name (no spaces, "..", "~", "^" or trailing ".lock").',
      );
    }
  }

  /** Lightweight operation probe (git-dir and marker files only; both cached). */
  private async currentOperation(repoRoot: string): Promise<HcGitOperation | null> {
    const dir = await this.gitDir(repoRoot);
    return dir ? this.detectOperation(dir) : null;
  }

  private async readRemotes(repoRoot: string): Promise<HcGitRemote[]> {
    const result = await this.git(['remote', '-v'], { cwd: repoRoot, allowFailure: true });
    return result.code === 0 ? parseRemotes(result.stdout) : [];
  }

  private async readBranchNames(repoRoot: string): Promise<string[]> {
    const result = await this.git(['for-each-ref', '--format=%(refname)', 'refs/heads'], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return [];
    return result.stdout.split(/\r?\n/u).filter(Boolean).map((ref) => (ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : ref));
  }

  private async isHeadPushed(repoRoot: string, sha: string): Promise<boolean> {
    const result = await this.git(['for-each-ref', '--count=1', '--format=%(refname)', '--contains', sha, 'refs/remotes'], {
      cwd: repoRoot,
      allowFailure: true,
    });
    return result.code === 0 && result.stdout.trim().length > 0;
  }

  // ---------------------------------------------------------------------------
  // Read endpoints
  // ---------------------------------------------------------------------------

  async state(): Promise<HcGitState> {
    const projectRoot = await this.projectRoot();
    const probe = await this.probeGit();
    const base: HcGitState = {
      ok: true,
      available: probe.available,
      ...(probe.version ? { gitVersion: probe.version } : {}),
      ...(probe.error ? { error: probe.error } : {}),
      projectRoot,
      workspace: this.workspace,
      repo: null,
      operation: null,
      identity: { name: '', email: '', complete: false },
      remotes: [],
      branches: [],
      remoteBranches: [],
      tags: [],
      files: [],
      counts: emptyCounts(),
      guides: [],
    };
    if (!probe.available) return base;
    try {
      const repoRoot = await this.detectRepoRoot(projectRoot);
      if (!repoRoot) {
        base.identity = await this.readIdentity(projectRoot);
        return base;
      }
      const operationPromise = this.gitDir(repoRoot).then((dir) => (dir ? this.detectOperation(dir) : null));
      const [statusResult, refsResult, remotesResult, identity, operation, guides] = await Promise.all([
        this.git(['--no-optional-locks', 'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=all'], {
          cwd: repoRoot,
          allowFailure: true,
        }),
        this.git(
          ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)', 'refs/heads', 'refs/remotes', 'refs/tags'],
          { cwd: repoRoot, allowFailure: true },
        ),
        this.git(['remote', '-v'], { cwd: repoRoot, allowFailure: true }),
        this.readIdentity(repoRoot),
        operationPromise,
        this.listGuides(repoRoot),
      ]);
      if (statusResult.code !== 0) {
        const failure = this.failure(['status'], statusResult);
        return { ...base, error: failure.message };
      }
      const parsed = parseGitStatusV2(statusResult.stdout);
      const refs = parseRefList(refsResult.code === 0 ? refsResult.stdout : '');
      const remotes = remotesResult.code === 0 ? parseRemotes(remotesResult.stdout) : [];
      const detached = parsed.branch.detached;
      const branch = parsed.branch.oid && !detached ? parsed.branch.head : null;
      const headPushed = parsed.branch.oid && refs.remoteBranches.length > 0
        ? await this.isHeadPushed(repoRoot, parsed.branch.oid)
        : false;
      const repo: HcGitRepoSummary = {
        root: repoRoot,
        name: path.basename(repoRoot.replace(/[\\/]+$/u, '')) || repoRoot,
        branch,
        detached,
        sha: parsed.branch.oid,
        upstream: parsed.branch.upstream,
        ahead: parsed.branch.ahead,
        behind: parsed.branch.behind,
        headPushed,
      };
      const counts = countStatusFiles(parsed.files);
      return {
        ...base,
        repo,
        operation,
        identity,
        remotes,
        branches: refs.branches.map((item) => item.name),
        remoteBranches: refs.remoteBranches.map((item) => item.name),
        tags: refs.tags.map((item) => item.name),
        files: parsed.files.slice(0, HC_GIT_LIMITS.stateFiles),
        counts,
        guides,
      };
    } catch (error) {
      if (error instanceof HcGitError) return { ...base, error: error.message };
      return { ...base, error: error instanceof Error ? error.message : String(error) };
    }
  }

  async log(input: { scope?: unknown; limit?: unknown; skip?: unknown } = {}): Promise<HcGitLogResponse> {
    const { repoRoot } = await this.requireRepo();
    const scopeRaw = optionalString(input.scope, 'scope') ?? 'all';
    if (scopeRaw !== 'all' && scopeRaw !== 'current') {
      throw new HcGitError('scope must be "all" or "current"', 400, 'validation_error');
    }
    const scope: 'all' | 'current' = scopeRaw;
    const limit = boundedInt(input.limit, HC_GIT_LIMITS.logLimitDefault, 1, HC_GIT_LIMITS.logLimitMax);
    const skip = boundedInt(input.skip, 0, 0, 1_000_000);
    const empty: HcGitLogResponse = { ok: true, commits: [], hasMore: false, scope, limit, skip };
    const headSha = await this.resolveHeadSha(repoRoot);
    if (!headSha) return empty;

    const args = [
      'log',
      '-z',
      '--date-order',
      '--format=%H%x00%h%x00%P%x00%an%x00%ae%x00%aI%x00%s%x00%B',
      '--max-count=' + (limit + 1),
      '--skip=' + skip,
    ];
    if (scope === 'all') args.push('--all');
    else args.push('HEAD');
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    const raw = parseLogOutput(result.stdout);
    const hasMore = raw.length > limit;
    const selected = raw.slice(0, limit);
    if (!selected.length) return { ...empty, hasMore };

    const refsResult = await this.git(
      ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)', 'refs/heads', 'refs/remotes', 'refs/tags'],
      { cwd: repoRoot, allowFailure: true },
    );
    const refs = parseRefList(refsResult.code === 0 ? refsResult.stdout : '');
    const buckets = new Map<string, { branches: string[]; remoteBranches: string[]; tags: string[] }>();
    const bucket = (sha: string): { branches: string[]; remoteBranches: string[]; tags: string[] } => {
      let existing = buckets.get(sha);
      if (!existing) {
        existing = { branches: [], remoteBranches: [], tags: [] };
        buckets.set(sha, existing);
      }
      return existing;
    };
    for (const branch of refs.branches) bucket(branch.sha).branches.push(branch.name);
    for (const remoteBranch of refs.remoteBranches) bucket(remoteBranch.sha).remoteBranches.push(remoteBranch.name);
    for (const tag of refs.tags) bucket(tag.sha).tags.push(tag.name);

    const commits: HcGitLogCommit[] = selected.map((commit) => {
      const decoration = buckets.get(commit.sha) ?? { branches: [], remoteBranches: [], tags: [] };
      return {
        sha: commit.sha,
        shortSha: commit.shortSha,
        parents: commit.parents,
        author: commit.author,
        email: commit.email,
        date: commit.date,
        subject: commit.subject,
        message: commit.message,
        refs: {
          head: commit.sha === headSha,
          branches: decoration.branches,
          remoteBranches: decoration.remoteBranches,
          tags: decoration.tags,
        },
      };
    });
    return { ok: true, commits, hasMore, scope, limit, skip };
  }

  private async resolveCompareOrDiffSpec(
    repoRoot: string,
    input: { mode?: unknown; commit?: unknown; base?: unknown; head?: unknown },
    requireExplicitMode: boolean,
  ): Promise<ResolvedDiffSpec> {
    const modeRaw = optionalString(input.mode, 'mode');
    const commitRaw = optionalString(input.commit, 'commit');
    const baseRaw = optionalString(input.base, 'base');
    const headRaw = optionalString(input.head, 'head');
    let mode: HcGitCompareMode;
    if (modeRaw !== undefined) {
      if (modeRaw !== 'commit' && modeRaw !== 'range' && modeRaw !== 'worktree') {
        throw new HcGitError('mode must be "commit", "range" or "worktree"', 400, 'validation_error');
      }
      mode = modeRaw;
    } else if (requireExplicitMode) {
      throw new HcGitError('mode is required', 400, 'validation_error');
    } else if (commitRaw) {
      mode = 'commit';
    } else if (baseRaw) {
      mode = 'range';
    } else {
      mode = 'worktree';
    }

    if (mode === 'commit') {
      if (!commitRaw) throw new HcGitError('commit is required for commit diff mode', 400, 'validation_error');
      const sha = await this.resolveCommit(repoRoot, commitRaw, 'commit');
      const base = await this.firstParent(repoRoot, sha);
      return { mode: 'commit', base, head: sha };
    }
    if (mode === 'range') {
      if (!baseRaw) throw new HcGitError('base is required for range diff mode', 400, 'validation_error');
      const base = await this.resolveCommit(repoRoot, baseRaw, 'base');
      const head = !headRaw || isWorktreeToken(headRaw) ? 'WORKTREE' : await this.resolveCommit(repoRoot, headRaw, 'head');
      return { mode: 'range', base, head };
    }
    if (headRaw && !isWorktreeToken(headRaw)) {
      throw new HcGitError('worktree mode only supports head=WORKTREE', 400, 'validation_error');
    }
    const base = baseRaw ? await this.resolveCommit(repoRoot, baseRaw, 'base') : await this.resolveHeadSha(repoRoot);
    return { mode: 'worktree', base, head: 'WORKTREE' };
  }

  private async listUntracked(repoRoot: string): Promise<string[]> {
    const result = await this.git(['ls-files', '--others', '--exclude-standard', '-z'], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return [];
    return result.stdout.split('\0').filter(Boolean);
  }

  private async listTreePaths(repoRoot: string, sha: string): Promise<Set<string>> {
    const result = await this.git(['ls-tree', '-r', '--name-only', '-z', sha], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return new Set();
    return new Set(result.stdout.split('\0').filter(Boolean));
  }

  private async countUntrackedFile(repoRoot: string, filePath: string): Promise<{ additions: number; binary: boolean }> {
    try {
      const buffer = await readFile(path.join(repoRoot, ...filePath.split('/')));
      if (isBinaryBuffer(buffer)) return { additions: 0, binary: true };
      return { additions: countTextLines(buffer.toString('utf8')), binary: false };
    } catch {
      return { additions: 0, binary: false };
    }
  }

  private async buildCompareListing(repoRoot: string, spec: ResolvedDiffSpec): Promise<CompareListing> {
    const left = spec.base ?? await this.emptyTree(repoRoot);
    const revArgs = spec.head === 'WORKTREE' ? [left] : [left, spec.head];
    const [nameResult, numResult] = await Promise.all([
      this.git(['diff', '--name-status', '-z', '-M', '--no-ext-diff', '--no-textconv', ...revArgs], {
        cwd: repoRoot,
        allowFailure: true,
      }),
      this.git(['diff', '--numstat', '-z', '-M', '--no-ext-diff', '--no-textconv', ...revArgs], {
        cwd: repoRoot,
        allowFailure: true,
      }),
    ]);
    if (nameResult.code !== 0) throw this.failure(['diff', '--name-status'], nameResult);
    if (numResult.code !== 0) throw this.failure(['diff', '--numstat'], numResult);
    const nameEntries: HcGitNameStatusEntry[] = parseNameStatus(nameResult.stdout);
    const numEntries: HcGitNumstatEntry[] = parseNumstat(numResult.stdout);
    const byPath = new Map<string, HcGitNumstatEntry>();
    const byOldPath = new Map<string, HcGitNumstatEntry>();
    for (const num of numEntries) {
      if (!byPath.has(num.path)) byPath.set(num.path, num);
      if (num.oldPath && !byOldPath.has(num.oldPath)) byOldPath.set(num.oldPath, num);
    }
    const entries: HcGitCompareFile[] = nameEntries.map((entry) => {
      const num = byPath.get(entry.path) ?? (entry.oldPath ? byOldPath.get(entry.oldPath) : undefined);
      return {
        path: entry.path,
        ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
        status: entry.status,
        additions: num?.additions ?? 0,
        deletions: num?.deletions ?? 0,
        binary: Boolean(num?.binary),
      };
    });
    if (spec.head === 'WORKTREE') {
      const untracked = await this.listUntracked(repoRoot);
      if (untracked.length) {
        const known = new Set(entries.map((entry) => entry.path));
        const inBase = spec.base ? await this.listTreePaths(repoRoot, spec.base) : new Set<string>();
        for (const filePath of untracked) {
          if (known.has(filePath) || inBase.has(filePath)) continue;
          const counts = await this.countUntrackedFile(repoRoot, filePath);
          entries.push({ path: filePath, status: 'added', additions: counts.additions, deletions: 0, binary: counts.binary });
        }
      }
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    let additions = 0;
    let deletions = 0;
    for (const entry of entries) {
      additions += entry.additions;
      deletions += entry.deletions;
    }
    return { entries, additions, deletions };
  }

  async compare(input: { commit?: unknown; base?: unknown; head?: unknown } = {}): Promise<HcGitCompareResponse> {
    const { repoRoot } = await this.requireRepo();
    const spec = await this.resolveCompareOrDiffSpec(repoRoot, input, false);
    const listing = await this.buildCompareListing(repoRoot, spec);
    const truncated = listing.entries.length > HC_GIT_LIMITS.compareFiles;
    return {
      ok: true,
      mode: spec.mode,
      base: spec.base,
      head: spec.head,
      files: truncated ? listing.entries.slice(0, HC_GIT_LIMITS.compareFiles) : listing.entries,
      additions: listing.additions,
      deletions: listing.deletions,
      truncated,
    };
  }

  private async catFileBlob(repoRoot: string, rev: string, filePath: string): Promise<Buffer | null> {
    const result = await this.git(['cat-file', 'blob', rev + ':' + filePath], { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) return null;
    return result.stdoutBuffer;
  }

  private async readWorktreeFile(repoRoot: string, filePath: string): Promise<Buffer | null> {
    try {
      return await readFile(path.join(repoRoot, ...filePath.split('/')));
    } catch {
      return null;
    }
  }

  private synthNewFilePatch(filePath: string, buffer: Buffer): string {
    const header = 'diff --git a/' + filePath + ' b/' + filePath + '\nnew file mode 100644\n';
    if (isBinaryBuffer(buffer)) return header + 'Binary files /dev/null and b/' + filePath + ' differ\n';
    const text = buffer.toString('utf8');
    const hasFinalNewline = text.endsWith('\n');
    const lines = text === '' ? [] : (hasFinalNewline ? text.slice(0, -1) : text).split('\n');
    let out = header + '--- /dev/null\n+++ b/' + filePath + '\n';
    if (lines.length === 0) return out;
    out += '@@ -0,0 +1,' + lines.length + ' @@\n';
    for (const line of lines) out += '+' + line + '\n';
    if (!hasFinalNewline) out += '\\ No newline at end of file\n';
    return out;
  }

  private truncatePatch(raw: string, full: boolean): { patch: string; patchTruncated: boolean } {
    if (full) return { patch: raw, patchTruncated: false };
    let patch = raw;
    let truncated = false;
    const lines = patch.split('\n');
    if (lines.length > HC_GIT_LIMITS.patchLines) {
      patch = lines.slice(0, HC_GIT_LIMITS.patchLines).join('\n');
      truncated = true;
    }
    if (Buffer.byteLength(patch, 'utf8') > HC_GIT_LIMITS.patchBytes) {
      patch = Buffer.from(patch, 'utf8').subarray(0, HC_GIT_LIMITS.patchBytes).toString('utf8');
      truncated = true;
    }
    return { patch, patchTruncated: truncated };
  }

  async diff(input: {
    mode?: unknown;
    path?: unknown;
    commit?: unknown;
    base?: unknown;
    head?: unknown;
    full?: unknown;
  } = {}): Promise<HcGitDiffResponse> {
    const { repoRoot } = await this.requireRepo();
    const requestedPath = normalizeFilePath(input.path, 'path');
    const spec = await this.resolveCompareOrDiffSpec(repoRoot, input, false);
    const listing = await this.buildCompareListing(repoRoot, spec);
    const entry = listing.entries.find((item) => item.path === requestedPath)
      ?? listing.entries.find((item) => item.oldPath === requestedPath);
    if (!entry) {
      throw new HcGitError(
        'No diff was found for "' + requestedPath + '" in the requested revision range.',
        400,
        'validation_error',
        'Refresh Git state and try again.',
      );
    }
    const newPath = entry.path;
    const oldPath = entry.oldPath ?? entry.path;
    const full = truthy(input.full);

    const oldBytes = spec.base ? await this.catFileBlob(repoRoot, spec.base, oldPath) : null;
    const newBytes = spec.head === 'WORKTREE'
      ? await this.readWorktreeFile(repoRoot, newPath)
      : await this.catFileBlob(repoRoot, spec.head, newPath);

    const oldExists = oldBytes !== null;
    const newExists = newBytes !== null;
    const binary = entry.binary || (oldBytes ? isBinaryBuffer(oldBytes) : false) || (newBytes ? isBinaryBuffer(newBytes) : false);

    let oldText: string | undefined;
    let newText: string | undefined;
    let oldLines: number | undefined;
    let newLines: number | undefined;
    let contentTruncated = false;
    if (!binary) {
      if (oldBytes !== null) {
        oldText = oldBytes.toString('utf8');
        oldLines = countTextLines(oldText);
        if (!full && oldBytes.length > HC_GIT_LIMITS.contentBytes) {
          oldText = oldText.slice(0, HC_GIT_LIMITS.contentBytes);
          contentTruncated = true;
        }
      }
      if (newBytes !== null) {
        newText = newBytes.toString('utf8');
        newLines = countTextLines(newText);
        if (!full && newBytes.length > HC_GIT_LIMITS.contentBytes) {
          newText = newText.slice(0, HC_GIT_LIMITS.contentBytes);
          contentTruncated = true;
        }
      }
    }

    const oldMime = imageMimeForPath(oldPath);
    const newMime = imageMimeForPath(newPath);
    const oldImage: HcGitDiffImage | undefined = oldBytes && oldMime && oldBytes.length <= HC_GIT_LIMITS.imageBytes
      ? { mime: oldMime, dataUrl: 'data:' + oldMime + ';base64,' + oldBytes.toString('base64') }
      : undefined;
    const newImage: HcGitDiffImage | undefined = newBytes && newMime && newBytes.length <= HC_GIT_LIMITS.imageBytes
      ? { mime: newMime, dataUrl: 'data:' + newMime + ';base64,' + newBytes.toString('base64') }
      : undefined;

    let rawPatch = '';
    let captureTruncated = false;
    if (!(spec.head === 'WORKTREE' && oldBytes === null && newBytes !== null)) {
      const left = spec.base ?? await this.emptyTree(repoRoot);
      const revArgs = spec.head === 'WORKTREE' ? [left] : [left, spec.head];
      const pathspec = oldPath !== newPath ? [oldPath, newPath] : [newPath];
      const patchArgs = [
        'diff',
        '--no-color',
        '--no-ext-diff',
        '--no-textconv',
        '--find-renames',
        '-U3',
        ...revArgs,
        '--',
        ...pathspec,
      ];
      const result = await this.git(patchArgs, { cwd: repoRoot, allowFailure: true });
      if (result.code !== 0) throw this.failure(patchArgs, result);
      rawPatch = result.stdout;
      captureTruncated = result.truncated;
      if (!rawPatch.trim() && newBytes !== null && oldBytes === null) {
        rawPatch = this.synthNewFilePatch(newPath, newBytes);
      }
    } else {
      rawPatch = this.synthNewFilePatch(newPath, newBytes as Buffer);
    }
    const truncatedPatch = this.truncatePatch(rawPatch, full);
    const isHcanvasDocument = isHcanvasDocumentPath(entry.path)
      || (entry.oldPath ? isHcanvasDocumentPath(entry.oldPath) : false);
    const isNotebook = isHcanvasNotebookPath(entry.path)
      || (entry.oldPath ? isHcanvasNotebookPath(entry.oldPath) : false);

    return {
      ok: true,
      path: entry.path,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
      status: entry.status,
      binary,
      oldExists,
      newExists,
      ...(oldText !== undefined ? { oldText } : {}),
      ...(newText !== undefined ? { newText } : {}),
      ...(oldLines !== undefined ? { oldLines } : {}),
      ...(newLines !== undefined ? { newLines } : {}),
      patch: truncatedPatch.patch,
      patchTruncated: truncatedPatch.patchTruncated || captureTruncated,
      contentTruncated,
      additions: entry.additions,
      deletions: entry.deletions,
      isHcanvasDocument,
      isNotebook,
      ...(oldImage ? { oldImage } : {}),
      ...(newImage ? { newImage } : {}),
    };
  }

  // ---------------------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------------------

  async init(): Promise<HcGitActionResponse> {
    const probe = await this.probeGit();
    if (!probe.available) {
      throw new HcGitError(
        'Git is not installed or is not on PATH.',
        400,
        'git_missing',
        'Install Git, make sure the git executable is on PATH, then reload Hcanvas.',
      );
    }
    const projectRoot = await this.projectRoot();
    const existing = await this.detectRepoRoot(projectRoot);
    if (existing) {
      return { ok: true, state: await this.state(), message: 'A Git repository already exists at ' + existing + '.' };
    }
    await mkdir(projectRoot, { recursive: true });
    const configuredResult = await this.git(['config', '--get', 'init.defaultBranch'], {
      cwd: projectRoot,
      allowFailure: true,
    });
    const configured = configuredResult.code === 0 ? configuredResult.stdout.trim() : '';
    let branch = configured || 'main';
    if (branch) {
      const check = await this.git(['check-ref-format', '--branch', branch], { cwd: projectRoot, allowFailure: true });
      if (check.code !== 0) branch = 'main';
    }
    const args = ['init', '-b', branch];
    const result = await this.git(args, { cwd: projectRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Initialized Git repository.' };
  }

  async deleteRepository(input: { repoRoot?: unknown; confirmation?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const expectedRoot = optionalString(input.repoRoot, 'repoRoot');
    if (!expectedRoot || path.resolve(expectedRoot) !== path.resolve(repoRoot)) {
      throw new HcGitError('The repository root confirmation does not match the current repository.', 409, 'validation_error', 'Refresh Git state and confirm the displayed repository path again.');
    }
    const repoName = path.basename(repoRoot.replace(/[\\/]+$/u, '')) || repoRoot;
    if (optionalString(input.confirmation, 'confirmation') !== repoName) {
      throw new HcGitError('Type the repository name "' + repoName + '" to confirm deletion.', 400, 'validation_error');
    }
    if (await this.currentOperation(repoRoot)) {
      throw new HcGitError('Finish or abort the current Git operation before deleting this repository.', 409, 'operation_in_progress');
    }
    const gitDir = await this.gitDir(repoRoot);
    const dotGit = path.join(repoRoot, '.git');
    if (!gitDir || path.resolve(gitDir) !== path.resolve(dotGit)) {
      throw new HcGitError('This repository uses a linked Git metadata layout.', 409, 'unsupported_repo_layout', 'Hcanvas can only delete a standard repository whose metadata is stored in its .git directory. Use the Git CLI for linked worktrees and submodules.');
    }
    let metadata;
    try { metadata = await lstat(dotGit); } catch {
      throw new HcGitError('The repository metadata directory is missing: ' + dotGit, 409, 'not_a_repo');
    }
    if (!metadata.isDirectory() || metadata.isSymbolicLink()) {
      throw new HcGitError('This repository does not have a standard .git directory.', 409, 'unsupported_repo_layout', 'Use the Git CLI to remove this repository safely.');
    }
    try {
      await rm(dotGit, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    } catch (error) {
      throw new HcGitError('Could not delete the Git metadata directory: ' + (error instanceof Error ? error.message : String(error)), 500, 'git_failed', 'Close applications that may lock Git files, then try again. Project files were not changed.');
    }
    this.repoRootCache = null;
    this.gitDirCache.delete(repoRoot);
    this.emptyTreeCache.delete(repoRoot);
    return { ok: true, state: await this.state(), message: 'Deleted the local Git repository. Project files were kept.' };
  }

  async identity(input: { name?: unknown; email?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const name = validateIdentityName(input.name);
    const email = validateIdentityEmail(input.email);
    await this.git(['config', '--local', 'user.name', name], { cwd: repoRoot });
    await this.git(['config', '--local', 'user.email', email], { cwd: repoRoot });
    return { ok: true, state: await this.state(), message: 'Updated Git identity.' };
  }

  async stage(input: { paths?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const list = normalizeRepoPathList(input.paths);
    const targets = list.all ? ['.'] : list.paths;
    const args = ['add', '-A', '--', ...targets];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    const message = list.all ? 'Staged all changes.' : 'Staged ' + list.paths.length + (list.paths.length === 1 ? ' file.' : ' files.');
    return { ok: true, state: await this.state(), message };
  }

  async unstage(input: { paths?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const list = normalizeRepoPathList(input.paths);
    const targets = list.all ? ['.'] : list.paths;
    const head = await this.resolveHeadSha(repoRoot);
    const args = head
      ? ['restore', '--staged', '--', ...targets]
      : ['rm', '--cached', '-r', '--ignore-unmatch', '--', ...targets];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    const message = list.all ? 'Unstaged all files.' : 'Unstaged ' + list.paths.length + (list.paths.length === 1 ? ' file.' : ' files.');
    return { ok: true, state: await this.state(), message };
  }

  async discard(input: { paths?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const list = normalizeRepoPathList(input.paths);
    const targets = list.all ? ['.'] : list.paths;
    const head = await this.resolveHeadSha(repoRoot);
    if (!head) {
      // No commit exists yet: "restore to HEAD" is impossible, so only unstage
      // and leave the files on disk (they become untracked).
      const args = ['rm', '--cached', '-r', '--ignore-unmatch', '--', ...targets];
      const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
      if (result.code !== 0) throw this.failure(args, result);
      return {
        ok: true,
        state: await this.state(),
        message: 'Unstaged files. No commit exists yet, so the files were left on disk.',
      };
    }
    if (!list.all) {
      const parsed = await this.readStatus(repoRoot);
      const untracked = new Set(parsed.files.filter((file) => file.untracked).map((file) => file.path));
      const blocked = list.paths.filter((item) => untracked.has(item));
      if (blocked.length) {
        throw new HcGitError(
          'Untracked files cannot be discarded: ' + blocked.join(', '),
          400,
          'validation_error',
          'Delete untracked files in the file browser, or ignore them with .gitignore.',
        );
      }
    }
    const args = ['restore', '--source=HEAD', '--staged', '--worktree', '--', ...targets];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    const message = list.all ? 'Discarded all tracked changes.' : 'Discarded changes in ' + list.paths.length + (list.paths.length === 1 ? ' file.' : ' files.');
    return { ok: true, state: await this.state(), message };
  }

  async commit(input: { message?: unknown; amend?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const message = validateCommitMessage(input.message);
    const amend = truthy(input.amend);
    const identity = await this.readIdentity(repoRoot);
    if (!identity.complete) {
      throw new HcGitError(
        'Git author identity is not configured.',
        400,
        'identity_missing',
        'Set your Git name and email in Hcanvas, then try again.',
      );
    }
    const status = await this.readStatus(repoRoot);
    const counts = countStatusFiles(status.files);
    const operation = await this.currentOperation(repoRoot);
    if (amend && !status.branch.oid) {
      throw new HcGitError('There is no commit to amend yet.', 400, 'validation_error', 'Create the first commit first.');
    }
    if (!amend && counts.staged === 0 && !operation) {
      throw new HcGitError(
        'There are no staged changes to commit.',
        409,
        'no_staged_changes',
        'Stage at least one file before committing.',
      );
    }
    const headPushedBefore = amend && status.branch.oid ? await this.isHeadPushed(repoRoot, status.branch.oid) : false;
    const args = ['commit', ...(amend ? ['--amend'] : []), '-m', message];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: 60_000 });
    if (result.code !== 0) throw this.failure(args, result);
    const after = await this.state();
    const sha = after.repo?.sha ?? null;
    const subject = message.trim().split(/\r?\n/u)[0]?.trim() ?? message.trim();
    let responseMessage = (amend ? 'Amended commit ' : 'Committed ') + (sha ? sha.slice(0, 10) : '');
    if (amend && headPushedBefore) {
      responseMessage += ' — warning: this commit was already pushed to a remote; amending rewrites history.';
    }
    return {
      ok: true,
      state: after,
      ...(sha ? { commit: { sha, subject: subject.slice(0, 300) } } : {}),
      message: responseMessage,
    };
  }

  async branchCreate(input: { name?: unknown; startPoint?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const name = normalizeBranchName(input.name, 'Branch name');
    await this.validateBranchNameArg(repoRoot, name);
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const branches = await this.readBranchNames(repoRoot);
    if (branches.includes(name)) {
      throw new HcGitError(
        'A branch named "' + name + '" already exists.',
        409,
        'branch_exists',
        'Choose another name or switch to the existing branch.',
      );
    }
    const startRaw = optionalString(input.startPoint, 'startPoint');
    const startSha = startRaw ? await this.resolveCommit(repoRoot, startRaw, 'startPoint') : null;
    const args = startSha ? ['switch', '-c', name, startSha] : ['switch', '-c', name];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Created and switched to branch "' + name + '".' };
  }

  async branchSwitch(input: { name?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const name = normalizeBranchName(input.name, 'Branch name');
    await this.validateBranchNameArg(repoRoot, name);
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const branches = await this.readBranchNames(repoRoot);
    if (!branches.includes(name)) {
      throw new HcGitError(
        'Branch not found: ' + name,
        400,
        'branch_invalid',
        'Pick an existing local branch. To start from a remote branch, create a branch from it.',
      );
    }
    const args = ['switch', name];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Switched to branch "' + name + '".' };
  }

  async branchRename(input: { oldName?: unknown; newName?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const oldName = normalizeBranchName(input.oldName, 'Old branch name');
    const newName = normalizeBranchName(input.newName, 'New branch name');
    await this.validateBranchNameArg(repoRoot, oldName, 'old branch name');
    await this.validateBranchNameArg(repoRoot, newName, 'new branch name');
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const branches = await this.readBranchNames(repoRoot);
    if (!branches.includes(oldName)) {
      throw new HcGitError('Branch not found: ' + oldName, 400, 'branch_invalid', 'Refresh Git state and pick an existing local branch.');
    }
    if (oldName === newName) {
      return { ok: true, state: await this.state(), message: 'Branch name is unchanged.' };
    }
    if (branches.includes(newName)) {
      throw new HcGitError('A branch named "' + newName + '" already exists.', 409, 'branch_exists', 'Choose another name.');
    }
    const args = ['branch', '-m', oldName, newName];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Renamed branch "' + oldName + '" to "' + newName + '".' };
  }

  async branchDelete(input: { name?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const name = normalizeBranchName(input.name, 'Branch name');
    await this.validateBranchNameArg(repoRoot, name);
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const branches = await this.readBranchNames(repoRoot);
    if (!branches.includes(name)) {
      throw new HcGitError('Branch not found: ' + name, 400, 'branch_invalid', 'Refresh Git state and pick an existing local branch.');
    }
    const status = await this.readStatus(repoRoot);
    const currentBranch = status.branch.oid && !status.branch.detached ? status.branch.head : null;
    if (currentBranch === name) {
      throw new HcGitError(
        'Cannot delete the branch that is currently checked out: ' + name,
        400,
        'branch_invalid',
        'Switch to another branch first.',
      );
    }
    const args = ['branch', '-d', name];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Deleted branch "' + name + '".' };
  }

  private operationInProgressError(operation: HcGitOperation): HcGitError {
    return new HcGitError(
      'A Git ' + operation.kind + ' is already in progress' + (operation.summary ? ': ' + operation.summary + '.' : '.'),
      409,
      'operation_in_progress',
      'Resolve any conflicts and continue, or abort the operation first.',
    );
  }

  async merge(input: { source?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const source = normalizeRefInput(input.source, 'source');
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    await this.resolveCommit(repoRoot, source, 'merge source'); // validate that the source resolves to a commit
    // Pass the validated source so git writes a friendly
    // MERGE_MSG such as "Merge branch 'side'" for conflicts and merge commits.
    const args = ['merge', '--no-edit', source];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: 60_000 });
    if (result.code === 0) {
      return { ok: true, state: await this.state(), message: 'Merged ' + source + '.' };
    }
    const after = await this.state();
    if (after.operation?.kind === 'merge' || after.counts.conflicted > 0) {
      return {
        ok: true,
        conflict: true,
        state: after,
        message: 'Merge stopped with conflicts. Resolve the conflicted files, stage them, then continue.',
      };
    }
    throw this.failure(args, result);
  }

  async revert(input: { commit?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const ref = normalizeRefInput(input.commit, 'commit');
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const sha = await this.resolveCommit(repoRoot, ref, 'commit');
    const args = ['revert', '--no-edit', sha];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: 60_000 });
    if (result.code === 0) {
      return { ok: true, state: await this.state(), message: 'Reverted ' + sha.slice(0, 10) + '.' };
    }
    const after = await this.state();
    if (after.operation?.kind === 'revert' || after.counts.conflicted > 0) {
      return {
        ok: true,
        conflict: true,
        state: after,
        message: 'Revert stopped with conflicts. Resolve the conflicted files, stage them, then continue.',
      };
    }
    throw this.failure(args, result);
  }

  async continueOperation(): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const before = await this.state();
    const operation = before.operation;
    if (!operation) {
      throw new HcGitError(
        'There is no Git operation in progress to continue.',
        409,
        'no_operation',
        'A merge or revert conflict must be in progress before continuing.',
      );
    }
    if (before.counts.conflicted > 0) {
      return {
        ok: true,
        conflict: true,
        state: before,
        message: 'Resolve all conflicted files and stage them before continuing.',
      };
    }
    const args = operation.kind === 'merge'
      ? ['merge', '--continue']
      : operation.kind === 'revert'
        ? ['revert', '--continue']
        : operation.kind === 'cherry-pick'
          ? ['cherry-pick', '--continue']
          : ['rebase', '--continue'];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: 60_000 });
    const after = await this.state();
    if (result.code === 0) {
      return { ok: true, state: after, message: this.operationVerb(operation.kind) + ' completed.' };
    }
    if (after.operation || after.counts.conflicted > 0) {
      return {
        ok: true,
        conflict: true,
        state: after,
        message: 'The ' + operation.kind + ' is still in progress. Resolve and stage the remaining conflicts, then continue again.',
      };
    }
    throw this.failure(args, result);
  }

  async abortOperation(): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const before = await this.state();
    const operation = before.operation;
    if (!operation) {
      throw new HcGitError(
        'There is no Git operation in progress to abort.',
        409,
        'no_operation',
        'A merge or revert conflict must be in progress before aborting.',
      );
    }
    const args = operation.kind === 'merge'
      ? ['merge', '--abort']
      : operation.kind === 'revert'
        ? ['revert', '--abort']
        : operation.kind === 'cherry-pick'
          ? ['cherry-pick', '--abort']
          : ['rebase', '--abort'];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: 60_000 });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: this.operationVerb(operation.kind) + ' aborted.' };
  }

  private operationVerb(kind: HcGitOperation['kind']): string {
    return kind === 'merge' ? 'Merge' : kind === 'revert' ? 'Revert' : kind === 'cherry-pick' ? 'Cherry-pick' : 'Rebase';
  }

  async fetch(input: { remote?: unknown } = {}): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const remotes = await this.readRemotes(repoRoot);
    if (remotes.length === 0) {
      throw new HcGitError(
        'No Git remotes are configured.',
        400,
        'no_remote',
        'Add a remote in a terminal, for example: git remote add origin <url>.',
      );
    }
    const remoteRaw = optionalString(input.remote, 'remote');
    let args: string[];
    let label: string;
    if (remoteRaw) {
      const remote = normalizeRemoteName(remoteRaw);
      if (!remotes.some((item) => item.name === remote)) {
        throw new HcGitError('Remote not found: ' + remote, 400, 'no_remote', 'Pick one of the configured remotes.');
      }
      args = ['fetch', '--prune', remote];
      label = remote;
    } else {
      args = ['fetch', '--all', '--prune'];
      label = 'all remotes';
    }
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: NETWORK_TIMEOUT_MS });
    if (result.code !== 0) throw this.failure(args, result);
    return { ok: true, state: await this.state(), message: 'Fetched ' + label + '.' };
  }

  async pull(input: { remote?: unknown } = {}): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const [remotes, status] = await Promise.all([this.readRemotes(repoRoot), this.readStatus(repoRoot)]);
    if (remotes.length === 0) {
      throw new HcGitError(
        'No Git remotes are configured.',
        400,
        'no_remote',
        'Add a remote in a terminal, for example: git remote add origin <url>.',
      );
    }
    const remoteRaw = optionalString(input.remote, 'remote');
    const args = ['pull', '--no-rebase', '--no-edit'];
    let label: string;
    if (remoteRaw) {
      const remote = normalizeRemoteName(remoteRaw);
      if (!remotes.some((item) => item.name === remote)) {
        throw new HcGitError('Remote not found: ' + remote, 400, 'no_remote', 'Pick one of the configured remotes.');
      }
      args.push(remote);
      label = remote;
    } else {
      if (!status.branch.upstream) {
        throw new HcGitError(
          'The current branch has no upstream branch to pull from.',
          409,
          'no_upstream',
          'Push with an upstream first, or pull from a chosen remote.',
        );
      }
      label = status.branch.upstream;
    }
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: NETWORK_TIMEOUT_MS });
    if (result.code === 0) {
      return { ok: true, state: await this.state(), message: 'Pulled ' + label + '.' };
    }
    const after = await this.state();
    if (after.operation?.kind === 'merge' || after.counts.conflicted > 0) {
      return {
        ok: true,
        conflict: true,
        state: after,
        message: 'Pull stopped with merge conflicts. Resolve the conflicted files, stage them, then continue.',
      };
    }
    throw this.failure(args, result);
  }

  async push(input: { remote?: unknown; setUpstream?: unknown } = {}): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const [remotes, status] = await Promise.all([this.readRemotes(repoRoot), this.readStatus(repoRoot)]);
    const branch = status.branch.oid && !status.branch.detached ? status.branch.head : null;
    if (!branch || !status.branch.oid) {
      throw new HcGitError(
        'There is nothing to push yet.',
        400,
        'validation_error',
        'Create a commit on a branch before pushing.',
      );
    }
    if (remotes.length === 0) {
      throw new HcGitError(
        'No Git remotes are configured.',
        400,
        'no_remote',
        'Add a remote in a terminal, for example: git remote add origin <url>.',
      );
    }
    const remoteRaw = optionalString(input.remote, 'remote');
    const setUpstream = truthy(input.setUpstream);
    let remote: string | null = remoteRaw ? normalizeRemoteName(remoteRaw) : null;
    if (remote && !remotes.some((item) => item.name === remote)) {
      throw new HcGitError('Remote not found: ' + remote, 400, 'no_remote', 'Pick one of the configured remotes.');
    }
    let args: string[] = ['push'];
    let targetLabel = remote ?? '';
    if (remote) {
      if (setUpstream) args.push('--set-upstream');
      args.push(remote, 'refs/heads/' + branch + ':refs/heads/' + branch);
      targetLabel = remote + '/' + branch;
    } else if (setUpstream) {
      const pick = remotes.find((item) => item.name === 'origin') ?? (remotes.length === 1 ? remotes[0] : undefined);
      if (!pick) {
        throw new HcGitError(
          'Choose a remote for the upstream branch.',
          400,
          'no_remote',
          'Pass a remote name together with setUpstream.',
        );
      }
      remote = pick.name;
      args = ['push', '--set-upstream', pick.name, 'refs/heads/' + branch + ':refs/heads/' + branch];
      targetLabel = pick.name + '/' + branch;
    } else if (status.branch.upstream) {
      const info = await this.upstreamInfo(repoRoot, branch);
      if (info) {
        args.push(info.remote, 'refs/heads/' + branch + ':' + info.remoteRef);
        targetLabel = info.remote + ' ' + info.remoteRef.replace(/^refs\/heads\//u, '');
        remote = info.remote;
      } else {
        args.push();
        targetLabel = status.branch.upstream ?? '';
      }
    } else {
      throw new HcGitError(
        'The current branch has no upstream branch.',
        409,
        'no_upstream',
        'Choose a remote and push with "set upstream" to configure the upstream branch.',
      );
    }
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true, timeoutMs: NETWORK_TIMEOUT_MS });
    if (result.code !== 0) throw this.failure(args, result);
    const upstreamNote = setUpstream ? ' Upstream set to ' + targetLabel + '.' : '';
    return { ok: true, state: await this.state(), message: 'Pushed ' + branch + ' to ' + targetLabel + '.' + upstreamNote };
  }

  async ignore(input: { path?: unknown; scope?: unknown; dryRun?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const filePath = normalizeFilePath(input.path, 'path');
    if (filePath === '.gitignore') {
      throw new HcGitError('The root .gitignore cannot be ignored.', 400, 'validation_error');
    }
    const scope = input.scope;
    if (scope !== 'file' && scope !== 'directory' && scope !== 'extension') {
      throw new HcGitError('scope must be "file", "directory" or "extension"', 400, 'validation_error');
    }
    let pattern: string;
    if (scope === 'file') {
      pattern = '/' + escapeGitignorePath(filePath);
    } else if (scope === 'directory') {
      pattern = '/' + escapeGitignorePath(filePath) + '/';
    } else {
      const base = filePath.slice(filePath.lastIndexOf('/') + 1);
      const dot = base.lastIndexOf('.');
      if (dot <= 0 || dot === base.length - 1) {
        throw new HcGitError(
          'This file has no extension to ignore: ' + filePath,
          400,
          'validation_error',
          'Use the file or directory scope instead of extension.',
        );
      }
      const extension = base.slice(dot + 1);
      if (!/^[A-Za-z0-9._-]+$/u.test(extension)) {
        throw new HcGitError('Unsupported file extension: ' + extension, 400, 'validation_error');
      }
      pattern = '*.' + extension;
    }
    const dryRun = truthy(input.dryRun);
    const ignorePath = path.join(repoRoot, '.gitignore');
    let existing = '';
    try { existing = await readFile(ignorePath, 'utf8'); } catch { /* missing is normal */ }
    const hasPattern = existing.split(/\r?\n/u).map((line) => line.trim()).includes(pattern);
    let added = false;
    if (!hasPattern) {
      if (dryRun) {
        added = true;
      } else {
        const separator = existing.length > 0 && !existing.endsWith('\n') ? '\n' : '';
        await writeFile(ignorePath, existing + separator + pattern + '\n', 'utf8');
        added = true;
      }
    }
    const message = dryRun
      ? (added ? 'Would add ' + pattern + ' to .gitignore.' : pattern + ' is already in .gitignore.')
      : (added ? 'Added ' + pattern + ' to .gitignore.' : pattern + ' is already in .gitignore.');
    return {
      ok: true,
      state: await this.state(),
      ignored: { pattern, added, file: '.gitignore' },
      message,
    };
  }

  async restore(input: { path?: unknown; ref?: unknown }): Promise<HcGitActionResponse> {
    const { repoRoot } = await this.requireRepo();
    const filePath = normalizeFilePath(input.path, 'path');
    const ref = normalizeRefInput(input.ref, 'ref');
    const operation = await this.currentOperation(repoRoot);
    if (operation) throw this.operationInProgressError(operation);
    const sha = await this.resolveCommit(repoRoot, ref, 'ref');
    const typeResult = await this.git(['cat-file', '-t', sha + ':' + filePath], { cwd: repoRoot, allowFailure: true });
    if (typeResult.code !== 0) {
      throw new HcGitError(
        'File not found at ' + ref + ': ' + filePath,
        400,
        'validation_error',
        'Check the file path at that revision and try again.',
      );
    }
    if (typeResult.stdout.trim() !== 'blob') {
      throw new HcGitError(
        'Restore only supports a single file: ' + filePath,
        400,
        'validation_error',
        'Choose a file from the commit diff instead of a directory or submodule.',
      );
    }
    const args = ['restore', '--source=' + sha, '--worktree', '--', filePath];
    const result = await this.git(args, { cwd: repoRoot, allowFailure: true });
    if (result.code !== 0) throw this.failure(args, result);
    return {
      ok: true,
      state: await this.state(),
      message: 'Restored ' + filePath + ' from ' + sha.slice(0, 10) + ' into the working tree.',
    };
  }
}

export function createHcGitService(options: HcGitServiceOptions): HcGitService {
  return new HcGitService(options);
}
