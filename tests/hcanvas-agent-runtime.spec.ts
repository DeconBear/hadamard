import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../src/hcanvas/agent/fakeProvider.js';

const temps: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});
async function start(workspace: string, config: string): Promise<{ server: HcServer; provider: FakeHcanvasProvider; docId: string }> {
  const provider = new FakeHcanvasProvider();
  const server = await startHcanvasServer({ workspace, runtimeConfigHome: config, port: 0, agentProvider: provider });
  servers.push(server);
  const doc = (await server.store.listDocs())[0]!;
  return { server, provider, docId: doc.id };
}
async function temp(): Promise<string> { const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-runtime-')); temps.push(dir); return dir; }
async function api<T>(server: HcServer, route: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(server.url.replace(/\/$/, '') + route, { ...init, headers: { 'x-hcanvas-token': server.token, 'content-type': 'application/json', 'x-hcanvas-client': 'gui', ...(init.headers || {}) } });
  const payload = await response.json() as T;
  if (!response.ok) throw Object.assign(new Error('HTTP ' + response.status), { payload });
  return payload;
}

describe('Hcanvas managed Agent runtime', () => {
  it('runs more than eight tool turns with durable ordered events and append-only sessions', async () => {
    const dir = await temp();
    const { server, docId } = await start(path.join(dir, 'workspace'), path.join(dir, 'config'));
    const task = server.agentTasks.createTask({ goal: '[loop] inspect repeatedly', scope: { kind: 'document', docId, baseRevision: 0 }, permissionMode: 'readOnly' });
    await server.agentTasks.startRun(task.id);
    const snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('completed');
    expect(snapshot.runs[0]?.status).toBe('completed');
    expect(snapshot.events.map(event => event.eventSeq)).toEqual(snapshot.events.map((_, index) => index + 1));
    const toolResults = snapshot.events.filter(event => event.type === 'run.event' && (event.payload as { type?: string }).type === 'tool.completed');
    expect(toolResults).toHaveLength(10);
    expect(server.audit.list({ source: 'agent', action: 'document.read' })).toHaveLength(10);
    const chat = await api<{ reply: string; taskId: string; runId: string; steps: Array<{ name?: string }> }>(server, '/api/agent/chat', { method: 'POST', body: JSON.stringify({ docId, messages: [{ role: 'user', content: '[read] inspect' }] }) });
    expect(chat.reply).toContain('Fake Hcanvas');
    expect(chat.taskId).toMatch(/^atask_/u);
    expect(chat.runId).toMatch(/^arun_/u);
    expect(chat.steps.some(step => step.name === 'document_read')).toBe(true);
  });

  it('cancels an active provider run without leaving a running task', async () => {
    const dir = await temp();
    const { server, docId } = await start(path.join(dir, 'workspace'), path.join(dir, 'config'));
    const task = server.agentTasks.createTask({ goal: '[slow] wait', scope: { kind: 'document', docId, baseRevision: 0 } });
    await server.agentTasks.startRun(task.id);
    await server.agentTasks.cancel(task.id);
    const snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('cancelled');
    expect(snapshot.runs[0]?.status).toBe('cancelled');
  });

  it('restores a pending write approval after a real service restart and applies once', async () => {
    const dir = await temp();
    const workspace = path.join(dir, 'workspace');
    const config = path.join(dir, 'config');
    const first = await start(workspace, config);
    const task = first.server.agentTasks.createTask({ goal: '[write] add page', scope: { kind: 'document', docId: first.docId, baseRevision: 0 }, permissionMode: 'askBeforeWrite' });
    await first.server.agentTasks.startRun(task.id);
    const waiting = await first.server.agentTasks.waitForIdle(task.id);
    expect(waiting.task.status).toBe('waiting_approval');
    expect((await first.server.store.readDoc(first.docId)).revision).toBe(0);
    const approval = waiting.runs[0]!.approval!;
    await first.server.close();
    servers.splice(servers.indexOf(first.server), 1);

    const second = await start(workspace, config);
    expect(second.server.agentTasks.getTask(task.id).status).toBe('waiting_approval');
    await api(second.server, '/api/agent/tasks/' + task.id + '/approvals/' + approval.interruptionId, { method: 'POST', body: JSON.stringify({ outcome: 'approve' }) });
    const completed = await second.server.agentTasks.waitForIdle(task.id);
    expect(completed.task.status, JSON.stringify({ error: completed.runs[0]?.error, events: completed.events.slice(-8).map(event => event.payload) })).toBe('waiting_review');
    const doc = await second.server.store.readDoc(first.docId);
    expect(doc.revision).toBe(1);
    expect(doc.pages.filter(page => page.id === 'page_fake_agent')).toHaveLength(1);
    expect(second.server.audit.list({ source: 'agent', action: 'document.apply', status: 'succeeded' })).toHaveLength(1);
  });
});
