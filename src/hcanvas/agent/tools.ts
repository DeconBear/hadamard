import type { HcOp } from '../types.js';
import { ToolRegistry, type RuntimeTool, type ToolPolicy } from '../../runtime-v2/tools.js';
import type { HcAgentTask } from './contracts.js';
import { searchContentEntries, type HcContentKind } from '../contentIndex.js';
import { assertWriteOpsInScope, filterEntriesForScope, projectDocumentForScope, requestedDoc, requestedPage, scopeDocId } from './scope.js';
import { agentToolSchema, auditedAgentTool, boundedAgentResult, fingerprintAgentTool, type HcAgentInput, type HcAgentToolDeps } from './toolShared.js';
import { createNotebookAgentTools } from './notebookTools.js';

export interface HcAgentToolContext { task: HcAgentTask }
function pageOutline(doc: Awaited<ReturnType<HcAgentToolDeps['store']['readDoc']>>, pageId?: string) {
  return doc.pages.filter(page => !pageId || page.id === pageId).map(page => ({
    id: page.id, name: page.name, mode: page.mode, width: page.width, height: page.height,
    blocks: (page.blocks || []).map(block => ({ id: block.id, type: block.type, x: block.x, y: block.y, w: block.w, h: block.h, z: block.z, text: String(block.text || block.markdown || block.name || '').slice(0, 240) })),
    ...(page.extension?.format === 'hadamard-notebook' ? { notebook: page.extension.data } : {}),
    ...(page.markdown !== undefined ? { markdown: page.markdown } : {}),
    ...(page.html !== undefined ? { html: page.html } : {}),
  }));
}
function pageTokens(input: HcAgentInput): Record<string, string> | undefined {
  if (!input.basePageTokens || typeof input.basePageTokens !== 'object' || Array.isArray(input.basePageTokens)) return undefined;
  return Object.fromEntries(Object.entries(input.basePageTokens as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

export function createHcanvasAgentTools(deps: HcAgentToolDeps): ToolRegistry {
  const tools: RuntimeTool[] = [
    {
      descriptor: {
        name: 'document_list', description: 'List document and page summaries allowed by the current scope.',
        input: agentToolSchema({ type: 'object', properties: {} }), behavior: { effect: 'read' },
      },
      async execute(context) {
        const task = (context.context as HcAgentToolContext).task;
        const scoped = scopeDocId(task);
        return auditedAgentTool(deps, context, { action: 'document.list', taskId: task.id }, async () => {
          const docs = await deps.store.listDocs();
          const result = await Promise.all(docs.filter(doc => !scoped || doc.id === scoped).map(async summary => {
            const doc = projectDocumentForScope(task, await deps.store.readDoc(summary.id));
            return { id: doc.id, title: doc.title, revision: doc.revision, updatedAt: doc.updatedAt, pages: doc.pages.map(page => ({ id: page.id, name: page.name, mode: page.mode })) };
          }));
          return boundedAgentResult(deps, context.runId, result);
        });
      },
    },
    {
      descriptor: {
        name: 'document_read',
        description: 'Read a document outline or selected page in the authorized Hcanvas scope. Large results are stored as explicit artifacts.',
        input: agentToolSchema({ type: 'object', properties: { docId: { type: 'string' }, pageId: { type: 'string' } } }),
        behavior: { effect: 'read' },
      },
      async execute(context, input: HcAgentInput) {
        const task = (context.context as HcAgentToolContext).task;
        const docId = requestedDoc(task, input);
        const pageId = requestedPage(task, input);
        return auditedAgentTool(deps, context, { action: 'document.read', docId, taskId: task.id, safeArgs: { pageId } }, async () => {
          const doc = projectDocumentForScope(task, await deps.store.readDoc(docId));
          return boundedAgentResult(deps, context.runId, { docId: doc.id, title: doc.title, revision: doc.revision, pages: pageOutline(doc, pageId) });
        });
      },
    },
    {
      descriptor: {
        name: 'document_apply',
        description: 'Apply Hcanvas operations with current baseRevision and optional page content tokens. Always read first.',
        input: agentToolSchema({ type: 'object', required: ['ops', 'baseRevision'], properties: { docId: { type: 'string' }, baseRevision: { type: 'number' }, basePageTokens: { type: 'object' }, dryRun: { type: 'boolean' }, idempotencyKey: { type: 'string' }, summary: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } } } }, ['ops', 'baseRevision']),
        behavior: { effect: 'side-effect', requiresApproval: true },
      },
      async execute(context, input: HcAgentInput) {
        const task = (context.context as HcAgentToolContext).task;
        const docId = requestedDoc(task, input);
        if (!Array.isArray(input.ops) || input.ops.length === 0) throw new Error('ops must be a non-empty array');
        if (typeof input.baseRevision !== 'number' || !Number.isInteger(input.baseRevision)) throw new Error('baseRevision must be an integer');
        const ops = input.ops as HcOp[];
        assertWriteOpsInScope(task, ops);
        const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : context.idempotencyKey || '';
        const fingerprint = fingerprintAgentTool(input);
        if (key && input.dryRun !== true) {
          const existing = deps.storage.idempotentResult<unknown>(task.id, context.runId, key, fingerprint);
          if (existing) {
            if (existing.fingerprint !== fingerprint) throw new Error('Idempotency key was reused with a different operation.');
            return boundedAgentResult(deps, context.runId, existing.result);
          }
        }
        const basePageTokens = pageTokens(input);
        const result = await auditedAgentTool(deps, context, {
          action: 'document.apply', docId, taskId: task.id, baseRevision: input.baseRevision,
          safeArgs: { dryRun: input.dryRun === true, ops: ops.map(op => ({ op: op.op, ...('pageId' in op ? { pageId: op.pageId } : {}) })) },
        }, () => deps.store.applyOps(docId, {
          baseRevision: input.baseRevision as number,
          ...(basePageTokens ? { basePageTokens } : {}),
          ops, actor: 'hcanvas-agent:' + context.runId,
          summary: typeof input.summary === 'string' ? input.summary.slice(0, 200) : 'Hcanvas Agent edit',
          source: 'agent', dryRun: input.dryRun === true,
        }));
        if (key && result.dryRun !== true) deps.storage.saveIdempotentResult({ taskId: task.id, runId: context.runId, key, fingerprint, result });
        return boundedAgentResult(deps, context.runId, result);
      },
    },
    {
      descriptor: {
        name: 'workspace_search',
        description: 'Search documents, pages, blocks and Notebook cells allowed by the current scope. Workspace scope enables cross-document search.',
        input: agentToolSchema({ type: 'object', required: ['query'], properties: { query: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'number' } } }, ['query']),
        behavior: { effect: 'read' },
      },
      async execute(context, input: HcAgentInput) {
        const task = (context.context as HcAgentToolContext).task;
        const query = String(input.query || '').trim();
        if (!query) throw new Error('query is required');
        const entries = filterEntriesForScope(task, await deps.content.entries());
        const kind = typeof input.kind === 'string' ? input.kind as HcContentKind | 'all' : 'all';
        return auditedAgentTool(deps, context, { action: 'content.search', taskId: task.id, safeArgs: { kind, limit: input.limit } }, async () =>
          searchContentEntries(entries, query, kind, typeof input.limit === 'number' ? input.limit : 20));
      },
    },
    ...createNotebookAgentTools(deps),
  ];
  return new ToolRegistry(tools);
}

export function createHcanvasToolPolicy(): ToolPolicy<HcAgentToolContext> {
  return {
    authorize(request) {
      if (request.context.approval?.outcome === 'approve') return { type: 'allow' };
      const mode = request.context.context.task.permissionMode;
      if (request.tool.behavior?.effect !== 'side-effect') return { type: 'allow' };
      if (mode === 'readOnly') return { type: 'deny', reason: 'This Agent task is read-only.' };
      if (mode === 'allowEdits') return { type: 'allow' };
      const input = request.input as HcAgentInput;
      return {
        type: 'interrupt',
        interruptionId: 'approval_' + request.context.runId.replace(/[^A-Za-z0-9_]/g, '') + '_' + request.context.callId.replace(/[^A-Za-z0-9_]/g, ''),
        reason: 'Approve this Hcanvas write before it is executed. Review the target, operations and base revision.',
        metadata: {
          docId: scopeDocId(request.context.context.task), baseRevision: input.baseRevision,
          operationCount: Array.isArray(input.ops) ? input.ops.length : 0,
          previewAvailable: true,
        },
      };
    },
  };
}
