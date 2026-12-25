import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { createHcSiteAuth, type HcSiteAuthOptions } from './siteAuth.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.pdf': 'application/pdf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
};

export interface HcSiteServer {
  url: string;
  urls: string[];
  port: number;
  host: string;
  path: string;
  root: string;
  singleFile: boolean;
  authEnabled: boolean;
  close(): Promise<void>;
}

export interface HcSiteServerOptions {
  port?: number;
  host?: string;
  /** Managed background instance identity returned in a response header for safe PID reconciliation. */
  instanceId?: string;
  /** Optional form-login authentication. The plaintext password is cleared from this object at startup. */
  auth?: HcSiteAuthOptions;
}

function mimeFor(filePath: string): string {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function lanUrls(port: number): string[] {
  const urls: string[] = [];
  const interfaces = networkInterfaces();
  for (const list of Object.values(interfaces)) {
    for (const entry of list || []) {
      if (entry.family === 'IPv4' && !entry.internal) urls.push('http://' + entry.address + ':' + port + '/');
    }
  }
  return urls;
}

export function hcSiteUrls(host: string, port: number): string[] {
  const loopback = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host === '::1' ? '[::1]' : host;
  const url = 'http://' + loopback + ':' + port + '/';
  return [url, ...(host === '0.0.0.0' || host === '::' ? lanUrls(port) : [])];
}

/** Serves a directory site bundle or a single-file site HTML read-only over local HTTP. No APIs, no writes, no kernels. */
export async function startHcSiteServer(target: string, options: HcSiteServerOptions = {}): Promise<HcSiteServer> {
  const resolvedTarget = path.resolve(target);
  const info = await stat(resolvedTarget).catch(() => null);
  if (!info) throw new Error('Static site path not found: ' + resolvedTarget);
  const singleFile = !info.isDirectory();
  if (singleFile && !/\.html?$/iu.test(resolvedTarget)) throw new Error('Static site target must be a site directory or an .html file: ' + resolvedTarget);
  const root = singleFile ? path.dirname(resolvedTarget) : resolvedTarget;
  if (!singleFile) {
    const indexInfo = await stat(path.join(resolvedTarget, 'index.html')).catch(() => null);
    if (!indexInfo?.isFile()) throw new Error('Static site directory has no index.html: ' + resolvedTarget);
  }
  const host = options.host || '127.0.0.1';
  const portRequested = options.port ?? 0;
  const auth = options.auth ? createHcSiteAuth({ ...options.auth, instanceId: options.auth.instanceId || options.instanceId }) : null;
  if (options.auth) options.auth.password = '';

  const sendText = (res: ServerResponse, status: number, message: string, extraHeaders: Record<string, string> = {}): void => {
    const body = Buffer.from(message + '\n', 'utf8');
    res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'content-length': String(body.byteLength), 'x-content-type-options': 'nosniff', ...(options.instanceId ? { 'x-hcanvas-site-id': options.instanceId } : {}), ...extraHeaders });
    res.end(body);
  };

  const resolveFile = (rawPathname: string): string | null => {
    if (singleFile) return rawPathname === '/' || rawPathname === '/index.html' ? resolvedTarget : null;
    const relative = rawPathname.replace(/^\/+/, '');
    const candidate = path.resolve(root, relative || 'index.html');
    if (candidate !== root && !candidate.startsWith(root + path.sep)) return null;
    return candidate;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method || 'GET';
    let parsed: URL;
    try { parsed = new URL(req.url || '/', 'http://127.0.0.1'); }
    catch { sendText(res, 400, 'Bad Request'); return; }
    if (auth && await auth.handle(req, res, parsed)) return;
    if (method !== 'GET' && method !== 'HEAD') {
      sendText(res, 405, 'Method Not Allowed', { allow: 'GET, HEAD' });
      return;
    }
    let pathname: string;
    try { pathname = decodeURIComponent(parsed.pathname); }
    catch { sendText(res, 400, 'Bad Request'); return; }
    if (pathname.includes('\0')) { sendText(res, 400, 'Bad Request'); return; }
    let filePath = resolveFile(pathname);
    if (!filePath) { sendText(res, 404, 'Not Found'); return; }
    let fileInfo = await stat(filePath).catch(() => null);
    if (fileInfo?.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
      fileInfo = await stat(filePath).catch(() => null);
    }
    if (!fileInfo?.isFile()) { sendText(res, 404, 'Not Found'); return; }
    const headers: Record<string, string> = {
      'content-type': mimeFor(filePath),
      'content-length': String(fileInfo.size),
      'cache-control': 'no-cache',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...(options.instanceId ? { 'x-hcanvas-site-id': options.instanceId } : {}),
    };
    let indexBody: Buffer | null = null;
    const isIndexFile = filePath === (singleFile ? resolvedTarget : path.join(root, 'index.html'));
    if (auth && isIndexFile) {
      const raw = await readFile(filePath, 'utf8');
      const marker = '<meta name="hc-site-auth" content="1">';
      const injected = /<head(?:\s[^>]*)?>/iu.test(raw) ? raw.replace(/<head(?:\s[^>]*)?>/iu, match => match + marker) : marker + raw;
      indexBody = Buffer.from(injected, 'utf8');
      headers['content-length'] = String(indexBody.byteLength);
      headers['cache-control'] = 'no-store';
    }
    res.writeHead(200, headers);
    if (method === 'HEAD') { res.end(); return; }
    if (indexBody) { res.end(indexBody); return; }
    await new Promise<void>(resolve => {
      const stream = createReadStream(filePath);
      stream.on('error', () => { if (!res.destroyed) res.destroy(); resolve(); });
      stream.on('end', () => resolve());
      res.on('close', () => resolve());
      stream.pipe(res);
    });
  };

  const server = createServer((req, res) => {
    void handle(req, res).catch(error => {
      if (!res.headersSent) sendText(res, 500, 'Internal Server Error');
      else if (!res.destroyed) res.destroy();
      void error;
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(portRequested, host, () => { server.off('error', reject); resolve(); });
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : portRequested;
  const urls = hcSiteUrls(host, port);
  const url = urls[0]!;
  return {
    url, urls, port, host, path: resolvedTarget, root, singleFile, authEnabled: Boolean(auth),
    close: () => new Promise<void>(resolve => { server.close(() => resolve()); if (typeof server.closeAllConnections === 'function') server.closeAllConnections(); }),
  };
}
