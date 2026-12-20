// `hcanvas git ...` CLI surface for the Hcanvas Git v1 service routes.
//
// This module is a thin client over /api/git: it maps argv to the documented
// request shapes and prints JSON by default (--pretty indents it). Mutations
// are always explicit: there is no auto-commit, force-push or reset --hard.
import type { HcGitDiffMode, HcGitState } from './types.js';

export interface HcGitCliArgs {
  positionals: string[];
  flags: Record<string, string | true>;
}
export interface HcGitCliConnection {
  url: string;
  token: string;
}
export type HcGitCliRequest = <T>(conn: HcGitCliConnection, pathname: string, init?: RequestInit) => Promise<T>;
export type HcGitCliPrint = (value: unknown, pretty?: boolean) => void;

export interface GitCliCall {
  method: 'GET' | 'POST';
  path: string;
  body?: Record<string, unknown>;
}

export type GitCliView = 'branch-list' | 'identity' | 'remote-list';

export interface GitCliPlan {
  call: GitCliCall;
  /** When set, GET /api/git/state is projected to the subcommand's concise shape. */
  view?: GitCliView;
}

export interface HcGitCliOutcome {
  /** True when the service reported unresolved merge/revert conflicts. */
  conflict: boolean;
}

/**
 * Flags that never take a value. The generic argv parser otherwise consumes a
 * following positional as the flag value, which would break forms such as
 * `hcanvas git add --all src/a.ts` or `hcanvas git branch --delete feature`.
 * Only applied to the git command so other CLI flags keep their old parsing.
 */
export const GIT_CLI_BOOLEAN_FLAGS: ReadonlySet<string> = new Set([
  'help', 'h', 'pretty', 'json',
  'all', 'A', 'a', 'amend', 'continue', 'abort',
  'dry-run', 'dryRun', 'full', 'yes', 'list', 'delete', 'd',
  'set-upstream', 'setUpstream', 'u', 'worktree',
]);

/** Short flags that take a value for git commands (currently only `-m <message>`). */
export const GIT_CLI_SHORT_VALUE_FLAGS: ReadonlySet<string> = new Set(['m']);

export const GIT_CLI_USAGE_LINES: string[] = [
  '  hcanvas git status [--pretty]',
  '  hcanvas git log [--scope all|current] [--limit <n>] [--skip <n>]',
  '  hcanvas git compare [<commit>] [--base <ref> --head <ref|WORKTREE>]',
  '  hcanvas git diff <path> [--commit <sha> | --base <ref> --head <ref|WORKTREE>] [--full]',
  '  hcanvas git add <path...> | --all   # alias: hcanvas git stage',
  '  hcanvas git unstage <path...> | --all',
  '  hcanvas git discard <path...> | --all   # destructive: tracked files reset to HEAD',
  '  hcanvas git commit -m <message> [--amend]',
  '  hcanvas git branch [list]   # shortcut: hcanvas git branch <name> [<startPoint>]',
  '  hcanvas git branch create <name> [--from <ref>]',
  '  hcanvas git branch switch <name>   # alias: hcanvas git switch <name>',
  '  hcanvas git branch rename <oldName> <newName>',
  '  hcanvas git branch delete <name>   # -d / --delete <name>',
  '  hcanvas git merge <branch> | --continue | --abort',
  '  hcanvas git revert <commit> | --continue | --abort',
  '  hcanvas git continue',
  '  hcanvas git abort',
  '  hcanvas git fetch [--remote <name>]',
  '  hcanvas git pull [--remote <name>]',
  '  hcanvas git push [--remote <name>] [--set-upstream]',
  '  hcanvas git init',
  '  hcanvas git identity [--name <name> --email <email>]',
  '  hcanvas git ignore <path> --scope file|directory|extension [--dry-run]',
  '  hcanvas git restore <path> --from <ref>',
  '  hcanvas git remotes',
];

export function gitCliUsage(): string {
  return [
    'hcanvas git - Hcanvas Git v1 commands (JSON by default; --pretty for indented JSON)',
    '',
    'Usage:',
    ...GIT_CLI_USAGE_LINES,
    '',
    'Paths are repo-root-relative (forward slashes; backslashes and leading ./ are normalized; --all sends paths ["."]).',
    'Global flags: --project <dir> | --workspace <dir> | --url <url> --token <token> | --actor <name> | --pretty | --json',
    'Exit codes: 0 success; exit code 2 on merge/revert conflict (JSON conflict:true on stdout) or HTTP 409; exit code 1 on other errors.',
    'After a conflict: resolve files, stage them with hcanvas git add <paths>, then run hcanvas git continue',
    '(or merge/revert --continue); to cancel run hcanvas git abort (or merge/revert --abort).',
    'Remote management is read-only: use git remote add <name> <url> outside Hcanvas to add a remote.',
  ].join('\n');
}

type Flags = Record<string, string | true>;

const DIFF_MODES: readonly HcGitDiffMode[] = ['commit', 'range', 'worktree'];
const CONFLICT_FLOW_PATHS: ReadonlySet<string> = new Set([
  '/api/git/merge',
  '/api/git/revert',
  '/api/git/continue',
  '/api/git/abort',
  '/api/git/pull',
]);

function hasFlag(flags: Flags, ...names: string[]): boolean {
  for (const name of names) {
    const value = flags[name];
    if (value === true || value === 'true' || value === '1') return true;
  }
  return false;
}

function stringFlag(flags: Flags, ...names: string[]): string | undefined {
  for (const name of names) {
    if (!Object.prototype.hasOwnProperty.call(flags, name)) continue;
    const value = flags[name];
    if (typeof value === 'string') return value;
    throw new Error('--' + name + ' requires a value');
  }
  return undefined;
}

function integerFlag(flags: Flags, name: string, minimum: number): number | undefined {
  const raw = stringFlag(flags, name);
  if (raw === undefined) return undefined;
  if (!/^[0-9]+$/.test(raw)) throw new Error('--' + name + ' must be a non-negative integer');
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error('--' + name + ' must be an integer >= ' + minimum);
  return value;
}

function queryPath(pathname: string, entries: Array<[string, string | number | undefined]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value === undefined) continue;
    params.set(key, String(value));
  }
  const query = params.toString();
  return query ? pathname + '?' + query : pathname;
}

/** Normalize a user-supplied repo path to the service's repo-root-relative POSIX form. */
export function normalizeGitCliPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/^(\.\/)+/, '');
}

function pathArgs(values: string[]): string[] {
  const paths: string[] = [];
  for (const value of values) {
    const normalized = normalizeGitCliPath(value);
    if (normalized === '') throw new Error('Empty path argument (paths are repo-root-relative)');
    paths.push(normalized);
  }
  return paths;
}

function logPlan(rest: string[], flags: Flags): GitCliPlan {
  if (rest.length > 0) throw new Error('git log takes no positional arguments (use --scope, --limit, --skip)');
  const scope = stringFlag(flags, 'scope');
  if (scope !== undefined && scope !== 'all' && scope !== 'current') {
    throw new Error('git log --scope must be "all" or "current"');
  }
  const limit = integerFlag(flags, 'limit', 1);
  const skip = integerFlag(flags, 'skip', 0);
  return {
    call: {
      method: 'GET',
      path: queryPath('/api/git/log', [['scope', scope], ['limit', limit], ['skip', skip]]),
    },
  };
}

function comparePlan(rest: string[], flags: Flags): GitCliPlan {
  const commitFlag = stringFlag(flags, 'commit');
  const baseFlag = stringFlag(flags, 'base');
  const headFlag = stringFlag(flags, 'head');
  if (commitFlag !== undefined) {
    if (rest.length > 0 || baseFlag !== undefined || headFlag !== undefined) {
      throw new Error('git compare accepts either <commit> / --commit OR --base/--head, not both');
    }
    return { call: { method: 'GET', path: queryPath('/api/git/compare', [['commit', commitFlag]]) } };
  }
  if (rest.length > 2) throw new Error('git compare accepts [<commit>] or [<base> <head>]');
  if (rest.length === 1) {
    if (baseFlag !== undefined || headFlag !== undefined) {
      throw new Error('git compare accepts either <commit> / --commit OR --base/--head, not both');
    }
    return { call: { method: 'GET', path: queryPath('/api/git/compare', [['commit', rest[0]!]]) } };
  }
  if (rest.length === 2) {
    if (baseFlag !== undefined || headFlag !== undefined) throw new Error('git compare received both positional refs and --base/--head');
    return { call: { method: 'GET', path: queryPath('/api/git/compare', [['base', rest[0]!], ['head', rest[1]!]]) } };
  }
  // No args: let the service default to the working-tree compare (unborn-repo safe).
  if (baseFlag === undefined && headFlag === undefined) {
    return { call: { method: 'GET', path: '/api/git/compare' } };
  }
  if (baseFlag !== undefined && headFlag === undefined) {
    return { call: { method: 'GET', path: queryPath('/api/git/compare', [['base', baseFlag], ['head', 'WORKTREE']]) } };
  }
  if (baseFlag === undefined && headFlag !== undefined) {
    if (headFlag === 'WORKTREE') {
      return { call: { method: 'GET', path: queryPath('/api/git/compare', [['head', 'WORKTREE']]) } };
    }
    return { call: { method: 'GET', path: queryPath('/api/git/compare', [['base', 'HEAD'], ['head', headFlag]]) } };
  }
  return { call: { method: 'GET', path: queryPath('/api/git/compare', [['base', baseFlag!], ['head', headFlag!]]) } };
}

function diffPlan(rest: string[], flags: Flags): GitCliPlan {
  const pathFlag = stringFlag(flags, 'path');
  if (pathFlag !== undefined && rest.length > 0) throw new Error('git diff accepts a single path (positional or --path)');
  if (rest.length > 1) throw new Error('git diff accepts a single path; use hcanvas git compare for a repo-wide file list');
  const rawPath = pathFlag ?? rest[0];
  if (rawPath === undefined) throw new Error('git diff requires a file path (positional or --path)');
  const filePath = normalizeGitCliPath(rawPath);
  if (filePath === '') throw new Error('git diff requires a non-empty file path');

  const commit = stringFlag(flags, 'commit');
  const base = stringFlag(flags, 'base');
  const head = stringFlag(flags, 'head');
  const modeValue = stringFlag(flags, 'mode');
  if (modeValue !== undefined && !DIFF_MODES.includes(modeValue as HcGitDiffMode)) {
    throw new Error('git diff --mode must be commit, range or worktree');
  }
  let mode = modeValue as HcGitDiffMode | undefined;
  if (mode === undefined) {
    if (commit !== undefined) mode = 'commit';
    else if (base !== undefined || head !== undefined) mode = 'range';
    else mode = 'worktree';
  }

  let qCommit: string | undefined;
  let qBase: string | undefined;
  let qHead: string | undefined;
  if (mode === 'commit') {
    if (commit === undefined) throw new Error('git diff --mode commit requires --commit <sha>');
    if (base !== undefined || head !== undefined) throw new Error('git diff accepts either --commit or --base/--head, not both');
    qCommit = commit;
  } else if (mode === 'range') {
    if (commit !== undefined) throw new Error('git diff accepts either --commit or --base/--head, not both');
    qBase = base ?? 'HEAD';
    qHead = head ?? 'WORKTREE';
  } else if (commit !== undefined || base !== undefined || head !== undefined) {
    throw new Error('git diff --mode worktree does not accept --commit, --base or --head');
  }

  return {
    call: {
      method: 'GET',
      path: queryPath('/api/git/diff', [
        ['mode', mode],
        ['path', filePath],
        ['commit', qCommit],
        ['base', qBase],
        ['head', qHead],
        ['full', hasFlag(flags, 'full') ? '1' : undefined],
      ]),
    },
  };
}

function stagePlan(rest: string[], flags: Flags): GitCliPlan {
  const all = hasFlag(flags, 'all', 'A', 'a');
  const paths = pathArgs(rest);
  if (all && paths.length > 0) throw new Error('git add --all cannot be combined with explicit paths');
  if (!all && paths.length === 0) throw new Error('git add requires at least one path (or --all)');
  return {
    call: { method: 'POST', path: '/api/git/stage', body: { paths: all ? ['.'] : paths } },
  };
}

function unstagePlan(rest: string[], flags: Flags): GitCliPlan {
  const all = hasFlag(flags, 'all', 'A', 'a');
  const paths = pathArgs(rest);
  if (all && paths.length > 0) throw new Error('git unstage --all cannot be combined with explicit paths');
  if (!all && paths.length === 0) throw new Error('git unstage requires at least one path (or --all)');
  return {
    call: { method: 'POST', path: '/api/git/unstage', body: { paths: all ? ['.'] : paths } },
  };
}

function discardPlan(rest: string[], flags: Flags): GitCliPlan {
  const all = hasFlag(flags, 'all', 'A', 'a');
  const paths = pathArgs(rest);
  if (all && paths.length > 0) throw new Error('git discard --all cannot be combined with explicit paths');
  if (!all && paths.length === 0) throw new Error('git discard requires at least one path (or --all)');
  return {
    call: { method: 'POST', path: '/api/git/discard', body: { paths: all ? ['.'] : paths } },
  };
}

function commitPlan(rest: string[], flags: Flags): GitCliPlan {
  const messageFlag = stringFlag(flags, 'message', 'm');
  if (messageFlag !== undefined && rest.length > 0) {
    throw new Error('git commit accepts the message via -m/--message; unexpected argument: ' + rest[0]);
  }
  if (messageFlag === undefined && rest.length > 1) {
    throw new Error('git commit accepts a single message argument or -m/--message <message>');
  }
  const message = messageFlag ?? rest[0];
  if (message === undefined || message.trim() === '') {
    throw new Error('git commit requires a non-empty message: -m <message>');
  }
  const amend = hasFlag(flags, 'amend');
  return {
    call: {
      method: 'POST',
      path: '/api/git/commit',
      body: { message, ...(amend ? { amend: true } : {}) },
    },
  };
}

function branchPlan(rest: string[], flags: Flags): GitCliPlan {
  const nameFlag = stringFlag(flags, 'name');
  const startPoint = stringFlag(flags, 'from', 'start-point', 'startPoint');
  const action = rest[0];

  if (!action || action === 'list' || action === 'ls' || hasFlag(flags, 'list')) {
    if (rest.length > 1) throw new Error('git branch list takes no positional arguments');
    return { call: { method: 'GET', path: '/api/git/state' }, view: 'branch-list' };
  }
  if (action === 'create' || action === 'new') {
    if (rest.length > 2) throw new Error('git branch create accepts <name> [--from <ref>]');
    const name = rest[1] ?? nameFlag;
    if (!name) throw new Error('git branch create requires a branch name');
    return {
      call: {
        method: 'POST',
        path: '/api/git/branch/create',
        body: { name, ...(startPoint ? { startPoint } : {}) },
      },
    };
  }
  if (action === 'switch' || action === 'checkout') {
    if (rest.length > 2) throw new Error('git branch switch accepts a branch name');
    const name = rest[1] ?? nameFlag;
    if (!name) throw new Error('git branch switch requires a branch name');
    return { call: { method: 'POST', path: '/api/git/branch/switch', body: { name } } };
  }
  if (action === 'rename' || action === 'move') {
    if (rest.length > 3) throw new Error('git branch rename accepts <oldName> <newName>');
    const oldFlag = stringFlag(flags, 'old-name', 'oldName', 'old');
    const newFlag = stringFlag(flags, 'new-name', 'newName', 'new');
    let oldName = rest[1];
    let newName = rest[2];
    if (oldName !== undefined && newName === undefined && newFlag !== undefined) newName = newFlag;
    if (oldName === undefined) oldName = oldFlag;
    if (newName === undefined) newName = newFlag;
    if (!oldName || !newName) throw new Error('git branch rename requires <oldName> <newName>');
    return { call: { method: 'POST', path: '/api/git/branch/rename', body: { oldName, newName } } };
  }
  if (action === 'delete' || action === 'remove' || action === 'rm') {
    if (rest.length > 2) throw new Error('git branch delete accepts a branch name');
    const name = rest[1] ?? nameFlag;
    if (!name) throw new Error('git branch delete requires a branch name');
    return { call: { method: 'POST', path: '/api/git/branch/delete', body: { name } } };
  }
  if (hasFlag(flags, 'delete', 'd')) {
    const name = rest[0] ?? nameFlag;
    if (!name) throw new Error('git branch delete requires a branch name');
    return { call: { method: 'POST', path: '/api/git/branch/delete', body: { name } } };
  }
  // git-style shortcut: hcanvas git branch <name> [<startPoint>] creates a branch.
  if (rest.length === 1 || rest.length === 2) {
    const name = rest[0]!;
    const point = rest[1] ?? startPoint;
    return {
      call: {
        method: 'POST',
        path: '/api/git/branch/create',
        body: { name, ...(point ? { startPoint: point } : {}) },
      },
    };
  }
  throw new Error('Unknown git branch command: ' + action);
}

function switchPlan(rest: string[], flags: Flags): GitCliPlan {
  if (rest.length > 1) throw new Error('git switch accepts one branch name');
  const name = rest[0] ?? stringFlag(flags, 'name');
  if (!name) throw new Error('git switch requires a branch name');
  return { call: { method: 'POST', path: '/api/git/branch/switch', body: { name } } };
}

function conflictFlowPlan(rest: string[], flags: Flags, kind: 'merge' | 'revert'): GitCliPlan {
  const wantsContinue = hasFlag(flags, 'continue');
  const wantsAbort = hasFlag(flags, 'abort');
  if (wantsContinue && wantsAbort) throw new Error('Use either --continue or --abort, not both');
  if (wantsContinue) {
    if (rest.length > 0) throw new Error('git ' + kind + ' --continue does not accept arguments');
    return { call: { method: 'POST', path: '/api/git/continue', body: {} } };
  }
  if (wantsAbort) {
    if (rest.length > 0) throw new Error('git ' + kind + ' --abort does not accept arguments');
    return { call: { method: 'POST', path: '/api/git/abort', body: {} } };
  }
  if (rest.length !== 1) {
    throw new Error(kind === 'merge'
      ? 'git merge requires a branch to merge (or --continue / --abort)'
      : 'git revert requires a commit to revert (or --continue / --abort)');
  }
  if (kind === 'merge') {
    return { call: { method: 'POST', path: '/api/git/merge', body: { source: rest[0]! } } };
  }
  return { call: { method: 'POST', path: '/api/git/revert', body: { commit: rest[0]! } } };
}

function operationPlan(action: 'continue' | 'abort', rest: string[]): GitCliPlan {
  if (rest.length > 0) throw new Error('git ' + action + ' does not accept arguments');
  return { call: { method: 'POST', path: '/api/git/' + action, body: {} } };
}

function remotePlan(sub: 'fetch' | 'pull' | 'push', rest: string[], flags: Flags): GitCliPlan {
  const remoteFlag = stringFlag(flags, 'remote');
  if (rest.length > 1) throw new Error('git ' + sub + ' accepts at most one remote name');
  let remote = remoteFlag;
  if (rest.length === 1) {
    if (remote !== undefined && remote !== rest[0]) {
      throw new Error('git ' + sub + ' received two different remotes (argument and --remote)');
    }
    remote = rest[0];
  }
  const body: Record<string, unknown> = {};
  if (remote !== undefined) body.remote = remote;
  if (sub === 'push' && hasFlag(flags, 'set-upstream', 'setUpstream', 'u')) body.setUpstream = true;
  return { call: { method: 'POST', path: '/api/git/' + sub, body } };
}

function identityPlan(rest: string[], flags: Flags): GitCliPlan {
  const name = stringFlag(flags, 'name');
  const email = stringFlag(flags, 'email');
  const action = rest[0];
  if (action === 'show' || action === 'get') {
    if (rest.length > 1) throw new Error('git identity show takes no arguments');
    return { call: { method: 'GET', path: '/api/git/state' }, view: 'identity' };
  }
  if (action !== undefined && action !== 'set') {
    throw new Error('Unknown git identity command: ' + action + ' (expected show or set)');
  }
  if (action === undefined && name === undefined && email === undefined) {
    return { call: { method: 'GET', path: '/api/git/state' }, view: 'identity' };
  }
  if (action === 'set' && rest.length > 1) throw new Error('git identity set takes --name and --email only');
  if (name === undefined || name.trim() === '' || email === undefined || email.trim() === '') {
    throw new Error('git identity set requires both --name <name> and --email <email>');
  }
  return { call: { method: 'POST', path: '/api/git/identity', body: { name, email } } };
}

function ignorePlan(rest: string[], flags: Flags): GitCliPlan {
  if (rest.length > 1) throw new Error('git ignore accepts a single path');
  const rawPath = rest[0];
  if (rawPath === undefined) throw new Error('git ignore requires a path');
  const filePath = normalizeGitCliPath(rawPath);
  if (filePath === '') throw new Error('git ignore requires a non-empty path');
  const scope = stringFlag(flags, 'scope');
  if (scope !== 'file' && scope !== 'directory' && scope !== 'extension') {
    throw new Error('git ignore requires --scope file|directory|extension');
  }
  const dryRun = hasFlag(flags, 'dry-run', 'dryRun');
  return {
    call: {
      method: 'POST',
      path: '/api/git/ignore',
      body: { path: filePath, scope, ...(dryRun ? { dryRun: true } : {}) },
    },
  };
}

function restorePlan(rest: string[], flags: Flags): GitCliPlan {
  if (rest.length > 1) throw new Error('git restore accepts a single path');
  const rawPath = rest[0];
  if (rawPath === undefined) throw new Error('git restore requires a path');
  const filePath = normalizeGitCliPath(rawPath);
  if (filePath === '') throw new Error('git restore requires a non-empty path');
  const ref = stringFlag(flags, 'from', 'ref');
  if (ref === undefined || ref === '') throw new Error('git restore requires --from <ref>');
  return { call: { method: 'POST', path: '/api/git/restore', body: { path: filePath, ref } } };
}

function remotesPlan(rest: string[]): GitCliPlan {
  if (rest.length > 0 && !(rest.length === 1 && (rest[0] === 'list' || rest[0] === 'ls'))) {
    throw new Error('git remotes is read-only; add remotes with: git remote add <name> <url>');
  }
  return { call: { method: 'GET', path: '/api/git/state' }, view: 'remote-list' };
}

/**
 * Pure argv -> service-call mapping. `positionals` starts with the git
 * subcommand (the leading "git" token is sliced off by the caller).
 */
export function buildGitCliPlan(positionals: string[], flags: Flags = {}): GitCliPlan {
  const sub = positionals[0];
  const rest = positionals.slice(1);
  switch (sub) {
    case 'status': {
      if (rest.length > 0) throw new Error('git status takes no positional arguments');
      return { call: { method: 'GET', path: '/api/git/state' } };
    }
    case 'log':
      return logPlan(rest, flags);
    case 'compare':
      return comparePlan(rest, flags);
    case 'diff':
      return diffPlan(rest, flags);
    case 'add':
    case 'stage':
      return stagePlan(rest, flags);
    case 'unstage':
      return unstagePlan(rest, flags);
    case 'discard':
      return discardPlan(rest, flags);
    case 'commit':
      return commitPlan(rest, flags);
    case 'branch':
      return branchPlan(rest, flags);
    case 'switch':
    case 'checkout':
      return switchPlan(rest, flags);
    case 'merge':
      return conflictFlowPlan(rest, flags, 'merge');
    case 'revert':
      return conflictFlowPlan(rest, flags, 'revert');
    case 'continue':
      return operationPlan('continue', rest);
    case 'abort':
      return operationPlan('abort', rest);
    case 'fetch':
    case 'pull':
    case 'push':
      return remotePlan(sub, rest, flags);
    case 'init': {
      if (rest.length > 0) throw new Error('git init takes no positional arguments');
      return { call: { method: 'POST', path: '/api/git/init', body: {} } };
    }
    case 'identity':
      return identityPlan(rest, flags);
    case 'ignore':
      return ignorePlan(rest, flags);
    case 'restore':
      return restorePlan(rest, flags);
    case 'remotes':
    case 'remote':
      return remotesPlan(rest);
    default:
      throw new Error(sub ? 'Unknown git command: ' + sub + ' (run hcanvas git --help)' : 'git requires a subcommand (run hcanvas git --help)');
  }
}

/** Project GET /api/git/state to the concise shape used by branch/identity/remotes. */
export function projectGitCliState(state: HcGitState, view: GitCliView): unknown {
  if (view === 'branch-list') {
    return {
      ok: true,
      current: state.repo?.branch ?? null,
      detached: state.repo?.detached ?? false,
      branches: state.branches,
      remoteBranches: state.remoteBranches,
      tags: state.tags,
    };
  }
  if (view === 'identity') {
    return { ok: true, identity: state.identity };
  }
  return {
    ok: true,
    remotes: state.remotes,
    upstream: state.repo?.upstream ?? null,
    remoteBranches: state.remoteBranches,
  };
}

/** True when an action response means the merge/revert stopped with unresolved conflicts. */
export function isGitConflictResponse(payload: unknown, requestPath?: string): boolean {
  if (!payload || typeof payload !== 'object') return false;
  const record = payload as { conflict?: unknown; state?: HcGitState };
  if (record.conflict === true) return true;
  if (!requestPath || !CONFLICT_FLOW_PATHS.has(requestPath)) return false;
  return Boolean(record.state?.operation?.inProgress) && (record.state?.counts?.conflicted ?? 0) > 0;
}

/**
 * Runs one `hcanvas git <command>` against the service. Returns whether the
 * command ended in a conflict state; the caller maps that to exit code 2.
 */
export async function runHcanvasGitCommand(
  conn: HcGitCliConnection,
  args: HcGitCliArgs,
  pretty: boolean,
  request: HcGitCliRequest,
  print: HcGitCliPrint,
): Promise<HcGitCliOutcome> {
  const plan = buildGitCliPlan(args.positionals.slice(1), args.flags);
  const indent = pretty && !hasFlag(args.flags, 'json');

  if (plan.view) {
    const state = await request<HcGitState>(conn, '/api/git/state');
    print(projectGitCliState(state, plan.view), indent);
    return { conflict: false };
  }

  const init: RequestInit = plan.call.method === 'POST'
    ? { method: 'POST', body: JSON.stringify(plan.call.body ?? {}) }
    : {};
  const payload = await request<unknown>(conn, plan.call.path, init);
  print(payload, indent);
  return { conflict: isGitConflictResponse(payload, plan.call.path) };
}
