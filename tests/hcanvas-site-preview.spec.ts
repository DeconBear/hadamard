import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { listHcSiteDaemons, stopHcSiteDaemon } from '../src/hcanvas/siteDaemon.js';

const roots: string[] = [];
let server: HcServer | null = null;
let configHome = '';
const original = { config: process.env.HCANVAS_CONFIG_HOME, home: process.env.HCANVAS_HOME, hadamard: process.env.HADAMARD_HOME };

async function launch() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-site-preview-route-'));
  roots.push(workspace);
  configHome = path.join(workspace, '.config');
  process.env.HCANVAS_CONFIG_HOME = configHome;
  process.env.HCANVAS_HOME = path.join(workspace, '.home');
  process.env.HADAMARD_HOME = process.env.HCANVAS_HOME;
  server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
  const base = server.url.replace(/\/$/, '');
  const request = async (method: string, pathname: string, body?: Record<string, unknown>) => {
    const response = await fetch(base + pathname, {
      method,
      headers: { 'x-hcanvas-token': server!.token, ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  };
  const state = await request('GET', '/api/state');
  return { request, docId: state.body.active.docId as string, workspace };
}

afterEach(async () => {
  await server?.close().catch(() => undefined);
  server = null;
  if (configHome) {
    process.env.HCANVAS_CONFIG_HOME = configHome;
    for (const site of await listHcSiteDaemons().catch(() => [])) await stopHcSiteDaemon({ id: site.id }, { force: true }).catch(() => undefined);
  }
  for (const [key, value] of Object.entries(original)) {
    const envKey = key === 'config' ? 'HCANVAS_CONFIG_HOME' : key === 'home' ? 'HCANVAS_HOME' : 'HADAMARD_HOME';
    if (value === undefined) delete process.env[envKey]; else process.env[envKey] = value;
  }
  configHome = '';
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('hcanvas site preview HTTP routes', () => {
  it('exports, serves, reuses and stops a real static website', async () => {
    const { request, docId, workspace } = await launch();
    expect((await request('GET', '/api/site-preview?docId=' + docId)).body.site).toBeNull();
    const started = await request('POST', '/api/site-preview', { docId, port: 0 });
    expect(started.status).toBe(200);
    expect(started.body).toMatchObject({ ok: true, format: 'site', alreadyRunning: false });
    expect(started.body.site).toMatchObject({ host: '127.0.0.1', auth: false, alive: true, healthy: true, status: 'running' });
    expect(started.body.site.password).toBeUndefined();
    expect(started.body.site.urls).toContain(started.body.site.url);
    expect((await stat(started.body.entryPath)).isFile()).toBe(true);
    expect(started.body.path).toBe(path.join(workspace, 'exports', started.body.path.split(path.sep).at(-1)!));
    expect(started.body.path).toContain(docId + '-site');
    const response = await fetch(started.body.site.url);
    expect(response.status).toBe(200);
    expect(await (await fetch(started.body.site.url + 'data.js')).text()).toContain('window.__HC_SITE__');
    expect((await fetch(started.body.site.url + 'api/kernels')).status).toBe(404);

    const reused = await request('POST', '/api/site-preview', { docId, port: started.body.site.port });
    expect(reused.body).toMatchObject({ alreadyRunning: true });
    expect(reused.body.site.id).toBe(started.body.site.id);
    const status = await request('GET', '/api/site-preview?docId=' + docId);
    expect(status.body.site.id).toBe(started.body.site.id);

    const stopped = await request('DELETE', '/api/site-preview', { docId });
    expect(stopped.body.site).toMatchObject({ status: 'stopped', alive: false });
    await expect(fetch(started.body.site.url)).rejects.toThrow();
    const again = await request('DELETE', '/api/site-preview', { docId });
    expect(again.body).toMatchObject({ ok: true, alreadyStopped: true });
  }, 60_000);

  it('supports LAN URLs, password login and secure-cookie configuration', async () => {
    const { request, docId } = await launch();
    const started = await request('POST', '/api/site-preview', { docId, host: '0.0.0.0', port: 0, auth: true, password: 'preview-test-pass', secureCookie: true });
    expect(started.status).toBe(200);
    expect(started.body.site).toMatchObject({ host: '0.0.0.0', auth: true, secureCookie: true, healthy: true });
    expect(started.body.site.urls).toContain(started.body.site.url);
    expect(JSON.stringify(started.body)).not.toContain('preview-test-pass');
    const unauthorized = await fetch(started.body.site.url, { redirect: 'manual' });
    expect(unauthorized.status).toBe(303);
    expect(unauthorized.headers.get('location')).toContain('/login');
    const form = new URLSearchParams({ password: 'preview-test-pass', next: '/' });
    const login = await fetch(started.body.site.url + 'login', { method: 'POST', body: form, redirect: 'manual' });
    expect(login.status).toBe(303);
    const setCookie = login.headers.get('set-cookie') || '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Secure');
    const authenticated = await fetch(started.body.site.url, { headers: { cookie: setCookie.split(';')[0]! } });
    expect(authenticated.status).toBe(200);
    expect(await (await fetch(started.body.site.url + 'data.js', { headers: { cookie: setCookie.split(';')[0]! } })).text()).toContain('window.__HC_SITE__');
    const refreshed = await request('POST', '/api/site-preview', { docId, host: '0.0.0.0', port: started.body.site.port, auth: true, password: '', secureCookie: true });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body).toMatchObject({ alreadyRunning: true });
    expect(refreshed.body.site.id).toBe(started.body.site.id);
    const audit = await request('GET', '/api/audit/operations?limit=50');
    expect(JSON.stringify(audit.body)).not.toContain('preview-test-pass');
    await request('DELETE', '/api/site-preview', { docId });
  }, 60_000);

  it('validates input and prevents configuration changes while running', async () => {
    const { request, docId } = await launch();
    expect((await request('POST', '/api/site-preview', { docId, auth: true, password: 'short' })).status).toBe(400);
    expect((await request('POST', '/api/site-preview', { docId, host: 'example.com' })).status).toBe(400);
    expect((await request('POST', '/api/site-preview', { docId, port: -1 })).status).toBe(400);
    expect((await request('POST', '/api/site-preview', { docId, secureCookie: true })).status).toBe(400);
    expect((await request('GET', '/api/site-preview?docId=' + docId)).body.site).toBeNull();
    const started = await request('POST', '/api/site-preview', { docId, port: 0 });
    const port = started.body.site.port === 65535 ? 0 : started.body.site.port + 1;
    const changed = await request('POST', '/api/site-preview', { docId, port });
    expect(changed.status).toBe(400);
    expect(changed.body.error).toContain('Stop the current website');
    await request('DELETE', '/api/site-preview', { docId });
  }, 60_000);
});
