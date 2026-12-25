import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildGitCliPlan,
  GIT_CLI_BOOLEAN_FLAGS,
  GIT_CLI_SHORT_VALUE_FLAGS,
  GIT_CLI_USAGE_LINES,
  gitCliUsage,
  isGitConflictResponse,
  normalizeGitCliPath,
  projectGitCliState,
  runHcanvasGitCommand,
  type GitCliPlan,
  type HcGitCliArgs,
  type HcGitCliConnection,
  type HcGitCliPrint,
  type HcGitCliRequest,
} from '../src/hcanvas/git/cli.js';
import type { HcGitState } from '../src/hcanvas/git/types.js';
import { startHcanvasServer } from '../src/hcanvas/server.js';
import { initWorkspace } from '../src/hcanvas/workspace.js';

const conn: HcGitCliConnection = { url: 'http://127.0.0.1:1', token: 'token' };

/**
 * Mirrors the git-specific argv parsing done by the CLI entrypoint
 * (boolean flags never swallow the next token; -m takes a value).
 */
function plan(...argv: string[]): GitCliPlan {
  const positionals: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === '--') { positionals.push(...argv.slice(index + 1)); break; }
    if (arg.startsWith('--')) {
      const equals = arg.indexOf('=');
      if (equals > 2) {
        flags[arg.slice(2, equals)] = arg.slice(equals + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[index + 1];
        if (GIT_CLI_BOOLEAN_FLAGS.has(key)) flags[key] = true;
        else if (next !== undefined && !next.startsWith('-')) { flags[key] = next; index += 1; }
        else flags[key] = true;
      }
    } else if (arg.startsWith('-') && arg.length > 1) {
      const key = arg.slice(1);
      const next = argv[index + 1];
      if (GIT_CLI_SHORT_VALUE_FLAGS.has(key) && next !== undefined) { flags[key] = next; index += 1; }
      else flags[key] = true;
    } else {
      positionals.push(arg);
    }
  }
  return buildGitCliPlan(positionals, flags);
}

function paramsOf(value: GitCliPlan): URLSearchParams {
  return new URL(value.call.path, 'http://localhost').searchParams;
}

function stateFixture(overrides: Partial<HcGitState> = {}): HcGitState {
  return {
    ok: true,
    available: true,
    projectRoot: '/repo',
    workspace: '/repo/.hcanvas',
    repo: { root: '/repo', name: 'repo', branch: 'main', detached: false, sha: 'abc', upstream: 'origin/main', ahead: 1, behind: 0, headPushed: true },
    operation: null,
    identity: { name: 'A', email: 'a@example.com', complete: true },
    remotes: [{ name: 'origin', fetchUrl: 'https://example.com/repo.git', pushUrl: 'https://example.com/repo.git' }],
    branches: ['main', 'feature'],
    remoteBranches: ['origin/main'],
    tags: ['v1'],
    files: [],
    counts: { staged: 0, unstaged: 0, untracked: 0, conflicted: 0 },
    guides: [],
    ...overrides,
  };
}

interface RecordedCall { conn: HcGitCliConnection; pathname: string; init?: RequestInit }

function fakeRequest(response: unknown): { calls: RecordedCall[]; request: HcGitCliRequest } {
  const calls: RecordedCall[] = [];
  const request = (async (connection: HcGitCliConnection, pathname: string, init?: RequestInit): Promise<unknown> => {
    calls.push({ conn: connection, pathname, init });
    return response;
  }) as HcGitCliRequest;
  return { calls, request };
}

describe('hcanvas git CLI argument mapping', () => {
  it('maps read commands to GET /api/git routes', () => {
    expect(plan('status')).toEqual({ call: { method: 'GET', path: '/api/git/state' } });

    const log = plan('log', '--scope', 'current', '--limit', '50', '--skip', '10');
    expect(log.call.method).toBe('GET');
    expect(new URL(log.call.path, 'http://x').pathname).toBe('/api/git/log');
    expect(paramsOf(log).get('scope')).toBe('current');
    expect(paramsOf(log).get('limit')).toBe('50');
    expect(paramsOf(log).get('skip')).toBe('10');
    expect(plan('log').call.path).toBe('/api/git/log');
  });

  it('validates log scope and paging numbers', () => {
    expect(() => plan('log', '--scope', 'bogus')).toThrow(/scope/);
    expect(() => plan('log', '--limit', '0')).toThrow(/limit/);
    expect(() => plan('log', '--limit', 'x')).toThrow(/limit/);
    expect(() => buildGitCliPlan(['log'], { skip: '-1' })).toThrow(/skip/);
    expect(() => plan('log', 'extra')).toThrow(/positional/);
  });

  it('maps compare commit / range / default forms', () => {
    expect(plan('compare').call.path).toBe('/api/git/compare');
    expect(paramsOf(plan('compare', 'deadbeef')).get('commit')).toBe('deadbeef');
    expect(paramsOf(plan('compare', '--commit', 'deadbeef')).get('commit')).toBe('deadbeef');
    const range = paramsOf(plan('compare', 'main', 'feature'));
    expect(range.get('base')).toBe('main');
    expect(range.get('head')).toBe('feature');
    const baseOnly = paramsOf(plan('compare', '--base', 'main'));
    expect(baseOnly.get('base')).toBe('main');
    expect(baseOnly.get('head')).toBe('WORKTREE');
    const headOnly = paramsOf(plan('compare', '--head', 'feature'));
    expect(headOnly.get('base')).toBe('HEAD');
    expect(headOnly.get('head')).toBe('feature');
    expect(paramsOf(plan('compare', '--head', 'WORKTREE')).get('head')).toBe('WORKTREE');
    expect(() => plan('compare', '--commit', 'x', '--base', 'main')).toThrow(/either/);
  });

  it('maps diff worktree / commit / range and normalizes paths', () => {
    const worktree = plan('diff', 'src\\a.ts');
    const wq = paramsOf(worktree);
    expect(worktree.call.path.startsWith('/api/git/diff?')).toBe(true);
    expect(wq.get('mode')).toBe('worktree');
    expect(wq.get('path')).toBe('src/a.ts');
    expect(wq.get('full')).toBeNull();

    const commit = paramsOf(plan('diff', 'src/a.ts', '--commit', 'abc', '--full'));
    expect(commit.get('mode')).toBe('commit');
    expect(commit.get('commit')).toBe('abc');
    expect(commit.get('full')).toBe('1');

    const range = paramsOf(plan('diff', '--path', 'src/a.ts', '--base', 'main'));
    expect(range.get('mode')).toBe('range');
    expect(range.get('base')).toBe('main');
    expect(range.get('head')).toBe('WORKTREE');

    expect(() => plan('diff')).toThrow(/path/);
    expect(() => plan('diff', 'a.ts', '--mode', 'commit')).toThrow(/--commit/);
    expect(() => plan('diff', 'a.ts', '--mode', 'bogus')).toThrow(/--mode/);
    expect(() => plan('diff', 'a.ts', '--commit', 'x', '--base', 'main')).toThrow(/either/);
  });
});

describe('hcanvas git CLI write mapping', () => {
  it('maps add/stage, unstage and discard paths and --all to the ALL sentinel', () => {
    const add = plan('add', 'src/a.ts', './docs/b.md');
    expect(add.call).toEqual({ method: 'POST', path: '/api/git/stage', body: { paths: ['src/a.ts', 'docs/b.md'] } });
    expect(plan('stage', 'a.ts').call.path).toBe('/api/git/stage');
    expect(plan('add', '--all').call.body).toEqual({ paths: ['.'] });
    expect(() => plan('add', '--all', 'src/a.ts')).toThrow(/--all/);
    expect(() => plan('add')).toThrow(/path/);

    expect(plan('unstage', 'a.ts').call).toEqual({ method: 'POST', path: '/api/git/unstage', body: { paths: ['a.ts'] } });
    expect(plan('unstage', '--all').call.body).toEqual({ paths: ['.'] });
    expect(plan('discard', 'a.ts').call).toEqual({ method: 'POST', path: '/api/git/discard', body: { paths: ['a.ts'] } });
    expect(plan('discard', '--all').call.body).toEqual({ paths: ['.'] });
    expect(() => plan('discard')).toThrow(/path/);
  });

  it('maps commit/message/amend and rejects an empty message', () => {
    expect(plan('commit', '-m', 'feat: hello').call).toEqual({
      method: 'POST', path: '/api/git/commit', body: { message: 'feat: hello' },
    });
    expect(plan('commit', '--message', 'fix', '--amend').call.body).toEqual({ message: 'fix', amend: true });
    expect(plan('commit', '--message=fix', '--amend').call.body).toEqual({ message: 'fix', amend: true });
    expect(plan('commit', 'positional message').call.body).toEqual({ message: 'positional message' });
    expect(() => plan('commit')).toThrow(/non-empty message/);
    expect(() => plan('commit', '-m', '   ')).toThrow(/non-empty message/);
    expect(() => plan('commit', '--amend')).toThrow(/non-empty message/);
  });

  it('maps branch list/create/switch/rename/delete and the git-style shortcut', () => {
    const list = plan('branch', 'list');
    expect(list.call.path).toBe('/api/git/state');
    expect(list.view).toBe('branch-list');
    expect(plan('branch').view).toBe('branch-list');

    expect(plan('branch', 'create', 'feat').call).toEqual({
      method: 'POST', path: '/api/git/branch/create', body: { name: 'feat' },
    });
    expect(plan('branch', 'create', 'feat', '--from', 'main').call.body).toEqual({ name: 'feat', startPoint: 'main' });
    expect(plan('branch', 'switch', 'feat').call).toEqual({
      method: 'POST', path: '/api/git/branch/switch', body: { name: 'feat' },
    });
    expect(plan('branch', 'rename', 'old', 'new').call).toEqual({
      method: 'POST', path: '/api/git/branch/rename', body: { oldName: 'old', newName: 'new' },
    });
    expect(plan('branch', 'delete', 'feat').call).toEqual({
      method: 'POST', path: '/api/git/branch/delete', body: { name: 'feat' },
    });
    expect(plan('branch', '-d', 'feat').call.body).toEqual({ name: 'feat' });
    expect(plan('branch', '--delete', 'feat').call.body).toEqual({ name: 'feat' });
    expect(plan('branch', 'feat').call.body).toEqual({ name: 'feat' });
    expect(plan('branch', 'feat', 'main').call.body).toEqual({ name: 'feat', startPoint: 'main' });
    expect(plan('switch', 'feat').call).toEqual({
      method: 'POST', path: '/api/git/branch/switch', body: { name: 'feat' },
    });
    expect(() => plan('branch', 'create')).toThrow(/branch name/);
    expect(() => plan('branch', 'delete')).toThrow(/branch name/);
    expect(() => plan('branch', 'rename', 'only')).toThrow(/oldName/);
  });

  it('maps merge/revert conflict flow and continue/abort', () => {
    expect(plan('merge', 'feature').call).toEqual({ method: 'POST', path: '/api/git/merge', body: { source: 'feature' } });
    expect(plan('merge', '--continue').call).toEqual({ method: 'POST', path: '/api/git/continue', body: {} });
    expect(plan('merge', '--abort').call).toEqual({ method: 'POST', path: '/api/git/abort', body: {} });
    expect(plan('revert', 'abc123').call).toEqual({ method: 'POST', path: '/api/git/revert', body: { commit: 'abc123' } });
    expect(plan('revert', '--continue').call.path).toBe('/api/git/continue');
    expect(plan('continue').call).toEqual({ method: 'POST', path: '/api/git/continue', body: {} });
    expect(plan('abort').call).toEqual({ method: 'POST', path: '/api/git/abort', body: {} });
    expect(() => plan('merge')).toThrow(/requires a branch/);
    expect(() => plan('revert')).toThrow(/requires a commit/);
  });

  it('maps fetch/pull/push with remote and upstream options', () => {
    expect(plan('fetch').call).toEqual({ method: 'POST', path: '/api/git/fetch', body: {} });
    expect(plan('fetch', '--remote', 'origin').call.body).toEqual({ remote: 'origin' });
    expect(plan('fetch', 'origin').call.body).toEqual({ remote: 'origin' });
    expect(plan('pull').call).toEqual({ method: 'POST', path: '/api/git/pull', body: {} });
    expect(plan('pull', '--remote', 'upstream').call.body).toEqual({ remote: 'upstream' });
    expect(plan('push').call.body).toEqual({});
    expect(plan('push', '--remote', 'origin', '--set-upstream').call.body).toEqual({ remote: 'origin', setUpstream: true });
    expect(plan('push', 'origin', '-u').call.body).toEqual({ remote: 'origin', setUpstream: true });
    expect(() => plan('push', 'origin', '--remote', 'upstream')).toThrow(/two different remotes/);
  });

  it('maps init, identity, ignore, restore and remotes', () => {
    expect(plan('init').call).toEqual({ method: 'POST', path: '/api/git/init', body: {} });

    const identity = plan('identity');
    expect(identity.view).toBe('identity');
    expect(plan('identity', 'show').view).toBe('identity');
    expect(plan('identity', '--name', 'Ada', '--email', 'ada@example.com').call).toEqual({
      method: 'POST', path: '/api/git/identity', body: { name: 'Ada', email: 'ada@example.com' },
    });
    expect(plan('identity', 'set', '--name', 'Ada', '--email', 'ada@example.com').call.path).toBe('/api/git/identity');
    expect(() => plan('identity', '--name', 'Ada')).toThrow(/email/);

    expect(plan('ignore', 'src/a.log', '--scope', 'extension').call).toEqual({
      method: 'POST', path: '/api/git/ignore', body: { path: 'src/a.log', scope: 'extension' },
    });
    expect(plan('ignore', 'build', '--scope', 'directory', '--dry-run').call.body).toEqual({
      path: 'build', scope: 'directory', dryRun: true,
    });
    expect(() => plan('ignore', 'a.txt')).toThrow(/--scope/);
    expect(() => plan('ignore', 'a.txt', '--scope', 'repo')).toThrow(/--scope/);

    expect(plan('restore', 'src/a.ts', '--from', 'HEAD~1').call).toEqual({
      method: 'POST', path: '/api/git/restore', body: { path: 'src/a.ts', ref: 'HEAD~1' },
    });
    expect(plan('restore', 'a.ts', '--ref', 'abc').call.body).toEqual({ path: 'a.ts', ref: 'abc' });
    expect(() => plan('restore', 'a.ts')).toThrow(/--from/);

    const remotes = plan('remotes');
    expect(remotes.view).toBe('remote-list');
    expect(remotes.call.path).toBe('/api/git/state');
    expect(() => plan('remotes', 'add', 'origin', 'url')).toThrow(/read-only/);
  });

  it('rejects unknown commands and exposes usage lines for every operation', () => {
    expect(() => plan('wat')).toThrow(/Unknown git command/);
    expect(() => buildGitCliPlan([])).toThrow(/requires a subcommand/);
    const help = gitCliUsage();
    for (const command of ['status', 'log', 'compare', 'diff', 'add', 'stage', 'unstage', 'discard', 'commit', 'branch', 'merge', 'revert', 'continue', 'abort', 'fetch', 'pull', 'push', 'init', 'identity', 'ignore', 'restore', 'remotes']) {
      expect(GIT_CLI_USAGE_LINES.some((line) => line.includes('hcanvas git ' + command))).toBe(true);
      expect(help).toContain('hcanvas git ' + command);
    }
    expect(help).toContain('exit code 2');
    expect(normalizeGitCliPath('./a\\b.txt')).toBe('a/b.txt');
    expect(normalizeGitCliPath('src/a.ts')).toBe('src/a.ts');
  });
});

describe('hcanvas git CLI state views and runner', () => {
  it('projects state for branch/identity/remotes views', () => {
    const state = stateFixture();
    expect(projectGitCliState(state, 'branch-list')).toEqual({
      ok: true, current: 'main', detached: false, branches: ['main', 'feature'], remoteBranches: ['origin/main'], tags: ['v1'],
    });
    expect(projectGitCliState(state, 'identity')).toEqual({ ok: true, identity: state.identity });
    expect(projectGitCliState(state, 'remote-list')).toEqual({
      ok: true, remotes: state.remotes, upstream: 'origin/main', remoteBranches: ['origin/main'],
    });
  });

  it('detects conflict responses only for conflict flows', () => {
    const conflicted = stateFixture({
      operation: { kind: 'merge', inProgress: true },
      counts: { staged: 0, unstaged: 0, untracked: 0, conflicted: 1 },
    });
    expect(isGitConflictResponse({ ok: true, conflict: true, state: conflicted })).toBe(true);
    expect(isGitConflictResponse({ ok: true, state: conflicted }, '/api/git/merge')).toBe(true);
    expect(isGitConflictResponse({ ok: true, state: conflicted }, '/api/git/stage')).toBe(false);
    expect(isGitConflictResponse({ ok: true, state: stateFixture() }, '/api/git/merge')).toBe(false);
    expect(isGitConflictResponse(null)).toBe(false);
  });

  it('runs a state view through one GET and an explicit POST body', async () => {
    const state = stateFixture();
    const view = fakeRequest(state);
    const printed: Array<{ value: unknown; pretty?: boolean }> = [];
    const print: HcGitCliPrint = (value, pretty) => { printed.push({ value, pretty }); };
    const branchArgs: HcGitCliArgs = { positionals: ['git', 'branch', 'list'], flags: {} };
    const outcome = await runHcanvasGitCommand(conn, branchArgs, true, view.request, print);
    expect(outcome.conflict).toBe(false);
    expect(view.calls).toHaveLength(1);
    expect(view.calls[0]?.pathname).toBe('/api/git/state');
    expect(view.calls[0]?.init).toBeUndefined();
    expect(printed[0]?.pretty).toBe(true);
    expect((printed[0]?.value as { current: string }).current).toBe('main');

    const action = fakeRequest({ ok: true, state });
    const writes: Array<{ value: unknown; pretty?: boolean }> = [];
    const addArgs: HcGitCliArgs = { positionals: ['git', 'add', 'src/a.ts'], flags: { json: true } };
    const addOutcome = await runHcanvasGitCommand(conn, addArgs, true, action.request, (value, pretty) => writes.push({ value, pretty }));
    expect(addOutcome.conflict).toBe(false);
    expect(action.calls[0]?.pathname).toBe('/api/git/stage');
    expect(action.calls[0]?.init?.method).toBe('POST');
    expect(JSON.parse(String(action.calls[0]?.init?.body))).toEqual({ paths: ['src/a.ts'] });
    expect(writes[0]?.pretty).toBe(false);
  });

  it('surfaces a conflict outcome from a merge response', async () => {
    const conflicted = stateFixture({
      operation: { kind: 'merge', inProgress: true },
      counts: { staged: 0, unstaged: 0, untracked: 0, conflicted: 1 },
    });
    const merge = fakeRequest({ ok: true, conflict: true, state: conflicted });
    const printed: unknown[] = [];
    const args: HcGitCliArgs = { positionals: ['git', 'merge', 'feature'], flags: {} };
    const outcome = await runHcanvasGitCommand(conn, args, false, merge.request, (value) => printed.push(value));
    expect(outcome.conflict).toBe(true);
    expect(merge.calls[0]?.pathname).toBe('/api/git/merge');
    expect(JSON.parse(String(merge.calls[0]?.init?.body))).toEqual({ source: 'feature' });
    expect(printed).toHaveLength(1);
  });

  it('prints git help from the CLI without a running service', async () => {
    const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hcanvas-git-cli-help-')));
    try {
      const tsx = path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
      const cli = path.join(process.cwd(), 'src', 'hcanvas', 'cli.ts');
      const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve, reject) => {
        const child = spawn(process.execPath, [tsx, cli, 'git', '--help'], {
          cwd: process.cwd(),
          // tsx 4.21 uses module.register(), deprecated by Node 26. Keep every
          // other stderr warning/error visible to this assertion.
          env: {
            ...process.env,
            HCANVAS_HOME: dir,
            NODE_OPTIONS: [process.env.NODE_OPTIONS, '--disable-warning=DEP0205'].filter(Boolean).join(' '),
          },
          windowsHide: true,
        });
        let stdout = '';
        let stderr = '';
        child.stdout.on('data', (chunk) => { stdout += String(chunk); });
        child.stderr.on('data', (chunk) => { stderr += String(chunk); });
        child.once('error', reject);
        child.once('exit', (code) => resolve({ code, stdout, stderr }));
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('hcanvas git status');
      expect(result.stdout).toContain('hcanvas git merge');
      expect(result.stderr).toBe('');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

async function spawnGitCli(env: NodeJS.ProcessEnv, args: string[]): Promise<CliRun> {
  const tsx = path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const cli = path.join(process.cwd(), 'src', 'hcanvas', 'cli.ts');
  return await new Promise<CliRun>((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, cli, 'git', ...args], { cwd: process.cwd(), env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('git CLI timeout: ' + args.join(' '))); }, 90_000);
    child.stdout.on('data', (chunk) => { stdout += String(chunk); });
    child.stderr.on('data', (chunk) => { stderr += String(chunk); });
    child.once('error', (error) => { clearTimeout(timer); reject(error); });
    child.once('exit', (code) => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

function cliJson(stdout: string): any {
  return JSON.parse(stdout.trim());
}

describe('hcanvas git CLI against the real /api/git service', () => {
  it('drives init -> add --all -> commit -> branch -> merge conflict -> continue -> diff/discard through HTTP', async () => {
    const root = await realpath(await mkdtemp(path.join(os.tmpdir(), 'hcanvas-git-cli-e2e-')));
    const project = path.join(root, 'project');
    const workspace = path.join(project, '.hcanvas');
    await mkdir(project, { recursive: true });
    await initWorkspace(workspace, project);
    const server = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(root, 'runtime'), port: 0 });
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HCANVAS_HOME: workspace,
      HCANVAS_CONFIG_HOME: path.join(root, 'config'),
      HADAMARD_HOME: path.join(root, 'hadamard'),
      HCANVAS_URL: server.url,
      HCANVAS_TOKEN: server.token,
    };
    const cli = (args: string[]) => spawnGitCli(env, args);
    try {
      const before = await cli(['status', '--pretty']);
      expect(before.code).toBe(0);
      expect(before.stdout).toContain('\n  "ok": true');
      expect(cliJson(before.stdout).repo).toBeNull();
      expect(cliJson(before.stdout).available).toBe(true);

      const init = await cli(['init']);
      expect(init.code).toBe(0);
      const initBody = cliJson(init.stdout);
      expect(initBody.state.repo).not.toBeNull();
      expect(initBody.state.repo.root.replace(/\\/g, '/').toLowerCase()).toBe(project.replace(/\\/g, '/').toLowerCase());
      expect(initBody.state.repo.branch).toBeNull();

      const identity = await cli(['identity', '--name', 'CLI Test', '--email', 'cli@example.com']);
      expect(identity.code).toBe(0);
      expect(cliJson(identity.stdout).state.identity.complete).toBe(true);

      await writeFile(path.join(project, 'hello.txt'), 'hello\n', 'utf8');
      const staged = await cli(['add', '--all']);
      expect(staged.code).toBe(0);
      const stagedState = cliJson(staged.stdout).state;
      const stagedHello = stagedState.files.find((file: { path: string }) => file.path === 'hello.txt');
      expect(stagedHello).toBeTruthy();
      expect(stagedHello.staged).toBe(true);

      const first = await cli(['commit', '-m', 'feat: initial commit']);
      expect(first.code).toBe(0);
      const firstBody = cliJson(first.stdout);
      expect(firstBody.ok).toBe(true);
      expect(firstBody.commit.sha).toMatch(/^[0-9a-f]{7,40}$/u);
      expect(firstBody.commit.subject).toBe('feat: initial commit');
      expect(firstBody.state.repo.sha).toBe(firstBody.commit.sha);
      const mainBranch = firstBody.state.repo.branch as string;
      expect(typeof mainBranch).toBe('string');
      expect(mainBranch.length).toBeGreaterThan(0);

      const log = await cli(['log', '--scope', 'current', '--limit', '5']);
      expect(log.code).toBe(0);
      const logBody = cliJson(log.stdout);
      expect(logBody.commits).toHaveLength(1);
      expect(logBody.commits[0].subject).toBe('feat: initial commit');

      const created = await cli(['branch', 'create', 'feature']);
      expect(created.code).toBe(0);
      expect(cliJson(created.stdout).state.repo.branch).toBe('feature');
      expect(cliJson(created.stdout).state.branches).toEqual(expect.arrayContaining([mainBranch, 'feature']));

      await writeFile(path.join(project, 'hello.txt'), 'feature\n', 'utf8');
      expect((await cli(['add', 'hello.txt'])).code).toBe(0);
      const featureCommit = await cli(['commit', '-m', 'feat: feature change']);
      expect(featureCommit.code).toBe(0);

      expect((await cli(['branch', 'switch', mainBranch])).code).toBe(0);
      await writeFile(path.join(project, 'hello.txt'), 'main\n', 'utf8');
      expect((await cli(['add', 'hello.txt'])).code).toBe(0);
      expect((await cli(['commit', '--message', 'feat: main change'])).code).toBe(0);

      const merge = await cli(['merge', 'feature', '--actor', 'git-cli-it']);
      expect(merge.code).toBe(2);
      const mergeBody = cliJson(merge.stdout);
      expect(mergeBody.ok).toBe(true);
      expect(mergeBody.conflict).toBe(true);
      expect(mergeBody.state.operation.inProgress).toBe(true);
      expect(mergeBody.state.operation.kind).toBe('merge');
      expect(mergeBody.state.counts.conflicted).toBeGreaterThanOrEqual(1);
      expect(merge.stderr).toContain('conflict');

      const unresolved = await cli(['continue']);
      expect(unresolved.code).toBe(2);
      expect(cliJson(unresolved.stdout).conflict).toBe(true);

      await writeFile(path.join(project, 'hello.txt'), 'resolved\n', 'utf8');
      const resolveStage = await cli(['add', 'hello.txt']);
      expect(resolveStage.code).toBe(0);
      expect(cliJson(resolveStage.stdout).state.counts.conflicted).toBe(0);

      const continued = await cli(['continue']);
      expect(continued.code).toBe(0);
      const continuedBody = cliJson(continued.stdout);
      expect(continuedBody.ok).toBe(true);
      expect(continuedBody.state.operation).toBeNull();
      expect(continuedBody.state.counts.conflicted).toBe(0);
      expect(continuedBody.state.repo.branch).toBe(mainBranch);

      await writeFile(path.join(project, 'hello.txt'), 'changed again\n', 'utf8');
      const diff = await cli(['diff', 'hello.txt']);
      expect(diff.code).toBe(0);
      const diffBody = cliJson(diff.stdout);
      expect(diffBody.path).toBe('hello.txt');
      expect(diffBody.status).toBe('modified');
      expect(diffBody.patch).toContain('changed again');

      const discard = await cli(['discard', 'hello.txt']);
      expect(discard.code).toBe(0);
      const discardedState = cliJson(discard.stdout).state;
      expect(discardedState.files.some((file: { path: string }) => file.path === 'hello.txt')).toBe(false);
      expect((await readFile(path.join(project, 'hello.txt'), 'utf8')).replace(/\r\n/g, '\n')).toBe('resolved\n');

      // Independent read commands run concurrently to keep the subprocess-heavy test quick.
      const [branches, remotes, compare] = await Promise.all([
        cli(['branch', 'list']),
        cli(['remotes']),
        cli(['compare']),
      ]);
      expect(branches.code).toBe(0);
      const branchBody = cliJson(branches.stdout);
      expect(branchBody.current).toBe(mainBranch);
      expect(branchBody.branches).toEqual(expect.arrayContaining([mainBranch, 'feature']));
      expect(remotes.code).toBe(0);
      expect(cliJson(remotes.stdout).remotes).toEqual([]);
      expect(compare.code).toBe(0);
      expect(cliJson(compare.stdout).mode).toBe('worktree');

      const cliAudit = server.audit.list({ source: 'cli' });
      expect(cliAudit.some((operation) => operation.actor === 'git-cli-it' && operation.action.startsWith('git.'))).toBe(true);
    } finally {
      await server.close();
      await rm(root, { recursive: true, force: true });
    }
  }, 300_000);
});
