import type { HcStore } from '../store.js';
import type { HcOp } from '../types.js';
import { ToolRegistry, type RuntimeTool, type ToolPolicy, type ToolSchema } from '../../runtime-v2/tools.js';
import type { HcAgentTask } from './contracts.js';
import type { HcanvasAuditStore } from '../audit/store.js';
import { buildDocumentEntries, searchContentEntries, type HcContentKind } from '../contentIndex.js';

export interface HcAgentToolContext { task: HcAgentTask }
interface ToolDeps { store: HcStore; audit: HcanvasAuditStore }
type Input = Record<string, unknown>;

function schema<T extends Input>(jsonSchema: Record<string, unknown>, required: readonly string[] = []): ToolSchema<T> {
  return {
    jsonSchema,
    parse(value: unknown): T {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Tool input must be an object');
      const input = value as Record<string, unknown>;
      for (const key of required) if (input[key] === undefined || input[key] === null || input[key] === '') throw new TypeError('Missing required tool input: ' + key);
      return input as T;
    },
  };
}
function scopeDocId(task: HcAgentTask): string | null {
  if (task.scope.kind === 'document') return task.scope.docId;
  if (task.scope.kind === 'page' || task.scope.kind === 'selection') return task.scope.target.document.id;
  return null;
}
function requestedDoc(task: HcAgentTask, input: Input): string {
  const scoped = scopeDocId(task);
  const requested = typeof input.docId === 'string' && input.docId ? input.docId : scoped;
  if (!requested) throw new Error('docId is required for a workspace-scoped read');
  if (scoped && requested !== scoped) throw new Error('This document is outside the current Agent scope: ' + requested);
  return requested;
}
async function audited<T>(deps: ToolDeps, context: { runId: string; callId: string }, input: { action: string; docId?: string; taskId: string; baseRevision?: number; safeArgs?: Record<string, unknown> }, execute: () => Promise<T>): Promise<T> {
  const operation = deps.audit.start({
    operationId: 'op_' + context.callId.replace(/[^A-Za-z0-9]/g, ''),
    requestId: 'req_' + context.runId.replace(/[^A-Za-z0-9_]/g, ''),
    source: 'agent', actor: 'hcanvas-agent', action: input.action, taskId: input.taskId, runId: context.runId,
    ...(input.docId ? { target: { docId: input.docId } } : {}),
    ...(input.baseRevision !== undefined ? { baseRevision: input.baseRevision } : {}),
    ...(input.safeArgs ? { safeArgs: input.safeArgs } : {}),
  });
  try {
    const result = await execute();
    const revision = (result as { doc?: { revision?: number }; revision?: number } | null)?.doc?.revision ?? (result as { revision?: number } | null)?.revision;
    deps.audit.settle(operation.operationId, 'succeeded', { ...(typeof revision === 'number' ? { resultRevision: revision } : {}) });
    return result;
  } catch (error) {
    deps.audit.settle(operation.operationId, 'failed', { errorCode: (error as { code?: string }).code || 'agent_tool_failed', errorMessage: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
function pageOutline(doc: Awaited<ReturnType<HcStore['readDoc']>>, pageId?: string) {
  return doc.pages.filter(page => !pageId || page.id === pageId).map(page => ({
    id: page.id, name: page.name, mode: page.mode, width: page.width, height: page.height,
    blocks: (page.blocks || []).map(block => ({ id: block.id, type: block.type, x: block.x, y: block.y, w: block.w, h: block.h, z: block.z, text: String(block.text || block.markdown || block.name || '').slice(0, 240) })),
    ...(page.extension?.format === 'hadamard-notebook' ? { notebook: page.extension.data } : {}),
    ...(page.markdown !== undefined ? { markdown: page.markdown.slice(0, 24000) } : {}),
    ...(page.html !== undefined ? { html: page.html.slice(0, 24000) } : {}),
  }));
}

export function createHcanvasAgentTools(deps: ToolDeps): ToolRegistry {
  const tools: RuntimeTool[] = [
    {
      descriptor: {
        name: 'document_read',
        description: 'Read a document outline or selected page in the authorized Hcanvas scope. Returns the current revision.',
        input: schema({ type: 'object', properties: { docId: { type: 'string' }, pageId: { type: 'string' } } }),
        behavior: { effect: 'read' },
      },
      async execute(context, input: Input) {
        const task = (context.context as HcAgentToolContext).task;
        const docId = requestedDoc(task, input);
        return audited(deps, context, { action: 'document.read', docId, taskId: task.id, safeArgs: { pageId: input.pageId } }, async () => {
          const doc = await deps.store.readDoc(docId);
          return { docId: doc.id, title: doc.title, revision: doc.revision, pages: pageOutline(doc, typeof input.pageId === 'string' ? input.pageId : undefined) };
        });
      },
    },
    {
      descriptor: {
        name: 'document_apply',
        description: 'Apply Hcanvas operations with a current baseRevision. Always read first. Writes may require user approval.',
        input: schema({ type: 'object', required: ['ops', 'baseRevision'], properties: { docId: { type: 'string' }, baseRevision: { type: 'number' }, summary: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } } } }, ['ops', 'baseRevision']),
        behavior: { effect: 'side-effect', requiresApproval: true },
      },
      async execute(context, input: Input) {
        const task = (context.context as HcAgentToolContext).task;
        const docId = requestedDoc(task, input);
        if (!Array.isArray(input.ops) || input.ops.length === 0) throw new Error('ops must be a non-empty array');
        if (typeof input.baseRevision !== 'number' || !Number.isInteger(input.baseRevision)) throw new Error('baseRevision must be an integer');
        const ops = input.ops as HcOp[];
        return audited(deps, context, {
          action: 'document.apply', docId, taskId: task.id, baseRevision: input.baseRevision,
          safeArgs: { ops: ops.map(op => ({ op: op.op, ...('pageId' in op ? { pageId: op.pageId } : {}) })) },
        }, () => deps.store.applyOps(docId, {
          baseRevision: input.baseRevision as number,
          ops,
          actor: 'hcanvas-agent:' + context.runId,
          summary: typeof input.summary === 'string' ? input.summary.slice(0, 200) : 'Hcanvas Agent edit',
          source: 'agent',
          ...(context.idempotencyKey ? { idempotencyKey: context.idempotencyKey } : {}),
        }));
      },
    },
    {
      descriptor: {
        name: 'workspace_search',
        description: 'Search documents, pages, blocks and Notebook cells allowed by the current scope. Workspace scope enables cross-document search.',
        input: schema({ type: 'object', required: ['query'], properties: { query: { type: 'string' }, kind: { type: 'string' }, limit: { type: 'number' } } }, ['query']),
        behavior: { effect: 'read' },
      },
      async execute(context, input: Input) {
        const task = (context.context as HcAgentToolContext).task;
        const query = String(input.query || '').trim();
        if (!query) throw new Error('query is required');
        const scoped = scopeDocId(task);
        const docs = await deps.store.listDocs();
        const entries = (await Promise.all(docs.filter(doc => !scoped || doc.id === scoped).map(async summary => buildDocumentEntries(await deps.store.readDoc(summary.id))))).flat();
        const kind = typeof input.kind === 'string' ? input.kind as HcContentKind | 'all' : 'all';
        return searchContentEntries(entries, query, kind, typeof input.limit === 'number' ? input.limit : 20);
      },
    },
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
      return {
        type: 'interrupt',
        interruptionId: 'approval_' + request.context.runId.replace(/[^A-Za-z0-9_]/g, '') + '_' + request.context.callId.replace(/[^A-Za-z0-9_]/g, ''),
        reason: 'Approve this Hcanvas write before it is executed. Review the target, operations and base revision.',
        metadata: { docId: scopeDocId(request.context.context.task), baseRevision: (request.input as Input).baseRevision },
      };
    },
  };
}
