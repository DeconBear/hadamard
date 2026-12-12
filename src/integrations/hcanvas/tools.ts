import { z } from 'zod';
import type { AgentToolDefinition, CreateToolOptions } from '../../types.js';
import type { HcDocument, HcPage } from '../../hcanvas/types.js';
import { pageContentToken } from '../../hcanvas/pageVersion.js';
import { tool } from '../../runtime/tools.js';
import { HcanvasIntegrationError, HcanvasIntegrationUnavailableError, liveHcanvasClient, type HcanvasContext } from './client.js';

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
    description: 'Read one Hcanvas document. Without pageId returns document metadata and page summaries; with pageId returns that page content and pageToken. Read a page before replacing its content.',
    inputSchema: z.strictObject({
      docId: z.string().optional(),
      pageId: z.string().optional(),
    }),
    isReadOnly: () => true,
    isConcurrencySafe: () => true,
    async execute(input: { docId?: string; pageId?: string }) {
      try {
        const { client, context } = await contextOrThrow(options.workspace);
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

  return [contextTool, listTool, readTool, searchTool, applyTool];
}
