import type { HcDocument } from '../types.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import type { NotebookSource } from '../notebook/references.js';
import { createHtmlNotebookFigure, createSvgNotebookFigure, requestNotebookFigureInsertion, type NotebookFigureRequest } from './notebookFigures.js';
import { createCanvasNotebookFigure } from './notebookCanvasFigures.js';

export interface NotebookFigureAgentDeps {
  request: NotebookFigureRequest;
  getDocument(): HcDocument | null;
}

export function createNotebookFigureAgent(deps: NotebookFigureAgentDeps) {
  return async (input: Record<string, unknown>, selection?: HcSelectionContext): Promise<unknown> => {
    const kind = String(input.kind || '');
    const selectedIds = new Set(selection?.items.map(item => item.id) || []);
    const requestedTarget = typeof input.targetCellId === 'string' ? input.targetCellId : undefined;
    if (requestedTarget && selectedIds.size && !selectedIds.has(requestedTarget)) throw new Error('The requested target cell is outside the shared selection.');
    const targetCellId = requestedTarget || selection?.items[0]?.id;
    const source = { kind: 'agent' as const, revision: selection?.revision ?? deps.getDocument()?.revision ?? 0 };
    const common = { caption: typeof input.caption === 'string' ? input.caption : undefined, alt: typeof input.alt === 'string' ? input.alt : undefined, width: typeof input.width === 'number' ? input.width : undefined, source };
    let figure;
    if (kind === 'canvas') {
      const current = deps.getDocument();
      const docId = typeof input.docId === 'string' ? input.docId : selection?.source.kind === 'page' ? selection.source.docId : current?.id;
      if (!docId) throw new Error('Canvas Figure requires a document ID.');
      const doc = current?.id === docId ? current : (await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(docId))).doc;
      const pageId = typeof input.pageId === 'string' ? input.pageId : selection?.source.kind === 'page' ? selection.source.pageId : undefined;
      const page = doc.pages.find(item => item.id === pageId && item.mode === 'infinite');
      if (!page) throw new Error('Canvas Figure source page is missing or is not Infinite.');
      const blockIds = Array.isArray(input.blockIds) ? input.blockIds.filter((id): id is string => typeof id === 'string') : selection?.items.filter(item => item.type === 'canvasBlock').map(item => item.id) || [];
      figure = await createCanvasNotebookFigure(page, blockIds, { caption: common.caption, docId: doc.id, revision: doc.revision }, deps.request);
      const notebook = input.notebook as NotebookSource | undefined;
      if (notebook?.kind) figure.notebook = notebook;
    } else {
      if (kind !== 'svg' && kind !== 'html') throw new Error('Agent Figure kind must be svg, html or canvas.');
      figure = kind === 'svg'
        ? await createSvgNotebookFigure({ ...common, svg: String(input.svg || '') }, deps.request)
        : await createHtmlNotebookFigure({ ...common, html: String(input.html || '') }, deps.request);
    }
    if (selection?.source && selection.items.every(item => item.type === 'codeCell' || item.type === 'markdownCell')) figure.notebook = selection.source;
    const target = requestNotebookFigureInsertion(figure, targetCellId);
    return { figureId: figure.id, kind: figure.kind, src: figure.src, revision: figure.source.revision, targetCellId: target.targetCellId };
  };
}
