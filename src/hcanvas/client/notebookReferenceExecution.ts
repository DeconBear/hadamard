import type { HcDocument } from '../types.js';
import { pageContentToken } from '../pageVersion.js';
import type { NotebookCellReference, NotebookSource } from '../notebook/references.js';
import type { NotebookVariables } from '../notebook/variables.js';
import { parseNotebook, serializeNotebook } from '../notebook/format.js';
import type { KernelDescriptor, KernelManager, KernelRequest, KernelScope } from './kernelManager.js';
import {
  notebookExecutionCenter,
  type NotebookExecutionTask,
} from './notebookExecutionCenter.js';
import {
  loadNotebookOutputCache,
  notebookEditorDataFromFile,
  storeNotebookCellOutputs,
  withFrontmatterValues,
} from './notebookViewer.js';
import { normalizeNotebookPageData } from './notebookPage.js';
import {
  resolveNotebookCellReference,
  type ResolvedNotebookCell,
} from './notebookReferences.js';

export interface NotebookReferenceExecutionDeps {
  request: KernelRequest;
  getKernels(): KernelDescriptor[];
  getKernelManager(): KernelManager | null;
}

export function notebookScopeForSource(source: NotebookSource): KernelScope {
  return source.kind === 'page'
    ? { kind: 'page', key: source.pageId }
    : { kind: 'file', key: source.rootId + ':' + source.path };
}

function settled(task: NotebookExecutionTask): boolean {
  return task.outputs !== undefined && ['ok', 'error', 'aborted', 'cancelled', 'failed'].includes(task.status);
}

async function waitForTask(task: NotebookExecutionTask): Promise<void> {
  if (settled(task)) return;
  await new Promise<void>(resolve => {
    const unsubscribe = notebookExecutionCenter.subscribe(task.id, current => {
      if (!settled(current)) return;
      unsubscribe();
      resolve();
    });
  });
}

async function persistNativePage(reference: NotebookCellReference & { source: Extract<NotebookSource, { kind: 'page' }> }, resolved: ResolvedNotebookCell, task: NotebookExecutionTask, deps: NotebookReferenceExecutionDeps): Promise<void> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const result = await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(reference.source.docId));
    const page = result.doc.pages.find(item => item.id === reference.source.pageId);
    if (!page || page.extension?.format !== 'hadamard-notebook') throw new Error('The source Notebook page no longer exists.');
    const pageToken = pageContentToken(page);
    const data = normalizeNotebookPageData(page.extension.data, deps.getKernels());
    const cell = data.cells.find(item => item.id === reference.cellId);
    if (!cell) throw new Error('The source Notebook cell no longer exists: ' + reference.cellId);
    cell.outputs = task.outputs || [];
    cell.stale = cell.source !== task.source;
    cell.executionCount = Math.max(cell.executionCount || 0, (resolved.cell.executionCount || 0) + 1);
    if (task.variables) data.variables = task.variables;
    try {
      await deps.request('/api/docs/' + encodeURIComponent(reference.source.docId) + '/apply', {
        method: 'POST',
        body: JSON.stringify({ ops: [{ op: 'update_page', pageId: page.id, patch: { extension: { format: 'hadamard-notebook', data } } }], baseRevision: result.doc.revision, basePageTokens: { [page.id]: pageToken }, actor: 'notebook-reference' }),
      });
      return;
    } catch (error) {
      lastError = error;
      if ((error as { status?: number }).status !== 409) throw error;
    }
  }
  throw lastError || new Error('The Notebook result could not be saved.');
}

async function persistFile(reference: NotebookCellReference & { source: Extract<NotebookSource, { kind: 'file' }> }, resolved: ResolvedNotebookCell, task: NotebookExecutionTask, deps: NotebookReferenceExecutionDeps): Promise<void> {
  const outputs = task.outputs || [];
  storeNotebookCellOutputs(reference.source.rootId, reference.source.path, {
    ...resolved.cell,
    source: task.source,
    outputs,
    executionCount: (resolved.cell.executionCount || 0) + 1,
    stale: false,
  });
  if (!task.variables || JSON.stringify(task.variables) === JSON.stringify(resolved.variables)) return;
  const latest = await deps.request<{ file: { content: string; hash?: string; mtime?: number } }>('/api/files/read?root=' + encodeURIComponent(reference.source.rootId) + '&path=' + encodeURIComponent(reference.source.path));
  const parsed = parseNotebook(latest.file.content);
  const kernels = deps.getKernels();
  const data = notebookEditorDataFromFile(parsed, kernels, loadNotebookOutputCache(reference.source.rootId, reference.source.path));
  if (!data.cells.some(cell => cell.id === reference.cellId)) throw new Error('The source Notebook cell no longer exists: ' + reference.cellId);
  data.variables = task.variables;
  withFrontmatterValues(parsed, data, kernels);
  await deps.request('/api/files/write', {
    method: 'POST',
    body: JSON.stringify({
      root: reference.source.rootId,
      path: reference.source.path,
      content: serializeNotebook(parsed),
      ...(latest.file.hash ? { expectedHash: latest.file.hash } : {}),
      ...(latest.file.mtime !== undefined ? { expectedMtime: latest.file.mtime } : {}),
    }),
  });
}

export async function runNotebookReference(reference: NotebookCellReference, deps: NotebookReferenceExecutionDeps): Promise<NotebookExecutionTask> {
  const resolved = await resolveNotebookCellReference(reference, deps);
  const kernels = deps.getKernels();
  const kernel = kernels.find(item => item.id === resolved.cell.kernelId)
    || kernels.find(item => item.language === resolved.cell.language || item.id === resolved.cell.language || (item.defaultFor || []).includes(resolved.cell.language || ''))
    || kernels.find(item => item.id === 'python' || item.language === 'python')
    || kernels[0];
  if (!kernel) throw new Error('Enable and trust a compatible kernel before running this reference.');
  const manager = deps.getKernelManager();
  if (!manager) throw new Error('The kernel runtime is unavailable.');
  const task = notebookExecutionCenter.start({
    cellId: reference.cellId,
    notebookTitle: resolved.title,
    scope: notebookScopeForSource(reference.source),
    kernel,
    source: resolved.cell.source,
    variables: resolved.variables,
    manager,
    request: deps.request,
  });
  await waitForTask(task);
  if (reference.source.kind === 'page') await persistNativePage(reference as NotebookCellReference & { source: Extract<NotebookSource, { kind: 'page' }> }, resolved, task, deps);
  else await persistFile(reference as NotebookCellReference & { source: Extract<NotebookSource, { kind: 'file' }> }, resolved, task, deps);
  return task;
}
