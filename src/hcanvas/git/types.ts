// Shared Hcanvas Git v1 wire types (server, CLI and browser UI).
// All paths are repo-root-relative POSIX paths.
import type { HcGitErrorCode } from './errors.js';

export type HcGitFileKind = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'typechange' | 'untracked' | 'conflicted' | 'unknown';

export interface HcGitFileStatus {
  path: string;
  oldPath?: string;
  /** Porcelain v2 index status char ('.' when unchanged). */
  x: string;
  /** Porcelain v2 work-tree status char ('.' when unchanged). */
  y: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
  kind: HcGitFileKind;
}

export interface HcGitIdentity {
  name: string;
  email: string;
  complete: boolean;
}

export interface HcGitRemote {
  name: string;
  fetchUrl: string;
  pushUrl: string;
}

export interface HcGitRepoSummary {
  root: string;
  name: string;
  /** Current branch; null when detached or before the first commit. */
  branch: string | null;
  detached: boolean;
  sha: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  /** True when HEAD is contained in at least one remote-tracking branch (amend warning). */
  headPushed: boolean;
}

export interface HcGitOperation {
  kind: 'merge' | 'revert' | 'cherry-pick' | 'rebase';
  inProgress: true;
  summary?: string;
}

export interface HcGitCounts {
  staged: number;
  unstaged: number;
  untracked: number;
  conflicted: number;
}

export interface HcGitState {
  ok: true;
  available: boolean;
  gitVersion?: string;
  error?: string;
  projectRoot: string;
  workspace: string;
  repo: HcGitRepoSummary | null;
  operation: HcGitOperation | null;
  identity: HcGitIdentity;
  remotes: HcGitRemote[];
  branches: string[];
  remoteBranches: string[];
  tags: string[];
  files: HcGitFileStatus[];
  counts: HcGitCounts;
  /** Existing repo convention files users can open for commit guidance (repo-relative). */
  guides: string[];
}

export interface HcGitCommitRefs {
  head: boolean;
  branches: string[];
  remoteBranches: string[];
  tags: string[];
}

export interface HcGitLogCommit {
  sha: string;
  shortSha: string;
  parents: string[];
  author: string;
  email: string;
  date: string;
  subject: string;
  message: string;
  refs: HcGitCommitRefs;
}

export interface HcGitLogResponse {
  ok: true;
  commits: HcGitLogCommit[];
  hasMore: boolean;
  scope: 'all' | 'current';
  limit: number;
  skip: number;
}

export type HcGitCompareMode = 'range' | 'commit' | 'worktree';

export interface HcGitCompareFile {
  path: string;
  oldPath?: string;
  status: 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'typechange' | 'unknown';
  additions: number;
  deletions: number;
  binary: boolean;
}

export interface HcGitCompareResponse {
  ok: true;
  mode: HcGitCompareMode;
  /** Commit-ish of the left side; null for a root commit (empty tree). */
  base: string | null;
  /** Commit-ish of the right side; 'WORKTREE' for working-tree compare. */
  head: string;
  files: HcGitCompareFile[];
  additions: number;
  deletions: number;
  /** True when the list was capped. */
  truncated: boolean;
}

export interface HcGitDiffImage {
  mime: string;
  dataUrl: string;
}

export interface HcGitDiffResponse {
  ok: true;
  path: string;
  oldPath?: string;
  status: HcGitCompareFile['status'];
  binary: boolean;
  oldExists: boolean;
  newExists: boolean;
  oldText?: string;
  newText?: string;
  oldLines?: number;
  newLines?: number;
  /** Unified, zero-context-free standard diff text (with @@ headers and 3 context lines). */
  patch: string;
  patchTruncated: boolean;
  contentTruncated: boolean;
  additions: number;
  deletions: number;
  isHcanvasDocument: boolean;
  isNotebook: boolean;
  oldImage?: HcGitDiffImage;
  newImage?: HcGitDiffImage;
}

/** Every mutating /api/git endpoint returns the fresh state. */
export interface HcGitActionResponse {
  ok: true;
  state: HcGitState;
  message?: string;
  commit?: { sha: string; subject: string };
  conflict?: boolean;
  ignored?: { pattern: string; added: boolean; file: string };
}

export interface HcGitErrorBody {
  ok: false;
  error: string;
  code: HcGitErrorCode;
  hint?: string;
  state?: HcGitState;
}

export type HcGitDiffMode = 'commit' | 'range' | 'worktree';
