import type { NotebookSource } from './references.js';

export type HcFigureKind = 'svg' | 'html' | 'canvas';

export interface HcFigureSource {
  kind: 'agent' | 'output' | 'canvas';
  revision: number;
  docId?: string;
  pageId?: string;
  cellId?: string;
  outputId?: string;
  blockIds?: string[];
}

export interface HcNotebookFigure {
  id: string;
  kind: HcFigureKind;
  src: string;
  caption: string;
  alt?: string;
  width?: number;
  source: HcFigureSource;
  notebook?: NotebookSource;
  notebookCellId?: string;
}

export interface HcFigureInsertRequest {
  figure: HcNotebookFigure;
  targetCellId?: string;
  blockIndex?: number;
  result?: { targetCellId: string };
}

export const HC_NOTEBOOK_FIGURE_INSERT_EVENT = 'hcanvas:notebook-figure-insert';
export const HC_NOTEBOOK_FIGURE_EDIT_EVENT = 'hcanvas:notebook-figure-edit';
export const HC_NOTEBOOK_FIGURE_CREATE_EVENT = 'hcanvas:notebook-figure-create';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function validId(value: string, prefix: string): boolean {
  return value.startsWith(prefix) && /^[A-Za-z0-9_-]+$/u.test(value.slice(prefix.length)) && value.length <= 120;
}

export function assertNotebookFigure(figure: HcNotebookFigure): void {
  if (!validId(figure.id, 'fig_')) throw new Error('Figure ID must start with fig_ and contain only safe identifier characters.');
  if (!['svg', 'html', 'canvas'].includes(figure.kind)) throw new Error('Unsupported Figure kind: ' + figure.kind);
  if (figure.caption.length > 500 || (figure.alt || '').length > 500) throw new Error('Figure caption and alt text are limited to 500 characters.');
  if (!Number.isInteger(figure.source.revision) || figure.source.revision < 0) throw new Error('Figure source revision must be a non-negative integer.');
  if (figure.width !== undefined && (!Number.isFinite(figure.width) || figure.width < 40 || figure.width > 2400)) throw new Error('Figure width must be between 40 and 2400 pixels.');
  const localAsset = figure.src.startsWith('/api/assets/raw/');
  const inlineImage = /^data:image\/(?:png|jpeg|svg\+xml);/iu.test(figure.src);
  if (figure.kind === 'html' ? !localAsset : !localAsset && !inlineImage) throw new Error('Figure source must be a workspace asset or a safe inline image.');
  if (figure.source.cellId && !validId(figure.source.cellId, 'nbcell_') && !/^[A-Za-z0-9_-]+$/u.test(figure.source.cellId)) throw new Error('Invalid Figure source cell ID.');
}

function attributes(figure: HcNotebookFigure): string {
  const source = figure.source;
  const values: Array<[string, string | number | undefined]> = [
    ['data-figure-id', figure.id], ['data-figure-kind', figure.kind], ['data-figure-src', figure.src],
    ['data-figure-source', source.kind], ['data-figure-revision', source.revision],
    ['data-figure-doc', source.docId], ['data-figure-page', source.pageId], ['data-figure-cell', source.cellId],
    ['data-figure-output', source.outputId], ['data-figure-blocks', source.blockIds?.join(',')], ['data-figure-width', figure.width],
    ['data-notebook-kind', figure.notebook?.kind], ['data-notebook-doc', figure.notebook?.kind === 'page' ? figure.notebook.docId : undefined],
    ['data-notebook-page', figure.notebook?.kind === 'page' ? figure.notebook.pageId : undefined],
    ['data-notebook-root', figure.notebook?.kind === 'file' ? figure.notebook.rootId : undefined],
    ['data-notebook-path', figure.notebook?.kind === 'file' ? figure.notebook.path : undefined], ['data-notebook-cell', figure.notebookCellId],
  ];
  return values.filter((entry): entry is [string, string | number] => entry[1] !== undefined && entry[1] !== '').map(([name, value]) => name + '="' + escapeHtml(value) + '"').join(' ');
}

export function notebookFigureMarkup(figure: HcNotebookFigure): string {
  assertNotebookFigure(figure);
  const caption = escapeHtml(figure.caption || 'Figure');
  const preview = figure.kind === 'html'
    ? '<div class="nb-figure-mount" aria-label="' + escapeHtml(figure.alt || figure.caption || 'Interactive figure') + '"></div>'
    : '<div class="nb-figure-mount"><img class="nb-figure-image" src="' + escapeHtml(figure.src) + '" alt="' + escapeHtml(figure.alt || figure.caption || 'Figure') + '"' + (figure.width ? ' width="' + Math.round(figure.width) + '"' : '') + ' loading="lazy" decoding="async"></div>';
  const tabs = '<nav class="nb-figure-tabs" contenteditable="false" aria-label="Figure view"><button type="button" data-figure-tab="preview" aria-selected="true">Preview</button><button type="button" data-figure-tab="source">Source</button><button type="button" class="nb-figure-delete" data-figure-delete title="Delete Figure" aria-label="Delete Figure">×</button></nav>';
  return '<figure class="nb-figure nb-figure-' + figure.kind + '" contenteditable="false" tabindex="0" ' + attributes(figure) + '>' + tabs + preview + '<figcaption>' + caption + '</figcaption></figure>';
}

export function removeNotebookFigureMarkdown(source: string, figureId: string): string {
  const id = String(figureId).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const pattern = new RegExp('<figure\\b(?=[^>]*\\bdata-figure-id="' + id + '")[^>]*>[\\s\\S]*?<\\/figure>', 'iu');
  return source.replace(pattern, '').replace(/\n{3,}/gu, '\n\n').trimEnd();
}

export function upsertNotebookFigureMarkdown(source: string, figure: HcNotebookFigure): string {
  const markup = notebookFigureMarkup(figure);
  const id = figure.id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const existing = new RegExp('<figure\\b(?=[^>]*\\bdata-figure-id="' + id + '")[^>]*>[\\s\\S]*?<\\/figure>', 'iu');
  if (existing.test(source)) return source.replace(existing, markup);
  return source.trim() + (source.trim() ? '\n\n' : '') + markup + '\n';
}

export function notebookFigureFromElement(element: HTMLElement): HcNotebookFigure {
  const data = element.dataset;
  const notebook = data.notebookKind === 'page'
    ? { kind: 'page' as const, docId: data.notebookDoc || '', pageId: data.notebookPage || '' }
    : data.notebookKind === 'file' ? { kind: 'file' as const, rootId: data.notebookRoot || '', path: data.notebookPath || '' } : undefined;
  return {
    id: data.figureId || '', kind: data.figureKind as HcFigureKind, src: data.figureSrc || '',
    caption: element.querySelector('figcaption')?.textContent || '', alt: element.querySelector('img')?.getAttribute('alt') || undefined,
    ...(data.figureWidth ? { width: Number(data.figureWidth) } : {}),
    source: {
      kind: data.figureSource as HcFigureSource['kind'], revision: Number(data.figureRevision) || 0,
      ...(data.figureDoc ? { docId: data.figureDoc } : {}), ...(data.figurePage ? { pageId: data.figurePage } : {}),
      ...(data.figureCell ? { cellId: data.figureCell } : {}), ...(data.figureOutput ? { outputId: data.figureOutput } : {}),
      ...(data.figureBlocks ? { blockIds: data.figureBlocks.split(',').filter(Boolean) } : {}),
    },
    ...(notebook ? { notebook } : {}), ...(data.notebookCell ? { notebookCellId: data.notebookCell } : {}),
  };
}

export function serializeNotebookFigureElement(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.nb-figure-runtime, .nb-figure-error').forEach(node => node.remove());
  clone.querySelectorAll('.nb-figure-mount').forEach(mount => {
    mount.replaceChildren();
    if (clone.dataset.figureKind === 'html') return;
    const image = element.querySelector<HTMLImageElement>('.nb-figure-image');
    const preview = element.ownerDocument.createElement('img');
    preview.className = 'nb-figure-image';
    preview.src = clone.dataset.figureSrc || '';
    preview.alt = image?.alt || clone.querySelector('figcaption')?.textContent || 'Figure';
    preview.loading = 'lazy';
    preview.decoding = 'async';
    if (clone.dataset.figureWidth) preview.width = Number(clone.dataset.figureWidth);
    mount.appendChild(preview);
  });
  clone.querySelectorAll('[data-figure-tab]').forEach(tab => tab.setAttribute('aria-selected', String((tab as HTMLElement).dataset.figureTab === 'preview')));
  clone.removeAttribute('data-figure-state');
  return clone.outerHTML;
}
