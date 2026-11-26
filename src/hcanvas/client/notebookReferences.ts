import type { HcDocument } from '../types.js';
import { parseNotebook } from '../notebook/format.js';
import type { NotebookEditorCell } from '../notebook/types.js';
import type { NotebookVariables } from '../notebook/variables.js';
import {
  notebookReferenceKey,
  notebookSourceKey,
  parseNotebookCellReference,
  sameNotebookSource,
  type NotebookCellReference,
  type NotebookSource,
} from '../notebook/references.js';
import type { KernelDescriptor, KernelRequest } from './kernelManager.js';
import { normalizeNotebookPageData } from './notebookPage.js';
import {
  loadNotebookOutputCache,
  notebookEditorDataFromFile,
  type NotebookOutputCache,
} from './notebookViewer.js';

export type NotebookReferenceErrorCode = 'invalid-reference' | 'source-missing' | 'not-notebook' | 'cell-missing';

export class NotebookReferenceError extends Error {
  constructor(public readonly code: NotebookReferenceErrorCode, message: string) {
    super(message);
    this.name = 'NotebookReferenceError';
  }
}

export interface ResolvedNotebookCell {
  source: NotebookSource;
  title: string;
  cell: NotebookEditorCell;
  variables: NotebookVariables;
  sourceRevision?: number;
  sourceHash?: string;
}

export interface NotebookReferenceResolverDeps {
  request: KernelRequest;
  getKernels?(): KernelDescriptor[];
  readOutputCache?(rootId: string, path: string): NotebookOutputCache;
}

export interface NotebookReferenceChange {
  source: NotebookSource;
  cellId?: string;
}

function isNotFound(error: unknown): boolean {
  return (error as { status?: number } | null)?.status === 404;
}

function findCell(cells: NotebookEditorCell[], reference: NotebookCellReference): NotebookEditorCell {
  const cell = cells.find(item => item.id === reference.cellId);
  if (!cell) throw new NotebookReferenceError('cell-missing', 'Notebook cell no longer exists: ' + reference.cellId);
  return cell;
}

async function resolvePage(reference: NotebookCellReference & { source: Extract<NotebookSource, { kind: 'page' }> }, deps: NotebookReferenceResolverDeps): Promise<ResolvedNotebookCell> {
  let doc: HcDocument;
  try {
    const result = await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(reference.source.docId));
    doc = result.doc;
  } catch (error) {
    if (isNotFound(error)) throw new NotebookReferenceError('source-missing', 'Source document no longer exists: ' + reference.source.docId);
    throw error;
  }
  const page = doc.pages.find(item => item.id === reference.source.pageId);
  if (!page) throw new NotebookReferenceError('source-missing', 'Source Notebook page no longer exists: ' + reference.source.pageId);
  if (page.extension?.format !== 'hadamard-notebook') throw new NotebookReferenceError('not-notebook', 'Source page is not a Notebook: ' + page.name);
  const data = normalizeNotebookPageData(page.extension.data, deps.getKernels?.() || []);
  return {
    source: reference.source,
    title: doc.title + ' / ' + page.name,
    cell: findCell(data.cells, reference),
    variables: data.variables || {},
    sourceRevision: doc.revision,
  };
}

async function resolveFile(reference: NotebookCellReference & { source: Extract<NotebookSource, { kind: 'file' }> }, deps: NotebookReferenceResolverDeps): Promise<ResolvedNotebookCell> {
  if (!reference.source.path.toLowerCase().endsWith('.hnb.md')) throw new NotebookReferenceError('not-notebook', 'Source file is not a .hnb.md Notebook: ' + reference.source.path);
  let content = '';
  let hash: string | undefined;
  try {
    const result = await deps.request<{ file: { content: string; hash?: string } }>('/api/files/read?root=' + encodeURIComponent(reference.source.rootId) + '&path=' + encodeURIComponent(reference.source.path));
    content = result.file.content;
    hash = result.file.hash;
  } catch (error) {
    if (isNotFound(error)) throw new NotebookReferenceError('source-missing', 'Source Notebook file no longer exists: ' + reference.source.path);
    throw error;
  }
  const parsed = parseNotebook(content);
  const readCache = deps.readOutputCache || loadNotebookOutputCache;
  const cache = readCache(reference.source.rootId, reference.source.path);
  const data = notebookEditorDataFromFile(parsed, deps.getKernels?.() || [], cache);
  return {
    source: reference.source,
    title: parsed.frontmatter.values.title || reference.source.path.split('/').pop() || reference.source.path,
    cell: findCell(data.cells, reference),
    variables: data.variables || {},
    ...(hash ? { sourceHash: hash } : {}),
  };
}

export async function resolveNotebookCellReference(value: unknown, deps: NotebookReferenceResolverDeps): Promise<ResolvedNotebookCell> {
  const reference = parseNotebookCellReference(value);
  if (!reference) throw new NotebookReferenceError('invalid-reference', 'Invalid Notebook cell reference');
  if (reference.source.kind === 'page') return resolvePage(reference as NotebookCellReference & { source: Extract<NotebookSource, { kind: 'page' }> }, deps);
  return resolveFile(reference as NotebookCellReference & { source: Extract<NotebookSource, { kind: 'file' }> }, deps);
}

export function notebookReferenceMatchesChange(reference: NotebookCellReference, change: NotebookReferenceChange): boolean {
  return sameNotebookSource(reference.source, change.source) && (change.cellId === undefined || change.cellId === reference.cellId);
}

export class NotebookReferenceBroker {
  private readonly pending = new Map<string, Promise<ResolvedNotebookCell>>();
  private readonly listeners = new Set<(change: NotebookReferenceChange) => void>();

  constructor(private readonly deps: NotebookReferenceResolverDeps) {}

  resolve(reference: NotebookCellReference): Promise<ResolvedNotebookCell> {
    const key = notebookReferenceKey(reference);
    const existing = this.pending.get(key);
    if (existing) return existing;
    const request = resolveNotebookCellReference(reference, this.deps).finally(() => {
      if (this.pending.get(key) === request) this.pending.delete(key);
    });
    this.pending.set(key, request);
    return request;
  }

  publish(change: NotebookReferenceChange): void {
    if (change.cellId) this.pending.delete(notebookReferenceKey({ source: change.source, cellId: change.cellId }));
    else {
      const prefix = notebookSourceKey(change.source) + ':cell:';
      for (const key of this.pending.keys()) if (key.startsWith(prefix)) this.pending.delete(key);
    }
    for (const listener of this.listeners) listener(change);
  }

  subscribe(listener: (change: NotebookReferenceChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
