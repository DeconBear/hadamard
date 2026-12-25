import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import {
  cleanupTempDirs,
  commitAll,
  initTestRepo,
  isolateGitConfig,
  makeTempDir,
  writeRepoFile,
} from './hcanvas-git-helpers.js';

vi.setConfig({ testTimeout: 60_000 });

let restoreGitConfig: () => Promise<void>;
const servers: HcServer[] = [];

beforeAll(async () => {
  restoreGitConfig = await isolateGitConfig();
});
afterAll(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
  await restoreGitConfig();
});
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close().catch(() => undefined)));
  await cleanupTempDirs();
});

interface ApiResult {
  status: number;
  body: any;
  headers: Headers;
}

async function api(
  server: HcServer,
  route: string,
  init: { method?: string; body?: unknown; token?: boolean; headers?: Record<string, string> } = {},
): Promise<ApiResult> {
  const response = await fetch(server.url.replace(/\/$/u, '') + route, {
    method: init.method ?? 'GET',
    headers: {
      ...(init.token === false ? {} : { 'x-hcanvas-token': server.token }),
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      'x-hcanvas-client': 'cli',
      'x-hcanvas-actor': 'cli',
      ...(init.headers ?? {}),
    },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  let body: any = undefined;
  try { body = text ? JSON.parse(text) : undefined; } catch { body = text; }
  return { status: response.status, body, headers: response.headers };
}

async function startServer(): Promise<{ server: HcServer; workspace: string }> {
  const root = await makeTempDir('hcanvas-git-routes-');
  const workspace = path.join(root, 'workspace');
  const server = await startHcanvasServer({
    workspace,
    runtimeConfigHome: path.join(root, 'config'),
    port: 0,
  });
  servers.push(server);
  return { server, workspace };
}

describe('Hcanvas /api/git HTTP routes', () => {
  it('enforces auth and method/path conventions and runs the init/identity/stage/commit/diff flow with audit logging', async () => {
    const { server, workspace } = await startServer();

    const unauthorized = await api(server, '/api/git/state', { token: false });
    expect(unauthorized.status).toBe(401);

    const before = await api(server, '/api/git/state');
    expect(before.status).toBe(200);
    expect(before.body.ok).toBe(true);
    expect(before.body.available).toBe(true);
    expect(before.body.repo).toBeNull();
    expect(before.body.projectRoot).toBe(path.resolve(workspace));

    const wrongMethod = await api(server, '/api/git/state', { method: 'POST', body: {} });
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('GET');
    expect(wrongMethod.body).toMatchObject({ ok: false, code: 'validation_error' });
    const wrongMethod2 = await api(server, '/api/git/commit');
    expect(wrongMethod2.status).toBe(405);
    expect(wrongMethod2.headers.get('allow')).toBe('POST');

    expect((await api(server, '/api/git/no-such-route')).status).toBe(404);
    expect((await api(server, '/api/git')).status).toBe(404);

    const initialized = await api(server, '/api/git/init', { method: 'POST', body: {} });
    expect(initialized.status).toBe(200);
    expect(initialized.body.ok).toBe(true);
    expect(initialized.body.state.repo.root).toBeTruthy();
    expect(path.resolve(initialized.body.state.repo.root)).toBe(path.resolve(workspace));
    expect(initialized.body.state.repo.sha).toBeNull();

    const identity = await api(server, '/api/git/identity', {
      method: 'POST',
      body: { name: 'HTTP Tester', email: 'http-tester@example.test' },
    });
    expect(identity.status).toBe(200);
    expect(identity.body.state.identity).toEqual({ name: 'HTTP Tester', email: 'http-tester@example.test', complete: true });

    await writeFile(path.join(workspace, 'hello.txt'), 'hello\n', 'utf8');
    const staged = await api(server, '/api/git/stage', { method: 'POST', body: { paths: ['hello.txt'] } });
    expect(staged.status).toBe(200);
    expect(staged.body.state.counts.staged).toBe(1);
    expect(staged.body.state.files.find((file: any) => file.path === 'hello.txt')).toMatchObject({ staged: true, kind: 'added' });

    const emptyMessage = await api(server, '/api/git/commit', { method: 'POST', body: { message: '   ' } });
    expect(emptyMessage.status).toBe(400);
    expect(emptyMessage.body).toMatchObject({ ok: false, code: 'validation_error' });
    expect(emptyMessage.body.state.repo).toBeTruthy();

    const committed = await api(server, '/api/git/commit', {
      method: 'POST',
      body: { message: 'HTTP commit\n\nBody text.' },
    });
    expect(committed.status).toBe(200);
    expect(committed.body.ok).toBe(true);
    expect(committed.body.commit.sha).toMatch(/^[0-9a-f]{40}$/u);
    expect(committed.body.commit.subject).toBe('HTTP commit');
    expect(committed.body.state.repo.sha).toBe(committed.body.commit.sha);
    const commitSha = committed.body.commit.sha as string;

    const log = await api(server, '/api/git/log?scope=current&limit=10&skip=0');
    expect(log.status).toBe(200);
    expect(log.body.commits[0]).toMatchObject({ sha: commitSha, subject: 'HTTP commit', message: 'HTTP commit\n\nBody text.' });
    expect(log.body.scope).toBe('current');

    await writeFile(path.join(workspace, 'hello.txt'), 'hello changed\n', 'utf8');
    const diff = await api(server, '/api/git/diff?mode=worktree&path=hello.txt');
    expect(diff.status).toBe(200);
    expect(diff.body).toMatchObject({ ok: true, path: 'hello.txt', status: 'modified', oldExists: true, newExists: true });
    expect(diff.body.oldText).toBe('hello\n');
    expect(diff.body.newText).toBe('hello changed\n');
    expect(diff.body.patch).toContain('+hello changed');

    const compare = await api(server, '/api/git/compare?commit=' + encodeURIComponent(commitSha));
    expect(compare.status).toBe(200);
    expect(compare.body.mode).toBe('commit');
    expect(compare.body.base).toBeNull();
    expect(compare.body.files.some((file: any) => file.path === 'hello.txt')).toBe(true);

    const nothingStaged = await api(server, '/api/git/commit', { method: 'POST', body: { message: 'no staged files' } });
    expect(nothingStaged.status).toBe(409);
    expect(nothingStaged.body).toMatchObject({ ok: false, code: 'no_staged_changes' });
    expect(nothingStaged.body.state).toBeTruthy();

    const missingPath = await api(server, '/api/git/stage', { method: 'POST', body: { paths: ['nope.txt'] } });
    expect(missingPath.status).toBe(400);
    expect(missingPath.body).toMatchObject({ ok: false, code: 'validation_error' });
    expect(typeof missingPath.body.error).toBe('string');

    // Existing routes are unaffected by the git route helper.
    expect((await api(server, '/api/state')).status).toBe(200);

    // Audit descriptors: read/diff/commit actions with safe args and no message bodies.
    const actions = server.audit.list({}).map((operation) => operation.action);
    for (const expected of ['git.read', 'git.init', 'git.identity', 'git.stage', 'git.commit', 'git.diff', 'git.compare', 'git.log']) {
      expect(actions).toContain(expected);
    }
    const allOps = JSON.stringify(server.audit.list({}));
    expect(allOps).not.toContain('HTTP commit');
    expect(allOps).not.toContain('Body text');
    const diffOps = server.audit.list({ action: 'git.diff' });
    expect(diffOps.length).toBeGreaterThan(0);
    expect(diffOps[0]?.target?.path).toBe('hello.txt');
    expect(diffOps[0]?.safeArgs?.path).toBe('hello.txt');
    const failedCommit = server.audit.list({ action: 'git.commit' }).find((operation) => operation.status === 'failed');
    expect(failedCommit?.errorCode).toBe('no_staged_changes');
  });

  it('requires exact confirmation to delete repository metadata and records git.delete', async () => {
    const { server, workspace } = await startServer();
    expect((await api(server, '/api/git/init', { method: 'POST', body: {} })).status).toBe(200);
    await writeFile(path.join(workspace, 'keep.txt'), 'keep\n', 'utf8');

    const rejected = await api(server, '/api/git/delete', { method: 'POST', body: { repoRoot: workspace, confirmation: 'wrong' } });
    expect(rejected.status).toBe(400);
    expect(rejected.body.code).toBe('validation_error');
    expect(existsSync(path.join(workspace, '.git'))).toBe(true);

    const deleted = await api(server, '/api/git/delete', { method: 'POST', body: { repoRoot: workspace, confirmation: path.basename(workspace) } });
    expect(deleted.status).toBe(200);
    expect(deleted.body.ok).toBe(true);
    expect(deleted.body.state.repo).toBeNull();
    expect(existsSync(path.join(workspace, '.git'))).toBe(false);
    expect(existsSync(path.join(workspace, 'keep.txt'))).toBe(true);
    expect(server.audit.list({ action: 'git.delete' }).some(operation => operation.status === 'succeeded')).toBe(true);
  });

  it('returns HTTP 200 conflicts with state.operation for merge/continue and records the flow', async () => {
    const root = await makeTempDir('hcanvas-git-routes-conflict-');
    const workspace = path.join(root, 'repo');
    await initTestRepo(workspace);
    await writeRepoFile(workspace, 'm.txt', 'base\n');
    commitAll(workspace, 'base');
    const server = await startHcanvasServer({
      workspace,
      runtimeConfigHome: path.join(root, 'config'),
      port: 0,
    });
    servers.push(server);

    const created = await api(server, '/api/git/branch/create', { method: 'POST', body: { name: 'side' } });
    expect(created.status).toBe(200);
    expect(created.body.state.repo.branch).toBe('side');

    await writeFile(path.join(workspace, 'm.txt'), 'side\n', 'utf8');
    expect((await api(server, '/api/git/stage', { method: 'POST', body: { paths: ['m.txt'] } })).status).toBe(200);
    expect((await api(server, '/api/git/commit', { method: 'POST', body: { message: 'side change' } })).status).toBe(200);

    expect((await api(server, '/api/git/branch/switch', { method: 'POST', body: { name: 'main' } })).status).toBe(200);
    await writeFile(path.join(workspace, 'm.txt'), 'main\n', 'utf8');
    expect((await api(server, '/api/git/stage', { method: 'POST', body: { paths: ['m.txt'] } })).status).toBe(200);
    expect((await api(server, '/api/git/commit', { method: 'POST', body: { message: 'main change' } })).status).toBe(200);

    const conflicted = await api(server, '/api/git/merge', { method: 'POST', body: { source: 'side' } });
    expect(conflicted.status).toBe(200);
    expect(conflicted.body.ok).toBe(true);
    expect(conflicted.body.conflict).toBe(true);
    expect(conflicted.body.state.operation).toMatchObject({ kind: 'merge', inProgress: true });
    expect(conflicted.body.state.counts.conflicted).toBe(1);

    const state = await api(server, '/api/git/state');
    expect(state.body.operation.kind).toBe('merge');
    expect(state.body.files.find((file: any) => file.path === 'm.txt').conflicted).toBe(true);

    const unresolved = await api(server, '/api/git/continue', { method: 'POST', body: {} });
    expect(unresolved.status).toBe(200);
    expect(unresolved.body.conflict).toBe(true);
    expect(unresolved.body.state.operation.kind).toBe('merge');

    await writeFile(path.join(workspace, 'm.txt'), 'resolved\n', 'utf8');
    expect((await api(server, '/api/git/stage', { method: 'POST', body: { paths: ['m.txt'] } })).status).toBe(200);
    const continued = await api(server, '/api/git/continue', { method: 'POST', body: {} });
    expect(continued.status).toBe(200);
    expect(continued.body.conflict).toBeUndefined();
    expect(continued.body.state.operation).toBeNull();

    const history = await api(server, '/api/git/log?scope=current');
    expect(history.body.commits[0].parents).toHaveLength(2);

    const noOperation = await api(server, '/api/git/continue', { method: 'POST', body: {} });
    expect(noOperation.status).toBe(409);
    expect(noOperation.body).toMatchObject({ ok: false, code: 'no_operation' });

    expect(server.audit.list({ action: 'git.merge' }).some((operation) => operation.status === 'succeeded')).toBe(true);
    expect(server.audit.list({ action: 'git.continue' }).length).toBeGreaterThanOrEqual(3);
    expect(server.audit.list({ action: 'git.branch.create' })).toHaveLength(1);
  });
});
