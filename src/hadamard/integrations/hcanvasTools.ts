import { z } from 'zod';
import type { AgentToolDefinition, CreateToolOptions } from '../../types.js';
import type {
  HcNotebookEditorData as NotebookEditorData,
  HcProtocolDocument as HcDocument,
  HcProtocolPage as HcPage,
} from '../../integrations/hcanvas/contracts.js';
import { pageContentToken } from '../../integrations/hcanvas/contracts.js';
import { tool } from '../runtime/tools.js';
import { HcanvasIntegrationError, HcanvasIntegrationUnavailableError, liveHcanvasClient, type HcanvasContext } from '../../integrations/hcanvas/client.js';
import { HCANVAS_COMPONENT_DRAFTS_V1, isHcanvasComponentDraftSubmissionV1 } from '../../integrations/hcanvas/componentDrafts.js';

function pageSummary(page: HcPage): Record<string, unknown> {
  return {
    id: page.id,
    name: page.name,
    mode: page.mode,
    width: page.width,
    height: page.height,
    blockCount: Array.isArray(page.blocks) ? page.blocks.length : 0,
    pageToken: pageContentToken(page),
  };
}

function pagePayload(page: HcPage): Record<string, unknown> {
  return {
    ...pageSummary(page),
    ...(page.markdown !== undefined ? { markdown: page.markdown } : {}),
    ...(page.html ? { html: page.html } : {}),
    ...(page.blocks ? { blocks: page.blocks } : {}),
    ...(page.extension ? { extension: page.extension } : {}),
    ...(page.notes ? { notes: page.notes } : {}),
  };
}

function defineTool<Input, Output>(
  config: CreateToolOptions<Input, Output> & { execute: AgentToolDefinition<Input, Output>['execute'] },
): AgentToolDefinition<Input, Output> {
  const { execute, ...options } = config;
  return tool(options, execute);
}

function describeError(error: unknown): Error {
  if (error instanceof HcanvasIntegrationUnavailableError) return error;
  if (error instanceof HcanvasIntegrationError) {
    return new Error(error.message + (error.hint ? ' Hint: ' + error.hint : '') + (error.code ? ' (' + error.code + ')' : ''));
  }
  return error instanceof Error ? error : new Error(String(error));
}

type NotebookCell = NotebookEditorData['cells'][number];

function notebookData(page: HcPage): NotebookEditorData {
  if (page.extension?.format !== 'hadamard-notebook' || !page.extension.data || typeof page.extension.data !== 'object') {
    throw new Error('The requested Hcanvas page is not a Notebook: ' + page.id);
  }
  return page.extension.data as NotebookEditorData;
}

function notebookId(): string {
  return 'nbcell_' + Math.random().toString(36).slice(2, 14);
}

function applyNotebookOps(data: NotebookEditorData, ops: Array<Record<string, unknown>>): NotebookEditorData {
  const cells = structuredClone(data.cells) as NotebookCell[];
  for (const op of ops) {
    const cellId = String(op.cellId || op.targetCellId || '');
    const index = cells.findIndex(cell => cell.id === cellId);
    if (op.op === 'insert_cell') {
      const value = op.cell as Record<string, unknown> | undefined;
      if (!value || typeof value.source !== 'string') throw new Error('insert_cell requires cell.source.');
      const nextId = typeof value.id === 'string' && value.id ? value.id : notebookId();
      if (cells.some(cell => cell.id === nextId)) throw new Error('Notebook cell already exists: ' + nextId);
      const after = typeof op.afterCellId === 'string' ? cells.findIndex(cell => cell.id === op.afterCellId) : cells.length - 1;
      cells.splice(after + 1, 0, {
        id: nextId,
        kind: value.kind === 'code' ? 'code' : 'markdown',
        source: value.source,
        ...(typeof value.language === 'string' ? { language: value.language } : {}),
        ...(typeof value.kernelId === 'string' ? { kernelId: value.kernelId } : {}),
        ...(value.kind === 'code' ? { executable: value.executable !== false } : {}),
      } as NotebookCell);
      continue;
    }
    if (index < 0) throw new Error('Notebook cell not found: ' + cellId);
    if (op.op === 'delete_cell') { cells.splice(index, 1); continue; }
    if (op.op === 'update_cell') {
      if (typeof op.source !== 'string') throw new Error('update_cell requires source.');
      cells[index] = { ...cells[index]!, source: op.source };
      continue;
    }
    throw new Error('Unsupported Notebook operation: ' + String(op.op));
  }
  return { ...data, cells };
}

async function contextOrThrow(workspace?: string): Promise<{ client: Awaited<ReturnType<typeof liveHcanvasClient>>; context: HcanvasContext }> {
  const client = await liveHcanvasClient(workspace);
  const context = await client.context();
  return { client, context };
}

export function createHcanvasTools(options: { workspace?: string } = {}): AgentToolDefinition[] {
  const contextTool = defineTool({
    name: 'hcanvas_context',
    description: 'Read the active Hcanvas workspace, document, page and selected block/cell IDs. Use this before reading or writing Hcanvas content.',
    inputSchema: z.strictObject({}),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute() {
      try {
        const { context } = await contextOrThrow(options.workspace);
        return {
          workspace: context.workspace,
          docId: context.active.docId || null,
          pageId: context.active.pageId || null,
          blockIds: context.active.blockIds,
          ...(context.selection !== undefined ? { selection: context.selection } : {}),
          ...(context.target !== undefined ? { target: context.target } : {}),
          ...(context.prompt ? { prompt: context.prompt } : {}),
          updatedAt: context.updatedAt,
        };
      } catch (error) { throw describeError(error); }
    },
  });

  const listTool = defineTool({
    name: 'hcanvas_list',
    description: 'List Hcanvas documents in the connected workspace. Returns document IDs, titles, revisions and page counts.',
    inputSchema: z.strictObject({}),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute() {
      try {
        const client = await liveHcanvasClient(options.workspace);
        const result = await client.listDocuments();
        return { docs: result.docs };
      } catch (error) { throw describeError(error); }
    },
  });

  const readTool = defineTool({
    name: 'hcanvas_read',
    description: 'Read Hcanvas content. Without reference fields returns document/page summaries. For composer references pass kind, locator, revision and cursor to fetch the next fixed-revision snapshot chunk.',
    inputSchema: z.strictObject({
      docId: z.string().optional(),
      pageId: z.string().optional(),
      kind: z.enum(['document', 'page', 'selection']).optional(),
      selectionId: z.string().optional(),
      itemIds: z.array(z.string()).max(200).optional(),
      revision: z.number().int().min(0).optional(),
      cursor: z.string().optional(),
      maxBytes: z.number().int().min(1).max(65_536).optional(),
    }),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute(input: {
      docId?: string; pageId?: string; kind?: 'document' | 'page' | 'selection';
      selectionId?: string; itemIds?: string[]; revision?: number; cursor?: string; maxBytes?: number;
    }) {
      try {
        const { client, context } = await contextOrThrow(options.workspace);
        if (input.kind || input.cursor) {
          if (!client.hasCapability('hcanvas.snapshots.v1')) throw new Error('The connected Hcanvas version does not support fixed-revision snapshot chunks.');
          const reference = await client.snapshot({
            version: 1,
            kind: input.kind ?? (input.pageId ? 'page' : 'document'),
            docId: input.docId || context.active.docId || '',
            ...(input.pageId ? { pageId: input.pageId } : {}),
            ...(input.selectionId ? { selectionId: input.selectionId } : {}),
            ...(input.itemIds ? { itemIds: input.itemIds } : {}),
            ...(input.revision !== undefined ? { revision: input.revision } : {}),
            ...(input.cursor ? { cursor: input.cursor } : {}),
            ...(input.maxBytes !== undefined ? { maxBytes: input.maxBytes } : {}),
          });
          return reference;
        }
        const docId = input.docId || context.active.docId;
        if (!docId) throw new Error('No Hcanvas document is active. Open a document or pass docId.');
        const result = await client.readDocument(docId);
        const doc = result.doc as HcDocument;
        const pageId = input.pageId || context.active.pageId;
        if (pageId) {
          const page = doc.pages.find(item => item.id === pageId);
          if (!page) throw new Error('Hcanvas page not found: ' + pageId + ' (document revision ' + doc.revision + ')');
          return { document: { id: doc.id, title: doc.title, revision: doc.revision }, page: pagePayload(page) };
        }
        return {
          document: { id: doc.id, title: doc.title, revision: doc.revision },
          activePageId: context.active.pageId || null,
          pages: doc.pages.map(pageSummary),
        };
      } catch (error) { throw describeError(error); }
    },
  });

  const searchTool = defineTool({
    name: 'hcanvas_search',
    description: 'Search the connected Hcanvas workspace across documents, pages, blocks and Notebook content. Returns matching targets; read a result before editing.',
    inputSchema: z.strictObject({
      query: z.string().min(1),
      kind: z.enum(['all', 'doc', 'page', 'block', 'file']).optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute(input: { query: string; kind?: 'all' | 'doc' | 'page' | 'block' | 'file'; limit?: number }) {
      try {
        const client = await liveHcanvasClient(options.workspace);
        return await client.search(input.query, input.kind || 'all', input.limit || 25);
      } catch (error) { throw describeError(error); }
    },
  });

  const applyTool = defineTool({
    name: 'hcanvas_apply',
    description: 'Preview or apply Hcanvas operations to one document. Always call with dryRun=true first to inspect the resulting revision, then call with dryRun=false and the same baseRevision/pageTokens. Ops use the Hcanvas schema: add_page/update_page/delete_page/add_block/update_block/delete_block/set_page_html/set_page_markdown/set_block_*/html_patch/reorder_*. Writes are audited and require the current baseRevision; page replacements also need basePageTokens.',
    inputSchema: z.strictObject({
      docId: z.string().min(1),
      baseRevision: z.number().int().min(0),
      basePageTokens: z.record(z.string(), z.string()).optional(),
      ops: z.array(z.record(z.string(), z.unknown())).min(1),
      dryRun: z.boolean().optional(),
      summary: z.string().max(500).optional(),
      idempotencyKey: z.string().max(128).optional(),
    }),
    isReadOnly: () => false,
    isDestructive: () => true,
    isConcurrencySafe: () => false,
    async execute(input: {
      docId: string;
      baseRevision: number;
      basePageTokens?: Record<string, string>;
      ops: Array<Record<string, unknown>>;
      dryRun?: boolean;
      summary?: string;
      idempotencyKey?: string;
    }) {
      try {
        const client = await liveHcanvasClient(options.workspace);
        const dryRun = input.dryRun === true;
        const result = await client.apply(input.docId, {
          baseRevision: input.baseRevision,
          ...(input.basePageTokens ? { basePageTokens: input.basePageTokens } : {}),
          ops: input.ops,
          dryRun,
          actor: 'hadamard-agent',
          source: 'agent',
          ...(input.summary ? { summary: input.summary } : {}),
          ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        }) as { ok?: boolean; dryRun?: boolean; changed?: boolean; revision?: number; doc?: { revision?: number } };
        return {
          ok: result.ok !== false,
          dryRun: result.dryRun === true,
          changed: result.changed === true,
          revision: result.revision ?? result.doc?.revision ?? input.baseRevision,
        };
      } catch (error) { throw describeError(error); }
    },
  });

  const notebookReadTool = defineTool({
    name: 'hcanvas_notebook_read',
    description: 'Read a native Hcanvas Notebook page, including cell IDs, kinds, sources and the pageToken required for a Notebook write.',
    inputSchema: z.strictObject({
      docId: z.string().optional(),
      pageId: z.string().optional(),
      cellId: z.string().optional(),
    }),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute(input: { docId?: string; pageId?: string; cellId?: string }) {
      try {
        const { client, context } = await contextOrThrow(options.workspace);
        const docId = input.docId || context.active.docId;
        if (!docId) throw new Error('No Hcanvas document is active. Open a document or pass docId.');
        const pageId = input.pageId || context.active.pageId;
        if (!pageId) throw new Error('pageId is required to read a Notebook.');
        const result = await client.readDocument(docId);
        const doc = result.doc as HcDocument;
        const page = doc.pages.find(item => item.id === pageId);
        if (!page) throw new Error('Hcanvas page not found: ' + pageId + ' (document revision ' + doc.revision + ')');
        const data = notebookData(page);
        const cells = input.cellId ? data.cells.filter(cell => cell.id === input.cellId) : data.cells;
        return {
          document: { id: doc.id, title: doc.title, revision: doc.revision },
          pageId,
          pageToken: pageContentToken(page),
          cells,
        };
      } catch (error) { throw describeError(error); }
    },
  });

  const notebookApplyTool = defineTool({
    name: 'hcanvas_notebook_apply',
    description: 'Insert, update or delete cells in a native Hcanvas Notebook. Read the Notebook first and pass its baseRevision/basePageToken; use dryRun=true before writing. Notebook writes are audited and preserve unrelated cells.',
    inputSchema: z.strictObject({
      docId: z.string().optional(),
      pageId: z.string().optional(),
      baseRevision: z.number().int().min(0),
      basePageToken: z.string().min(1),
      ops: z.array(z.record(z.string(), z.unknown())).min(1),
      dryRun: z.boolean().optional(),
      summary: z.string().max(500).optional(),
      idempotencyKey: z.string().max(128).optional(),
    }),
    isReadOnly: () => false,
    isDestructive: () => true,
    isConcurrencySafe: () => false,
    async execute(input: {
      docId?: string;
      pageId?: string;
      baseRevision: number;
      basePageToken: string;
      ops: Array<Record<string, unknown>>;
      dryRun?: boolean;
      summary?: string;
      idempotencyKey?: string;
    }) {
      try {
        const { client, context } = await contextOrThrow(options.workspace);
        const docId = input.docId || context.active.docId;
        if (!docId) throw new Error('No Hcanvas document is active. Open a document or pass docId.');
        const pageId = input.pageId || context.active.pageId;
        if (!pageId) throw new Error('pageId is required for a Notebook write.');
        const result = await client.readDocument(docId);
        const doc = result.doc as HcDocument;
        const page = doc.pages.find(item => item.id === pageId);
        if (!page) throw new Error('Hcanvas page not found: ' + pageId + ' (document revision ' + doc.revision + ')');
        const data = notebookData(page);
        const next = applyNotebookOps(data, input.ops);
        const dryRun = input.dryRun === true;
        const applied = await client.apply(docId, {
          baseRevision: input.baseRevision,
          basePageTokens: { [pageId]: input.basePageToken },
          ops: [{
            op: 'update_page',
            pageId,
            patch: { extension: { ...page.extension, data: next } },
          }],
          dryRun,
          actor: 'hadamard-agent',
          source: 'agent',
          ...(input.summary ? { summary: input.summary } : {}),
          ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
        }) as { ok?: boolean; dryRun?: boolean; changed?: boolean; revision?: number; doc?: { revision?: number } };
        return {
          ok: applied.ok !== false,
          dryRun: applied.dryRun === true,
          changed: applied.changed === true,
          revision: applied.revision ?? applied.doc?.revision ?? input.baseRevision,
          pageId,
          cellIds: next.cells.map(cell => cell.id),
        };
      } catch (error) { throw describeError(error); }
    },
  });

  const annotationsTool = defineTool({
    name: 'hcanvas_annotations',
    description: 'List, add, edit, complete, reopen or delete Hcanvas annotations. Use kind=todo for completable action items and kind=note for general comments. For text-selection annotations, pass selectionText and optionally pageId/hcId.',
    inputSchema: z.strictObject({
      action: z.enum(['list', 'add', 'edit', 'complete', 'reopen', 'delete']),
      docId: z.string().optional(),
      annotationId: z.string().optional(),
      text: z.string().optional(),
      kind: z.enum(['note', 'todo']).optional(),
      pageId: z.string().optional(),
      selectionText: z.string().max(2000).optional(),
      hcId: z.string().optional(),
    }),
    isReadOnly: () => false,
    isDestructive: () => true,
    isConcurrencySafe: () => false,
    async execute(input: {
      action: 'list' | 'add' | 'edit' | 'complete' | 'reopen' | 'delete';
      docId?: string;
      annotationId?: string;
      text?: string;
      kind?: 'note' | 'todo';
      pageId?: string;
      selectionText?: string;
      hcId?: string;
    }) {
      try {
        const { client, context } = await contextOrThrow(options.workspace);
        const docId = input.docId || context.active.docId;
        if (!docId) throw new Error('No Hcanvas document is active. Open a document or pass docId.');
        const base = 'api/docs/' + encodeURIComponent(docId) + '/annotations';
        if (input.action === 'list') return await client.request(base);
        if (input.action === 'add') {
          if (!input.text?.trim()) throw new Error('text is required to add an annotation.');
          return await client.request(base, {
            method: 'POST',
            body: JSON.stringify({
              text: input.text,
              kind: input.kind === 'todo' ? 'todo' : 'note',
              actor: 'hadamard-agent',
              ...(input.pageId ? { pageId: input.pageId } : {}),
              ...(input.selectionText ? { selectionText: input.selectionText } : {}),
              ...(input.hcId ? { hcId: input.hcId } : {}),
            }),
          });
        }
        if (!input.annotationId) throw new Error('annotationId is required for ' + input.action + '.');
        const target = base + '/' + encodeURIComponent(input.annotationId);
        if (input.action === 'edit') {
          if (!input.text?.trim()) throw new Error('text is required to edit an annotation.');
          return await client.request(target, {
            method: 'PATCH',
            body: JSON.stringify({ text: input.text, actor: 'hadamard-agent', ...(input.kind ? { kind: input.kind } : {}) }),
          });
        }
        if (input.action === 'complete' || input.action === 'reopen') {
          return await client.request(target + '/resolve', {
            method: 'POST',
            body: JSON.stringify({ resolved: input.action === 'complete', actor: 'hadamard-agent' }),
          });
        }
        return await client.request(target, { method: 'DELETE' });
      } catch (error) { throw describeError(error); }
    },
  });

  const componentDraftTool = defineTool({
    name: 'hcanvas_component_draft',
    description: 'Submit a reusable Hcanvas SVG component draft to the connected Hcanvas workspace. Use this when the user asks to create or revise a reusable SVG component. Provide either a complete hadamard-canvas-pack/1 pack object, or name + svg (optional width/height/license/tags) so Hcanvas can wrap it into a validated pack. The draft is validated and stored as PENDING only: it is never auto-inserted, saved to the library or published; the user must preview, trial parameters and explicitly save or insert it in Hcanvas. Invalid or unsafe SVG/markup returns a precise error you can fix and resubmit.',
    inputSchema: z.strictObject({
      requestId: z.string().max(128).optional(),
      summary: z.string().max(2000).optional(),
      pack: z.record(z.string(), z.unknown()).optional(),
      name: z.string().max(160).optional(),
      svg: z.string().max(1_048_576).optional(),
      width: z.number().positive().max(10_000).optional(),
      height: z.number().positive().max(10_000).optional(),
      license: z.string().max(100).optional(),
      tags: z.array(z.string().max(40)).max(12).optional(),
    }),
    isReadOnly: () => false,
    isDestructive: () => false,
    isConcurrencySafe: () => false,
    async execute(input: {
      requestId?: string; summary?: string; pack?: Record<string, unknown>; name?: string; svg?: string;
      width?: number; height?: number; license?: string; tags?: string[];
    }) {
      try {
        const client = await liveHcanvasClient(options.workspace);
        if (!client.hasCapability(HCANVAS_COMPONENT_DRAFTS_V1)) {
          throw new Error('The connected Hcanvas version does not support AI component drafts (requires ' + HCANVAS_COMPONENT_DRAFTS_V1 + ').');
        }
        const submission = { version: 1 as const, ...input };
        if (!isHcanvasComponentDraftSubmissionV1(submission)) throw new Error('Provide either a complete pack or both name and svg.');
        return await client.request('api/integration/v1/component-drafts', { method: 'POST', body: JSON.stringify(submission) }, 30_000);
      } catch (error) { throw describeError(error); }
    },
  });

  return [contextTool, listTool, readTool, searchTool, applyTool, notebookReadTool, notebookApplyTool, annotationsTool, componentDraftTool];
}
