import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface HcSiteAuthOptions {
  password: string;
  sessionTtlSec?: number;
  secureCookie?: boolean;
  instanceId?: string;
}

interface SessionRecord {
  expiresAt: number;
}

interface FailureRecord {
  count: number;
  windowStartedAt: number;
  blockedUntil: number;
}

export interface HcSiteAuth {
  readonly cookieName: string;
  authenticate(req: IncomingMessage): boolean;
  handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>;
}

const SESSION_DEFAULT_SECONDS = 12 * 60 * 60;
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_BLOCK_MS = 60_000;
const LOGIN_MAX_FAILURES = 5;
const MAX_LOGIN_BODY = 8 * 1024;

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function safeNext(value: unknown): string {
  const next = typeof value === 'string' ? value.trim() : '';
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\') || /[\u0000-\u001f\u007f]/u.test(next)) return '/';
  return next.slice(0, 1000);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

function loginPage(next: string, error = ''): string {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>Hcanvas · Sign in</title>' +
    '<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#eef1f6;color:#1c2430;font:14px/1.5 Inter,ui-sans-serif,system-ui,sans-serif}main{width:min(400px,calc(100vw - 36px));padding:30px;background:#fff;border:1px solid #dfe4ec;border-radius:16px;box-shadow:0 18px 50px rgba(15,23,42,.12)}.brand{color:#5b5bd6;font-size:10px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}h1{margin:8px 0 6px;font-size:23px;letter-spacing:-.02em}p{margin:0 0 20px;color:#667085;font-size:13px}label{display:block;margin-bottom:7px;font-weight:600;font-size:12px}input{width:100%;height:42px;padding:0 12px;border:1px solid #cfd7e3;border-radius:9px;font:inherit;outline:none}input:focus{border-color:#5b5bd6;box-shadow:0 0 0 3px #ecebff}button{width:100%;height:42px;margin-top:16px;border:0;border-radius:9px;background:#5b5bd6;color:#fff;font:600 14px Inter,sans-serif;cursor:pointer}button:hover{background:#4b4bc4}.error{padding:9px 11px;margin:0 0 14px;border-radius:8px;background:#fff1f0;color:#b42318;font-size:12px}small{display:block;margin-top:18px;color:#98a2b3;font-size:11px;line-height:1.5}</style></head>' +
    '<body><main><div class="brand">Hcanvas</div><h1>Sign in</h1><p>This static site is password protected.</p>' +
    (error ? '<div class="error" role="alert">' + escapeHtml(error) + '</div>' : '') +
    '<form method="post" action="/login"><input type="hidden" name="next" value="' + escapeHtml(next) + '"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required autofocus><button type="submit">Sign in</button></form>' +
    '<small>Read-only site. No editor or code execution APIs are available.</small></main></body></html>';
}

async function readLoginBody(req: IncomingMessage): Promise<URLSearchParams> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_LOGIN_BODY) throw new Error('Login request is too large.');
    chunks.push(buffer);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

export function createHcSiteAuth(options: HcSiteAuthOptions): HcSiteAuth {
  if (typeof options.password !== 'string' || options.password.length < 8) throw new Error('Site password must contain at least 8 characters.');
  const salt = randomBytes(16);
  const passwordHash = scryptSync(options.password, salt, 64);
  options.password = '';
  const ttlMs = Math.max(60, Math.min(30 * 24 * 60 * 60, options.sessionTtlSec ?? SESSION_DEFAULT_SECONDS)) * 1000;
  const sessions = new Map<string, SessionRecord>();
  const failures = new Map<string, FailureRecord>();
  const cookieName = 'hc_site_session_' + (options.instanceId ? options.instanceId.replace(/[^A-Za-z0-9_-]/g, '').slice(-24) : randomBytes(8).toString('hex'));
  const identityHeaders = options.instanceId ? { 'x-hcanvas-site-id': options.instanceId } : {};
  const secure = options.secureCookie === true;

  function sessionToken(req: IncomingMessage): string | null {
    const token = parseCookies(req.headers.cookie)[cookieName];
    if (!token) return null;
    const key = tokenHash(token);
    const session = sessions.get(key);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) { sessions.delete(key); return null; }
    return token;
  }

  function authenticate(req: IncomingMessage): boolean {
    return sessionToken(req) !== null;
  }

  function cookie(token: string, maxAge: number): string {
    return cookieName + '=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + Math.max(0, Math.floor(maxAge)) + (secure ? '; Secure' : '');
  }

  function send(res: ServerResponse, req: IncomingMessage, status: number, body: string, headers: Record<string, string> = {}): void {
    const data = Buffer.from(body, 'utf8');
    res.writeHead(status, {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': String(data.byteLength),
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      ...identityHeaders,
      ...headers,
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  }

  function sendLogin(res: ServerResponse, req: IncomingMessage, next: string, status = 200, error = '', extraHeaders: Record<string, string> = {}): void {
    const html = loginPage(next, error);
    send(res, req, status, html, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      ...extraHeaders,
    });
  }

  function redirect(res: ServerResponse, req: IncomingMessage, location: string, headers: Record<string, string> = {}): void {
    send(res, req, 303, 'See Other', { location, ...headers });
  }

  function failureKey(req: IncomingMessage): string {
    return String(req.socket.remoteAddress || 'local');
  }

  function blockedFor(key: string): number {
    const entry = failures.get(key);
    if (!entry) return 0;
    if (entry.blockedUntil > Date.now()) return Math.max(1, Math.ceil((entry.blockedUntil - Date.now()) / 1000));
    if (Date.now() - entry.windowStartedAt > LOGIN_WINDOW_MS) { failures.delete(key); return 0; }
    return 0;
  }

  function recordFailure(key: string): void {
    const now = Date.now();
    const previous = failures.get(key);
    const entry = previous && now - previous.windowStartedAt <= LOGIN_WINDOW_MS
      ? previous
      : { count: 0, windowStartedAt: now, blockedUntil: 0 };
    entry.count += 1;
    if (entry.count >= LOGIN_MAX_FAILURES) entry.blockedUntil = now + LOGIN_BLOCK_MS;
    failures.set(key, entry);
    if (failures.size > 1000) {
      for (const [ip, item] of failures) if (item.blockedUntil < now && now - item.windowStartedAt > LOGIN_WINDOW_MS) failures.delete(ip);
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const method = req.method || 'GET';
    const pathname = url.pathname;
    const next = safeNext(url.searchParams.get('next') || '/');
    if ((method === 'GET' || method === 'HEAD') && pathname === '/login') {
      if (authenticate(req)) redirect(res, req, next);
      else sendLogin(res, req, next);
      return true;
    }
    if (method === 'POST' && pathname === '/login') {
      const key = failureKey(req);
      const blocked = blockedFor(key);
      if (blocked) {
        sendLogin(res, req, next, 429, 'Too many attempts. Try again later.', { 'retry-after': String(blocked) });
        return true;
      }
      let form: URLSearchParams;
      try { form = await readLoginBody(req); }
      catch { sendLogin(res, req, next, 400, 'Invalid login request.'); return true; }
      const target = safeNext(form.get('next') || '/');
      const candidate = String(form.get('password') || '');
      let valid = false;
      try {
        const candidateHash = scryptSync(candidate, salt, 64);
        valid = timingSafeEqual(candidateHash, passwordHash);
      } catch { valid = false; }
      if (!valid) {
        recordFailure(key);
        sendLogin(res, req, target, 401, 'Invalid password.');
        return true;
      }
      failures.delete(key);
      const token = randomBytes(32).toString('base64url');
      sessions.set(tokenHash(token), { expiresAt: Date.now() + ttlMs });
      if (sessions.size > 5000) {
        for (const [hash, session] of sessions) if (session.expiresAt <= Date.now()) sessions.delete(hash);
      }
      redirect(res, req, target, { 'set-cookie': cookie(token, ttlMs / 1000) });
      return true;
    }
    if (method === 'POST' && pathname === '/logout') {
      const token = sessionToken(req);
      if (token) sessions.delete(tokenHash(token));
      redirect(res, req, '/login', { 'set-cookie': cookie('', 0) });
      return true;
    }
    if (authenticate(req)) return false;
    if ((method === 'GET' || method === 'HEAD') && (pathname === '/' || pathname === '/index.html')) {
      redirect(res, req, '/login?next=' + encodeURIComponent(pathname === '/index.html' ? '/index.html' : '/'));
      return true;
    }
    send(res, req, 401, 'Authentication required');
    return true;
  }

  return { cookieName, authenticate, handle };
}
