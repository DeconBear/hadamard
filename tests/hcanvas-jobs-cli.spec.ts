import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';

const root = process.cwd();
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'src', 'hcanvas', 'cli.ts');
const roots: string[] = [];
const servers: HcServer[] = [];
const targets: Server[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(targets.splice(0).map(server => new Promise<void>(resolve => { server.close(() => resolve()); })));
  await Promise.all(roots.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function run(args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; stdout: string; stderr: string; payload: any }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, cli, ...args], { cwd: root, env: { ...process.env, ...env }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timeout\n' + stdout + '\n' + stderr)); }, 45_000);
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

async function fixture(): Promise<{ server: HcServer; target: Server; targetUrl: string; targetHits: string[]; docId: string; pageId: string; configHome: string }> {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-jobs-cli-'));
  roots.push(workspace);
  const configHome = path.join(workspace, 'config');
  const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
  servers.push(server);
  const state = await (await fetch(server.url.replace(/\/$/, '') + '/api/state', { headers: { 'x-hcanvas-token': server.token } })).json() as { active: { docId: string; pageId: string } };
  const targetHits: string[] = [];
  const target = createServer((req, res) => {
    targetHits.push(req.url || '');
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  });
  targets.push(target);
  await new Promise<void>(resolve => target.listen(0, '127.0.0.1', resolve));
  const address = target.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { server, target, targetUrl: 'http://127.0.0.1:' + port, targetHits, docId: state.active.docId, pageId: state.active.pageId, configHome };
}

describe('hcanvas jobs add URL routing', () => {
  it('treats jobs add --url as the fetched target, not the Hcanvas service address', async () => {
    const { server, targetUrl, targetHits, docId, pageId, configHome } = await fixture();
    const result = await run([
      'jobs', 'add', '--url', targetUrl + '/target-one', '--doc', docId, '--page', pageId,
      '--name', 'URL conflict regression', '--interval', '3600', '--allow-private',
    ], { HCANVAS_URL: server.url, HCANVAS_TOKEN: server.token, HCANVAS_CONFIG_HOME: configHome });
    expect(result.code).toBe(0);
    expect(result.stdout + result.stderr).not.toContain('fetch failed');
    expect(result.payload.job).toMatchObject({ name: 'URL conflict regression', url: targetUrl + '/target-one', target: { docId, pageId } });
    expect(targetHits).toEqual([]);
    const jobs = await (await fetch(server.url.replace(/\/$/, '') + '/api/jobs', { headers: { 'x-hcanvas-token': server.token } })).json() as { jobs: Array<{ id: string; url: string }> };
    expect(jobs.jobs.some(job => job.id === result.payload.job.id && job.url === targetUrl + '/target-one')).toBe(true);
  }, 60_000);

  it('supports an explicit --service-url while preserving --url for non-add commands', async () => {
    const { server, targetUrl, targetHits, docId, pageId, configHome } = await fixture();
    const env: NodeJS.ProcessEnv = { HCANVAS_CONFIG_HOME: configHome };
    delete env.HCANVAS_URL;
    delete env.HCANVAS_TOKEN;
    const added = await run([
      'jobs', 'add', '--url', targetUrl + '/target-two', '--service-url', server.url, '--token', server.token,
      '--doc', docId, '--page', pageId, '--interval', '3600', '--allow-private',
    ], env);
    expect(added.code).toBe(0);
    expect(added.payload.job.url).toBe(targetUrl + '/target-two');
    expect(targetHits).toEqual([]);
    const listed = await run(['jobs', 'list', '--url', server.url, '--token', server.token], env);
    expect(listed.code).toBe(0);
    expect(listed.payload.jobs.some((job: { id: string }) => job.id === added.payload.job.id)).toBe(true);
  }, 60_000);
});
