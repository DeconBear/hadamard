import type { HcDocument, HcMaster, HcPage } from '../types.js';
import { CANVAS_PAGE_PRESETS, type HcClientPagePreset } from './pageTemplates.js';
import { createNotebookPageDefinition, loadPreferredKernel, notebookPageMarkup } from './notebookPage.js';
import { pluginPagePickerMarkup, bindPluginPagePicker } from './pluginPages.js';
import { renderPresentCanvasHtml } from './presentCanvas.js';
import type { KernelDescriptor } from './kernelManager.js';
import { esc } from './utils.js';

interface PageMastersDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): Promise<boolean>;
  getDocument(): HcDocument | null;
  getMasters(): HcMaster[];
  loadMasters(): Promise<void>;
  createPage(preset: HcClientPagePreset): Promise<void>;
  addPluginPage(page: HcPage): Promise<void>;
  getKernels(): KernelDescriptor[];
  openDoc(docId: string, pageId?: string): Promise<void>;
  pageThumbHtml(page: HcPage): string;
}

function masterPreviewHtml(master: HcMaster): string {
  const ratio = Math.min(150 / master.width, 84 / master.height);
  const width = master.width * ratio;
  const height = master.height * ratio;
  if (master.html) {
    return '<div class="master-thumb"><iframe sandbox srcdoc="' + esc(master.html) + '" style="width:' + master.width + 'px;height:' + master.height + 'px;transform:scale(' + ratio + ');transform-origin:top left;border:0;pointer-events:none" tabindex="-1"></iframe><span class="master-thumb-label">' + esc(master.mode) + '</span></div>';
  }
  if (master.blocks?.length) {
    const page: HcPage = { id: 'master_preview', name: master.name, mode: master.mode as HcPage['mode'], width: master.width, height: master.height, background: master.background || '#ffffff', blocks: master.blocks };
    const source = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}*{box-sizing:border-box}</style></head><body>' + renderPresentCanvasHtml(page) + '</body></html>';
    return '<div class="master-thumb"><iframe sandbox srcdoc="' + esc(source) + '" style="width:' + master.width + 'px;height:' + master.height + 'px;transform:scale(' + ratio + ');transform-origin:top left;border:0;pointer-events:none" tabindex="-1"></iframe><span class="master-thumb-label">' + esc(master.mode) + '</span></div>';
  }
  return '<div class="master-thumb placeholder" style="width:' + width + 'px;height:' + height + 'px"><span>Page master</span></div>';
}

export function createPageMasters(deps: PageMastersDeps): { openSaveMasterModal(page: HcPage): void; openAddPageModal(): Promise<void> } {
  function openSaveMasterModal(page: HcPage): void {
    const html = '<div class="modal small"><div class="modal-head"><div><strong>Save page as master</strong><small>Reuse this layout across documents in this workspace.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body"><div class="field"><span>Master name</span><input id="masterNameInput" value="' + esc(page.name) + '" placeholder="e.g. Title slide"></div></div><div class="modal-foot"><button class="btn" data-close>Cancel</button><button id="saveMasterBtn" class="btn primary">Save master</button></div></div>';
    deps.openModal(html);
    document.querySelector<HTMLButtonElement>('#saveMasterBtn')?.addEventListener('click', async () => {
      const doc = deps.getDocument();
      if (!doc) return;
      const name = document.querySelector<HTMLInputElement>('#masterNameInput')?.value || page.name;
      try {
        deps.closeModal();
        await deps.request('/api/masters', { method: 'POST', body: JSON.stringify({ docId: doc.id, pageId: page.id, name }) });
        await deps.loadMasters();
        deps.toast('Page saved as master', 'success');
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    });
  }

  async function openAddPageModal(): Promise<void> {
    if (!deps.getDocument()) return;
    await deps.loadMasters();
    let html = '<div class="modal"><div class="modal-head"><div><strong>Add a page</strong><small>HTML pages are directly editable; canvas pages accept blocks.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body"><div class="preset-grid">';
    for (const preset of CANVAS_PAGE_PRESETS) html += '<button type="button" class="preset-btn" data-preset="' + esc(preset.id) + '"><strong>' + esc(preset.title) + '</strong><small>' + esc(preset.hint) + '</small></button>';
    html += '</div>';
    html += notebookPageMarkup();
    html += pluginPagePickerMarkup(deps.pageThumbHtml);
    const masters = deps.getMasters();
    if (masters.length) {
      html += '<div class="masters-head"><strong>My page masters</strong><small>Reusable layouts saved from this workspace</small></div><div class="masters-grid">';
      for (const master of masters) html += '<div class="master-card">' + masterPreviewHtml(master) + '<div class="master-info"><strong>' + esc(master.name) + '</strong><small>' + esc(master.mode) + ' · ' + master.width + '×' + master.height + '</small></div><div class="master-actions"><button type="button" class="btn tiny primary" data-master="' + esc(master.id) + '">Use</button><button type="button" class="btn tiny danger" data-delete-master="' + esc(master.id) + '">Delete</button></div></div>';
      html += '</div>';
    } else {
      html += '<div class="hint-card" style="margin-top:14px">Save any page as a reusable master from the Page inspector, then it appears here.</div>';
    }
    html += '</div><div class="modal-foot"><button class="btn" data-close>Cancel</button></div></div>';
    deps.openModal(html);
    document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach(button => {
      button.addEventListener('click', async () => {
        const preset = CANVAS_PAGE_PRESETS.find(item => item.id === button.dataset.preset);
        if (!preset || button.disabled) return;
        const buttons = document.querySelectorAll<HTMLButtonElement>('[data-preset]');
        buttons.forEach(option => { option.disabled = true; });
        button.setAttribute('aria-busy', 'true');
        try {
          await deps.createPage(preset);
          deps.closeModal();
        } catch (error) {
          buttons.forEach(option => { option.disabled = false; });
          button.removeAttribute('aria-busy');
          deps.toast(error instanceof Error ? error.message : String(error), 'error');
        }
      });
    });
    bindPluginPagePicker(document, page => { deps.closeModal(); void deps.addPluginPage(page); });
    document.querySelectorAll<HTMLButtonElement>('[data-notebook-page]').forEach(button => {
      button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        deps.closeModal();
        const count = deps.getDocument()?.pages.filter(page => page.extension?.format === 'hadamard-notebook').length || 0;
        await deps.addPluginPage(createNotebookPageDefinition(deps.getKernels(), 'Notebook ' + (count + 1), await loadPreferredKernel(deps.request)));
        deps.toast('Notebook page created', 'success');
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-master]').forEach(button => {
      button.addEventListener('click', async () => {
        const masterId = button.dataset.master;
        const doc = deps.getDocument();
        if (!masterId || !doc) return;
        try {
          deps.closeModal();
          const result = await deps.request<{ doc: HcDocument; page: HcPage }>('/api/masters/' + masterId + '/pages', {
            method: 'POST',
            body: JSON.stringify({ docId: doc.id, baseRevision: doc.revision, actor: 'human' }),
          });
          await deps.openDoc(result.doc.id, result.page.id);
          deps.toast('Page created from master', 'success');
        } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      });
    });
    document.querySelectorAll<HTMLButtonElement>('[data-delete-master]').forEach(button => {
      button.addEventListener('click', async event => {
        event.stopPropagation();
        const masterId = button.dataset.deleteMaster;
        if (!masterId) return;
        const master = masters.find(item => item.id === masterId);
        const ok = await deps.confirm('Delete master "' + (master?.name || 'this master') + '"?');
        if (!ok) return;
        try {
          await deps.request('/api/masters/' + masterId, { method: 'DELETE' });
          await deps.loadMasters();
          await openAddPageModal();
          deps.toast('Master deleted', 'success');
        } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      });
    });
  }

  return { openSaveMasterModal, openAddPageModal };
}
