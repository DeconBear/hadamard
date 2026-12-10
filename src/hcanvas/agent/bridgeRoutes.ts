import type { IncomingMessage, ServerResponse } from 'node:http';
import { HcAgentRequestError, type HcAgentRequestBroker } from './requestBroker.js';
import type { HcAgentWindowResult } from './agentProtocol.js';
import { parseAgentTarget } from './targetTypes.js';

interface BridgeRouteDeps {
  broker: HcAgentRequestBroker;
  json: (res: ServerResponse, status: number, payload: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
}

export async function handleHcanvasBridgeRoutes(pathname: string, req: IncomingMessage, url: URL, res: ServerResponse, deps: BridgeRouteDeps): Promise<boolean> {
  const { broker, json } = deps;
  if (pathname === '/api/agent/windows' && req.method === 'GET') {
    json(res, 200, { ok: true, windows: broker.listWindows() });
    return true;
  }
  if (pathname === '/api/agent/events' && req.method === 'GET') {
    const disconnect = broker.connect(String(url.searchParams.get('session') || ''), (event, payload) => {
      res.write('event: ' + event + '\ndata: ' + JSON.stringify(payload) + '\n\n');
    });
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write('event: hello\ndata: ' + JSON.stringify({ ok: true, session: url.searchParams.get('session') }) + '\n\n');
    const timer = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(timer); disconnect(); });
    return true;
  }
  if (pathname === '/api/agent/requests' && req.method === 'GET') {
    json(res, 200, { ok: true, requests: broker.listRequests() });
    return true;
  }
  if (pathname === '/api/agent/requests' && req.method === 'POST') {
    const body = await deps.readBody(req);
    const session = typeof body.session === 'string' ? body.session : undefined;
    const timeoutMs = typeof body.timeoutMs === 'number' ? body.timeoutMs : 20000;
    let target;
    try { target = body.target === undefined ? undefined : parseAgentTarget(body.target); }
    catch (error) { throw new HcAgentRequestError('invalid_target', error instanceof Error ? error.message : String(error), 400); }
    const activate = body.activate === true;
    if (body.kind === 'tree') {
      const tree = body.tree && typeof body.tree === 'object' && !Array.isArray(body.tree) ? body.tree : {};
      json(res, 200, await broker.request({ kind: 'tree', session, timeoutMs, tree, activate, ...(target ? { target } : {}) }));
      return true;
    }
    if (body.kind !== 'run') throw new HcAgentRequestError('invalid_request', 'Agent request kind must be tree or run.', 400);
    json(res, 200, await broker.request({ kind: 'run', session, timeoutMs, code: String(body.code || ''), selectionId: typeof body.selectionId === 'string' ? body.selectionId : undefined, activate, ...(target ? { target } : {}) }));
    return true;
  }
  if (pathname === '/api/agent/results' && req.method === 'POST') {
    const body = await deps.readBody(req);
    const accepted = broker.complete(body as unknown as HcAgentWindowResult);
    json(res, 200, { ok: true, accepted, duplicate: !accepted });
    return true;
  }
  const match = pathname.match(/^\/api\/agent\/requests\/(agent_[A-Za-z0-9-]+)$/u);
  if (match && req.method === 'DELETE') {
    const body = await deps.readBody(req);
    if (!broker.cancel(match[1]!, typeof body.session === 'string' ? body.session : undefined)) throw new HcAgentRequestError('request_not_found', 'Agent request is unknown or already settled: ' + match[1], 404);
    json(res, 200, { ok: true, requestId: match[1], cancelled: true });
    return true;
  }
  return false;
}
