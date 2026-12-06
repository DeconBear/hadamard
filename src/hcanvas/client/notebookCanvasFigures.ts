import type { HcDocument, HcPage } from '../types.js';
import type { NotebookSource } from '../notebook/references.js';
import { getLanguage } from './i18n.js';
import { HC_NOTEBOOK_FIGURE_CREATE_EVENT, HC_NOTEBOOK_FIGURE_EDIT_EVENT, notebookFigureFromElement, type HcNotebookFigure } from '../notebook/figures.js';
import { canvasFigureSnapshot } from './canvasFigureSnapshot.js';
import { createSvgNotebookFigure, type NotebookFigureRequest } from './notebookFigures.js';
import { writeNotebookFigure } from './notebookFigureSource.js';

interface CanvasFigureDraft {
  figureId: string;
  notebook: NotebookSource;
  targetCellId?: string;
  blockIndex?: number;
  docId: string;
  pageId: string;
  blockIds: string[];
}

export interface NotebookCanvasFiguresDeps {
  request: NotebookFigureRequest;
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  getSelectedBlockIds(): string[];
  selectBlocks(ids: string[]): void;
  navigate(docId: string, pageId: string): Promise<void>;
  openFile(rootId: string, path: string): Promise<void>;
  flushSources(): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

function id(prefix: string): string { return prefix + '_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12); }

function revealNotebookFigure(figureId: string, attempt = 0): void {
  const element = document.querySelector<HTMLElement>('[data-figure-id="' + CSS.escape(figureId) + '"]');
  if (element) {
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element.classList.add('nb-figure-reveal');
    setTimeout(() => element.classList.remove('nb-figure-reveal'), 1800);
    return;
  }
  if (attempt < 30) setTimeout(() => revealNotebookFigure(figureId, attempt + 1), 100);
}

export async function createCanvasNotebookFigure(page: HcPage, blockIds: string[], input: { id?: string; caption?: string; docId: string; revision: number }, request: NotebookFigureRequest): Promise<HcNotebookFigure> {
  const snapshot = canvasFigureSnapshot(page, blockIds);
  return createSvgNotebookFigure({
    ...(input.id ? { id: input.id } : {}), kind: 'canvas', svg: snapshot.svg,
    caption: input.caption || page.name || 'Canvas diagram', width: Math.min(1200, snapshot.width),
    source: { kind: 'canvas', revision: input.revision, docId: input.docId, pageId: page.id, blockIds: [...blockIds] },
  }, request);
}

export function installNotebookCanvasFigures(deps: NotebookCanvasFiguresDeps): () => void {
  let draft: CanvasFigureDraft | null = null;
  let banner: HTMLElement | null = null;
  let saving = false;

  const closeBanner = (): void => { banner?.remove(); banner = null; };
  const renderBanner = (): void => {
    if (!draft) { closeBanner(); return; }
    if (!banner) {
      banner = document.createElement('div');
      banner.className = 'canvas-figure-draft';
      banner.innerHTML = '<span data-canvas-figure-message></span><button type="button" class="btn primary" data-canvas-figure-save></button><button type="button" class="btn" data-canvas-figure-cancel>' + (getLanguage() === 'zh' ? '放弃' : 'Discard') + '</button>';
      banner.querySelector('[data-canvas-figure-save]')!.addEventListener('click', () => { void save(); });
      banner.querySelector('[data-canvas-figure-cancel]')!.addEventListener('click', () => { void cancel(); });
      document.body.appendChild(banner);
    }
    const page = deps.getDocument()?.pages.find(item => item.id === draft!.pageId);
    const isNewDraft = draft.figureId.startsWith('fig_') && draft.blockIds.length === 0;
    const count = isNewDraft ? (page?.blocks || []).length : deps.getSelectedBlockIds().length;
    const zh = getLanguage() === 'zh';
    banner.querySelector('[data-canvas-figure-message]')!.textContent = zh
      ? '画布绘图 · ' + count + ' 个对象' + (isNewDraft ? ' · 将全部插入' : ' 已选择')
      : 'Canvas drawing · ' + count + ' block' + (count === 1 ? '' : 's') + (isNewDraft ? ' · all blocks included' : ' selected');
    const saveButton = banner.querySelector<HTMLButtonElement>('[data-canvas-figure-save]')!;
    saveButton.textContent = draft.figureId.startsWith('fig_') && draft.blockIds.length
      ? (zh ? '更新 Notebook 图形' : 'Update Notebook figure')
      : (zh ? '插入 Notebook' : 'Insert into Notebook');
    saveButton.title = zh ? '把这些画布对象插入到 Notebook 原来的位置' : 'Insert these blocks into the Notebook at the original position';
    saveButton.disabled = saving || !count;
  };

  const navigateBack = async (target: CanvasFigureDraft | null = draft): Promise<void> => {
    if (!target) return;
    if (target.notebook.kind === 'page') await deps.navigate(target.notebook.docId, target.notebook.pageId);
    else await deps.openFile(target.notebook.rootId, target.notebook.path);
  };

  const save = async (): Promise<void> => {
    const current = draft;
    if (!current || saving) return;
    const doc = deps.getDocument();
    const selected = deps.getSelectedBlockIds();
    if (!doc || doc.id !== current.docId || deps.getActivePageId() !== current.pageId) { deps.toast('Return to the source canvas before updating this Figure.', 'error'); return; }
    const page = doc.pages.find(item => item.id === current.pageId && item.mode === 'infinite');
    if (!page) { deps.toast('The source canvas page no longer exists.', 'error'); return; }
    // A fresh "Canvas drawing" page is a dedicated figure canvas. Capture every
    // block on it instead of requiring the user to manually select each stroke.
    const captureIds = current.figureId.startsWith('fig_') && current.blockIds.length === 0
      ? (page.blocks || []).map(block => block.id)
      : selected;
    if (!captureIds.length) { deps.toast('Draw or add at least one canvas block first.', 'info'); return; }
    const creating = current.blockIds.length === 0;
    saving = true;
    renderBanner();
    try {
      const figure = await createCanvasNotebookFigure(page, captureIds, { id: current.figureId, caption: page.name, docId: doc.id, revision: doc.revision }, deps.request);
      figure.notebook = current.notebook;
      figure.notebookCellId = current.targetCellId;
      await writeNotebookFigure(figure, current.targetCellId, deps.request, current.blockIndex);
      current.blockIds = [...captureIds];
      await navigateBack(current);
      revealNotebookFigure(figure.id);
      if (draft === current) { draft = null; closeBanner(); }
      deps.toast(getLanguage() === 'zh'
        ? (creating ? '画布图形已插入 Notebook 原位置。' : 'Notebook 图形已更新。')
        : (creating ? 'Canvas figure inserted at the original Notebook position.' : 'Notebook figure updated.'), 'success');
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    } finally { saving = false; renderBanner(); }
  };

  const cancel = async (): Promise<void> => {
    if (!draft) return;
    try { await navigateBack(); } finally { draft = null; closeBanner(); }
  };

  const begin = async (notebook: NotebookSource, targetCellId?: string, blockIndex?: number): Promise<void> => {
    await deps.flushSources();
    let doc = deps.getDocument();
    if (!doc) {
      const created = await deps.request<{ doc: HcDocument }>('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Notebook figures', preset: { id: 'infinite', title: 'Figure 1', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] } }) });
      doc = created.doc;
    } else doc = (await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(doc.id))).doc;
    const page: HcPage = { id: id('page'), name: 'Figure ' + (doc.pages.length + 1), mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] };
    const applied = await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(doc.id) + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, actor: 'human', source: 'notebook-figure', ops: [{ op: 'add_page', page }] }) });
    draft = { figureId: 'fig_' + crypto.randomUUID(), notebook, ...(targetCellId ? { targetCellId } : {}), ...(blockIndex !== undefined ? { blockIndex } : {}), docId: doc.id, pageId: page.id, blockIds: [] };
    await deps.navigate(applied.doc.id, page.id);
    renderBanner();
    deps.toast(getLanguage() === 'zh' ? '在画布上绘制；所有对象都会包含。完成后点击底部“插入 Notebook”。' : 'Draw on the canvas; all blocks will be included. Click Insert into Notebook when done.', 'info');
  };

  const onCreate = (event: Event): void => {
    const detail = (event as CustomEvent<{ notebook?: NotebookSource; targetCellId?: string; blockIndex?: number }>).detail;
    if (!detail?.notebook) return;
    void begin(detail.notebook, detail.targetCellId, detail.blockIndex).catch(error => deps.toast(error instanceof Error ? error.message : String(error), 'error'));
  };
  const onEdit = (event: Event): void => {
    const element = (event as CustomEvent<{ element?: HTMLElement }>).detail?.element;
    if (!element) return;
    const figure = notebookFigureFromElement(element);
    void (async () => {
      try {
        if (figure.kind !== 'canvas' || !figure.notebook || !figure.source.docId || !figure.source.pageId) throw new Error('This Figure has no editable Canvas source.');
        const result = await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(figure.source.docId));
        const page = result.doc.pages.find(item => item.id === figure.source.pageId && item.mode === 'infinite');
        if (!page) throw new Error('The source Canvas page is missing. The saved snapshot is still available.');
        draft = { figureId: figure.id, notebook: figure.notebook, ...(figure.notebookCellId ? { targetCellId: figure.notebookCellId } : {}), docId: result.doc.id, pageId: page.id, blockIds: figure.source.blockIds || [] };
        await deps.navigate(result.doc.id, page.id);
        const existing = (figure.source.blockIds || []).filter(blockId => page.blocks?.some(block => block.id === blockId));
        deps.selectBlocks(existing);
        renderBanner();
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    })();
  };
  const onSelection = (): void => renderBanner();
  document.addEventListener(HC_NOTEBOOK_FIGURE_CREATE_EVENT, onCreate);
  document.addEventListener(HC_NOTEBOOK_FIGURE_EDIT_EVENT, onEdit);
  document.addEventListener('hcanvas:canvas-selection-changed', onSelection);
  return () => { closeBanner(); document.removeEventListener(HC_NOTEBOOK_FIGURE_CREATE_EVENT, onCreate); document.removeEventListener(HC_NOTEBOOK_FIGURE_EDIT_EVENT, onEdit); document.removeEventListener('hcanvas:canvas-selection-changed', onSelection); };
}
