import type { HcDocument, HcPage, HcBlock, HcOp } from '../types.js';
import type { HcAgentAction, HcLibraryComponent } from '../libraryStore.js';
import type { NotebookCellReference } from '../notebook/references.js';
import { deleteCanvasComponent, insertCanvasComponent, saveCanvasComponent } from '../canvasComponents.js';
import { pageContentLink, parseContentLink } from '../contentLinks.js';
import { installContentSearch } from './contentSearch.js';
import { installLibraryDialog } from './libraryDialog.js';
import { agentTargetForPage } from './agentTargetResolver.js';
import { HC_AGENT_OPEN_EVENT } from './agentPanel.js';

interface ContentWorkspaceDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): Promise<boolean>;
  copyText(text: string, message?: string): Promise<void>;
  openDoc(docId: string, pageId?: string): Promise<void>;
  openFile(rootId: string, path: string): Promise<void>;
  openNotebookSource(reference: NotebookCellReference): void;
  getDocument(): HcDocument | null;
  getActivePage(): HcPage | null;
  getActivePageId(): string | null;
  setBlockSelection(ids: string[], primary?: string | null): void;
  selectedBlocks(): HcBlock[];
  applyOps(ops: HcOp[], options?: { refreshArtboard?: boolean }): Promise<HcDocument | null>;
  openPageTemplates(): void;
  saveCurrentPage(page: HcPage): void;
  genId(prefix: string): string;
}

export function installContentWorkspace(deps: ContentWorkspaceDeps): void {
  const openContentTarget = async (value: string): Promise<void> => {
    const target = parseContentLink(value);
    if (!target) throw new Error('Invalid internal content link.');
    if (target.kind === 'document') { await deps.openDoc(target.docId); return; }
    if (target.kind === 'page') { await deps.openDoc(target.docId, target.pageId); return; }
    if (target.kind === 'block') {
      await deps.openDoc(target.docId, target.pageId);
      deps.setBlockSelection([target.blockId], target.blockId);
      return;
    }
    if (target.kind === 'file') { await deps.openFile(target.rootId, target.path); return; }
    deps.openNotebookSource({ version: 1, source: target.source, cellId: target.cellId, view: 'cell' });
    if (target.kind !== 'figure') return;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const figure = document.querySelector<HTMLElement>('.nb-figure[data-figure-id="' + CSS.escape(target.figureId) + '"]');
      if (figure) {
        figure.scrollIntoView({ block: 'center', behavior: 'smooth' });
        figure.classList.add('nb-heading-target');
        setTimeout(() => figure.classList.remove('nb-heading-target'), 1400);
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('The linked Figure no longer exists.');
  };

  const openLibrary = installLibraryDialog({
    request: deps.request,
    openModal: deps.openModal,
    closeModal: deps.closeModal,
    toast: deps.toast,
    confirm: deps.confirm,
    openPageTemplates: deps.openPageTemplates,
    saveCurrentPage: () => { const page = deps.getActivePage(); if (page) deps.saveCurrentPage(page); },
    useMaster: async masterId => {
      const doc = deps.getDocument();
      if (!doc) throw new Error('Open a document before using a template.');
      const result = await deps.request<{ doc: HcDocument; page: HcPage }>('/api/masters/' + encodeURIComponent(masterId) + '/pages', { method: 'POST', body: JSON.stringify({ docId: doc.id, baseRevision: doc.revision, actor: 'human' }) });
      await deps.openDoc(result.doc.id, result.page.id);
      deps.toast('Page created from template', 'success');
    },
    saveComponent: async name => {
      const blocks = deps.selectedBlocks();
      if (!blocks.length) throw new Error('Select at least one canvas block first.');
      const local = saveCanvasComponent(name, blocks);
      const result = await deps.request<{ component: HcLibraryComponent }>('/api/library/components', { method: 'POST', body: JSON.stringify({ id: local.id, name: local.name, blocks: local.blocks }) });
      return result.component;
    },
    insertComponent: async component => {
      const page = deps.getActivePage();
      if (!page || (page.mode !== 'canvas' && page.mode !== 'infinite')) throw new Error('Open a Canvas or Infinite page before inserting a component.');
      const nextZ = Math.max(-1, ...(page.blocks || []).map(block => block.z)) + 1;
      const blocks = insertCanvasComponent(component, deps.genId).map((block, index) => ({ ...block, z: nextZ + index }));
      const result = await deps.applyOps(blocks.map(block => ({ op: 'add_block', pageId: page.id, block } as HcOp)), { refreshArtboard: true });
      if (!result) throw new Error('The component could not be inserted.');
      deps.setBlockSelection(blocks.map(block => block.id), blocks[blocks.length - 1]?.id || null);
      deps.toast('Component inserted', 'success');
    },
    deleteComponentLocal: deleteCanvasComponent,
    runAgentAction: async (action: HcAgentAction) => {
      const doc = deps.getDocument();
      if (!doc) throw new Error('Open a document before running an Agent action.');
      const pageId = deps.getActivePageId();
      const page = doc.pages.find(item => item.id === pageId);
      if (!page) throw new Error('Open a document page before running an Agent action.');
      const created = await deps.request<{ task: { id: string } }>('/api/agent/tasks', { method: 'POST', body: JSON.stringify({ goal: action.prompt, scope: { kind: 'page', target: agentTargetForPage(doc, page, '') }, permissionMode: 'askBeforeWrite' }) });
      await deps.request('/api/agent/tasks/' + created.task.id + '/runs', { method: 'POST', body: JSON.stringify({ input: action.prompt }) });
      document.dispatchEvent(new CustomEvent(HC_AGENT_OPEN_EVENT, { detail: { taskId: created.task.id } }));
      return 'Agent task started: ' + created.task.id;
    },
  });
  document.getElementById('libraryBtn')?.addEventListener('click', openLibrary);

  const openContentSearch = installContentSearch({
    request: deps.request,
    openModal: deps.openModal,
    closeModal: deps.closeModal,
    copyText: deps.copyText,
    openTarget: openContentTarget,
    toast: deps.toast,
    currentTarget: () => {
      const doc = deps.getDocument();
      const pageId = deps.getActivePageId();
      return doc && pageId ? pageContentLink(doc.id, pageId) : null;
    },
    currentTitle: () => {
      const doc = deps.getDocument();
      return doc ? doc.title + ' / ' + (deps.getActivePage()?.name || '') : 'Current page';
    },
  });
  document.getElementById('globalSearchBtn')?.addEventListener('click', openContentSearch);
  document.addEventListener('click', event => {
    const element = event.target as Element | null;
    let anchor = element?.closest<HTMLAnchorElement>('a[href^="hc://"]') || null;
    if (!anchor && (event.ctrlKey || event.metaKey)) {
      const wrap = element?.closest('.block-wrap');
      anchor = Array.from(wrap?.querySelectorAll<HTMLAnchorElement>('a[href^="hc://"]') || []).find(candidate => {
        const rect = candidate.getBoundingClientRect();
        return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      }) || null;
    }
    if (!anchor) return;
    event.preventDefault();
    event.stopPropagation();
    void openContentTarget(anchor.href).catch(error => deps.toast(error instanceof Error ? error.message : String(error), 'error'));
  }, true);
}
