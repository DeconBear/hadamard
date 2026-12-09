import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';

const temps: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});
async function start(): Promise<HcServer> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-audit-http-'));
  temps.push(root);
  const server = await startHcanvasServer({ workspace: path.join(root, 'workspace'), runtimeConfigHome: path.join(root, 'config'), port: 0 });
  servers.push(server);
  return server;
}
async function call<T>(server: HcServer, route: string, init: RequestInit = {}, source = 'cli'): Promise<T> {
  const response = await fetch(server.url.replace(/\/$/, '') + route, {
    ...init,
    headers: {
      'x-hcanvas-token': server.token,
      'content-type': 'application/json',
      'x-hcanvas-client': source,
      'x-hcanvas-actor': source,
      'x-hcanvas-request-id': 'req_integration1234',
      ...(init.headers || {}),
    },
  });
  const payload = await response.json() as T;
  if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { payload });
  return payload;
}

describe('Hcanvas HTTP operation audit', () => {
  it('records CLI and GUI operations, safe arguments, revisions and conflicts', async () => {
    const server = await start();
    const state = await call<{ active: { docId: string } }>(server, '/api/state');
    const docId = state.active.docId;
    const applied = await call<{ doc: { revision: number } }>(server, '/api/docs/' + docId + '/apply', {
      method: 'POST',
      body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'update_page', pageId: 'page_missing', patch: { name: 'private name' } }], prompt: 'do not log' }),
    }).catch(error => {
      expect(error.payload).toBeDefined();
      return null;
    });
    expect(applied).toBeNull();
    const read = await call<{ doc: { revision: number; pages: Array<{ id: string }> } }>(server, '/api/docs/' + docId, {}, 'gui');
    const pageId = read.doc.pages[0]!.id;
    await call(server, '/api/docs/' + docId + '/apply', {
      method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'update_page', pageId, patch: { name: 'Audited' } }] }),
    });
    const stale = await fetch(server.url + 'api/docs/' + docId + '/apply', {
      method: 'POST', headers: { 'x-hcanvas-token': server.token, 'content-type': 'application/json', 'x-hcanvas-client': 'cli' },
      body: JSON.stringify({ baseRevision: 0, ops: [] }),
    });
    expect(stale.status).toBe(409);
    const appliedOperations = server.audit.list({ action: 'document.apply' });
    expect(appliedOperations).toHaveLength(3);
    expect(appliedOperations.some(operation => operation.status === 'succeeded' && operation.resultRevision === 1 && operation.baseRevision === 0)).toBe(true);
    expect(appliedOperations.some(operation => operation.status === 'failed' && operation.errorCode === 'revision_conflict')).toBe(true);
    expect(JSON.stringify(appliedOperations)).not.toContain('private');
    expect(server.audit.list({ source: 'gui', action: 'document.read' })).toHaveLength(1);
    const success = appliedOperations.find(operation => operation.status === 'succeeded')!;
    const detail = await call<{ operation: { operationId: string }; events: unknown[] }>(server, '/api/audit/operations/' + success.operationId);
    expect(detail.operation.operationId).toBe(success.operationId);
    expect(detail.events).toHaveLength(2);
    const exported = await call<{ operations: unknown[] }>(server, '/api/audit/export?action=document.apply');
    expect(exported.operations).toHaveLength(3);
  });

  it('records unauthorized requests without storing the supplied token', async () => {
    const server = await start();
    const response = await fetch(server.url + 'api/state?token=very-secret-token');
    expect(response.status).toBe(401);
    const denied = server.audit.list({ action: 'security.unauthorized' });
    expect(denied).toHaveLength(1);
    expect(JSON.stringify(denied)).not.toContain('very-secret-token');
  });

  it('records Bridge tree completion and timeout without duplicating window callbacks', async () => {
    const server = await start();
    const events = await fetch(server.url + 'api/agent/events?session=session_audit', { headers: { 'x-hcanvas-token': server.token } });
    const reader = events.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const next = async (): Promise<any> => {
      for (;;) {
        const boundary = buffer.indexOf('\n\n');
        if (boundary >= 0) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const data = block.split(/\r?\n/u).find(line => line.startsWith('data: '));
          if (data) return JSON.parse(data.slice(6));
        }
        const chunk = await reader.read();
        if (chunk.done) throw new Error('Agent event stream ended');
        buffer += decoder.decode(chunk.value, { stream: true });
      }
    };
    try {
      await next();
      const pending = call<{ ok: boolean }>(server, '/api/agent/requests', { method: 'POST', body: JSON.stringify({ kind: 'tree', session: 'session_audit', tree: {} }) });
      const request = await next();
      await call(server, '/api/agent/results', { method: 'POST', body: JSON.stringify({ requestId: request.requestId, session: 'session_audit', ok: true, result: { nodes: [] }, audit: [] }) }, 'gui');
      expect((await pending).ok).toBe(true);
      const timedOut = call(server, '/api/agent/requests', { method: 'POST', body: JSON.stringify({ kind: 'tree', session: 'session_audit', timeoutMs: 100, tree: {} }) });
      await next();
      await expect(timedOut).rejects.toMatchObject({ payload: { code: 'agent_timeout' } });
      const operations = server.audit.list({ action: 'agent.tree' });
      expect(operations.some(operation => operation.status === 'succeeded')).toBe(true);
      expect(operations.some(operation => operation.status === 'failed' && operation.errorCode === 'agent_timeout')).toBe(true);
      expect(server.audit.list({ action: 'agent.result' })).toHaveLength(0);
    } finally {
      await reader.cancel();
    }
  });
});
