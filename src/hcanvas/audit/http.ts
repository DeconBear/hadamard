import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HcanvasAuditStore } from './store.js';
import { isHcAuditSource, type HcAuditSource, type HcAuditTarget } from './contracts.js';
import { normalizeAuditActor, pickSafeAuditArgs, redactAuditText } from './sanitize.js';

interface HttpAuditContext {
  operationId: string;
  store: HcanvasAuditStore;
  settled: boolean;
  resultRevision?: number;
  errorCode?: string;
  errorMessage?: string;
}

const byRequest = new WeakMap<IncomingMessage, HttpAuditContext>();
const byResponse = new WeakMap<ServerResponse, HttpAuditContext>();

const GIT_HTTP_ACTIONS: Readonly<Record<string, string>> = {
  '/api/git/state': 'git.read',
  '/api/git/log': 'git.log',
  '/api/git/compare': 'git.compare',
  '/api/git/diff': 'git.diff',
  '/api/git/init': 'git.init',
  '/api/git/delete': 'git.delete',
  '/api/git/identity': 'git.identity',
  '/api/git/stage': 'git.stage',
  '/api/git/unstage': 'git.unstage',
  '/api/git/discard': 'git.discard',
  '/api/git/commit': 'git.commit',
  '/api/git/branch/create': 'git.branch.create',
  '/api/git/branch/switch': 'git.branch.switch',
  '/api/git/branch/rename': 'git.branch.rename',
  '/api/git/branch/delete': 'git.branch.delete',
  '/api/git/merge': 'git.merge',
  '/api/git/revert': 'git.revert',
  '/api/git/continue': 'git.continue',
  '/api/git/abort': 'git.abort',
  '/api/git/fetch': 'git.fetch',
  '/api/git/pull': 'git.pull',
  '/api/git/push': 'git.push',
  '/api/git/ignore': 'git.ignore',
  '/api/git/restore': 'git.restore',
};

function requestId(value: unknown): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  return typeof candidate === 'string' && /^req_[A-Za-z0-9_-]{8,80}$/u.test(candidate) ? candidate : 'req_' + randomUUID().replace(/-/g, '');
}

function source(req: IncomingMessage, pathname: string): HcAuditSource {
  const value = req.headers['x-hcanvas-client'];
  if (isHcAuditSource(value)) return value;
  if (pathname.startsWith('/api/extension')) return 'extension';
  return 'unknown';
}

function descriptor(pathname: string, method: string, url: URL, workspace: string): { action: string; target?: HcAuditTarget; safeArgs?: Record<string, unknown> } {
  const docId = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)(?:\/|$)/u)?.[1];
  const target: HcAuditTarget = { workspace, ...(docId ? { docId } : {}) };
  const pageId = url.searchParams.get('pageId') || undefined;
  const blockId = url.searchParams.get('blockId') || undefined;
  if (pageId) target.pageId = pageId;
  if (blockId) target.blockId = blockId;
  if (pathname.startsWith('/api/git/')) {
    const gitPath = url.searchParams.get('path');
    if (gitPath) target.path = redactAuditText(gitPath, 300);
  }
  const query = Object.fromEntries(url.searchParams.entries());
  const safeArgs = pickSafeAuditArgs(query, {
    format: 'string', limit: 'number', brief: 'boolean', compact: 'boolean', dryRun: 'boolean', kind: 'string',
    afterSeq: 'number', source: 'string', status: 'string', action: 'string', docId: 'string', taskId: 'string', session: 'string',
    scope: 'string', skip: 'number', mode: 'string', path: 'string', commit: 'string', base: 'string', head: 'string', full: 'boolean',
  });
  if (pathname === '/api/state') return { action: 'state.read', target, safeArgs };
  if (pathname === '/api/context') return { action: 'context.read', target, safeArgs };
  if (pathname === '/api/context/activate') return { action: 'context.activate', target, safeArgs };
  if (pathname === '/api/resolve') return { action: 'document.resolve', target, safeArgs };
  if (pathname === '/api/content/search') return { action: 'content.search', target, safeArgs };
  if (pathname === '/api/content/backlinks') return { action: 'content.backlinks', target, safeArgs };
  if (pathname === '/api/docs') return { action: method === 'POST' ? 'document.create' : 'document.list', target, safeArgs };
  if (pathname.endsWith('/apply')) return { action: 'document.apply', target, safeArgs };
  if (pathname.endsWith('/read')) return { action: url.searchParams.get('format') === 'lint' ? 'document.lint' : 'document.read', target, safeArgs };
  if (pathname.includes('/proposals')) return { action: method === 'GET' ? 'proposal.read' : 'proposal.write', target, safeArgs };
  if (pathname.includes('/annotations')) return { action: method === 'GET' ? 'annotation.read' : 'annotation.write', target, safeArgs };
  if (/^\/api\/docs\/doc_[A-Za-z0-9]+$/u.test(pathname)) return { action: method === 'DELETE' ? 'document.delete' : 'document.read', target, safeArgs };
  if (pathname === '/api/export') return { action: 'document.export', target, safeArgs };
  if (pathname === '/api/site-preview') {
    target.docId = url.searchParams.get('docId') || undefined;
    return { action: method === 'GET' ? 'site.preview.read' : method === 'DELETE' ? 'site.preview.stop' : 'site.preview.start', target, safeArgs };
  }
  if (pathname.startsWith('/api/masters')) return { action: method === 'GET' ? 'master.list' : 'master.write', target, safeArgs };
  if (pathname.startsWith('/api/sessions')) return { action: method === 'GET' ? 'session.list' : 'session.write', target, safeArgs };
  if (pathname.startsWith('/api/assets')) return { action: method === 'GET' ? 'asset.list' : 'asset.write', target, safeArgs };
  if (pathname.startsWith('/api/jobs')) return { action: method === 'GET' ? 'job.read' : pathname.endsWith('/run') ? 'job.run' : pathname.endsWith('/toggle') ? 'job.toggle' : method === 'DELETE' ? 'job.delete' : 'job.create', target, safeArgs };
  if (pathname === '/api/agent/windows') return { action: 'agent.windows', target, safeArgs };
  if (pathname === '/api/agent/requests') return { action: method === 'GET' ? 'agent.requests' : 'agent.request', target, safeArgs };
  if (pathname.startsWith('/api/agent/tasks')) return { action: method === 'GET' ? 'agent.task.read' : 'agent.task.write', target, safeArgs };
  if (pathname.startsWith('/api/audit/operations')) return { action: method === 'GET' ? 'audit.read' : 'audit.write', target, safeArgs };
  if (pathname === '/api/audit/export') return { action: 'audit.export', target, safeArgs };
  if (pathname.startsWith('/api/library')) return { action: method === 'GET' ? 'library.read' : 'library.write', target, safeArgs };
  if (pathname.startsWith('/api/settings')) return { action: method === 'GET' ? 'settings.read' : 'settings.write', target, safeArgs };
  if (pathname.startsWith('/api/files')) return { action: method === 'GET' ? 'file.read' : 'file.write', target, safeArgs };
  if (pathname.startsWith('/api/extension')) return { action: method === 'GET' ? 'extension.read' : 'extension.write', target, safeArgs };
  if (pathname.startsWith('/api/git')) {
    const mapped = GIT_HTTP_ACTIONS[pathname];
    return { action: mapped ?? (method === 'GET' ? 'git.read' : 'git.write'), target, safeArgs };
  }
  return { action: method === 'GET' ? 'api.read' : 'api.write', target, safeArgs };
}

function skip(pathname: string): boolean {
  return pathname === '/api/events' || pathname === '/api/agent/events' || pathname === '/api/agent/results' || pathname.startsWith('/api/files/raw/') || pathname.startsWith('/api/assets/raw/') || pathname.startsWith('/api/extension-views/');
}

export function beginHcanvasHttpAudit(input: { req: IncomingMessage; res: ServerResponse; store: HcanvasAuditStore; workspace: string; url: URL }): void {
  const { req, res, store, workspace, url } = input;
  const pathname = decodeURIComponent(url.pathname);
  if (skip(pathname)) return;
  const id = requestId(req.headers['x-hcanvas-request-id']);
  const description = descriptor(pathname, req.method || 'GET', url, workspace);
  const operation = store.start({
    requestId: id,
    source: source(req, pathname),
    actor: normalizeAuditActor(req.headers['x-hcanvas-actor'], source(req, pathname) === 'cli' ? 'cli' : 'local'),
    ...description,
  });
  const context: HttpAuditContext = { operationId: operation.operationId, store, settled: false };
  byRequest.set(req, context);
  byResponse.set(res, context);
  res.setHeader('x-hcanvas-request-id', id);
  const finish = (interrupted: boolean): void => {
    if (context.settled) return;
    context.settled = true;
    const failed = interrupted || res.statusCode >= 400;
    try {
      store.settle(context.operationId, interrupted ? 'interrupted' : failed ? 'failed' : 'succeeded', {
        ...(context.resultRevision !== undefined ? { resultRevision: context.resultRevision } : {}),
        ...(context.errorCode ? { errorCode: context.errorCode } : {}),
        ...(context.errorMessage ? { errorMessage: context.errorMessage } : failed ? { errorMessage: 'HTTP ' + res.statusCode } : {}),
      });
    } catch (error) {
      const candidate = error as { code?: string; message?: string };
      if (candidate.code === 'ERR_INVALID_STATE' && candidate.message?.includes('database is not open')) {
        // A response close event can arrive after server shutdown closes SQLite.
        // Startup recovery marks the still-running operation needs_reconciliation.
        return;
      }
      throw error;
    }
  };
  res.once('finish', () => finish(false));
  res.once('close', () => { if (!res.writableEnded) finish(true); });
}

export function enrichHcanvasHttpAuditBody(req: IncomingMessage, body: Record<string, unknown>): void {
  const context = byRequest.get(req);
  if (!context) return;
  const safeArgs = pickSafeAuditArgs(body, {
    baseRevision: 'number', ops: 'opSummary', dryRun: 'boolean', compact: 'boolean', format: 'string', kind: 'string',
    activate: 'boolean', timeoutMs: 'number', limit: 'number', favorite: 'boolean', language: 'string', appearance: 'string',
    scope: 'string', path: 'string', ref: 'string', name: 'string', oldName: 'string', newName: 'string', remote: 'string',
    source: 'string', startPoint: 'string', setUpstream: 'boolean', amend: 'boolean', paths: 'string[]', commit: 'string',
    base: 'string', head: 'string', mode: 'string', full: 'boolean',
  });
  const target: HcAuditTarget = {};
  if (typeof body.docId === 'string' && /^doc_[A-Za-z0-9]+$/u.test(body.docId)) target.docId = body.docId;
  if (typeof body.pageId === 'string') target.pageId = body.pageId.slice(0, 160);
  if (typeof body.rootId === 'string') target.rootId = body.rootId.slice(0, 160);
  if (typeof body.path === 'string') target.path = redactAuditText(body.path, 300);
  const action = body.kind === 'tree' ? 'agent.tree' : body.kind === 'run' ? 'agent.run' : undefined;
  context.store.enrich(context.operationId, {
    ...(action ? { action } : {}),
    ...(Object.keys(target).length ? { target } : {}),
    safeArgs,
    ...(typeof body.baseRevision === 'number' ? { baseRevision: body.baseRevision } : {}),
    ...(typeof body.taskId === 'string' ? { taskId: body.taskId } : {}),
    ...(typeof body.runId === 'string' ? { runId: body.runId } : {}),
  });
}

export function captureHcanvasHttpAuditResponse(res: ServerResponse, status: number, payload: unknown): void {
  const context = byResponse.get(res);
  if (!context || !payload || typeof payload !== 'object' || Array.isArray(payload)) return;
  const body = payload as Record<string, unknown>;
  const doc = body.doc && typeof body.doc === 'object' ? body.doc as Record<string, unknown> : null;
  const revision = typeof body.revision === 'number' ? body.revision : typeof doc?.revision === 'number' ? doc.revision : undefined;
  if (revision !== undefined) context.resultRevision = revision;
  if (status >= 400 || body.ok === false) {
    context.errorCode = typeof body.code === 'string' ? body.code : 'http_' + status;
    context.errorMessage = redactAuditText(body.error || body.message || 'HTTP ' + status);
  }
}

export function rejectHcanvasHttpAudit(input: { req: IncomingMessage; store: HcanvasAuditStore; workspace: string; url: URL }): void {
  const pathname = decodeURIComponent(input.url.pathname);
  if (skip(pathname)) return;
  const operation = input.store.start({
    requestId: requestId(input.req.headers['x-hcanvas-request-id']),
    source: source(input.req, pathname),
    actor: 'unauthenticated',
    action: 'security.unauthorized',
    target: { workspace: input.workspace },
  });
  input.store.settle(operation.operationId, 'failed', { errorCode: 'unauthorized', errorMessage: 'Unauthorized' });
}
