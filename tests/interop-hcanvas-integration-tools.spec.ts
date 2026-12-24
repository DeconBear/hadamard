import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { startHadamardGuiServer, type HadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { createHcanvasTools } from '../src/hadamard/integrations/hcanvasTools.js';
import type { AgentToolDefinition, ToolExecutionContext } from '../src/types.js';

let root = '';
let hcanvas: HcServer | null = null;
let gui: HadamardGuiServer | null = null;
let previousHome: string | undefined;
let previousIntegrationHome: string | undefined;
let previousTest: string | undefined;

async function runTool(tools: AgentToolDefinition[], name: string, input: Record<string, unknown>): Promise<Record<string, unknown>> {
  const definition = tools.find(item => item.name === name);
  if (!definition) throw new Error('Missing tool ' + name);
  return await definition.execute(input, {} as ToolExecutionContext) as Record<string, unknown>;
}

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hd-hcanvas-interop-'));
  previousHome = process.env.HADAMARD_HOME;
  previousIntegrationHome = process.env.HADAMARD_INTEGRATION_HOME;
  previousTest = process.env.HADAMARD_INTEGRATION_TEST;
  process.env.HADAMARD_HOME = path.join(root, 'home');
  process.env.HADAMARD_INTEGRATION_HOME = path.join(root, 'integration');
  process.env.HADAMARD_INTEGRATION_TEST = '1';
  hcanvas = await startHcanvasServer({
    workspace: path.join(root, 'workspace'),
    runtimeConfigHome: path.join(root, 'config'),
    port: 0,
  });
});

afterAll(async () => {
  await gui?.close().catch(() => undefined);
  await hcanvas?.close().catch(() => undefined);
  if (previousHome === undefined) delete process.env.HADAMARD_HOME; else process.env.HADAMARD_HOME = previousHome;
  if (previousIntegrationHome === undefined) delete process.env.HADAMARD_INTEGRATION_HOME; else process.env.HADAMARD_INTEGRATION_HOME = previousIntegrationHome;
  if (previousTest === undefined) delete process.env.HADAMARD_INTEGRATION_TEST; else process.env.HADAMARD_INTEGRATION_TEST = previousTest;
  await rm(root, { recursive: true, force: true }).catch(() => undefined);
});

describe('Hadamard agent Hcanvas tools', () => {
  it('registers annotation tools for Hadamard agents', () => {
    const tools = createHcanvasTools();
    expect(tools.some(tool => tool.name === 'hcanvas_annotations')).toBe(true);
  });

  it('reads context and lists documents from a live Hcanvas peer', async () => {
    const tools = createHcanvasTools();
    const context = await runTool(tools, 'hcanvas_context', {});
    expect(String(context.workspace)).toContain('workspace');
    expect(typeof context.docId).toBe('string');
    const list = await runTool(tools, 'hcanvas_list', {});
    expect(Array.isArray(list.docs)).toBe(true);
    expect((list.docs as Array<Record<string, unknown>>).length).toBeGreaterThan(0);
  });

  it('publishes selection and prompt context for Hadamard', async () => {
    const original = await runTool(createHcanvasTools(), 'hcanvas_context', {});
    const response = await fetch(hcanvas!.url + 'api/integration/v1/context', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hcanvas-token': hcanvas!.token },
      body: JSON.stringify({
        docId: 'doc_context',
        pageId: 'page_context',
        blockIds: ['block_one', 'block_two'],
        selection: { version: 1, selectionId: 'sel_context', items: [{ id: 'block_one' }] },
        prompt: 'Summarize the selected blocks.',
      }),
    });
    expect(response.status).toBe(200);
    const tools = createHcanvasTools();
    const context = await runTool(tools, 'hcanvas_context', {});
    expect(context).toMatchObject({
      docId: 'doc_context',
      pageId: 'page_context',
      blockIds: ['block_one', 'block_two'],
      prompt: 'Summarize the selected blocks.',
    });
    expect(context.selection).toMatchObject({ selectionId: 'sel_context' });
    await fetch(hcanvas!.url + 'api/integration/v1/context', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hcanvas-token': hcanvas!.token },
      body: JSON.stringify({ docId: original.docId, pageId: original.pageId, blockIds: [] }),
    });
  });

  it('reads and writes native Notebook cells through dedicated tools', async () => {
    const original = await runTool(createHcanvasTools(), 'hcanvas_context', {});
    const created = await hcanvas!.store.createDoc({ title: 'Notebook interop' });
    await hcanvas!.store.applyOps(created.id, {
      baseRevision: created.revision,
      actor: 'test',
      ops: [{
        op: 'add_page',
        page: {
          id: 'page_notebook_interop',
          name: 'Notebook interop',
          mode: 'extension',
          width: 1280,
          height: 820,
          background: '#fff',
          extension: {
            format: 'hadamard-notebook',
            data: {
              version: 1,
              defaultKernelId: 'python',
              variables: {},
              initialVariables: {},
              variablesInitialized: false,
              cells: [{ id: 'nbcell_interop', kind: 'markdown', source: '# Notebook interop' }],
            },
          },
        },
      }],
    });
    const doc = await hcanvas!.store.readDoc(created.id);
    const page = doc.pages.find(item => item.id === 'page_notebook_interop');
    expect(page).toBeDefined();
    const tools = createHcanvasTools();
    const read = await runTool(tools, 'hcanvas_notebook_read', { docId: doc.id, pageId: page!.id });
    const cells = read.cells as Array<Record<string, unknown>>;
    expect(cells.length).toBeGreaterThan(0);
    const first = cells[0]!;
    const nextSource = String(first.source || '') + '\n\nNotebook interop.';
    const dry = await runTool(tools, 'hcanvas_notebook_apply', {
      docId: doc.id,
      pageId: page!.id,
      baseRevision: doc.revision,
      basePageToken: read.pageToken,
      ops: [{ op: 'update_cell', cellId: first.id, source: nextSource }],
      dryRun: true,
    });
    expect(dry).toMatchObject({ ok: true, dryRun: true, changed: true });
    const written = await runTool(tools, 'hcanvas_notebook_apply', {
      docId: doc.id,
      pageId: page!.id,
      baseRevision: doc.revision,
      basePageToken: read.pageToken,
      ops: [{ op: 'update_cell', cellId: first.id, source: nextSource }],
      dryRun: false,
    });
    expect(written).toMatchObject({ ok: true, dryRun: false, changed: true });
    const after = await hcanvas!.store.readDoc(doc.id);
    const afterPage = after.pages.find(item => item.id === page!.id)!;
    expect(JSON.stringify(afterPage.extension?.data)).toContain('Notebook interop.');
    await fetch(hcanvas!.url + 'api/integration/v1/context', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hcanvas-token': hcanvas!.token },
      body: JSON.stringify({ docId: original.docId, pageId: original.pageId, blockIds: [] }),
    });
  });

  it('reads a page, previews and applies an operation with audit attribution', async () => {
    const tools = createHcanvasTools();
    const currentContext = await runTool(tools, 'hcanvas_context', {});
    const list = await runTool(tools, 'hcanvas_list', {});
    const doc = (list.docs as Array<Record<string, unknown>>).find(item => item.id === currentContext.docId)!;
    const docId = String(doc.id);
    const revision = Number(doc.revision);
    const context = await runTool(tools, 'hcanvas_context', {});
    const pageId = String(context.pageId);
    const pageRead = await runTool(tools, 'hcanvas_read', { docId, pageId });
    expect(pageRead.document).toMatchObject({ id: docId, revision });
    expect(String(pageRead.page && (pageRead.page as Record<string, unknown>).id)).toBe(pageId);
    const op = {
      op: 'add_page',
      page: { id: 'page_from_hadamard', name: 'Hadamard', mode: 'canvas', width: 800, height: 600, background: '#fff', blocks: [] },
    };
    const dry = await runTool(tools, 'hcanvas_apply', { docId, baseRevision: revision, ops: [op], dryRun: true });
    expect(dry).toMatchObject({ ok: true, dryRun: true, changed: true });
    const write = await runTool(tools, 'hcanvas_apply', { docId, baseRevision: revision, ops: [op], dryRun: false, summary: 'interop test' });
    expect(write).toMatchObject({ ok: true, dryRun: false, changed: true });
    const after = await hcanvas!.store.readDoc(docId);
    expect(after.pages.some(item => item.id === 'page_from_hadamard')).toBe(true);
    const audit = hcanvas!.audit.list({ limit: 50 }).filter(operation => operation.actor === 'hadamard-agent');
    expect(audit.length).toBeGreaterThan(0);
  });

  it('registers the tools in the full GUI automatically and removes them on disconnect', async () => {
    gui = await startHadamardGuiServer({ workDir: path.join(root, 'workspace'), homeDir: path.join(root, 'home'), port: 0 });
    const response = await fetch(gui.url + 'api/state', { headers: { 'x-hadamard-token': gui.token } });
    const state = await response.json() as { hcanvasTools?: string[] };
    expect(state.hcanvasTools).toEqual(expect.arrayContaining(['hcanvas_context', 'hcanvas_apply']));
    const status = await fetch(gui.url + 'api/integrations/hcanvas', { headers: { 'x-hadamard-token': gui.token } });
    expect(await status.json()).toMatchObject({ running: true, version: '0.1.33' });
    await gui.close();
    gui = null;
  });
});
