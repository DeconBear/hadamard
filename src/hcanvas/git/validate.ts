// Input validation helpers for the Hcanvas Git backend. Every path and ref that
// reaches a git argv is validated here first (and git is always spawned without
// a shell), so user input can never become an option or escape the repo.
import { HcGitError } from './errors.js';

function validationError(message: string, hint?: string): HcGitError {
  return new HcGitError(message, 400, 'validation_error', hint);
}

/**
 * Normalize a repo-root-relative POSIX path.
 * Accepts backslashes and leading `./` from Windows clients, collapses
 * duplicate slashes and trailing slashes. Rejects absolute paths, drive
 * letters, `..` segments, NULs and anything inside `.git`.
 * The repo root itself normalizes to `.`.
 */
export function normalizeRepoPath(value: unknown, label = 'path'): string {
  if (typeof value !== 'string') throw validationError(label + ' must be a string');
  if (value.length === 0) throw validationError(label + ' must not be empty');
  if (value.includes('\0')) throw validationError(label + ' must not contain NUL bytes');
  if (value.length > 4096) throw validationError(label + ' is too long');
  let normalized = value.replace(/\\/gu, '/');
  if (normalized.startsWith('/') || /^[A-Za-z]:/u.test(normalized)) {
    throw validationError(label + ' must be relative to the repository root', 'Use a path such as src/app.ts instead of an absolute path.');
  }
  normalized = normalized.replace(/\/+/gu, '/');
  while (normalized.startsWith('./')) normalized = normalized.slice(2);
  normalized = normalized.replace(/\/+$/u, '');
  const segments: string[] = [];
  for (const segment of normalized.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      throw validationError(label + ' must not contain ".." segments', 'Use a path relative to the repository root.');
    }
    if (segment.toLowerCase() === '.git') {
      throw validationError(label + ' must not point inside .git');
    }
    segments.push(segment);
  }
  if (segments.length === 0) return '.';
  return segments.join('/');
}

/** Normalize a single non-root file path (rejects the `.` root sentinel). */
export function normalizeFilePath(value: unknown, label = 'path'): string {
  const normalized = normalizeRepoPath(value, label);
  if (normalized === '.') throw validationError(label + ' must name a file inside the repository');
  return normalized;
}

export interface HcGitPathList {
  /** True when the list contains the `.` sentinel meaning "all". */
  all: boolean;
  paths: string[];
}

/**
 * Normalize a `{paths: string[]}` mutation argument. `paths: ['.']` is the
 * explicit "all files" sentinel. Empty lists and non-string members are
 * rejected; duplicates are removed.
 */
export function normalizeRepoPathList(value: unknown, label = 'paths'): HcGitPathList {
  if (!Array.isArray(value)) throw validationError(label + ' must be an array of repo-relative paths');
  if (value.length === 0) throw validationError(label + ' must contain at least one path');
  if (value.length > 5000) throw validationError(label + ' contains too many entries');
  const seen = new Set<string>();
  const paths: string[] = [];
  let all = false;
  for (const item of value) {
    const normalized = normalizeRepoPath(item, label + '[]');
    if (normalized === '.') {
      all = true;
      continue;
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      paths.push(normalized);
    }
  }
  return { all, paths };
}

/**
 * Validate a ref/commit-ish expression (branch, tag, sha, HEAD~1, ...).
 * Returns the trimmed expression. Leading dashes and whitespace/control
 * characters are rejected so the value can be passed as a positional argv
 * item, and the service always resolves it through git rev-parse.
 */
export function normalizeRefInput(value: unknown, label = 'ref'): string {
  if (typeof value !== 'string') throw validationError(label + ' must be a string');
  const trimmed = value.trim();
  if (!trimmed) throw validationError(label + ' must not be empty');
  if (trimmed.length > 512) throw validationError(label + ' is too long');
  if (trimmed.startsWith('-')) throw validationError(label + ' must not start with "-"');
  if (/[\s\u0000-\u001f\u007f]/u.test(trimmed)) throw validationError(label + ' must not contain whitespace or control characters');
  if (trimmed.includes('..') || trimmed.includes('@{') || trimmed.includes('\\')) {
    throw validationError(label + ' is not a valid Git ref: ' + trimmed);
  }
  return trimmed;
}

/**
 * Validate the shape of a branch name before it is checked with
 * `git check-ref-format --branch` (which is the final authority).
 */
export function normalizeBranchName(value: unknown, label = 'branch name'): string {
  const invalid = (message: string, hint?: string): HcGitError => new HcGitError(message, 400, 'branch_invalid', hint);
  if (typeof value !== 'string') throw invalid(label + ' must be a string');
  const trimmed = value.trim();
  if (!trimmed) throw invalid(label + ' must not be empty');
  if (trimmed.length > 255) throw invalid(label + ' is too long');
  if (trimmed.startsWith('-')) throw invalid(label + ' must not start with "-"', 'Choose a branch name without a leading dash.');
  if (/[\s\u0000-\u001f\u007f]/u.test(trimmed)) throw invalid(label + ' must not contain whitespace or control characters');
  if (trimmed.includes('..') || trimmed.includes('@{') || trimmed.includes('\\')) {
    throw invalid(label + ' is not a valid Git branch name: ' + trimmed);
  }
  if (trimmed === 'HEAD' || trimmed === '@') throw invalid(label + ' must not be HEAD');
  return trimmed;
}

/** Validate a remote name from `git remote`; options-like names are rejected. */
export function normalizeRemoteName(value: unknown): string {
  if (typeof value !== 'string') throw validationError('remote must be a string');
  const trimmed = value.trim();
  if (!trimmed) throw validationError('remote must not be empty');
  if (trimmed.startsWith('-') || /[\s\u0000-\u001f\u007f]/u.test(trimmed)) throw validationError('Invalid remote name: ' + value);
  return trimmed;
}

/** Commit message rules shared by commit and amend: non-empty, bounded, NUL-free. */
export function validateCommitMessage(value: unknown): string {
  if (typeof value !== 'string') throw validationError('Commit message must be a string');
  if (value.includes('\0')) throw validationError('Commit message must not contain NUL bytes');
  if (!value.trim()) throw validationError('Commit message must not be empty', 'Describe what changed and why before committing.');
  if (value.length > 100_000) throw validationError('Commit message is too long');
  return value;
}
