import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, openSync } from 'node:fs';
import { mkdir, open, readFile, readdir, rename, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hcanvasConfigDir } from './dataRoot.js';
import { startHcSiteServer } from './siteServer.js';

export type HcSiteDaemonStatus = 'starting' | 'running' | 'stopped' | 'exited' | 'unreachable';

export interface HcSiteDaemonRecord {
  version: 1;
  id: string;
  target: string;
  host: string;
  port: number;
  url: string;
  pid: number;
  status: HcSiteDaemonStatus;
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  restartedAt?: string;
  stoppedAt?: string;
  lastError?: string;
  exitCode?: number | null;
  outLog: string;
  errLog: string;
  singleFile: boolean;
  auth: boolean;
  secureCookie: boolean;
}

export interface HcSiteDaemonStatusRecord extends HcSiteDaemonRecord {
  alive: boolean;
  healthy: boolean;
  uptimeSec: number | null;
}

export interface HcSiteDaemonSelector {
  id?: string;
  port?: number;
  target?: string;
}

export interface HcSiteDaemonStartOptions {
  target: string;
  host?: string;
  port?: number;
  auth?: boolean;
  /** Passed only through the child environment; never written to state, argv or logs. */
  password?: string;
  secureCookie?: boolean;
  /** Internal: reuse an instance id and its logs during restart. */
  reuseId?: string;
  createdAt?: string;
  restartedAt?: string;
  waitMs?: number;
}

export interface HcSiteDaemonStartResult {
  site: HcSiteDaemonStatusRecord;
  alreadyRunning: boolean;
}

const START_TIMEOUT_MS = 12_000;
const STOP_TIMEOUT_MS = 5_000;
const HEALTH_TIMEOUT_MS = 900;
const LOG_TAIL_BYTES = 256 * 1024;

function nowIso(): string {
  return new Date().toISOString();
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function safeId(value: string): boolean {
  return /^site_[A-Za-z0-9_-]{1,80}$/u.test(value);
}

export function hcanvasSiteServiceDir(): string {
  return path.join(hcanvasConfigDir(), 'site-services');
}

function recordPath(id: string): string {
  if (!safeId(id)) throw new Error('Invalid site service id: ' + id);
  return path.join(hcanvasSiteServiceDir(), id + '.json');
}

function logPaths(id: string): { outLog: string; errLog: string } {
  return {
    outLog: path.join(hcanvasSiteServiceDir(), id + '.out.log'),
    errLog: path.join(hcanvasSiteServiceDir(), id + '.err.log'),
  };
}

async function atomicWrite(filePath: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const temporary = filePath + '.' + process.pid + '.' + randomUUID().slice(0, 8) + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try { await rename(temporary, filePath); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw error;
      await delay(20 * (attempt + 1));
    }
  }
  await writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

async function readRecord(id: string): Promise<HcSiteDaemonRecord> {
  const raw = await readFile(recordPath(id), 'utf8');
  const record = JSON.parse(raw) as HcSiteDaemonRecord;
  if (record.version !== 1 || record.id !== id) throw new Error('Invalid site service state: ' + id);
  return record;
}

async function updateRecord(id: string, patch: Partial<HcSiteDaemonRecord>): Promise<HcSiteDaemonRecord> {
  const current = await readRecord(id);
  const next: HcSiteDaemonRecord = { ...current, ...patch, id, version: 1, updatedAt: nowIso() };
  await atomicWrite(recordPath(id), next);
  return next;
}

async function listRecords(): Promise<HcSiteDaemonRecord[]> {
  const directory = hcanvasSiteServiceDir();
  const names = await readdir(directory).catch(() => [] as string[]);
  const records: HcSiteDaemonRecord[] = [];
  for (const name of names.filter(item => /^site_[A-Za-z0-9_-]+\.json$/u.test(item)).sort()) {
    const id = name.slice(0, -5);
    try { records.push(await readRecord(id)); } catch { /* ignore a partially replaced/corrupt state file */ }
  }
  return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function isHcSiteProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM'; }
}

async function probeSite(record: HcSiteDaemonRecord): Promise<{ healthy: boolean; error?: string }> {
  if (!record.url) return { healthy: false, error: 'Site service has no URL yet.' };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const response = await fetch(record.url, { method: 'HEAD', signal: controller.signal, redirect: 'manual' });
    const identity = response.headers.get('x-hcanvas-site-id');
    if (response.status < 500 && identity === record.id) return { healthy: true };
    return { healthy: false, error: 'Port ' + record.port + ' did not return the expected site instance identity.' };
  } catch (error) {
    return { healthy: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function refreshRecord(record: HcSiteDaemonRecord, probe = true): Promise<HcSiteDaemonStatusRecord> {
  const alive = isHcSiteProcessAlive(record.pid);
  let status = record.status;
  let healthy = false;
  let lastError = record.lastError;
  let stoppedAt = record.stoppedAt;
  if (!alive && (status === 'starting' || status === 'running' || status === 'unreachable')) {
    status = 'exited';
    stoppedAt = stoppedAt || nowIso();
  } else if (alive && status !== 'stopped' && status !== 'exited' && probe) {
    const result = await probeSite(record);
    healthy = result.healthy;
    if (healthy) {
      status = 'running';
      lastError = undefined;
    } else {
      status = 'unreachable';
      lastError = result.error || 'Site service is not responding.';
    }
  }
  const uptimeSec = alive && record.startedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(record.startedAt)) / 1000)) : null;
  const result: HcSiteDaemonStatusRecord = { ...record, status, alive, healthy, uptimeSec, ...(lastError ? { lastError } : { lastError: undefined }), ...(stoppedAt ? { stoppedAt } : {}) };
  if (status !== record.status || lastError !== record.lastError || stoppedAt !== record.stoppedAt) {
    const saved = await updateRecord(record.id, { status, ...(lastError ? { lastError } : { lastError: undefined }), ...(stoppedAt ? { stoppedAt } : {}) });
    return { ...result, ...saved, alive, healthy, uptimeSec };
  }
  return result;
}

async function refreshAll(): Promise<HcSiteDaemonStatusRecord[]> {
  const records = await listRecords();
  const result: HcSiteDaemonStatusRecord[] = [];
  for (const record of records) result.push(await refreshRecord(record));
  return result;
}

function normalizeTarget(target: string): string {
  return path.resolve(target);
}

function sameTarget(a: string, b: string): boolean {
  const left = normalizeTarget(a);
  const right = normalizeTarget(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

async function selectOne(selector: HcSiteDaemonSelector, refresh = true): Promise<HcSiteDaemonStatusRecord> {
  const all = refresh ? await refreshAll() : (await listRecords()).map(record => ({ ...record, alive: isHcSiteProcessAlive(record.pid), healthy: false, uptimeSec: null }));
  const matches = all.filter(record => {
    if (selector.id && record.id !== selector.id) return false;
    if (selector.port !== undefined && record.port !== selector.port) return false;
    if (selector.target && !sameTarget(record.target, selector.target)) return false;
    return true;
  });
  if (!matches.length) throw new Error('No managed site service matches the requested id, port or target.');
  if (matches.length > 1) throw new Error('More than one managed site service matches; specify an instance id.');
  return matches[0]!;
}

export async function listHcSiteDaemons(selector: HcSiteDaemonSelector = {}): Promise<HcSiteDaemonStatusRecord[]> {
  const all = await refreshAll();
  return all.filter(record => {
    if (selector.id && record.id !== selector.id) return false;
    if (selector.port !== undefined && record.port !== selector.port) return false;
    if (selector.target && !sameTarget(record.target, selector.target)) return false;
    return true;
  });
}

async function assertTarget(target: string): Promise<{ singleFile: boolean }> {
  const info = await stat(target).catch(() => null);
  if (!info) throw new Error('Static site path not found: ' + target);
  if (!info.isDirectory()) {
    if (!/\.html?$/iu.test(target)) throw new Error('Static site target must be a site directory or an .html file: ' + target);
    return { singleFile: true };
  }
  const index = await stat(path.join(target, 'index.html')).catch(() => null);
  if (!index?.isFile()) throw new Error('Static site directory has no index.html: ' + target);
  return { singleFile: false };
}

async function assertPortAvailable(host: string, port: number, waitMs = 0): Promise<void> {
  if (port === 0) return;
  const deadline = Date.now() + waitMs;
  for (;;) {
    let available = false;
    await new Promise<void>((resolve, reject) => {
      const probe = createNetServer();
      probe.once('error', () => { reject(new Error('Port ' + port + ' is already in use on ' + host + '. Choose another port or stop the existing service.')); });
      probe.listen(port, host, () => { probe.close(() => { available = true; resolve(); }); });
    }).catch(error => {
      if (Date.now() >= deadline) throw error;
    });
    if (available) return;
    await delay(80);
  }
}

export function hcSiteWorkerInvocation(id: string, runtime: { entry?: string; electron?: boolean; own?: string } = {}): { command: string; args: string[]; electron: boolean } {
  const own = runtime.own || fileURLToPath(import.meta.url);
  const electron = runtime.electron ?? Boolean(process.versions.electron);
  if (own.endsWith('.ts')) {
    const tsx = createRequire(import.meta.url).resolve('tsx/cli');
    return { command: process.execPath, args: [tsx, own.replace(/siteDaemon\.ts$/u, 'cli.ts'), 'site', 'worker', '--id', id], electron };
  }
  const entry = runtime.entry || process.argv[1];
  if (!entry) throw new Error('Cannot determine the Hcanvas CLI entry for the background worker.');
  return { command: process.execPath, args: [electron ? path.join(path.dirname(own), 'cli.js') : path.resolve(entry), 'site', 'worker', '--id', id], electron };
}

function initialRecord(options: HcSiteDaemonStartOptions, id: string, target: string, singleFile: boolean): HcSiteDaemonRecord {
  const now = nowIso();
  return {
    version: 1,
    id,
    target,
    host: options.host || '127.0.0.1',
    port: options.port ?? 4320,
    url: '',
    pid: 0,
    status: 'starting',
    createdAt: options.createdAt || now,
    updatedAt: now,
    ...(options.restartedAt ? { restartedAt: options.restartedAt } : {}),
    exitCode: null,
    ...logPaths(id),
    singleFile,
    auth: options.auth === true,
    secureCookie: options.secureCookie === true,
  };
}

export async function startHcSiteDaemon(options: HcSiteDaemonStartOptions): Promise<HcSiteDaemonStartResult> {
  const target = normalizeTarget(options.target);
  const host = options.host || '127.0.0.1';
  const port = options.port ?? 4320;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port: ' + String(port));
  if (options.auth && (typeof options.password !== 'string' || options.password.length < 8)) throw new Error('Site password must contain at least 8 characters.');
  const targetInfo = await assertTarget(target);
  if (!options.reuseId) {
    const existing = (await refreshAll()).find(record => sameTarget(record.target, target) && record.host === host && record.port === port && record.alive && record.healthy);
    if (existing) {
      if (options.auth && !existing.auth) throw new Error('This site is already running without password protection. Stop it before starting with --auth.');
      return { site: existing, alreadyRunning: true };
    }
    const conflict = (await refreshAll()).find(record => record.port === port && record.alive && record.healthy && !sameTarget(record.target, target));
    if (conflict) throw new Error('Port ' + port + ' is already used by managed site ' + conflict.id + ' (' + conflict.target + ').');
  }
  await assertPortAvailable(host, port, options.reuseId ? 5000 : 0);
  const id = options.reuseId || 'site_' + randomUUID().replace(/-/g, '').slice(0, 12);
  const previous = options.reuseId ? await readRecord(id).catch(() => null) : null;
  let record = initialRecord({ ...options, host, port }, id, target, targetInfo.singleFile);
  if (previous) record.createdAt = options.createdAt || previous.createdAt;
  await atomicWrite(recordPath(id), record);
  const outFd = openSync(record.outLog, 'a');
  const errFd = openSync(record.errLog, 'a');
  try {
    const invocation = hcSiteWorkerInvocation(id);
    const childEnv: NodeJS.ProcessEnv = { ...process.env, HCANVAS_SITE_WORKER: id, HCANVAS_SITE_CONTROLLER_PID: String(process.pid) };
    if (invocation.electron) childEnv.ELECTRON_RUN_AS_NODE = '1';
    if (options.auth) childEnv.HCANVAS_SITE_PASSWORD = options.password;
    const child = spawn(invocation.command, invocation.args, {
      detached: true,
      stdio: ['ignore', outFd, errFd],
      windowsHide: true,
      cwd: process.cwd(),
      env: childEnv,
    });
    child.unref();
    record = await updateRecord(id, { pid: child.pid || 0 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await updateRecord(id, { status: 'exited', lastError: message, stoppedAt: nowIso(), exitCode: null });
    throw error;
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }

  const deadline = Date.now() + (options.waitMs ?? START_TIMEOUT_MS);
  while (Date.now() < deadline) {
    const current = await readRecord(id);
    if (current.status === 'running') {
      const healthy = await refreshRecord(current);
      if (healthy.healthy) return { site: healthy, alreadyRunning: false };
    }
    if (current.status === 'exited' || current.status === 'stopped') {
      throw new Error('Background site failed to start: ' + (current.lastError || 'worker exited before listening') + ' (logs: ' + current.errLog + ')');
    }
    if (current.pid > 0 && !isHcSiteProcessAlive(current.pid)) {
      await refreshRecord(current, false);
      throw new Error('Background site worker exited before listening (logs: ' + current.errLog + ')');
    }
    await delay(100);
  }
  const current = await readRecord(id);
  if (isHcSiteProcessAlive(current.pid)) {
    try { process.kill(current.pid, 'SIGTERM'); } catch { /* best effort */ }
  }
  await updateRecord(id, { status: 'exited', lastError: 'Timed out waiting for the background site to become ready.', stoppedAt: nowIso(), exitCode: null });
  throw new Error('Timed out waiting for the background site to become ready (logs: ' + current.errLog + ')');
}

export async function stopHcSiteDaemon(selector: HcSiteDaemonSelector, options: { force?: boolean } = {}): Promise<HcSiteDaemonStatusRecord> {
  let record = await selectOne(selector);
  if (!record.alive) {
    const stopped = await updateRecord(record.id, { status: record.status === 'exited' ? 'exited' : 'stopped', stoppedAt: record.stoppedAt || nowIso() });
    return { ...stopped, alive: false, healthy: false, uptimeSec: null };
  }
  const health = await probeSite(record);
  if (!health.healthy && !options.force) {
    await updateRecord(record.id, { status: 'unreachable', lastError: health.error || 'Cannot verify this site process.' });
    throw new Error('Cannot verify site process ' + record.id + ' (' + (health.error || 'not responding') + '). Use --force only if this PID is known to be the managed worker.');
  }
  try { process.kill(record.pid, 'SIGTERM'); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
  const deadline = Date.now() + STOP_TIMEOUT_MS;
  while (Date.now() < deadline && isHcSiteProcessAlive(record.pid)) await delay(80);
  if (isHcSiteProcessAlive(record.pid)) {
    if (!options.force) throw new Error('Site process ' + record.pid + ' did not stop within 5 seconds. Retry with --force to terminate it.');
    try { process.kill(record.pid, 'SIGKILL'); } catch { /* best effort */ }
    await delay(100);
  }
  const stopped = await updateRecord(record.id, { status: 'stopped', stoppedAt: nowIso(), lastError: undefined });
  return { ...stopped, alive: isHcSiteProcessAlive(record.pid), healthy: false, uptimeSec: null };
}

export async function restartHcSiteDaemon(selector: HcSiteDaemonSelector, options: { force?: boolean; host?: string; port?: number; password?: string; secureCookie?: boolean } = {}): Promise<HcSiteDaemonStartResult> {
  const existing = await selectOne(selector);
  if (existing.auth && !options.password) throw new Error('A password is required to restart this protected site.');
  if (existing.alive) await stopHcSiteDaemon({ id: existing.id }, { force: options.force });
  return startHcSiteDaemon({
    target: existing.target,
    host: options.host || existing.host,
    port: options.port ?? existing.port,
    auth: existing.auth,
    password: options.password,
    secureCookie: options.secureCookie ?? existing.secureCookie,
    reuseId: existing.id,
    createdAt: existing.createdAt,
    restartedAt: nowIso(),
  });
}

async function readLogTail(filePath: string, maxLines: number): Promise<string> {
  const info = await stat(filePath).catch(() => null);
  if (!info?.isFile()) return '';
  const size = Math.min(info.size, LOG_TAIL_BYTES);
  const handle = await open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(size);
    await handle.read(buffer, 0, size, Math.max(0, info.size - size));
    const lines = buffer.toString('utf8').split(/\r?\n/u);
    return lines.slice(-Math.max(1, maxLines)).join('\n');
  } finally {
    await handle.close();
  }
}

export async function readHcSiteDaemonLogs(selector: HcSiteDaemonSelector, lines = 80): Promise<{ site: HcSiteDaemonStatusRecord; outLog: string; errLog: string; stdout: string; stderr: string }> {
  const site = await selectOne(selector);
  const [stdout, stderr] = await Promise.all([readLogTail(site.outLog, lines), readLogTail(site.errLog, lines)]);
  return { site, outLog: site.outLog, errLog: site.errLog, stdout, stderr };
}

/** Entrypoint used only by the detached worker spawned by startHcSiteDaemon. */
export async function runHcSiteDaemonWorker(id: string): Promise<void> {
  if (!safeId(id)) throw new Error('A valid site worker id is required.');
  const initial = await readRecord(id);
  process.title = 'hcanvas-' + id;
  let server: Awaited<ReturnType<typeof startHcSiteServer>> | null = null;
  let settled = false;
  const shutdown = async (managed = false): Promise<void> => {
    if (settled) return;
    settled = true;
    if (server) await server.close().catch(() => undefined);
    const controllerPid = Number(process.env.HCANVAS_SITE_CONTROLLER_PID);
    const expectedStop = managed || (Number.isInteger(controllerPid) && controllerPid === process.ppid);
    await updateRecord(id, expectedStop
      ? { status: 'stopped', stoppedAt: nowIso(), exitCode: 0, lastError: undefined }
      : { status: 'exited', stoppedAt: nowIso(), exitCode: 1, lastError: 'Site worker was terminated externally.' }).catch(() => undefined);
  };
  const fail = async (error: unknown): Promise<void> => {
    if (settled) return;
    settled = true;
    const message = error instanceof Error ? error.message : String(error);
    console.error('hcanvas site worker ' + id + ': ' + message);
    if (server) await server.close().catch(() => undefined);
    await updateRecord(id, { status: 'exited', stoppedAt: nowIso(), lastError: message, exitCode: 1 }).catch(() => undefined);
    process.exitCode = 1;
  };
  process.on('uncaughtException', error => { void fail(error); });
  process.on('unhandledRejection', error => { void fail(error); });
  process.on('SIGINT', () => { void shutdown().then(() => { process.exitCode = 0; }); });
  process.on('SIGTERM', () => { void shutdown().then(() => { process.exitCode = 0; }); });
  process.on('message', (message: unknown) => {
    if (message && typeof message === 'object' && (message as { type?: string }).type === 'stop') void shutdown(true).then(() => { process.exitCode = 0; });
  });
  try {
    const password = initial.auth ? process.env.HCANVAS_SITE_PASSWORD : undefined;
    if (initial.auth && !password) throw new Error('Password is required to start this protected site.');
    try {
      server = await startHcSiteServer(initial.target, {
        host: initial.host,
        port: initial.port,
        instanceId: id,
        ...(initial.auth ? { auth: { password: password!, secureCookie: initial.secureCookie, instanceId: id } } : {}),
      });
    } finally {
      if (initial.auth) delete process.env.HCANVAS_SITE_PASSWORD;
    }
    await updateRecord(id, {
      status: 'running',
      pid: process.pid,
      url: server.url,
      port: server.port,
      startedAt: nowIso(),
      stoppedAt: undefined,
      lastError: undefined,
      exitCode: null,
    });
    console.log(JSON.stringify({ ok: true, mode: 'static-readonly-background', id, pid: process.pid, url: server.url, target: initial.target }));
    await new Promise<void>(() => undefined);
  } catch (error) {
    await fail(error);
  }
}
