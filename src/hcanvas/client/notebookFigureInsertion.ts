import type { NotebookSource } from '../notebook/references.js';
import { HC_NOTEBOOK_FIGURE_CREATE_EVENT } from '../notebook/figures.js';
import { createHtmlNotebookFigure, createSvgNotebookFigure, requestNotebookFigureInsertion, type NotebookFigureRequest } from './notebookFigures.js';
import { NOTEBOOK_INTERACTIVE_FIGURE_HTML, NOTEBOOK_SVG_FIGURE_TEMPLATE } from './notebookFigureTemplates.js';

export type NotebookFigureInsertKind = 'svg' | 'html' | 'canvas';

interface InsertFigureBlockOptions {
  source?: NotebookSource;
  targetCellId?: string;
  blockIndex?: number;
  request: NotebookFigureRequest;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export async function insertNotebookFigureBlock(kind: NotebookFigureInsertKind, options: InsertFigureBlockOptions): Promise<void> {
  if (!options.source) throw new Error('Open a Notebook before inserting a Figure.');
  if (kind === 'canvas') {
    document.dispatchEvent(new CustomEvent(HC_NOTEBOOK_FIGURE_CREATE_EVENT, { detail: { notebook: options.source, targetCellId: options.targetCellId, blockIndex: options.blockIndex } }));
    return;
  }
  const source = { kind: 'agent' as const, revision: 0 };
  const figure = kind === 'svg'
    ? await createSvgNotebookFigure({ svg: NOTEBOOK_SVG_FIGURE_TEMPLATE, caption: 'SVG diagram', source }, options.request)
    : await createHtmlNotebookFigure({ html: NOTEBOOK_INTERACTIVE_FIGURE_HTML, caption: 'Interactive · f(x) = x²', source }, options.request);
  figure.notebook = options.source;
  requestNotebookFigureInsertion(figure, options.targetCellId, options.blockIndex);
  options.toast(kind === 'svg' ? 'SVG block inserted.' : 'Interactive HTML block inserted.', 'success');
}
