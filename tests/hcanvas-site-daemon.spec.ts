import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  hcSiteWorkerInvocation,
  hcanvasSiteServiceDir,
  isHcSiteProcessAlive,
  listHcSiteDaemons,
  readHcSiteDaemonLogs,
  restartHcSiteDaemon,
  startHcSiteDaemon,
  stopHcSiteDaemon,
} from '../src/hcanvas/siteDaemon.js';

const roots: string[] = [];
const pids = new Set<number>();
const originalConfigHome = process.env.HCANVAS_CONFIG_HOME;
const root = process.cwd();
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'src', 'hcanvas', 'cli.ts');

afterEach(async () => {
  for (const pid of pids) {
    if (!isHcSiteProcessAlive(pid)) continue;
    try { process.kill(pid, 'SIGTERM'); } catch { /* best effort */ }
  }
  pids.clear();
  await new Promise(resolve => setTimeout(resolve, 100));
  await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
  if (originalConfigHome === undefined) delete process.env.HCANVAS_CONFIG_HOME;
  else process.env.HCANVAS_CONFIG_HOME = originalConfigHome;
});

async function fixture(prefix = 'hcanvas-daemon-'): Promise<{ root: string; siteDir: string; configHome: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  const siteDir = path.join(dir, 'site');
  const configHome = path.join(dir, 'config');
  await mkdir(siteDir, { recursive: true });
  await writeFile(path.join(siteDir, 'index.html'), '<!doctype html><title>Daemon fixture</title><h1>Detached site OK</h1>', 'utf8');
  process.env.HCANVAS_CONFIG_HOME = configHome;
  return { root: dir, siteDir, configHome };
}

async function waitFor(predicate: () => boolean | Promise<boolean>, timeout = 6000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error('Timed out waiting for condition');
}

async function runCli(args: string[], configHome: string): Promise<{ code: number | null; stdout: string; stderr: string; payload: any }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, cli, ...args], {
      cwd: root,
      env: { ...process.env, HCANVAS_CONFIG_HOME: configHome },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timeout: ' + args.join(' ') + '\n' + stdout + '\n' + stderr)); }, 45_000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', reject);
    child.once('exit', code => {
      clearTimeout(timer);
      let payload: any = null;
      for (const line of stdout.trim().split(/\r?\n/u).reverse()) {
        try { payload = JSON.parse(line); break; } catch { /* next line */ }
      }
      resolve({ code, stdout, stderr, payload });
    });
  });
}

describe('hcanvas managed background static sites', () => {
  it('starts, reuses, restarts, stops and reports a real detached process with logs', async () => {
    const { siteDir, configHome } = await fixture();
    const started = await startHcSiteDaemon({ target: siteDir, port: 0 });
    const first = started.site;
    pids.add(first.pid);
    expect(started.alreadyRunning).toBe(false);
    expect(first.id).toMatch(/^site_/);
    expect(first.pid).toBeGreaterThan(0);
    expect(first.pid).not.toBe(process.pid);
    expect(first.status).toBe('running');
    expect(first.healthy).toBe(true);
    expect(first.alive).toBe(true);
    expect(first.port).toBeGreaterThan(0);
    expect(first.url).toContain('127.0.0.1:' + first.port);
    expect(first.outLog).toContain(configHome);
    expect(first.errLog).toContain(configHome);
    const response = await fetch(first.url);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-hcanvas-site-id')).toBe(first.id);
    expect(await response.text()).toContain('Detached site OK');
    expect((await fetch(first.url, { method: 'POST', body: 'x' })).status).toBe(405);
    expect((await fetch(first.url + 'api/kernels')).status).toBe(404);
    expect((await fetch(first.url + '..%2f..%2fsecret')).status).toBe(404);

    const reused = await startHcSiteDaemon({ target: siteDir, port: first.port });
    expect(reused.alreadyRunning).toBe(true);
    expect(reused.site.id).toBe(first.id);
    expect(reused.site.pid).toBe(first.pid);

    const listed = await listHcSiteDaemons({ port: first.port });
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: first.id, status: 'running', healthy: true });
    const initialLogs = await readHcSiteDaemonLogs({ id: first.id }, 20);
    expect(initialLogs.stdout).toContain('static-readonly-background');
    expect(initialLogs.outLog).toBe(first.outLog);
    const state = JSON.parse(await readFile(path.join(hcanvasSiteServiceDir(), first.id + '.json'), 'utf8'));
    expect(state).toMatchObject({ id: first.id, pid: first.pid, status: 'running', target: siteDir });

    const restarted = await restartHcSiteDaemon({ id: first.id });
    pids.add(restarted.site.pid);
    expect(restarted.site.id).toBe(first.id);
    expect(restarted.site.pid).not.toBe(first.pid);
    expect(restarted.site.status).toBe('running');
    expect(restarted.site.restartedAt).toBeTruthy();
    expect(restarted.site.createdAt).toBe(first.createdAt);
    expect((await fetch(restarted.site.url)).headers.get('x-hcanvas-site-id')).toBe(first.id);

    const stopped = await stopHcSiteDaemon({ id: first.id });
    expect(stopped.status).toBe('stopped');
    await waitFor(() => !isHcSiteProcessAlive(restarted.site.pid));
    const afterStop = await listHcSiteDaemons({ id: first.id });
    expect(afterStop[0]).toMatchObject({ status: 'stopped', alive: false, healthy: false });
    await expect(fetch(restarted.site.url)).rejects.toThrow();

    const restartedAfterStop = await restartHcSiteDaemon({ id: first.id });
    pids.add(restartedAfterStop.site.pid);
    expect(restartedAfterStop.site.status).toBe('running');
    await stopHcSiteDaemon({ id: first.id });
  }, 60_000);

  it('marks an unexpectedly terminated worker as exited and reports port conflicts', async () => {
    const { siteDir } = await fixture('hcanvas-daemon-exit-');
    const started = await startHcSiteDaemon({ target: siteDir, port: 0 });
    pids.add(started.site.pid);
    process.kill(started.site.pid, 'SIGTERM');
    await waitFor(() => !isHcSiteProcessAlive(started.site.pid));
    const records = await listHcSiteDaemons({ id: started.site.id });
    expect(records[0]).toMatchObject({ status: 'exited', alive: false, healthy: false });
    expect(records[0]?.stoppedAt).toBeTruthy();

    const running = await startHcSiteDaemon({ target: siteDir, port: 0 });
    pids.add(running.site.pid);
    await expect(startHcSiteDaemon({ target: siteDir, port: running.site.port })).resolves.toMatchObject({ alreadyRunning: true });
    const otherDir = path.join(path.dirname(siteDir), 'other-site');
    await mkdir(otherDir);
    await writeFile(path.join(otherDir, 'index.html'), '<h1>Other</h1>', 'utf8');
    await expect(startHcSiteDaemon({ target: otherDir, port: running.site.port })).rejects.toThrow(/already used by managed site|already in use/i);
    await stopHcSiteDaemon({ id: running.site.id });
  }, 60_000);

  it('keeps serving after the CLI exits and supports status/logs/restart/stop offline', async () => {
    const { siteDir, configHome } = await fixture('hcanvas-daemon-cli-');
    const started = await runCli(['site', 'start', siteDir, '--port', '0'], configHome);
    expect(started.code).toBe(0);
    expect(started.payload).toMatchObject({ ok: true, background: true, alreadyRunning: false });
    const site = started.payload.site;
    pids.add(site.pid);
    expect(site.status).toBe('running');
    expect(site.pid).not.toBe(process.pid);
    const response = await fetch(site.url);
    expect(response.status).toBe(200);
    expect(response.headers.get('x-hcanvas-site-id')).toBe(site.id);
    expect(await response.text()).toContain('Detached site OK');

    const status = await runCli(['site', 'status', site.id], configHome);
    expect(status.code).toBe(0);
    expect(status.payload.site).toMatchObject({ id: site.id, status: 'running', alive: true, healthy: true });
    const logs = await runCli(['site', 'logs', site.id, '--lines', '10'], configHome);
    expect(logs.code).toBe(0);
    expect(logs.payload.stdout).toContain('static-readonly-background');
    const restarted = await runCli(['site', 'restart', site.id], configHome);
    expect(restarted.code).toBe(0);
    expect(restarted.payload.site.id).toBe(site.id);
    expect(restarted.payload.site.pid).not.toBe(site.pid);
    pids.add(restarted.payload.site.pid);
    expect((await fetch(restarted.payload.site.url)).status).toBe(200);
    const stopped = await runCli(['site', 'stop', site.id], configHome);
    expect(stopped.code).toBe(0);
    expect(stopped.payload.site.status).toBe('stopped');
    await waitFor(() => !isHcSiteProcessAlive(restarted.payload.site.pid));
    const finalStatus = await runCli(['site', 'status', site.id], configHome);
    expect(finalStatus.payload.site.status).toBe('stopped');
  }, 90_000);

  it('uses the Hcanvas CLI with Node semantics for Electron desktop workers', () => {
    const invocation = hcSiteWorkerInvocation('site_demo', { electron: true, entry: path.join(root, 'dist', 'hcanvas-node', 'hcanvas', 'electronMain.js') });
    expect(invocation.electron).toBe(true);
    expect(invocation.command).toBe(process.execPath);
    expect(invocation.args[1]).toBe(path.join(root, 'src', 'hcanvas', 'cli.ts'));
    expect(invocation.args.slice(2)).toEqual(['site', 'worker', '--id', 'site_demo']);
  });

  it('resolves the compiled desktop CLI beside the daemon module', () => {
    const invocation = hcSiteWorkerInvocation('site_demo', { electron: true, own: path.join(root, 'dist', 'hcanvas-node', 'hcanvas', 'siteDaemon.js') });
    expect(invocation.args[0]).toBe(path.join(root, 'dist', 'hcanvas-node', 'hcanvas', 'cli.js'));
    expect(invocation.args.slice(1)).toEqual(['site', 'worker', '--id', 'site_demo']);
  });
});
