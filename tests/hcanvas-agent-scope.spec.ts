import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../src/hcanvas/agent/fakeProvider.js';
import type { HcAgentTask } from '../src/hcanvas/agent/contracts.js';
import type { HcAgentTarget } from '../src/hcanvas/agent/targetTypes.js';
import type { HcSelectionContext } from '../src/hcanvas/agent/selectionTypes.js';

const temps: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => server.close())); await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function start(): Promise<{ server: HcServer; docId: string; pageId: string; otherDocId: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-scope-'));
  temps.push(dir);
  const server = await startHcanvasServer({ workspace: path.join(dir, 'workspace'), runtimeConfigHome: path.join(dir, 'config'), port: 0, agentProvider: new FakeHcanvasProvider() });
  servers.push(server);
  const doc = (await server.store.listDocs())[0]!;
  const full = await server.store.readDoc(doc.id);
  const other = await server.store.createDoc({ title: 'Other', preset: { id: 'infinite', title: 'Infinite', mode: 'infinite', width: 1000, height: 800, background: '#fff', blocks: [] } });
  return { server, docId: doc.id, pageId: full.pages[0]!.id, otherDocId: other.id };
}
function task(server: HcServer, scope: HcAgentTask['scope']): HcAgentTask {
  return server.agentTasks.createTask({ goal: 'tool test', scope, permissionMode: 'allowEdits' });
}
async function call<T>(server: HcServer, current: HcAgentTask, name: string, input: Record<string, unknown> = {}, callId = 'call_test'): Promise<T> {
  const tool = server.agentEngine.runtime.tools.resolve(name);
  if (!tool) throw new Error('Unknown tool: ' + name);
  return await tool.execute({ runId: 'arun_tool_test', callId, signal: new AbortController().signal, context: { task: current } }, input) as T;
}
function target(docId: string, pageId: string): HcAgentTarget {
  return { version: 1, document: { id: docId, title: 'Doc' }, page: { id: pageId, title: 'Page' }, source: { kind: 'page', docId, pageId }, revision: 0, windowSessionId: 'session_test' };
}
function selection(targetValue: HcAgentTarget, blockId: string): HcSelectionContext {
  return { version: 1, selectionId: 'sel_test', source: targetValue.source!, revision: 0, items: [{ id: blockId, type: 'canvasBlock', view: 'canvas', label: 'Selected' }], createdAt: new Date(0).toISOString(), expiresAt: new Date(Date.now() + 10000).toISOString() };
}

describe('Hcanvas Agent scope and write safety', () => {
  it('enforces document, page and selection read boundaries and workspace-only cross-document search', async () => {
    const { server, docId, pageId, otherDocId } = await start();
    const other = await server.store.readDoc(otherDocId);
    await server.store.applyOps(otherDocId, { baseRevision: other.revision, ops: [{ op: 'add_block', pageId: other.pages[0]!.id, block: { id: 'block_quantum', type: 'text', x: 0, y: 0, w: 100, h: 40, z: 0, text: 'Quantum search token' } }] });
    const documentTask = task(server, { kind: 'document', docId, baseRevision: 0 });
    await expect(call(server, documentTask, 'document_read', { docId: otherDocId })).rejects.toThrow('outside');
    const pageTask = task(server, { kind: 'page', target: target(docId, pageId) });
    const otherPage = (await server.store.readDoc(docId)).pages.find(page => page.id !== pageId)!;
    await expect(call(server, pageTask, 'document_read', { pageId: otherPage.id })).rejects.toThrow('outside');
    const scopedSearch = await call<any[]>(server, documentTask, 'workspace_search', { query: 'Quantum' }, 'call_scope_search');
    expect(scopedSearch).toHaveLength(0);
    const workspaceTask = task(server, { kind: 'workspace', workspace: server.store.root });
    const globalSearch = await call<any[]>(server, workspaceTask, 'workspace_search', { query: 'Quantum' }, 'call_global_search');
    expect(globalSearch.some(entry => entry.target.includes(otherDocId))).toBe(true);
    const selectedBlock = (await server.store.readDoc(docId)).pages.flatMap(page => page.blocks || [])[0]!;
    const selectionTask = task(server, { kind: 'selection', target: target(docId, (await server.store.readDoc(docId)).pages.find(page => (page.blocks || []).some(block => block.id === selectedBlock.id))!.id), selection: selection(target(docId, pageId), selectedBlock.id) });
    const projected = await call<{ pages: Array<{ blocks: Array<{ id: string }> }> }>(server, selectionTask, 'document_read', {}, 'call_selection_read');
    expect(projected.pages.flatMap(page => page.blocks).map(block => block.id)).toEqual([selectedBlock.id]);
  });

  it('uses dry-run, page tokens and persistent idempotency without duplicate revisions', async () => {
    const { server, docId, pageId } = await start();
    const current = task(server, { kind: 'document', docId, baseRevision: 0 });
    const preview = await call<{ doc: { revision: number } }>(server, current, 'document_apply', { docId, baseRevision: 0, dryRun: true, ops: [{ op: 'update_page', pageId, patch: { name: 'Preview name' } }] }, 'call_dry_run');
    expect(preview.doc.revision).toBe(0);
    expect((await server.store.readDoc(docId)).revision).toBe(0);
    expect(server.audit.get('op_calldryrun')?.resultRevision).toBeUndefined();
    await expect(call(server, current, 'document_apply', { docId, baseRevision: 99, ops: [{ op: 'update_page', pageId, patch: { name: 'Stale' } }] }, 'call_stale')).rejects.toThrow('Revision conflict');
    await expect(call(server, current, 'document_apply', { docId, baseRevision: 0, basePageTokens: { [pageId]: 'stale-token' }, ops: [{ op: 'update_page', pageId, patch: { name: 'Stale token' } }] }, 'call_stale_token')).rejects.toThrow('Revision conflict');
    const input = { docId, baseRevision: 0, idempotencyKey: 'same-write', ops: [{ op: 'update_page', pageId, patch: { name: 'Applied once' } }] };
    await call(server, current, 'document_apply', input, 'call_idempotent_first');
    await call(server, current, 'document_apply', input, 'call_idempotent_second');
    expect((await server.store.readDoc(docId)).revision).toBe(1);
    expect(server.audit.list({ source: 'agent', action: 'document.apply', status: 'succeeded' }).filter(operation => operation.safeArgs?.dryRun === false)).toHaveLength(1);
    await expect(call(server, current, 'document_apply', { ...input, ops: [{ op: 'update_page', pageId, patch: { name: 'Different' } }] }, 'call_idempotent_conflict')).rejects.toThrow('different operation');
  });

  it('rejects selection writes outside the selected block', async () => {
    const { server, docId, pageId } = await start();
    const doc = await server.store.readDoc(docId);
    const canvasPage = doc.pages.find(page => (page.blocks || []).length > 0)!;
    const block = canvasPage.blocks![0]!;
    const selectionTarget = target(docId, canvasPage.id);
    const current = task(server, { kind: 'selection', target: selectionTarget, selection: selection(selectionTarget, block.id) });
    await expect(call(server, current, 'document_apply', { docId, baseRevision: doc.revision, ops: [{ op: 'update_block', pageId: canvasPage.id, blockId: 'block_not_selected', patch: { text: 'Nope' } }] }, 'call_outside_write')).rejects.toThrow('outside');
    expect((await server.store.readDoc(docId)).revision).toBe(doc.revision);
    expect(pageId).toBeTruthy();
  });
});
