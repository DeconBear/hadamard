import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HcStore } from '../store.js';
import type { HcanvasAgentTaskService } from './taskService.js';
import type { HcanvasAgentEngine } from './runtimeEngine.js';
import type { HcAgentCreateTaskRequest } from './contracts.js';

interface AgentRouteDeps {
  store: HcStore;
  service: HcanvasAgentTaskService;
  engine: HcanvasAgentEngine;
  json: (res: ServerResponse, status: number, payload: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
}
function notFound(message: string): Error { return Object.assign(new Error(message), { status: 404, code: 'not_found' }); }

export async function handleHcanvasAgentRoutes(pathname: string, req: IncomingMessage, res: ServerResponse, deps: AgentRouteDeps): Promise<boolean> {
  const { service, engine, json } = deps;
  if (pathname === '/api/agent/status' && req.method === 'GET') {
    json(res, 200, { ok: true, ...(await engine.status()) });
    return true;
  }
  if (pathname === '/api/agent/tasks' && req.method === 'GET') {
    json(res, 200, { ok: true, tasks: service.listTasks(Number(new URL(req.url || '', 'http://local').searchParams.get('limit') || 100)) });
    return true;
  }
  if (pathname === '/api/agent/tasks' && req.method === 'POST') {
    const body = await deps.readBody(req);
    const task = service.createTask(body as unknown as HcAgentCreateTaskRequest);
    json(res, 201, { ok: true, task });
    return true;
  }
  if (pathname === '/api/agent/chat' && req.method === 'POST') {
    const body = await deps.readBody(req);
    const messages = Array.isArray(body.messages) ? body.messages.filter(item => item && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string') : [];
    const goal = String(messages.at(-1)?.content || '').trim();
    if (!goal) throw new Error('messages must contain a user request');
    const context = await deps.store.getContext();
    const active = context.active as { docId?: string } | null;
    const docId = typeof body.docId === 'string' ? body.docId : active?.docId || (await deps.store.listDocs())[0]?.id;
    if (!docId) throw new Error('No canvas document available');
    const doc = await deps.store.readDoc(docId);
    const task = service.createTask({
      goal, scope: { kind: 'document', docId: doc.id, baseRevision: doc.revision }, permissionMode: 'allowEdits',
      ...(typeof body.sessionId === 'string' ? { sessionId: body.sessionId } : {}),
    });
    const accepted = await service.startRun(task.id);
    const snapshot = await service.waitForIdle(task.id);
    const run = snapshot.runs.find(item => item.id === accepted.runId)!;
    if (run.status === 'failed') throw new Error(run.error || 'Hcanvas Agent run failed');
    const steps = snapshot.events.filter(event => event.type === 'run.event').map(event => {
      const payload = event.payload as { type?: string; data?: Record<string, unknown> };
      return { type: payload.type === 'tool.started' ? 'tool' : 'text', ...(payload.data?.name ? { name: payload.data.name } : {}), ...(payload.data || {}) };
    });
    json(res, 200, { ok: true, reply: run.output || 'Done.', steps, changed: snapshot.task.status === 'waiting_review', docId, taskId: task.id, runId: run.id });
    return true;
  }
  if (pathname === '/api/agent/task-events' && req.method === 'GET') {
    const url = new URL(req.url || '', 'http://local');
    const taskId = url.searchParams.get('taskId') || '';
    service.getTask(taskId);
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write('event: hello\ndata: ' + JSON.stringify({ ok: true, taskId }) + '\n\n');
    const unsubscribe = service.subscribe(event => {
      if (event.taskId === taskId) res.write('event: agent.task\ndata: ' + JSON.stringify(event) + '\n\n');
    });
    const timer = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(timer); unsubscribe(); });
    return true;
  }
  const artifactMatch = pathname.match(/^\/api\/agent\/artifacts\/(artifact_[A-Za-z0-9]+)$/u);
  if (artifactMatch && req.method === 'GET') {
    const artifact = service.readArtifact(artifactMatch[1]!);
    if (!artifact) throw notFound('Agent artifact not found: ' + artifactMatch[1]);
    json(res, 200, { ok: true, artifact });
    return true;
  }
  const match = pathname.match(/^\/api\/agent\/tasks\/(atask_[A-Za-z0-9]+)(?:\/([A-Za-z_]+))?(?:\/(approval_[A-Za-z0-9_]+))?$/u);
  if (!match) return false;
  const taskId = match[1]!;
  const action = match[2];
  const interruptionId = match[3];
  if (!action && req.method === 'GET') { json(res, 200, { ok: true, ...service.getSnapshot(taskId) }); return true; }
  if (action === 'events' && req.method === 'GET') {
    const url = new URL(req.url || '', 'http://local');
    json(res, 200, { ok: true, events: service.events(taskId, Number(url.searchParams.get('afterSeq') || 0), Number(url.searchParams.get('limit') || 2000)) });
    return true;
  }
  if (action === 'runs' && req.method === 'POST') {
    const body = await deps.readBody(req);
    json(res, 202, { ok: true, ...(await service.startRun(taskId, typeof body.input === 'string' ? body.input : undefined, typeof body.model === 'string' ? body.model : undefined)) });
    return true;
  }
  if (action === 'cancel' && req.method === 'POST') { json(res, 200, await service.cancel(taskId)); return true; }
  if (action === 'resume' && req.method === 'POST') { json(res, 202, { ok: true, ...(await service.resume(taskId)) }); return true; }
  if (action === 'retry' && req.method === 'POST') {
    const body = await deps.readBody(req);
    json(res, 202, { ok: true, ...(await service.retry(taskId, typeof body.model === 'string' ? body.model : undefined)) });
    return true;
  }
  if (action === 'accept' && req.method === 'POST') { json(res, 200, { ok: true, task: service.accept(taskId) }); return true; }
  if (action === 'preview' && interruptionId && req.method === 'POST') { json(res, 200, { ok: true, preview: await service.previewApproval(taskId, interruptionId) }); return true; }
  if (action === 'reconcile' && req.method === 'POST') {
    const body = await deps.readBody(req);
    if (body.outcome !== 'applied' && body.outcome !== 'not_applied') throw new Error('reconcile outcome must be applied or not_applied');
    json(res, 200, await service.reconcile(taskId, String(body.interruptionId || ''), { outcome: body.outcome, ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) }));
    return true;
  }
  if (action === 'approvals' && interruptionId && req.method === 'POST') {
    const body = await deps.readBody(req);
    if (body.outcome !== 'approve' && body.outcome !== 'reject') throw new Error('approval outcome must be approve or reject');
    json(res, 200, await service.respondApproval(taskId, interruptionId, { outcome: body.outcome, ...(typeof body.reason === 'string' ? { reason: body.reason } : {}) }));
    return true;
  }
  throw notFound('Unknown Agent task action: ' + pathname);
}
