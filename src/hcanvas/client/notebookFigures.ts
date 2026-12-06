import { renderStoredOutputsHtml, type HcStoredOutput } from '../execOutputs.js';
import { insertNotebookFigureMarkdownAtBlock } from '../notebook/figurePlacement.js';
import type { NotebookEditorCell, NotebookEditorData } from '../notebook/types.js';
import { sameNotebookSource, type NotebookSource } from '../notebook/references.js';
import {
  HC_NOTEBOOK_FIGURE_EDIT_EVENT,
  HC_NOTEBOOK_FIGURE_INSERT_EVENT,
  assertNotebookFigure,
  upsertNotebookFigureMarkdown,
  type HcFigureInsertRequest,
  type HcFigureSource,
  type HcNotebookFigure,
} from '../notebook/figures.js';

export interface NotebookFigureRequest {
  <T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

const STATIC_SVG_TAGS = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'defs', 'marker', 'linearGradient', 'radialGradient', 'stop', 'title', 'desc', 'clipPath', 'mask', 'pattern', 'use', 'symbol']);
const MAX_FIGURE_TEXT_BYTES = 256 * 1024;

function textBytes(value: string): number { return new TextEncoder().encode(value).byteLength; }

function base64(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 8192) binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
  return btoa(binary);
}

function decodeDataUrl(value: string): string {
  const match = /^data:image\/svg\+xml;(?:charset=[^;,]+;)?(?:base64,|utf8,)?([\s\S]+)$/iu.exec(value.trim());
  if (!match) throw new Error('SVG must be markup or an SVG data URL.');
  return value.includes(';base64,') ? new TextDecoder().decode(Uint8Array.from(atob(match[1]!), character => character.charCodeAt(0))) : decodeURIComponent(match[1]!);
}

export function sanitizeNotebookSvg(markup: string): string {
  if (!markup.trim() || textBytes(markup) > MAX_FIGURE_TEXT_BYTES) throw new Error('SVG must contain 1–256 KiB of markup.');
  const parsed = new DOMParser().parseFromString(markup, 'image/svg+xml');
  if (parsed.querySelector('parsererror') || parsed.documentElement.localName.toLowerCase() !== 'svg') throw new Error('Invalid SVG document.');
  for (const element of [parsed.documentElement, ...Array.from(parsed.querySelectorAll('*'))]) {
    if (!STATIC_SVG_TAGS.has(element.localName)) { element.remove(); continue; }
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase();
      const value = attribute.value.trim();
      if (name.startsWith('on') || name === 'srcdoc') { element.removeAttribute(attribute.name); continue; }
      if ((name === 'href' || name === 'xlink:href' || name === 'src') && !value.startsWith('#')) { element.removeAttribute(attribute.name); continue; }
      if (name === 'style' && /@import|expression|javascript:|url\s*\(\s*(?!#)/iu.test(value)) element.removeAttribute(attribute.name);
      if (/url\s*\(/iu.test(value) && !/^url\s*\(\s*#[^)]+\)$/iu.test(value)) element.removeAttribute(attribute.name);
    }
  }
  return new XMLSerializer().serializeToString(parsed.documentElement);
}

function assertLocalAsset(url: string): void {
  if (!url.startsWith('/api/assets/raw/')) throw new Error('Only workspace figure assets can be loaded.');
}

async function readTextAsset(url: string): Promise<string> {
  assertLocalAsset(url);
  const response = await fetch(url);
  if (!response.ok) throw new Error('Figure asset is unavailable (HTTP ' + response.status + ').');
  const text = await response.text();
  if (textBytes(text) > MAX_FIGURE_TEXT_BYTES) throw new Error('Figure text exceeds the 256 KiB limit.');
  return text;
}

async function saveTextAsset(request: NotebookFigureRequest, name: string, mime: string, text: string): Promise<{ id: string; url: string }> {
  const result = await request<{ asset?: { id?: string; url?: string } }>('/api/assets', { method: 'POST', body: JSON.stringify({ name, mime, data: base64(text) }) });
  if (!result.asset?.id || !result.asset.url) throw new Error('The workspace did not save the Figure asset.');
  return { id: result.asset.id, url: result.asset.url };
}

export interface CreateNotebookFigureInput {
  id?: string;
  kind?: 'svg' | 'canvas';
  caption?: string;
  alt?: string;
  width?: number;
  source: HcFigureSource;
}

export async function createSvgNotebookFigure(input: CreateNotebookFigureInput & { svg: string }, request: NotebookFigureRequest): Promise<HcNotebookFigure> {
  const svg = sanitizeNotebookSvg(input.svg);
  const asset = await saveTextAsset(request, 'notebook-figure.svg', 'image/svg+xml', svg);
  return { id: input.id || 'fig_' + crypto.randomUUID(), kind: input.kind || 'svg', src: asset.url, caption: input.caption || 'Diagram', alt: input.alt || input.caption || 'Diagram', ...(input.width ? { width: input.width } : {}), source: input.source };
}

export async function createHtmlNotebookFigure(input: CreateNotebookFigureInput & { html: string }, request: NotebookFigureRequest): Promise<HcNotebookFigure> {
  if (!input.html.trim() || textBytes(input.html) > MAX_FIGURE_TEXT_BYTES) throw new Error('HTML Figure must contain 1–256 KiB of markup.');
  const asset = await saveTextAsset(request, 'notebook-figure.html', 'text/html', input.html);
  return { id: input.id || 'fig_' + crypto.randomUUID(), kind: 'html', src: asset.url, caption: input.caption || 'Interactive figure', alt: input.alt || input.caption || 'Interactive figure', ...(input.width ? { width: input.width } : {}), source: input.source };
}

export function upsertNotebookFigure(data: NotebookEditorData, figure: HcNotebookFigure, targetCellId: string | undefined, notebook: NotebookSource | undefined, blockIndex?: number): { targetCellId: string } {
  figure.notebook = notebook || figure.notebook;
  const existing = data.cells.find(cell => cell.kind === 'markdown' && cell.source.includes('data-figure-id="' + figure.id + '"'));
  let target = existing || (targetCellId ? data.cells.find(cell => cell.id === targetCellId && cell.kind === 'markdown') : undefined);
  if (!target && targetCellId) {
    const index = data.cells.findIndex(cell => cell.id === targetCellId);
    for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
      if (data.cells[cursor]?.kind === 'markdown') { target = data.cells[cursor]; break; }
    }
  }
  if (!target) target = data.cells.find(cell => cell.kind === 'markdown');
  if (!target) {
    target = { id: 'nbcell_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12), kind: 'markdown', source: '' };
    const index = targetCellId ? Math.max(0, data.cells.findIndex(cell => cell.id === targetCellId)) : data.cells.length;
    data.cells.splice(index, 0, target);
  }
  figure.notebookCellId = target.id;
  target.source = !existing && blockIndex !== undefined ? insertNotebookFigureMarkdownAtBlock(target.source, figure, blockIndex) : upsertNotebookFigureMarkdown(target.source, figure);
  return { targetCellId: target.id };
}

function figureFrame(html: string): string {
  return renderStoredOutputsHtml([{ id: 'figure-frame', kind: 'html', html }]).replace('class="exec-out-html"', 'class="exec-out-html nb-figure-runtime"');
}

export async function hydrateNotebookFigures(root: ParentNode): Promise<void> {
  for (const figure of Array.from(root.querySelectorAll<HTMLElement>('[data-figure-kind="html"]'))) {
    const mount = figure.querySelector<HTMLElement>('.nb-figure-mount');
    const src = figure.dataset.figureSrc || '';
    if (!mount || mount.querySelector('iframe')) continue;
    figure.dataset.figureState = 'loading';
    try {
      const html = await readTextAsset(src);
      if (!figure.isConnected) continue;
      mount.innerHTML = figureFrame(html);
      figure.dataset.figureState = 'ready';
    } catch (error) {
      mount.innerHTML = '';
      const diagnostic = document.createElement('div');
      diagnostic.className = 'nb-figure-error';
      diagnostic.textContent = error instanceof Error ? error.message : String(error);
      mount.appendChild(diagnostic);
      figure.dataset.figureState = 'error';
    }
  }
}

export async function inlineNotebookFiguresForExport(html: string, inlineImage: (url: string) => Promise<string>): Promise<string> {
  const template = document.createElement('template');
  template.innerHTML = html;
  for (const figure of Array.from(template.content.querySelectorAll<HTMLElement>('[data-figure-id]'))) {
    figure.querySelectorAll('.nb-figure-tabs').forEach(tabs => tabs.remove());
    for (const image of Array.from(figure.querySelectorAll<HTMLImageElement>('img'))) {
      const src = image.getAttribute('src') || '';
      const inlined = await inlineImage(src);
      image.setAttribute('src', inlined);
      figure.dataset.figureSrc = inlined;
    }
    if (figure.dataset.figureKind === 'html') {
      const mount = figure.querySelector<HTMLElement>('.nb-figure-mount');
      if (!mount) continue;
      try { mount.innerHTML = figureFrame(await readTextAsset(figure.dataset.figureSrc || '')); }
      catch (error) { mount.textContent = error instanceof Error ? error.message : String(error); }
    }
  }
  return template.innerHTML;
}

export function downloadText(name: string, text: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadNotebookFigurePng(figure: HcNotebookFigure): Promise<void> {
  const svg = await readTextAsset(figure.src);
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('Could not rasterize this SVG Figure.')); image.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.min(2400, image.naturalWidth || figure.width || 1200));
    canvas.height = Math.max(1, Math.round(canvas.width * (image.naturalHeight || 675) / (image.naturalWidth || 1200)));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG export is unavailable in this browser.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG export failed.');
    const pngUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = pngUrl;
    anchor.download = figure.id + '.png';
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(pngUrl), 1000);
  } finally { URL.revokeObjectURL(url); }
}

interface InstallNotebookFiguresOptions {
  host: HTMLElement;
  data: NotebookEditorData;
  request: NotebookFigureRequest;
  onInsert(detail: HcFigureInsertRequest): { targetCellId: string } | null;
  onDelete?(figure: HcNotebookFigure): boolean;
  confirm?(message: string): Promise<boolean>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

async function figureFromOutput(cell: NotebookEditorCell, request: NotebookFigureRequest): Promise<HcNotebookFigure> {
  const output: HcStoredOutput | undefined = (cell.outputs || []).find(item => item.kind === 'html' || item.kind === 'image' && item.mime === 'image/svg+xml');
  if (!output) throw new Error('This cell has no SVG or HTML output to insert.');
  const source: HcFigureSource = { kind: 'output', revision: 0, cellId: cell.id, outputId: output.id };
  if (output.kind === 'html') return createHtmlNotebookFigure({ html: output.html, caption: 'Interactive output · ' + cell.id, source }, request);
  if (output.kind !== 'image' || output.mime !== 'image/svg+xml') throw new Error('This cell has no SVG or HTML output to insert.');
  const svg = output.url.startsWith('data:') ? decodeDataUrl(output.url) : await readTextAsset(output.url);
  return createSvgNotebookFigure({ svg, caption: output.alt || 'Figure · ' + cell.id, source }, request);
}

function showFigurePreview(element: HTMLElement): void {
  const mount = element.querySelector<HTMLElement>('.nb-figure-mount');
  if (!mount || !element.isConnected) return;
  const figure = figuresModule.notebookFigureFromElement(element);
  mount.replaceChildren();
  if (figure.kind === 'html') void hydrateNotebookFigures(element.parentElement || document.body);
  else {
    const image = document.createElement('img');
    image.className = 'nb-figure-image';
    image.src = figure.src;
    image.alt = figure.alt || figure.caption;
    image.loading = 'lazy';
    mount.appendChild(image);
  }
  element.querySelectorAll('[data-figure-tab]').forEach(button => button.setAttribute('aria-selected', String((button as HTMLElement).dataset.figureTab === 'preview')));
  delete element.dataset.figureState;
}

async function openFigureSource(element: HTMLElement, options: Pick<InstallNotebookFiguresOptions, 'request' | 'toast'>): Promise<void> {
  const figure = figuresModule.notebookFigureFromElement(element);
  if (figure.kind === 'canvas') {
    element.dispatchEvent(new CustomEvent(HC_NOTEBOOK_FIGURE_EDIT_EVENT, { bubbles: true, detail: { element } }));
    return;
  }
  const mount = element.querySelector<HTMLElement>('.nb-figure-mount');
  if (!mount) return;
  element.dataset.figureState = 'loading-source';
  try {
    const text = await readTextAsset(figure.src);
    if (!element.isConnected || element.dataset.figureState !== 'loading-source') return;
    const editor = document.createElement('textarea');
    editor.className = 'nb-figure-source-editor nb-figure-runtime';
    editor.setAttribute('aria-label', 'Figure source');
    editor.spellcheck = false;
    editor.value = text;
    const actions = document.createElement('div');
    actions.className = 'nb-figure-source-actions nb-figure-runtime';
    actions.innerHTML = '<span>Edit ' + (figure.kind === 'html' ? 'HTML' : 'SVG') + ' source, then save to render.</span><button type="button" data-figure-cancel>Cancel</button><button type="button" class="primary" data-figure-save>Save preview</button>';
    mount.replaceChildren(editor, actions);
    element.querySelectorAll('[data-figure-tab]').forEach(button => button.setAttribute('aria-selected', String((button as HTMLElement).dataset.figureTab === 'source')));
    element.dataset.figureState = 'editing';
    editor.focus();
  } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
}

async function saveFigureSource(element: HTMLElement, options: Pick<InstallNotebookFiguresOptions, 'request' | 'onInsert' | 'toast'>): Promise<void> {
  const figure = figuresModule.notebookFigureFromElement(element);
  const editor = element.querySelector<HTMLTextAreaElement>('.nb-figure-source-editor');
  if (!editor || (figure.kind !== 'svg' && figure.kind !== 'html')) return;
  const source = { ...figure.source, revision: figure.source.revision + 1 };
  const common = { id: figure.id, caption: figure.caption, alt: figure.alt, ...(figure.width ? { width: figure.width } : {}), source };
  const updated = figure.kind === 'svg' ? await createSvgNotebookFigure({ ...common, svg: editor.value }, options.request) : await createHtmlNotebookFigure({ ...common, html: editor.value }, options.request);
  updated.notebook = figure.notebook;
  updated.notebookCellId = figure.notebookCellId;
  if (!options.onInsert({ figure: updated, ...(figure.notebookCellId ? { targetCellId: figure.notebookCellId } : {}) })) throw new Error('The active Notebook did not accept the Figure update.');
  if (element.isConnected) showFigurePreview(element);
  options.toast('Figure source saved.', 'success');
}

export function installNotebookFigures(options: InstallNotebookFiguresOptions): () => void {
  let menu: HTMLElement | null = null;
  const closeMenu = (): void => { menu?.remove(); menu = null; };
  let selectedFigure: HTMLElement | null = null;
  const selectFigure = (element: HTMLElement): void => {
    if (selectedFigure && selectedFigure !== element) selectedFigure.removeAttribute('data-figure-selected');
    selectedFigure = element;
    element.setAttribute('data-figure-selected', 'true');
    element.focus({ preventScroll: true });
  };
  const clearFigureSelection = (): void => {
    selectedFigure?.removeAttribute('data-figure-selected');
    selectedFigure = null;
  };
  const deleteFigure = async (element: HTMLElement): Promise<void> => {
    const figure = figuresModule.notebookFigureFromElement(element);
    if (options.confirm && !(await options.confirm('Delete this Figure?'))) return;
    if (options.onDelete && options.onDelete(figure) === false) { options.toast('Could not delete this Figure.', 'error'); return; }
    if (!options.onDelete) { options.toast('This Figure cannot be deleted here.', 'error'); return; }
    clearFigureSelection();
    closeMenu();
    options.toast('Figure deleted.', 'success');
  };
  const openFigureMenu = (element: HTMLElement, x?: number, y?: number): void => {
    closeMenu();
    selectFigure(element);
    const kind = element.dataset.figureKind;
    const id = element.dataset.figureId;
    menu = document.createElement('div');
    menu.className = 'nb-figure-menu';
    menu.innerHTML = '<strong>' + (kind === 'html' ? 'Interactive Figure' : kind === 'canvas' ? 'Canvas Figure' : 'SVG Figure') + '</strong>' +
      (kind === 'canvas' ? '<button type="button" data-figure-action="edit">Edit in Hcanvas</button>' : '') +
      '<button type="button" data-figure-action="download">Download ' + (kind === 'html' ? 'HTML' : 'SVG') + '</button>' +
      (kind !== 'html' ? '<button type="button" data-figure-action="png">Download PNG</button>' : '') +
      '<button type="button" class="danger" data-figure-action="delete">Delete Figure</button>';
    document.body.appendChild(menu);
    const rect = element.getBoundingClientRect();
    const left = x ?? rect.left;
    const top = y ?? rect.bottom + 6;
    menu.style.left = Math.max(8, Math.min(left, window.innerWidth - menu.offsetWidth - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(top, window.innerHeight - menu.offsetHeight - 8)) + 'px';
    menu.addEventListener('click', actionEvent => {
      const action = (actionEvent.target as Element).closest<HTMLElement>('[data-figure-action]')?.dataset.figureAction;
      if (!action) return;
      const current = options.host.querySelector<HTMLElement>('[data-figure-id="' + CSS.escape(id || '') + '"]');
      if (!current) { closeMenu(); return; }
      if (action === 'delete') { closeMenu(); void deleteFigure(current); return; }
      if (action === 'edit') {
        current.dispatchEvent(new CustomEvent(HC_NOTEBOOK_FIGURE_EDIT_EVENT, { bubbles: true, detail: { element: current } }));
      } else if (action === 'download') {
        void readTextAsset(current.dataset.figureSrc || '').then(text => downloadText((id || 'figure') + (kind === 'html' ? '.html' : '.svg'), text, kind === 'html' ? 'text/html' : 'image/svg+xml')).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error'));
      } else if (action === 'png') {
        void downloadNotebookFigurePng(figuresModule.notebookFigureFromElement(current)).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error'));
      }
      closeMenu();
    });
  };
  const onInsert = (event: Event): void => {
    const detail = (event as CustomEvent<HcFigureInsertRequest>).detail;
    if (!detail?.figure) return;
    const result = options.onInsert(detail);
    if (result) detail.result = result;
  };
  const onClick = (event: MouseEvent): void => {
    const target = event.target as Element | null;
    const tab = target?.closest<HTMLElement>('[data-figure-tab]');
    const figureElement = target?.closest<HTMLElement>('.nb-figure[data-figure-id]');
    if (tab && figureElement) {
      event.preventDefault();
      event.stopPropagation();
      if (tab.dataset.figureTab === 'source') void openFigureSource(figureElement, options);
      else showFigurePreview(figureElement);
      return;
    }
    if (target?.closest('[data-figure-save]') && figureElement) {
      event.preventDefault();
      event.stopPropagation();
      const button = target.closest<HTMLButtonElement>('[data-figure-save]')!;
      button.disabled = true;
      void saveFigureSource(figureElement, options).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error')).finally(() => { if (button.isConnected) button.disabled = false; });
      return;
    }
    if (target?.closest('[data-figure-cancel]') && figureElement) { event.preventDefault(); event.stopPropagation(); showFigurePreview(figureElement); return; }
    const outputButton = target?.closest<HTMLElement>('[data-nb-insert-figure]');
    if (outputButton) {
      event.preventDefault();
      event.stopPropagation();
      const cell = options.data.cells.find(item => item.id === outputButton.dataset.nbInsertFigure);
      if (!cell) return;
      outputButton.setAttribute('disabled', '');
      void figureFromOutput(cell, options.request).then(figure => {
        const result = options.onInsert({ figure, targetCellId: cell.id });
        if (!result) throw new Error('The active Notebook did not accept the Figure.');
        options.toast('Figure inserted into Markdown.', 'success');
      }).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error')).finally(() => outputButton.removeAttribute('disabled'));
      return;
    }
    const deleteButton = target?.closest<HTMLElement>('[data-figure-delete]');
    if (deleteButton && figureElement) {
      event.preventDefault();
      event.stopPropagation();
      void deleteFigure(figureElement);
      return;
    }
    const element = target?.closest<HTMLElement>('.nb-figure[data-figure-id]');
    if (!element || !options.host.contains(element)) { clearFigureSelection(); closeMenu(); return; }
    if (target?.closest('.nb-figure-runtime')) return;
    event.preventDefault();
    event.stopPropagation();
    openFigureMenu(element);
  };

  const onContextMenu = (event: MouseEvent): void => {
    const figure = (event.target as Element | null)?.closest<HTMLElement>('.nb-figure[data-figure-id]');
    if (!figure || !options.host.contains(figure)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    openFigureMenu(figure, event.clientX, event.clientY);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    if (!selectedFigure || !selectedFigure.isConnected) return;
    if ((event.target as Element | null)?.closest('input, textarea, button, select, [contenteditable="true"]')) return;
    event.preventDefault();
    event.stopPropagation();
    void deleteFigure(selectedFigure);
  };
  const onPointerDown = (event: PointerEvent): void => {
    const target = event.target as Element | null;
    const figure = target?.closest<HTMLElement>('.nb-figure[data-figure-id]');
    if (figure && !target?.closest('button, a, input, select, textarea, .nb-figure-runtime')) selectFigure(figure);
    else if (!menu?.contains(target as Node)) clearFigureSelection();
  };
  const onDoubleClick = (event: MouseEvent): void => {
    const figure = (event.target as Element | null)?.closest<HTMLElement>('.nb-figure[data-figure-kind="canvas"]');
    if (!figure || !options.host.contains(figure)) return;
    event.preventDefault();
    figure.dispatchEvent(new CustomEvent(HC_NOTEBOOK_FIGURE_EDIT_EVENT, { bubbles: true, detail: { element: figure } }));
  };
  document.addEventListener(HC_NOTEBOOK_FIGURE_INSERT_EVENT, onInsert);
  document.addEventListener('pointerdown', onPointerDown, true);
  options.host.addEventListener('click', onClick);
  options.host.addEventListener('dblclick', onDoubleClick);
  options.host.addEventListener('contextmenu', onContextMenu, true);
  options.host.addEventListener('keydown', onKeyDown);
  return () => {
    closeMenu();
    clearFigureSelection();
    document.removeEventListener(HC_NOTEBOOK_FIGURE_INSERT_EVENT, onInsert);
    document.removeEventListener('pointerdown', onPointerDown, true);
    options.host.removeEventListener('click', onClick);
    options.host.removeEventListener('dblclick', onDoubleClick);
    options.host.removeEventListener('contextmenu', onContextMenu, true);
    options.host.removeEventListener('keydown', onKeyDown);
  };
}

import * as figuresModule from '../notebook/figures.js';

export function requestNotebookFigureInsertion(figure: HcNotebookFigure, targetCellId?: string, blockIndex?: number): { targetCellId: string } {
  assertNotebookFigure(figure);
  const detail: HcFigureInsertRequest = { figure, ...(targetCellId ? { targetCellId } : {}), ...(blockIndex !== undefined ? { blockIndex } : {}) };
  document.dispatchEvent(new CustomEvent<HcFigureInsertRequest>(HC_NOTEBOOK_FIGURE_INSERT_EVENT, { detail }));
  if (!detail.result) throw new Error('Open the target Notebook before inserting a Figure.');
  return detail.result;
}

export function sameFigureNotebook(left: NotebookSource | undefined, right: NotebookSource | undefined): boolean {
  return !left || !right || sameNotebookSource(left, right);
}
