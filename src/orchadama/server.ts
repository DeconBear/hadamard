import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { OrchadamaParseError, OrchadamaValidationError } from './core/diagnostics.js';
import { parseOrchadama, serializeOrchadama } from './core/dsl.js';
import { importLegacyOrchadamaContent, LegacyImportError } from './core/legacy.js';
import { resolveOrchadamaDataRoot } from './dataRoot.js';
import { OrchadamaStore, OrchadamaStoreError, ORCHADAMA_MAX_SOURCE_BYTES } from './store.js';
import { ORCHADAMA_VERSION } from './version.js';

const MAX_BODY_BYTES = 1024 * 1024;
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export interface OrchadamaServerOptions {
  dataRoot?: string;
  host?: string;
  port?: number;
  staticDir?: string;
  token?: string;
}

export interface RunningOrchadamaServer {
  url: string;
  token: string;
  store: OrchadamaStore;
  close(): Promise<void>;
}

function defaultStaticDir(): string {
  const candidates = [
    path.resolve(moduleDir, '..'),
    path.resolve(moduleDir, '..', '..', 'dist', 'orchadama'),
  ];
  return candidates.find(candidate => existsSync(path.join(candidate, 'index.html')))
    ?? path.resolve(moduleDir, '..', '..', 'dist', 'orchadama');
}

function send(res: http.ServerResponse, status: number, body: string, type = 'application/json; charset=utf-8'): void {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function json(res: http.ServerResponse, status: number, value: unknown): void {
  send(res, status, JSON.stringify(value));
}

async function readJson(req: http.IncomingMessage): Promise<unknown> {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    req.resume();
    throw new OrchadamaStoreError('INVALID_DOCUMENT', 'Request body exceeds 1 MiB.');
  }
  const chunks: Buffer[] = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > MAX_BODY_BYTES) tooLarge = true;
    else chunks.push(buffer);
  }
  if (tooLarge) throw new OrchadamaStoreError('INVALID_DOCUMENT', 'Request body exceeds 1 MiB.');
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function safeBootConfig(token: string): string {
  return JSON.stringify({ token, apiBase: '/api' })
    .replace(/</gu, '\\u003c')
    .replace(/\u2028/gu, '\\u2028')
    .replace(/\u2029/gu, '\\u2029');
}

export async function startOrchadamaServer(options: OrchadamaServerOptions = {}): Promise<RunningOrchadamaServer> {
  const host = options.host ?? '127.0.0.1';
  if (host !== '127.0.0.1' && host !== 'localhost') throw new Error('orchadama v1 serves loopback only.');
  const store = new OrchadamaStore(options.dataRoot ?? resolveOrchadamaDataRoot());
  const token = options.token ?? randomUUID() + randomUUID();
  const staticDir = path.resolve(options.staticDir ?? defaultStaticDir());
  let port = options.port ?? 4188;

  const server = http.createServer(async (req, res) => {
    const expectedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
    if (!req.headers.host || !expectedHosts.has(req.headers.host.toLowerCase())) {
      json(res, 403, { ok: false, error: 'Invalid Host header.' });
      return;
    }
    const origin = req.headers.origin;
    if (origin) {
      try {
        const parsed = new URL(origin);
        if (parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(parsed.hostname)
          || Number(parsed.port || 80) !== port) throw new Error('invalid');
      } catch {
        json(res, 403, { ok: false, error: 'Invalid Origin header.' });
        return;
      }
    }

    const pathname = new URL(req.url ?? '/', `http://${req.headers.host}`).pathname;
    if (pathname === '/api/health' && req.method === 'GET') {
      json(res, 200, { ok: true, app: 'orchadama', version: ORCHADAMA_VERSION, features: { canvas: true, testRun: true } });
      return;
    }
    if (pathname === '/boot.js' && req.method === 'GET') {
      send(res, 200, `window.__ORCHADAMA_CONFIG__=${safeBootConfig(token)};`, 'text/javascript; charset=utf-8');
      return;
    }
    if (pathname === '/' || pathname === '/index.html') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'Method not allowed.' }); return; }
      try {
        const html = await readFile(path.join(staticDir, 'index.html'), 'utf8');
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'",
        });
        res.end(html);
      } catch {
        json(res, 503, { ok: false, error: 'orchadama browser assets are missing. Run npm run build:orchadama.' });
      }
      return;
    }
    if (pathname === '/assets/app.js' || pathname === '/assets/app.css') {
      if (req.method !== 'GET') { json(res, 405, { ok: false, error: 'Method not allowed.' }); return; }
      try {
        const body = await readFile(path.join(staticDir, pathname));
        res.writeHead(200, {
          'content-type': pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        });
        res.end(body);
      } catch {
        json(res, 404, { ok: false, error: 'Asset not found.' });
      }
      return;
    }

    if (pathname.startsWith('/api/') && req.headers['x-orchadama-token'] !== token) {
      json(res, 401, { ok: false, error: 'A valid orchadama token is required.' });
      return;
    }
    try {
      if (pathname === '/api/document' && req.method === 'GET') {
        json(res, 200, { ok: true, document: await store.read() });
        return;
      }
      if (pathname === '/api/import' && req.method === 'POST') {
        const body = await readJson(req) as Record<string, unknown>;
        if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.content !== 'string' || typeof body.fileName !== 'string') {
          json(res, 400, { ok: false, error: 'baseRevision, fileName and content are required.' });
          return;
        }
        const imported = importLegacyOrchadamaContent(body.content, path.basename(body.fileName).slice(0, 120));
        const document = await store.update({
          baseRevision: body.baseRevision as number,
          source: serializeOrchadama(imported.document),
          layout: imported.layout as unknown as Record<string, unknown>,
        });
        json(res, 200, { ok: true, document, report: { warnings: imported.warnings } });
        return;
      }
      if (pathname === '/api/document' && req.method === 'PUT') {
        if (!String(req.headers['content-type'] ?? '').toLowerCase().startsWith('application/json')) {
          json(res, 415, { ok: false, error: 'application/json is required.' });
          return;
        }
        const body = await readJson(req) as Record<string, unknown>;
        if (!body || typeof body !== 'object' || Array.isArray(body)
          || !body.layout || typeof body.layout !== 'object' || Array.isArray(body.layout)) {
          json(res, 400, { ok: false, error: 'baseRevision, source and a layout object are required.' });
          return;
        }
        try {
          parseOrchadama(body.source as string);
        } catch (error) {
          if (error instanceof OrchadamaParseError || error instanceof OrchadamaValidationError) {
            json(res, 400, { ok: false, code: 'DSL_INVALID', error: error.message, diagnostics: error.diagnostics });
            return;
          }
          throw error;
        }
        const document = await store.update({
          baseRevision: body.baseRevision as number,
          source: body.source as string,
          layout: body.layout as Record<string, unknown>,
        });
        json(res, 200, { ok: true, document });
        return;
      }
      json(res, 404, { ok: false, error: 'Not found.' });
    } catch (error) {
      if (error instanceof OrchadamaStoreError) {
        const status = error.code === 'REVISION_CONFLICT' ? 409 : error.code === 'CORRUPT_DOCUMENT' ? 422 : 400;
        json(res, status, { ok: false, code: error.code, error: error.message });
      } else if (error instanceof LegacyImportError) {
        json(res, 400, { ok: false, code: error.code, error: error.message });
      } else if (error instanceof OrchadamaValidationError) {
        json(res, 400, { ok: false, code: 'DSL_INVALID', error: error.message, diagnostics: error.diagnostics });
      } else if (error instanceof SyntaxError) {
        json(res, 400, { ok: false, error: 'Invalid JSON body.' });
      } else {
        json(res, 500, { ok: false, error: 'Internal orchadama server error.' });
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 4188, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('orchadama did not bind a TCP port.');
  port = address.port;
  await store.read();
  return {
    url: `http://${host}:${port}/`,
    token,
    store,
    close: async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    },
  };
}

export { ORCHADAMA_MAX_SOURCE_BYTES };
