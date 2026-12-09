import type { IncomingMessage, ServerResponse } from 'node:http';
import { HcNotFoundError } from '../store.js';
import { isHcAuditSource, isHcAuditStatus, type HcAuditQuery } from './contracts.js';
import type { HcanvasAuditStore } from './store.js';

function query(url: URL): HcAuditQuery {
  return {
    ...(isHcAuditSource(url.searchParams.get('source')) ? { source: url.searchParams.get('source') as HcAuditQuery['source'] } : {}),
    ...(isHcAuditStatus(url.searchParams.get('status')) ? { status: url.searchParams.get('status') as HcAuditQuery['status'] } : {}),
    ...(url.searchParams.get('action') ? { action: url.searchParams.get('action')! } : {}),
    ...(url.searchParams.get('docId') ? { docId: url.searchParams.get('docId')! } : {}),
    ...(url.searchParams.get('taskId') ? { taskId: url.searchParams.get('taskId')! } : {}),
    ...(url.searchParams.get('after') ? { after: url.searchParams.get('after')! } : {}),
    ...(url.searchParams.get('limit') ? { limit: Number(url.searchParams.get('limit')) } : {}),
  };
}

export function handleHcanvasAuditRoutes(input: { pathname: string; req: IncomingMessage; url: URL; res: ServerResponse; audit: HcanvasAuditStore; json: (res: ServerResponse, status: number, payload: unknown) => void }): boolean {
  const { pathname, req, url, res, audit, json } = input;
  if (pathname === '/api/audit/operations' && req.method === 'GET') {
    json(res, 200, { ok: true, operations: audit.list(query(url)) });
    return true;
  }
  if (pathname === '/api/audit/export' && req.method === 'GET') {
    json(res, 200, { ok: true, operations: audit.export(query(url)) });
    return true;
  }
  const match = pathname.match(/^\/api\/audit\/operations\/(op_[A-Za-z0-9]+)$/u);
  if (match && req.method === 'GET') {
    const operation = audit.get(match[1]!);
    if (!operation) throw new HcNotFoundError('Audit operation not found: ' + match[1]);
    json(res, 200, { ok: true, operation, events: audit.listEvents(operation.operationId) });
    return true;
  }
  return false;
}
