import type { HcDocument, HcPage } from '../types.js';
import type { NotebookSource } from '../notebook/references.js';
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
      banner.innerHTML = '<span data-canvas-figure-message></span><button type="button" class="btn primary" data-canvas-figure-save></button><button type="button" class="btn" data-canvas-figure-cancel>Cancel</button>';
      banner.querySelector('[data-canvas-figure-save]')!.addEventListener('click', () => { void save(); });
      banner.querySelector('[data-canvas-figure-cancel]')!.addEventListener('click', () => { void cancel(); });
      document.body.appendChild(banner);
    }
    const count = deps.getSelectedBlockIds().length;
    banner.querySelector('[data-canvas-figure-message]')!.textContent = 'Canvas figure · ' + count + ' block' + (count === 1 ? '' : 's') + ' selected';
    const saveButton = banner.querySelector<HTMLButtonElement>('[data-canvas-figure-save]')!;
    saveButton.textContent = draft.figureId.startsWith('fig_') && draft.blockIds.length ? 'Update Notebook figure' : 'Insert into Notebook';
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
    if (!selected.length) { deps.toast('Select at least one canvas block first.', 'info'); return; }
    if (!doc || doc.id !== current.docId || deps.getActivePageId() !== current.pageId) { deps.toast('Return to the source canvas before updating this Figure.', 'error'); return; }
    const page = doc.pages.find(item => item.id === current.pageId && item.mode === 'infinite');
    if (!page) { deps.toast('The source canvas page no longer exists.', 'error'); return; }
    saving = true;
    renderBanner();
    try {
      const figure = await createCanvasNotebookFigure(page, selected, { id: current.figureId, caption: page.name, docId: doc.id, revision: doc.revision }, deps.request);
      figure.notebook = current.notebook;
      figure.notebookCellId = current.targetCellId;
      await writeNotebookFigure(figure, current.targetCellId, deps.request, current.blockIndex);
      current.blockIds = [...selected];
      await navigateBack(current);
      if (draft === current) { draft = null; closeBanner(); }
      deps.toast('Notebook figure updated.', 'success');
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
    deps.toast('Draw on the canvas, select objects, then insert them into the Notebook.', 'info');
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
