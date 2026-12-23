import type { IncomingMessage, ServerResponse } from 'node:http';

export type GuiHttpMethod = 'DELETE' | 'GET' | 'POST' | 'PUT';
export type GuiHttpMatcher = string | RegExp | ((url: URL) => boolean);
export type GuiHttpHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) => void | Promise<void>;

interface GuiHttpRoute {
  method: GuiHttpMethod;
  matcher: GuiHttpMatcher;
  handler: GuiHttpHandler;
}

function matches(matcher: GuiHttpMatcher, url: URL): boolean {
  if (typeof matcher === 'string') return url.pathname === matcher;
  if (matcher instanceof RegExp) {
    matcher.lastIndex = 0;
    return matcher.test(url.pathname);
  }
  return matcher(url);
}

export class GuiHttpRouter {
  private readonly routes: GuiHttpRoute[] = [];

  route(method: GuiHttpMethod, matcher: GuiHttpMatcher, handler: GuiHttpHandler): this {
    this.routes.push({ method, matcher, handler });
    return this;
  }

  async handle(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const method = req.method?.toUpperCase();
    const route = this.routes.find(candidate =>
      candidate.method === method && matches(candidate.matcher, url),
    );
    if (!route) return false;
    await route.handler(req, res, url);
    return true;
  }
}

export function json(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

export function text(res: ServerResponse, status: number, body: string, type = 'text/plain'): void {
  res.writeHead(status, {
    'content-type': `${type}; charset=utf-8`,
    'cache-control': 'no-store',
  });
  res.end(body);
}

export function bytes(res: ServerResponse, status: number, body: Buffer, type: string): void {
  res.writeHead(status, {
    'content-type': type,
    'content-length': body.length,
    'cache-control': 'public, max-age=86400',
  });
  res.end(body);
}

export class GuiBodyLimitError extends Error {
  readonly code = 'BODY_TOO_LARGE';
  constructor(readonly limit: number) { super(`Request body exceeds ${limit} bytes.`); }
}

export async function readJson(req: IncomingMessage, maxBytes = Number.POSITIVE_INFINITY): Promise<Record<string, unknown>> {
  const declared = Number(req.headers?.['content-length'] ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) { req.resume(); throw new GuiBodyLimitError(maxBytes); }
  const chunks: Buffer[] = [];
  let total = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.length;
    if (total > maxBytes) tooLarge = true;
    else chunks.push(buffer);
  }
  if (tooLarge) throw new GuiBodyLimitError(maxBytes);
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw.trim() ? JSON.parse(raw) as Record<string, unknown> : {};
}
