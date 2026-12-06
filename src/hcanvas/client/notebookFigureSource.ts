import type { HcDocument } from '../types.js';
import { parseNotebook, serializeNotebook, type NotebookCell } from '../notebook/format.js';
import type { NotebookEditorData } from '../notebook/types.js';
import type { HcNotebookFigure } from '../notebook/figures.js';
import { upsertNotebookFigureMarkdown } from '../notebook/figures.js';
import { insertNotebookFigureMarkdownAtBlock } from '../notebook/figurePlacement.js';
import { upsertNotebookFigure, type NotebookFigureRequest } from './notebookFigures.js';
import { pageContentToken } from '../pageVersion.js';

async function writePageFigure(figure: HcNotebookFigure, targetCellId: string | undefined, request: NotebookFigureRequest, blockIndex?: number): Promise<{ targetCellId: string }> {
  if (figure.notebook?.kind !== 'page') throw new Error('Figure Notebook source is missing.');
  const source = figure.notebook;
  const result = await request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(source.docId));
  const doc = result.doc;
  const page = doc.pages.find(item => item.id === source.pageId);
  if (!page || page.extension?.format !== 'hadamard-notebook') throw new Error('The source Notebook page no longer exists.');
  const pageToken = pageContentToken(page);
  const data = page.extension.data as NotebookEditorData;
  const target = upsertNotebookFigure(data, figure, targetCellId, source, blockIndex);
  await request('/api/docs/' + encodeURIComponent(doc.id) + '/apply', {
    method: 'POST',
    body: JSON.stringify({ baseRevision: doc.revision, basePageTokens: { [page.id]: pageToken }, actor: 'human', source: 'notebook-figure', ops: [{ op: 'update_page', pageId: page.id, patch: { extension: { format: 'hadamard-notebook', data } } }] }),
  });
  return target;
}

async function writeFileFigure(figure: HcNotebookFigure, targetCellId: string | undefined, request: NotebookFigureRequest, blockIndex?: number): Promise<{ targetCellId: string }> {
  if (figure.notebook?.kind !== 'file') throw new Error('Figure Notebook source is missing.');
  const source = figure.notebook;
  const result = await request<{ file: { content: string; hash?: string; mtime?: number } }>('/api/files/read?root=' + encodeURIComponent(source.rootId) + '&path=' + encodeURIComponent(source.path));
  const parsed = parseNotebook(result.file.content);
  let target = parsed.cells.find(cell => cell.kind === 'markdown' && cell.source.includes('data-figure-id="' + figure.id + '"'));
  const updating = Boolean(target);
  const requestedIndex = targetCellId ? parsed.cells.findIndex(cell => cell.id === targetCellId) : -1;
  if (!target && requestedIndex >= 0 && parsed.cells[requestedIndex]?.kind === 'markdown') target = parsed.cells[requestedIndex];
  if (!target && requestedIndex >= 0) {
    for (let index = requestedIndex - 1; index >= 0; index -= 1) {
      if (parsed.cells[index]?.kind === 'markdown') { target = parsed.cells[index]; break; }
    }
  }
  if (!target) target = parsed.cells.find(cell => cell.kind === 'markdown');
  if (!target) {
    target = { kind: 'markdown', source: '' };
    parsed.cells.splice(requestedIndex >= 0 ? requestedIndex : parsed.cells.length, 0, target);
  }
  figure.notebookCellId = target.id || targetCellId;
  target.source = !updating && blockIndex !== undefined ? insertNotebookFigureMarkdownAtBlock(target.source, figure, blockIndex) : upsertNotebookFigureMarkdown(target.source, figure);
  parsed.cells = parsed.cells.map(cell => cell === target ? target as NotebookCell : cell);
  const content = serializeNotebook(parsed);
  await request('/api/files/write', {
    method: 'POST',
    body: JSON.stringify({
      root: source.rootId, path: source.path, content,
      ...(result.file.hash !== undefined ? { expectedHash: result.file.hash } : {}),
      ...(result.file.mtime !== undefined ? { expectedMtime: result.file.mtime } : {}),
    }),
  });
  return { targetCellId: figure.notebookCellId || '' };
}

export function writeNotebookFigure(figure: HcNotebookFigure, targetCellId: string | undefined, request: NotebookFigureRequest, blockIndex?: number): Promise<{ targetCellId: string }> {
  if (figure.notebook?.kind === 'page') return writePageFigure(figure, targetCellId, request, blockIndex);
  if (figure.notebook?.kind === 'file') return writeFileFigure(figure, targetCellId, request, blockIndex);
  return Promise.reject(new Error('This Figure has no Notebook destination.'));
}
