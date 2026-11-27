import type { HcDocument } from '../types.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import { createHtmlNotebookFigure, createSvgNotebookFigure, requestNotebookFigureInsertion, type NotebookFigureRequest } from './notebookFigures.js';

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
    const figure = kind === 'svg'
      ? await createSvgNotebookFigure({ ...common, svg: String(input.svg || '') }, deps.request)
      : kind === 'html' ? await createHtmlNotebookFigure({ ...common, html: String(input.html || '') }, deps.request)
      : (() => { throw new Error('Agent Figure kind must be svg or html.'); })();
    if (selection?.source) figure.notebook = selection.source;
    const target = requestNotebookFigureInsertion(figure, targetCellId);
    return { figureId: figure.id, kind: figure.kind, src: figure.src, revision: figure.source.revision, targetCellId: target.targetCellId };
  };
}
