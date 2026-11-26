import type { HcBlock, HcDocument, HcPage } from '../types.js';
import type { KernelDescriptor, KernelManager, KernelRequest } from './kernelManager.js';
import { NotebookReferenceBroker } from './notebookReferences.js';
import { createNotebookReferenceBlockRenderer } from './notebookReferenceBlocks.js';
import { runNotebookReference } from './notebookReferenceExecution.js';
import { loadNotebookReferenceDocuments, openNotebookReferencePicker, type NotebookReferenceTarget } from './notebookReferenceActions.js';
import {
  NOTEBOOK_REFERENCE_BLOCK,
  notebookReferenceKey,
  sameNotebookSource,
  type NotebookCellReference,
  type NotebookSource,
} from '../notebook/references.js';

export interface NotebookReferenceControllerDeps {
  request: KernelRequest;
  getKernels(): KernelDescriptor[];
  getKernelManager(): KernelManager | null;
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  newId(prefix: string): string;
  flushSources(): Promise<void>;
  selectPage(pageId: string): void;
  addPage(page: HcPage): Promise<void>;
  addBlock(type: HcBlock['type'], extra: Partial<HcBlock>): Promise<boolean>;
  openDoc(docId: string, pageId?: string): Promise<void>;
  openFile(rootId: string, path: string): Promise<void>;
  notifyCanvasTab(): void;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export function createNotebookReferenceController(deps: NotebookReferenceControllerDeps) {
  let pendingFocus: { source: NotebookSource; cellId: string } | null = null;
  const broker = new NotebookReferenceBroker({ request: deps.request, getKernels: deps.getKernels });

  const openSource = (reference: NotebookCellReference): void => {
    void (async () => {
      pendingFocus = { source: reference.source, cellId: reference.cellId };
      try {
        if (reference.source.kind === 'page') await deps.openDoc(reference.source.docId, reference.source.pageId);
        else await deps.openFile(reference.source.rootId, reference.source.path);
      } catch (error) {
        pendingFocus = null;
        deps.toast(error instanceof Error ? error.message : String(error), 'error');
      }
    })();
  };

  const renderer = createNotebookReferenceBlockRenderer({ broker, openSource, runSource: reference => runSource(reference) });

  const submit = async (reference: NotebookCellReference, target: NotebookReferenceTarget): Promise<void> => {
    await deps.flushSources();
    await broker.resolve(reference);
    if (target.kind === 'new-infinite') {
      if (deps.getDocument()?.id !== target.docId) await deps.openDoc(target.docId);
      const page: HcPage = { id: deps.newId('page'), name: 'Notebook links', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] };
      await deps.addPage(page);
      if (deps.getActivePageId() !== page.id) throw new Error('The destination canvas could not be created.');
      deps.notifyCanvasTab();
    } else {
      if (deps.getDocument()?.id === target.docId) deps.selectPage(target.pageId);
      else await deps.openDoc(target.docId, target.pageId);
      if (!deps.getDocument()?.pages.some(page => page.id === target.pageId && (page.mode === 'canvas' || page.mode === 'infinite'))) throw new Error('The destination canvas no longer exists.');
    }
    const created = await deps.addBlock(NOTEBOOK_REFERENCE_BLOCK, {
      name: 'Notebook ' + reference.view,
      data: { notebookReference: reference },
      w: reference.view === 'source' ? 560 : 640,
      h: reference.view === 'cell' ? 480 : reference.view === 'output' ? 360 : 300,
    });
    if (!created) throw new Error('The Notebook reference could not be saved.');
    deps.toast('Notebook reference added. Re-run the source cell to update it.', 'success');
  };

  const running = new Map<string, Promise<void>>();
  const runSource = (reference: NotebookCellReference): Promise<void> => {
    const key = notebookReferenceKey(reference);
    const existing = running.get(key);
    if (existing) return existing;
    const promise = runNotebookReference(reference, { request: deps.request, getKernels: deps.getKernels, getKernelManager: deps.getKernelManager })
      .then(task => {
        const failed = task.status !== 'ok';
        deps.toast(failed ? 'Source cell finished with errors. See the referenced output.' : 'Source cell run complete.', failed ? 'error' : 'success');
      })
      .catch(error => { deps.toast(error instanceof Error ? error.message : String(error), 'error'); throw error; })
      .finally(() => {
        running.delete(key);
        broker.publish({ source: reference.source, cellId: reference.cellId });
      });
    running.set(key, promise);
    return promise;
  };

  return {
    mount(host: HTMLElement, block: HcBlock): void { renderer.mount(host, block); },
    runSource,
    addToCanvas(source: NotebookSource, cellId: string): void {
      const currentDocId = deps.getDocument()?.id || '';
      if (!currentDocId) { deps.toast('Open a document before adding a Notebook reference.', 'info'); return; }
      void loadNotebookReferenceDocuments(deps.request).then(documents => {
        openNotebookReferencePicker({ documents, currentDocId, source, cellId, openModal: deps.openModal, closeModal: deps.closeModal, submit, toast: deps.toast });
      }).catch(error => deps.toast(error instanceof Error ? error.message : String(error), 'error'));
    },
    notifyCellChange(source: NotebookSource, cellId?: string): void {
      broker.publish({ source, ...(cellId ? { cellId } : {}) });
    },
    refresh(reference: NotebookCellReference): void {
      broker.publish({ source: reference.source, cellId: reference.cellId });
    },
    consumeFocusCell(source: NotebookSource): string | null {
      if (!pendingFocus || !sameNotebookSource(pendingFocus.source, source)) return null;
      const cellId = pendingFocus.cellId;
      pendingFocus = null;
      return cellId;
    },
    openSource,
    dispose(): void { renderer.dispose(); },
  };
}
