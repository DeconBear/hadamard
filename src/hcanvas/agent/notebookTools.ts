import { randomUUID } from 'node:crypto';
import type { RuntimeTool } from '../../runtime-v2/tools.js';
import type { HcPage } from '../types.js';
import type { NotebookEditorCell, NotebookEditorData } from '../notebook/types.js';
import { pageContentToken } from '../pageVersion.js';
import { notebookCellAnchor } from '../notebook/references.js';
import { parseNotebook, serializeNotebook, type NotebookCell } from '../notebook/format.js';
import { assertNotebookFigure, upsertNotebookFigureMarkdown, type HcNotebookFigure } from '../notebook/figures.js';
import type { HcAgentTask } from './contracts.js';
import { requestedDoc, requestedPage, scopePageId } from './scope.js';
import { agentToolSchema, auditedAgentTool, boundedAgentResult, fingerprintAgentTool, type HcAgentCallContext, type HcAgentInput, type HcAgentToolDeps } from './toolShared.js';

function id(): string { return 'nbcell_' + randomUUID().replace(/-/g, '').slice(0, 16); }
function fileSelection(task: HcAgentTask): { rootId: string; path: string } | null {
  return task.scope.kind === 'selection' && task.scope.selection.source.kind === 'file'
    ? { rootId: task.scope.selection.source.rootId, path: task.scope.selection.source.path } : null;
}
function assertFileScope(task: HcAgentTask, rootId: string, path: string): void {
  const selected = fileSelection(task);
  if (selected && (selected.rootId !== rootId || selected.path !== path)) throw new Error('This Notebook file is outside the current selection.');
  if (!selected && task.scope.kind !== 'workspace') throw new Error('File Notebook access requires a file selection or workspace scope.');
}
function nativePage(task: HcAgentTask, page: HcPage): HcPage {
  if (fileSelection(task)) throw new Error('Use rootId and path for the selected file Notebook.');
  if (page.extension?.format !== 'hadamard-notebook') throw new Error('The requested page is not a native Hcanvas Notebook: ' + page.id);
  return page;
}
function assertCellWriteScope(task: HcAgentTask, ops: Array<Record<string, unknown>>): void {
  if (task.scope.kind !== 'selection') return;
  const selected = new Set(task.scope.selection.items.map(item => item.id));
  for (const op of ops) {
    const cellId = op.cellId || op.targetCellId;
    if (op.op === 'insert_cell' || typeof cellId !== 'string' || !selected.has(cellId)) throw new Error('A Notebook write targets a cell outside the current selection.');
  }
}
function svgFigure(input: Record<string, unknown>): string {
  if (typeof input.src === 'string' && input.src) return input.src;
  if (typeof input.svg !== 'string') throw new Error('An SVG Figure requires src or svg.');
  const svg = input.svg.trim();
  if (!/^<svg\b/iu.test(svg) || /<\/script|<script\b|<foreignObject\b|javascript:|\son[a-z]+\s*=/iu.test(svg)) throw new Error('Unsafe SVG Figure source.');
  return 'data:image/svg+xml;base64,' + Buffer.from(svg, 'utf8').toString('base64');
}
function figureValue(input: Record<string, unknown>, task: HcAgentTask, revision: number, docId: string | undefined, pageId: string | undefined, cellId: string): HcNotebookFigure {
  const kind = input.kind === 'html' || input.kind === 'canvas' ? input.kind : 'svg';
  if (kind === 'html' && (typeof input.src !== 'string' || !input.src.startsWith('/api/assets/raw/'))) throw new Error('HTML Figures require an existing workspace asset URL.');
  const source = {
    kind: 'agent' as const, revision,
    ...(docId ? { docId } : {}), ...(pageId ? { pageId } : {}), cellId,
  };
  const figure: HcNotebookFigure = {
    id: typeof input.id === 'string' ? input.id : 'fig_' + randomUUID().replace(/-/g, ''),
    kind,
    src: kind === 'svg' ? svgFigure(input) : String(input.src || ''),
    caption: typeof input.caption === 'string' ? input.caption : 'Agent Figure',
    ...(typeof input.alt === 'string' ? { alt: input.alt } : {}),
    ...(typeof input.width === 'number' ? { width: input.width } : {}),
    source,
    ...(docId && pageId ? { notebook: { kind: 'page' as const, docId, pageId } } : {}),
    notebookCellId: cellId,
  };
  if (task.scope.kind === 'selection' && task.scope.selection.source.kind === 'file') figure.notebook = { kind: 'file', rootId: task.scope.selection.source.rootId, path: task.scope.selection.source.path };
  assertNotebookFigure(figure);
  return figure;
}
function figureOp(ops: Array<Record<string, unknown>>): Record<string, unknown> | null {
  return ops.find(op => op.op === 'upsert_figure') || null;
}
function updateNativeCells(data: NotebookEditorData, ops: Array<Record<string, unknown>>, task: HcAgentTask, revision: number, docId: string, pageId: string): NotebookEditorData {
  const cells = structuredClone(data.cells);
  for (const op of ops) {
    const cellId = String(op.cellId || op.targetCellId || '');
    const index = cells.findIndex(cell => cell.id === cellId);
    if (op.op === 'insert_cell') {
      const value = op.cell as Record<string, unknown> | undefined;
      if (!value || typeof value.source !== 'string') throw new Error('insert_cell requires cell.source.');
      const nextId = typeof value.id === 'string' ? value.id : id();
      if (cells.some(cell => cell.id === nextId)) throw new Error('Notebook cell already exists: ' + nextId);
      const after = typeof op.afterCellId === 'string' ? cells.findIndex(cell => cell.id === op.afterCellId) : cells.length - 1;
      cells.splice(after + 1, 0, {
        id: nextId, kind: value.kind === 'code' ? 'code' : 'markdown', source: value.source,
        ...(typeof value.language === 'string' ? { language: value.language } : {}),
        ...(typeof value.kernelId === 'string' ? { kernelId: value.kernelId } : {}),
        ...(value.kind === 'code' ? { executable: value.executable !== false } : {}),
      });
      continue;
    }
    if (index < 0) throw new Error('Notebook cell not found: ' + cellId);
    if (op.op === 'delete_cell') { cells.splice(index, 1); continue; }
    if (op.op === 'update_cell') {
      if (typeof op.source !== 'string') throw new Error('update_cell requires source.');
      if (typeof op.baseCellHash === 'string' && fingerprintAgentTool(cells[index]!.source) !== op.baseCellHash) throw new Error('Notebook cell content changed: ' + cellId);
      cells[index] = { ...cells[index]!, source: op.source };
      continue;
    }
    if (op.op === 'upsert_figure') {
      const input = op.figure as Record<string, unknown> | undefined;
      if (!input) throw new Error('upsert_figure requires figure.');
      const figure = figureValue(input, task, revision, docId, pageId, cellId);
      cells[index] = { ...cells[index]!, source: upsertNotebookFigureMarkdown(cells[index]!.source, figure) };
      continue;
    }
    throw new Error('Unsupported Notebook operation: ' + op.op);
  }
  return { ...data, cells };
}
function updateFileCells(parsed: ReturnType<typeof parseNotebook>, ops: Array<Record<string, unknown>>, task: HcAgentTask, docId?: string, pageId?: string): NotebookCell[] {
  const editorData = updateNativeCells({ cells: parsed.cells.map(cell => ({ id: cell.id || notebookCellAnchor(cell.source), kind: cell.kind, source: cell.source, ...(cell.kind === 'code' ? { language: cell.language, executable: cell.exec } : {}) })) }, ops, task, 0, docId || '', pageId || '');
  return editorData.cells.map(cell => cell.kind === 'code'
    ? { kind: 'code', info: cell.language || 'text', language: cell.language || 'text', exec: cell.executable !== false, id: cell.id, source: cell.source }
    : { kind: 'markdown', source: cell.source });
}

export function createNotebookAgentTools(deps: HcAgentToolDeps): RuntimeTool[] {
  const read = async (context: HcAgentCallContext, task: HcAgentTask, input: HcAgentInput): Promise<unknown> => {
    if (typeof input.rootId === 'string' || typeof input.path === 'string') {
      const rootId = String(input.rootId || '');
      const filePath = String(input.path || '');
      assertFileScope(task, rootId, filePath);
      return auditedAgentTool(deps, context, { action: 'notebook.read', taskId: task.id, safeArgs: { rootId, path: filePath } }, async () => {
        const file = await deps.files.read(rootId, filePath);
        return boundedAgentResult(deps, context.runId, { source: { kind: 'file', rootId, path: filePath }, hash: file.hash, mtime: file.mtime, notebook: parseNotebook(file.content) });
      });
    }
    const docId = requestedDoc(task, input);
    const pageId = requestedPage(task, input);
    if (!pageId) throw new Error('pageId is required to read a native Notebook.');
    return auditedAgentTool(deps, context, { action: 'notebook.read', docId, taskId: task.id, safeArgs: { pageId } }, async () => {
      const doc = await deps.store.readDoc(docId);
      const page = nativePage(task, doc.pages.find(item => item.id === pageId) || (() => { throw new Error('Notebook page not found: ' + pageId); })());
      const result = { source: { kind: 'page', docId, pageId }, revision: doc.revision, pageToken: pageContentToken(page), notebook: page.extension!.data as NotebookEditorData };
      if (task.scope.kind === 'selection') {
        const selected = new Set(task.scope.selection.items.map(item => item.id));
        result.notebook = { ...result.notebook, cells: result.notebook.cells.filter(cell => selected.has(cell.id)) };
      }
      return boundedAgentResult(deps, context.runId, result);
    });
  };
  const write = async (context: HcAgentCallContext & { idempotencyKey?: string }, task: HcAgentTask, input: HcAgentInput): Promise<unknown> => {
    if (!Array.isArray(input.ops) || !input.ops.length) throw new Error('Notebook ops must be a non-empty array.');
    const ops = input.ops as Array<Record<string, unknown>>;
    assertCellWriteScope(task, ops);
    const key = typeof input.idempotencyKey === 'string' ? input.idempotencyKey.trim() : context.idempotencyKey || '';
    const fingerprint = fingerprintAgentTool(input);
    if (key) {
      const existing = deps.storage.idempotentResult<unknown>(task.id, context.runId, key, fingerprint);
      if (existing) {
        if (existing.fingerprint !== fingerprint) throw new Error('Idempotency key was reused with a different Notebook operation.');
        return existing.result;
      }
    }
    const isFile = typeof input.rootId === 'string' || typeof input.path === 'string';
    const docId = isFile ? undefined : requestedDoc(task, input);
    const result = await auditedAgentTool(deps, context, { action: 'notebook.apply', ...(docId ? { docId } : {}), taskId: task.id, baseRevision: typeof input.baseRevision === 'number' ? input.baseRevision : undefined, safeArgs: { dryRun: input.dryRun === true, ops: ops.map(op => ({ op: String(op.op || '').slice(0, 80), pageId: typeof input.pageId === 'string' ? input.pageId : undefined, cellId: String(op.cellId || op.targetCellId || '').slice(0, 160) })) } }, async () => {
      if (isFile) {
        const rootId = String(input.rootId || '');
        const filePath = String(input.path || '');
        assertFileScope(task, rootId, filePath);
        if (typeof input.baseHash !== 'string' || !input.baseHash) throw new Error('baseHash is required for a file Notebook write.');
        const current = await deps.files.read(rootId, filePath);
        const parsed = parseNotebook(current.content);
        const cells = updateFileCells(parsed, ops, task);
        const content = serializeNotebook({ frontmatter: parsed.frontmatter, eol: parsed.eol, trailingNewline: parsed.trailingNewline, cells });
        if (input.dryRun === true) return { dryRun: true, changed: true, rootId, path: filePath, content };
        const written = await deps.files.write(rootId, filePath, content, { expectedHash: input.baseHash });
        return { dryRun: false, changed: true, rootId, path: filePath, ...written };
      }
      const pageId = requestedPage(task, input);
      if (!pageId) throw new Error('pageId is required for a native Notebook write.');
      if (typeof input.baseRevision !== 'number' || !Number.isInteger(input.baseRevision)) throw new Error('baseRevision must be an integer.');
      if (typeof input.basePageToken !== 'string' || !input.basePageToken) throw new Error('basePageToken is required for a native Notebook write.');
      const doc = await deps.store.readDoc(docId!);
      const page = nativePage(task, doc.pages.find(item => item.id === pageId) || (() => { throw new Error('Notebook page not found: ' + pageId); })());
      if (doc.revision !== input.baseRevision || pageContentToken(page) !== input.basePageToken) throw new Error('Revision conflict: latest revision is ' + doc.revision);
      const data = page.extension!.data as NotebookEditorData;
      const next = updateNativeCells(data, ops, task, input.baseRevision, docId!, pageId);
      const applied = await deps.store.applyOps(docId!, {
        baseRevision: input.baseRevision, basePageTokens: { [pageId]: input.basePageToken },
        actor: 'hcanvas-agent:' + context.runId, summary: 'Hcanvas Agent Notebook edit', source: 'agent',
        dryRun: input.dryRun === true,
        ops: [{ op: 'update_page', pageId, patch: { extension: { ...page.extension!, data: next } } }],
      });
      return { ...applied, pageId, cells: next.cells.map(cell => cell.id) };
    });
    if (key && (result as { dryRun?: boolean }).dryRun !== true) deps.storage.saveIdempotentResult({ taskId: task.id, runId: context.runId, key, fingerprint, result });
    return boundedAgentResult(deps, context.runId, result);
  };
  return [
    {
      descriptor: {
        name: 'notebook_read', description: 'Read a native or .hnb.md Notebook with cell IDs and the revision/pageToken or file hash required for writes.',
        input: agentToolSchema({ type: 'object', properties: { docId: { type: 'string' }, pageId: { type: 'string' }, rootId: { type: 'string' }, path: { type: 'string' } } }),
        behavior: { effect: 'read' },
      },
      execute: (context, input: HcAgentInput) => read(context, (context.context as { task: HcAgentTask }).task, input),
    },
    {
      descriptor: {
        name: 'notebook_apply', description: 'Insert, update or delete Notebook cells and Figures with revision, page token or file hash checks. Never rewrites unrelated cells.',
        input: agentToolSchema({ type: 'object', required: ['ops'], properties: { docId: { type: 'string' }, pageId: { type: 'string' }, rootId: { type: 'string' }, path: { type: 'string' }, baseRevision: { type: 'number' }, basePageToken: { type: 'string' }, baseHash: { type: 'string' }, dryRun: { type: 'boolean' }, idempotencyKey: { type: 'string' }, ops: { type: 'array', items: { type: 'object' } } } }, ['ops']),
        behavior: { effect: 'side-effect', requiresApproval: true },
      },
      execute: (context, input: HcAgentInput) => write(context, (context.context as { task: HcAgentTask }).task, input),
    },
  ];
}
