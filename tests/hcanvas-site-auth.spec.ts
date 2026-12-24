import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  isHcSiteProcessAlive,
  listHcSiteDaemons,
  readHcSiteDaemonLogs,
  restartHcSiteDaemon,
  startHcSiteDaemon,
  stopHcSiteDaemon,
} from '../src/hcanvas/siteDaemon.js';
import { startHcSiteServer, type HcSiteServer } from '../src/hcanvas/siteServer.js';

const PASSWORD = 'test-only-password-123';
const roots: string[] = [];
const servers: HcSiteServer[] = [];
const pids = new Set<number>();
const originalConfigHome = process.env.HCANVAS_CONFIG_HOME;
const originalPassword = process.env.HCANVAS_SITE_PASSWORD;
const root = process.cwd();
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'src', 'hcanvas', 'cli.ts');

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  for (const pid of pids) {
    if (!isHcSiteProcessAlive(pid)) continue;
    try { process.kill(pid, 'SIGTERM'); } catch { /* best effort */ }
  }
  pids.clear();
  await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
  if (originalConfigHome === undefined) delete process.env.HCANVAS_CONFIG_HOME;
  else process.env.HCANVAS_CONFIG_HOME = originalConfigHome;
  if (originalPassword === undefined) delete process.env.HCANVAS_SITE_PASSWORD;
  else process.env.HCANVAS_SITE_PASSWORD = originalPassword;
});

async function fixture(prefix = 'hcanvas-auth-'): Promise<{ root: string; siteDir: string; configHome: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  const siteDir = path.join(dir, 'site');
  const configHome = path.join(dir, 'config');
  await mkdir(siteDir, { recursive: true });
  await writeFile(path.join(siteDir, 'index.html'), '<!doctype html><html><head><title>Protected</title></head><body><h1>Protected content</h1><script src="viewer.js"></script></body></html>', 'utf8');
  await writeFile(path.join(siteDir, 'viewer.css'), 'body{color:#123}', 'utf8');
  await writeFile(path.join(siteDir, 'viewer.js'), 'console.log("protected");', 'utf8');
  process.env.HCANVAS_CONFIG_HOME = configHome;
  return { root: dir, siteDir, configHome };
}

async function login(url: string, password = PASSWORD, next = '/', cookie?: string): Promise<Response> {
  return fetch(url + 'login', {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
    body: new URLSearchParams({ password, next }).toString(),
  });
}

function sessionCookie(response: Response): string {
  const value = response.headers.get('set-cookie') || '';
  return value.split(';')[0] || '';
}

async function runCli(args: string[], configHome: string, password?: string): Promise<{ code: number | null; stdout: string; stderr: string; payload: any }> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, HCANVAS_CONFIG_HOME: configHome } as NodeJS.ProcessEnv;
    delete env.HCANVAS_SITE_PASSWORD;
    if (password !== undefined) env.HCANVAS_SITE_PASSWORD = password;
    const child = spawn(process.execPath, [tsx, cli, ...args], { cwd: root, env, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timeout')); }, 45_000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', reject);
    child.once('exit', code => {
      clearTimeout(timer);
      let payload: any = null;
      for (const line of stdout.trim().split(/\r?\n/u).reverse()) {
        try { payload = JSON.parse(line); break; } catch { /* next */ }
      }
      resolve({ code, stdout, stderr, payload });
    });
  });
}

describe('hcanvas static site password authentication', () => {
  it('protects pages and assets, creates an HttpOnly session and logs out', async () => {
    const { siteDir } = await fixture();
    const server = await startHcSiteServer(siteDir, { port: 0, instanceId: 'site_testauth', auth: { password: PASSWORD } });
    servers.push(server);
    expect(server.authEnabled).toBe(true);
    const base = server.url;

    const anonymous = await fetch(base, { redirect: 'manual' });
    expect(anonymous.status).toBe(303);
    expect(anonymous.headers.get('location')).toBe('/login?next=%2F');
    expect(anonymous.headers.get('x-hcanvas-site-id')).toBe('site_testauth');
    expect((await fetch(base + 'viewer.css')).status).toBe(401);
    expect((await fetch(base + 'api/kernels')).status).toBe(401);
    const loginForm = await fetch(base + 'login');
    expect(loginForm.status).toBe(200);
    expect(await loginForm.text()).toContain('This static site is password protected');

    const wrong = await login(base, 'wrong-password');
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).toContain('Invalid password');
    const success = await login(base);
    expect(success.status).toBe(303);
    expect(success.headers.get('location')).toBe('/');
    const setCookie = success.headers.get('set-cookie') || '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toContain('Max-Age=');
    expect(setCookie).not.toContain('Secure');
    expect(setCookie).not.toContain(PASSWORD);
    const cookie = sessionCookie(success);
    expect(cookie).toContain('hc_site_session_');

    const protectedPage = await fetch(base, { headers: { cookie } });
    expect(protectedPage.status).toBe(200);
    expect(await protectedPage.text()).toContain('<meta name="hc-site-auth" content="1">');
    expect((await fetch(base + 'viewer.css', { headers: { cookie } })).status).toBe(200);
    expect((await fetch(base + 'api/kernels', { headers: { cookie } })).status).toBe(404);
    expect((await fetch(base + 'api/kernels', { method: 'POST', headers: { cookie } })).status).toBe(405);
    expect((await fetch(base, { method: 'HEAD', headers: { cookie } })).status).toBe(200);

    const logout = await fetch(base + 'logout', { method: 'POST', headers: { cookie }, redirect: 'manual' });
    expect(logout.status).toBe(303);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect((await fetch(base, { headers: { cookie }, redirect: 'manual' })).status).toBe(303);
  }, 30_000);

  it('sanitizes login redirects, rate-limits failures and supports Secure cookies', async () => {
    const { siteDir } = await fixture('hcanvas-auth-rate-');
    const server = await startHcSiteServer(siteDir, { port: 0, auth: { password: PASSWORD, secureCookie: true } });
    servers.push(server);
    const base = server.url;
    const redirected = await login(base, PASSWORD, 'https://evil.example/phish');
    expect(redirected.status).toBe(303);
    expect(redirected.headers.get('location')).toBe('/');
    expect(redirected.headers.get('set-cookie')).toContain('; Secure');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await login(base, 'bad-password-' + attempt);
      expect(response.status).toBe(401);
    }
    const blocked = await login(base, PASSWORD);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(await blocked.text()).toContain('Too many attempts');
  }, 30_000);

  it('keeps plaintext passwords out of background state and requires reauthentication on restart', async () => {
    const { siteDir, configHome } = await fixture('hcanvas-auth-daemon-');
    const started = await startHcSiteDaemon({ target: siteDir, port: 0, auth: true, password: PASSWORD });
    const site = started.site;
    pids.add(site.pid);
    expect(site.auth).toBe(true);
    expect(site.secureCookie).toBe(false);
    expect((await listHcSiteDaemons({ id: site.id }))[0]).toMatchObject({ status: 'running', healthy: true, auth: true });
    const success = await login(site.url);
    const cookie = sessionCookie(success);
    expect(success.status).toBe(303);
    expect((await fetch(site.url, { headers: { cookie } })).status).toBe(200);

    await expect(restartHcSiteDaemon({ id: site.id })).rejects.toThrow(/password is required/i);
    const restarted = await restartHcSiteDaemon({ id: site.id }, { password: PASSWORD });
    pids.add(restarted.site.pid);
    expect(restarted.site.auth).toBe(true);
    expect(restarted.site.pid).not.toBe(site.pid);
    expect((await fetch(site.url, { headers: { cookie }, redirect: 'manual' })).status).toBe(303);
    const secondLogin = await login(site.url);
    expect(secondLogin.status).toBe(303);
    expect((await fetch(site.url, { headers: { cookie: sessionCookie(secondLogin) } })).status).toBe(200);

    const stateRaw = await readFile(path.join(configHome, 'site-services', site.id + '.json'), 'utf8');
    expect(stateRaw).toContain('"auth": true');
    expect(stateRaw).not.toContain(PASSWORD);
    const logs = await readHcSiteDaemonLogs({ id: site.id }, 100);
    expect(logs.stdout).not.toContain(PASSWORD);
    expect(logs.stderr).not.toContain(PASSWORD);
    await stopHcSiteDaemon({ id: site.id });
  }, 60_000);

  it('passes CLI --auth secrets through the environment without logging them', async () => {
    const { siteDir, configHome } = await fixture('hcanvas-auth-cli-');
    const started = await runCli(['site', 'start', siteDir, '--port', '0', '--auth'], configHome, PASSWORD);
    expect(started.code).toBe(0);
    expect(started.stdout).not.toContain(PASSWORD);
    expect(started.stderr).not.toContain(PASSWORD);
    const site = started.payload.site;
    pids.add(site.pid);
    expect(site.auth).toBe(true);
    const success = await login(site.url);
    expect(success.status).toBe(303);
    expect((await fetch(site.url, { headers: { cookie: sessionCookie(success) } })).status).toBe(200);
    const restarted = await runCli(['site', 'restart', site.id], configHome, PASSWORD);
    expect(restarted.code).toBe(0);
    expect(restarted.stdout).not.toContain(PASSWORD);
    pids.add(restarted.payload.site.pid);
    const stopped = await runCli(['site', 'stop', site.id], configHome);
    expect(stopped.code).toBe(0);
  }, 90_000);

  it('rejects --auth without an interactive password or environment secret', async () => {
    const { siteDir, configHome } = await fixture('hcanvas-auth-missing-');
    const result = await runCli(['site', 'start', siteDir, '--port', '0', '--auth'], configHome);
    expect(result.code).toBe(1);
    expect(result.stdout + result.stderr).toContain('interactive terminal or HCANVAS_SITE_PASSWORD');
    expect(result.stdout).not.toContain(PASSWORD);
  }, 30_000);
});
