export const NOTEBOOK_REFERENCE_BLOCK = 'notebook-ref';
export const NOTEBOOK_REFERENCE_VERSION = 1;

export type NotebookSource =
  | { kind: 'page'; docId: string; pageId: string }
  | { kind: 'file'; rootId: string; path: string };

export type NotebookReferenceView = 'cell' | 'source' | 'output';

export interface NotebookCellReference {
  version: typeof NOTEBOOK_REFERENCE_VERSION;
  source: NotebookSource;
  cellId: string;
  view: NotebookReferenceView;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseSource(value: unknown): NotebookSource | null {
  const source = record(value);
  if (!source) return null;
  if (source.kind === 'page' && nonEmptyString(source.docId) && nonEmptyString(source.pageId)) {
    return { kind: 'page', docId: source.docId, pageId: source.pageId };
  }
  if (source.kind === 'file' && nonEmptyString(source.rootId) && nonEmptyString(source.path)) {
    return { kind: 'file', rootId: source.rootId, path: source.path };
  }
  return null;
}

export function createNotebookCellReference(source: NotebookSource, cellId: string, view: NotebookReferenceView = 'cell'): NotebookCellReference {
  const reference = parseNotebookCellReference({ version: NOTEBOOK_REFERENCE_VERSION, source, cellId, view });
  if (!reference) throw new Error('Invalid Notebook cell reference');
  return reference;
}

export function parseNotebookCellReference(value: unknown): NotebookCellReference | null {
  const input = record(value);
  if (!input || input.version !== NOTEBOOK_REFERENCE_VERSION || !nonEmptyString(input.cellId)) return null;
  if (input.view !== 'cell' && input.view !== 'source' && input.view !== 'output') return null;
  const source = parseSource(input.source);
  return source ? { version: NOTEBOOK_REFERENCE_VERSION, source, cellId: input.cellId, view: input.view } : null;
}

export function notebookReferenceFromData(data: unknown): NotebookCellReference | null {
  return parseNotebookCellReference(record(data)?.notebookReference);
}

export function notebookSourceKey(source: NotebookSource): string {
  return source.kind === 'page'
    ? 'page:' + source.docId + ':' + source.pageId
    : 'file:' + source.rootId + ':' + source.path;
}

export function notebookReferenceKey(reference: Pick<NotebookCellReference, 'source' | 'cellId'>): string {
  return notebookSourceKey(reference.source) + ':cell:' + reference.cellId;
}

export function sameNotebookSource(left: NotebookSource, right: NotebookSource): boolean {
  return notebookSourceKey(left) === notebookSourceKey(right);
}
