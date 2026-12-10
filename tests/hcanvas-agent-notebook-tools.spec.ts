import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../src/hcanvas/agent/fakeProvider.js';
import type { HcAgentTask } from '../src/hcanvas/agent/contracts.js';
import type { NotebookEditorData } from '../src/hcanvas/notebook/types.js';
import { fingerprintAgentTool } from '../src/hcanvas/agent/toolShared.js';
import { pageContentToken } from '../src/hcanvas/pageVersion.js';

const temps: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => { await Promise.all(servers.splice(0).map(server => server.close())); await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function start(native = false): Promise<{ server: HcServer; docId: string; pageId: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-notebook-tools-'));
  temps.push(dir);
  const server = await startHcanvasServer({ workspace: path.join(dir, 'workspace'), runtimeConfigHome: path.join(dir, 'config'), port: 0, agentProvider: new FakeHcanvasProvider() });
  servers.push(server);
  const doc = (await server.store.listDocs())[0]!;
  let pageId = (await server.store.readDoc(doc.id)).pages[0]!.id;
  if (native) {
    await server.store.applyOps(doc.id, { baseRevision: 0, ops: [{ op: 'add_page', page: { id: 'page_agent_notebook', name: 'Notebook', mode: 'extension', width: 1000, height: 800, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'nbcell_one', kind: 'markdown', source: 'Original cell' }] } } } }] });
    pageId = 'page_agent_notebook';
  }
  return { server, docId: doc.id, pageId };
}
function task(server: HcServer, docId: string, workspace = false): HcAgentTask {
  return server.agentTasks.createTask({ goal: 'notebook tool test', scope: workspace ? { kind: 'workspace', workspace: server.store.root } : { kind: 'document', docId, baseRevision: 0 }, permissionMode: 'allowEdits' });
}
async function call<T>(server: HcServer, current: HcAgentTask, name: string, input: Record<string, unknown>, callId: string): Promise<T> {
  const tool = server.agentEngine.runtime.tools.resolve(name)!;
  return await tool.execute({ runId: 'arun_notebook_test', callId, signal: new AbortController().signal, context: { task: current } }, input) as T;
}

describe('Hcanvas Agent Notebook tools', () => {
  it('updates native cells and Figures with page tokens and idempotency', async () => {
    const { server, docId, pageId } = await start(true);
    const current = task(server, docId);
    const read = await call<{ revision: number; pageToken: string; notebook: NotebookEditorData }>(server, current, 'notebook_read', { docId, pageId }, 'call_nb_read');
    expect(read.notebook.cells[0]?.source).toBe('Original cell');
    const input = {
      docId, pageId, baseRevision: read.revision, basePageToken: read.pageToken, idempotencyKey: 'notebook-write',
      ops: [
        { op: 'update_cell', cellId: 'nbcell_one', baseCellHash: fingerprintAgentTool('Original cell'), source: 'Updated cell' },
        { op: 'insert_cell', afterCellId: 'nbcell_one', cell: { id: 'nbcell_two', kind: 'markdown', source: 'Second cell' } },
        { op: 'upsert_figure', targetCellId: 'nbcell_one', figure: { id: 'fig_agent_test', kind: 'svg', svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="20"/></svg>', caption: 'Diagram' } },
      ],
    };
    await call(server, current, 'notebook_apply', input, 'call_nb_apply');
    await call(server, current, 'notebook_apply', input, 'call_nb_apply_again');
    const doc = await server.store.readDoc(docId);
    expect(doc.revision).toBe(read.revision + 1);
    const data = doc.pages.find(page => page.id === pageId)!.extension!.data as NotebookEditorData;
    expect(data.cells.map(cell => cell.id)).toEqual(['nbcell_one', 'nbcell_two']);
    expect(data.cells[0]?.source).toContain('Updated cell');
    expect(data.cells[0]?.source).toContain('fig_agent_test');
    expect(data.cells[0]?.source).toContain('data:image/svg+xml;base64,');
    await expect(call(server, current, 'notebook_apply', { ...input, idempotencyKey: 'stale-token' }, 'call_nb_stale')).rejects.toThrow('Revision conflict');
    expect((await server.store.readDoc(docId)).revision).toBe(read.revision + 1);
    const latestToken = pageContentToken(doc.pages.find(page => page.id === pageId)!);
    await expect(call(server, current, 'notebook_apply', { docId, pageId, baseRevision: read.revision + 1, basePageToken: latestToken, ops: [{ op: 'upsert_figure', targetCellId: 'nbcell_one', figure: { kind: 'svg', svg: '<svg><script>alert(1)</script></svg>' } }] }, 'call_nb_unsafe')).rejects.toThrow('Unsafe SVG');
  });

  it('writes .hnb.md through expected hashes and never overwrites stale content', async () => {
    const { server, docId } = await start();
    const current = task(server, docId, true);
    const rootId = server.files.listRoots()[0]!.id;
    const filePath = 'experiment.hnb.md';
    await server.files.write(rootId, filePath, '---\ntitle: Experiment\n---\n\n# Notes\n\n```python hc-cell=cell_1 exec\nprint(1)\n```\n');
    const read = await call<{ hash: string; notebook: { cells: Array<{ id?: string }> } }>(server, current, 'notebook_read', { rootId, path: filePath }, 'call_file_read');
    await call(server, current, 'notebook_apply', { rootId, path: filePath, baseHash: read.hash, ops: [{ op: 'update_cell', cellId: 'cell_1', source: 'print(2)' }] }, 'call_file_apply');
    const written = await server.files.read(rootId, filePath);
    expect(written.content).toContain('print(2)');
    await expect(call(server, current, 'notebook_apply', { rootId, path: filePath, baseHash: read.hash, ops: [{ op: 'update_cell', cellId: 'cell_1', source: 'print(3)' }] }, 'call_file_stale')).rejects.toThrow('File changed');
    expect((await server.files.read(rootId, filePath)).content).toContain('print(2)');
  });

  it('stores large reads as retrievable artifacts and previews approvals without writing', async () => {
    const { server, docId, pageId } = await start();
    const current = task(server, docId);
    await server.store.applyOps(docId, { baseRevision: 0, ops: [{ op: 'update_page', pageId, patch: { html: '<main>' + 'x'.repeat(30000) + '</main>' } }] });
    const result = await call<{ artifactId: string; truncated: boolean }>(server, current, 'document_read', { docId, pageId }, 'call_large_read');
    expect(result.truncated).toBe(true);
    const artifact = server.agentTasks.readArtifact<{ pages: unknown[] }>(result.artifactId);
    expect(artifact?.content.pages).toBeDefined();
    const approvalDoc = await server.store.createDoc({ title: 'Approval preview' });
    const approvalTask = server.agentTasks.createTask({ goal: '[write] add page', scope: { kind: 'document', docId: approvalDoc.id, baseRevision: 0 }, permissionMode: 'askBeforeWrite' });
    await server.agentTasks.startRun(approvalTask.id);
    const waiting = await server.agentTasks.waitForIdle(approvalTask.id);
    const approval = waiting.runs[0]!.approval!;
    const preview = await server.agentTasks.previewApproval(approvalTask.id, approval.interruptionId) as { doc?: { revision: number } };
    expect(preview.doc?.revision).toBe(0);
    expect((await server.store.readDoc(approvalDoc.id)).revision).toBe(0);
  });
});
