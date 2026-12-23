import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import type { ModelProvider } from '../../providers-v2/index.js';
import { HarnessConflictError, HarnessNotFoundError, type HarnessTaskService } from './taskService.js';
import { HarnessWorkspaceManager } from './workspaces.js';
import type { HarnessPermissionMode, HarnessServerInfo } from './contracts.js';

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
};

export interface HarnessServerOptions {
  workspace: string;
  host?: string;
  port?: number;
  /** Root for per-workspace Harness data and the recent-workspace list (defaults under the Hadamard home). */
  dataDir?: string;
  staticDir?: string;
  token?: string;
  permissionMode?: HarnessPermissionMode;
  /** Open the last recent workspace on startup when no explicit workspace was requested. */
  preferRecentWorkspace?: boolean;
  providerModels?: string[];
  /** Test/embedding hook: deterministic model provider. */
  provider?: ModelProvider;
  providerModel?: string;
}

export interface HarnessServerHandle extends HarnessServerInfo {
  close(): Promise<void>;
}

export async function startHarnessServer(options: HarnessServerOptions): Promise<HarnessServerHandle> {
  const manager = await HarnessWorkspaceManager.open({
    initialWorkspace: options.workspace,
    ...(options.dataDir ? { dataDir: options.dataDir } : {}),
    ...(options.provider ? { provider: options.provider } : {}),
    ...(options.providerModel ? { providerModel: options.providerModel } : {}),
    ...(options.providerModels ? { providerModels: options.providerModels } : {}),
    ...(options.permissionMode ? { permissionMode: options.permissionMode } : {}),
    ...(options.preferRecentWorkspace ? { preferRecentWorkspace: true } : {}),
  });
  const initial = manager.state();
  const workspace = initial.workspace;
  const token = options.token ?? randomBytes(24).toString('hex');
  const host = options.host ?? '127.0.0.1';
  const staticDir = options.staticDir
    ?? (process.env.HADAMARD_HARNESS_STATIC_DIR ? path.resolve(process.env.HADAMARD_HARNESS_STATIC_DIR) : undefined)
    ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'harness');
  const server = createServer((req, res) => { void handle(req, res).catch(error => sendError(res, error)); });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, host, () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : options.port ?? 0;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://' + host + ':' + port);
    if (!url.pathname.startsWith('/api/')) {
      await serveStatic(url.pathname, res, staticDir);
      return;
    }
    if (url.pathname === '/api/health') {
      const state = manager.state();
      json(res, 200, { ok: true, product: 'hadamard-harness', workspace: state.workspace, model: state.defaultModel, provider: state.provider });
      return;
    }
    if (!authorized(req, url, token)) { json(res, 401, { error: 'Unauthorized', code: 'unauthorized' }); return; }
    if (req.method === 'GET' && url.pathname === '/api/state') { json(res, 200, manager.state()); return; }
    if (req.method === 'GET' && url.pathname === '/api/workspaces') {
      json(res, 200, { workspaces: manager.workspaces(), activeWorkspace: manager.workspace });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/api/workspaces/open' || url.pathname === '/api/workspaces')) {
      const body = await readJson(req);
      const state = await manager.openWorkspace(String(body.path ?? ''), { create: body.create !== false });
      json(res, 200, state);
      return;
    }
    const service = manager.service;
    if (req.method === 'GET' && url.pathname === '/api/tasks') { json(res, 200, { tasks: service.listTasks() }); return; }
    if (req.method === 'POST' && url.pathname === '/api/tasks') {
      const body = await readJson(req);
      const task = service.createTask({ goal: String(body.goal ?? ''), title: typeof body.title === 'string' ? body.title : undefined, permissionMode: body.permissionMode as HarnessPermissionMode | undefined, model: typeof body.model === 'string' ? body.model : undefined, verificationCommands: Array.isArray(body.verificationCommands) ? body.verificationCommands.filter((item): item is string => typeof item === 'string') : undefined, verificationRequired: typeof body.verificationRequired === 'boolean' ? body.verificationRequired : undefined });
      json(res, 201, task);
      return;
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts[0] === 'api' && parts[1] === 'tasks' && parts[2]) {
      const taskId = decodeURIComponent(parts[2]);
      if (parts.length === 3 && req.method === 'GET') {
        const snapshot = service.getSnapshot(taskId);
        snapshot.diff = await service.getDiff(taskId);
        snapshot.checkpoints = await service.listCheckpoints(taskId);
        json(res, 200, snapshot);
        return;
      }
      if (parts.length === 4 && parts[3] === 'events' && req.method === 'GET') {
        json(res, 200, { events: service.events(taskId, Number(url.searchParams.get('after') ?? '0') || 0) });
        return;
      }
      if (parts.length === 4 && parts[3] === 'stream' && req.method === 'GET') {
        streamEvents(req, res, service, taskId, Number(url.searchParams.get('after') ?? '0') || 0);
        return;
      }
      if (parts.length === 4 && parts[3] === 'runs' && req.method === 'POST') {
        const body = await readJson(req);
        json(res, 202, await service.startRun(taskId, typeof body.input === 'string' ? body.input : undefined, typeof body.model === 'string' ? body.model : undefined));
        return;
      }
      if (parts.length === 4 && parts[3] === 'approval' && req.method === 'POST') {
        const body = await readJson(req);
        const interruptionId = String(body.interruptionId ?? '');
        const outcome = body.outcome === 'reject' ? 'reject' : 'approve';
        json(res, 200, await service.approve(taskId, interruptionId, outcome, typeof body.reason === 'string' ? body.reason : undefined));
        return;
      }
      if (parts.length === 4 && parts[3] === 'cancel' && req.method === 'POST') { json(res, 200, await service.cancel(taskId)); return; }
      if (parts.length === 4 && parts[3] === 'resume' && req.method === 'POST') { json(res, 200, await service.resume(taskId)); return; }
      if (parts.length === 4 && parts[3] === 'retry' && req.method === 'POST') {
        const body = await readJson(req);
        json(res, 202, await service.retry(taskId, typeof body.model === 'string' ? body.model : undefined));
        return;
      }
      if (parts.length === 4 && parts[3] === 'verify' && req.method === 'POST') { json(res, 200, await service.verify(taskId)); return; }
      if (parts.length === 4 && parts[3] === 'accept' && req.method === 'POST') { json(res, 200, { task: await service.accept(taskId) }); return; }
      if (parts.length === 4 && parts[3] === 'diff' && req.method === 'GET') { json(res, 200, await service.getDiff(taskId)); return; }
      if (parts.length === 4 && parts[3] === 'checkpoints' && req.method === 'GET') { json(res, 200, { checkpoints: await service.listCheckpoints(taskId) }); return; }
      if (parts.length === 6 && parts[3] === 'checkpoints' && parts[5] === 'restore' && req.method === 'POST') {
        const body = await readJson(req);
        if (body.confirm !== true) throw new Error('Checkpoint restore requires confirm:true.');
        if (body.mode !== undefined && body.mode !== 'files') {
          json(res, 400, { error: 'Conversation restore is not available in the minimal Harness; restore files only.', code: 'conversation_restore_unsupported' });
          return;
        }
        json(res, 200, await service.restoreCheckpoint(taskId, decodeURIComponent(parts[4]!), 'files', body.acknowledgePartial === true));
        return;
      }
    }
    json(res, 404, { error: 'Not found' });
  }

  function streamEvents(req: IncomingMessage, res: ServerResponse, eventService: HarnessTaskService, taskId: string, after: number): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    res.write('retry: 1500\n\n');
    const write = (event: { seq: number; type: string; payload: unknown }): void => {
      res.write('id: ' + event.seq + '\nevent: harness\ndata: ' + JSON.stringify(event) + '\n\n');
    };
    for (const event of eventService.events(taskId, after)) write(event);
    const unsubscribe = eventService.subscribe(event => { if (event.taskId === taskId) write(event); });
    const ping = setInterval(() => { res.write('event: ping\ndata: {}\n\n'); }, 15_000);
    const cleanup = (): void => { clearInterval(ping); unsubscribe(); };
    req.on('close', cleanup);
    res.on('close', cleanup);
  }

  const close = async (): Promise<void> => {
    const closed = new Promise<void>(resolve => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
    await manager.close();
  };
  return {
    url: 'http://' + host + ':' + port + '/',
    token,
    workspace,
    model: initial.defaultModel,
    provider: initial.provider,
    close,
  };
}

function authorized(req: IncomingMessage, url: URL, token: string): boolean {
  const header = req.headers['x-harness-token'];
  const supplied = (Array.isArray(header) ? header[0] : header) ?? url.searchParams.get('token') ?? '';
  const left = Buffer.from(String(supplied));
  const right = Buffer.from(token);
  return left.length === right.length && left.equals(right);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let bytes = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.byteLength;
    if (bytes > MAX_BODY_BYTES) throw new Error('Request body is too large.');
    chunks.push(buffer);
  }
  if (!chunks.length) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch { throw new Error('Invalid JSON body.'); }
}

async function serveStatic(pathname: string, res: ServerResponse, staticDir: string): Promise<void> {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const target = path.resolve(staticDir, relative);
  if (!target.startsWith(path.resolve(staticDir) + path.sep) && target !== path.resolve(staticDir, 'index.html')) {
    json(res, 404, { error: 'Not found' });
    return;
  }
  try {
    const info = await stat(target);
    if (!info.isFile()) throw new Error('not a file');
    res.writeHead(200, { 'content-type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-cache' });
    createReadStream(target).pipe(res);
  } catch {
    if (pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Hadamard Harness</title><p>Harness UI assets are not built. Run <code>npm run build:harness</code>.</p>');
      return;
    }
    json(res, 404, { error: 'Not found' });
  }
}

function sendError(res: ServerResponse, error: unknown): void {
  if (res.headersSent) { try { res.end(); } catch { /* already closed */ } return; }
  const message = error instanceof Error ? error.message : String(error);
  const status = error instanceof HarnessNotFoundError ? 404 : error instanceof HarnessConflictError ? 409 : 500;
  json(res, status, { error: message, code: error instanceof Error ? error.name : 'ERROR' });
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

export const harnessServerMainPath = import.meta.url;
export const harnessServerMainUrl = pathToFileURL(fileURLToPath(import.meta.url)).href;
