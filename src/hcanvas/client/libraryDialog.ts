import type { HcAgentAction, HcLibraryComponent } from '../libraryStore.js';
import type { HcBlock } from '../types.js';
import type { HcMaster } from '../types.js';
import { listCanvasComponents } from '../canvasComponents.js';
import { esc } from './utils.js';
import { translatePhrase } from './i18n.js';
import { isHcanvasAgentUiEnabled } from './integration.js';

interface LibraryData {
  components: HcLibraryComponent[];
  agentActions: HcAgentAction[];
}

export interface LibraryDialogDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): Promise<boolean>;
  openPageTemplates(): void;
  saveCurrentPage(): void;
  useMaster(masterId: string): Promise<void>;
  saveComponent(name: string): Promise<HcLibraryComponent>;
  insertComponent(component: HcLibraryComponent): Promise<void>;
  deleteComponentLocal(id: string): void;
  runAgentAction(action: HcAgentAction): Promise<string>;
}

type Tab = 'pages' | 'components' | 'actions';

export function installLibraryDialog(deps: LibraryDialogDeps): () => void {
  let data: LibraryData = { components: [], agentActions: [] };
  let masters: HcMaster[] = [];
  let tab: Tab = 'pages';
  let editingAction = '';
  let busy = false;

  const load = async (): Promise<void> => {
    try {
      const migrated = localStorage.getItem('hcanvas.components.migrated.v1');
      if (!migrated) {
        for (const component of listCanvasComponents()) await deps.request('/api/library/components', { method: 'POST', body: JSON.stringify({ id: component.id, name: component.name, blocks: component.blocks }) });
        localStorage.setItem('hcanvas.components.migrated.v1', '1');
      }
    } catch { /* migration remains retryable */ }
    const [library, pages] = await Promise.all([
      deps.request<LibraryData>('/api/library'),
      deps.request<{ masters: HcMaster[] }>('/api/masters'),
    ]);
    data = { components: library.components || [], agentActions: library.agentActions || [] };
    masters = pages.masters || [];
  };

  const paint = (): void => {
    const host = document.getElementById('libraryContent');
    if (!host) return;
    if (!isHcanvasAgentUiEnabled() && tab === 'actions') tab = 'pages';
    document.querySelectorAll<HTMLButtonElement>('[data-library-tab]').forEach(button => {
      const selected = button.dataset.libraryTab === tab;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    if (tab === 'pages') {
      host.innerHTML = '<div class="library-toolbar"><div><strong>Reusable page templates</strong><small>Saved in this project and available to every document.</small></div><button type="button" class="btn tiny" id="libraryOpenTemplates">Built-in templates</button><button type="button" class="btn tiny primary" id="librarySavePage">Save current page</button></div>' +
        (masters.length ? '<div class="library-grid">' + masters.map(master => '<article class="library-card"><span class="library-kind">Page template</span><strong data-no-i18n>' + esc(master.name) + '</strong><small>' + esc(master.mode) + ' · ' + master.width + '×' + master.height + '</small><button type="button" class="btn tiny primary" data-library-master="' + esc(master.id) + '">Add to document</button></article>').join('') + '</div>' : '<div class="library-empty">No saved page templates yet. Save the current page to reuse its layout.</div>');
      document.getElementById('libraryOpenTemplates')?.addEventListener('click', () => { deps.closeModal(); void deps.openPageTemplates(); });
      document.getElementById('librarySavePage')?.addEventListener('click', () => { deps.closeModal(); deps.saveCurrentPage(); });
      host.querySelectorAll<HTMLButtonElement>('[data-library-master]').forEach(button => button.addEventListener('click', async () => {
        button.disabled = true;
        try { deps.closeModal(); await deps.useMaster(button.dataset.libraryMaster!); } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      }));
      return;
    }
    if (tab === 'components') {
      host.innerHTML = '<div class="library-toolbar"><div><strong>Project components</strong><small>Reusable groups of canvas blocks, shared across windows.</small></div><input id="libraryComponentName" aria-label="Component name" placeholder="Component name"><button type="button" class="btn tiny primary" id="librarySaveComponent">Save selection</button></div>' +
        (data.components.length ? '<div class="library-grid">' + data.components.map(component => '<article class="library-card"><span class="library-kind">' + component.blocks.length + ' block' + (component.blocks.length === 1 ? '' : 's') + '</span><strong data-no-i18n>' + esc(component.name) + '</strong><small>' + esc(translatePhrase('Saved')) + ' ' + esc(new Date(component.updatedAt).toLocaleString()) + '</small><div class="library-card-actions"><button type="button" class="btn tiny primary" data-library-insert="' + esc(component.id) + '">Insert</button><button type="button" class="btn tiny danger" data-library-delete-component="' + esc(component.id) + '">Delete</button></div></article>').join('') + '</div>' : '<div class="library-empty">Select canvas blocks, name the component and choose Save selection.</div>');
      document.getElementById('librarySaveComponent')?.addEventListener('click', async () => {
        const name = (document.getElementById('libraryComponentName') as HTMLInputElement).value;
        try { await deps.saveComponent(name); await load(); paint(); deps.toast('Component saved to this project', 'success'); } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      });
      host.querySelectorAll<HTMLButtonElement>('[data-library-insert]').forEach(button => button.addEventListener('click', async () => {
        const component = data.components.find(item => item.id === button.dataset.libraryInsert);
        if (!component) return;
        try { deps.closeModal(); await deps.insertComponent(component); } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      }));
      host.querySelectorAll<HTMLButtonElement>('[data-library-delete-component]').forEach(button => button.addEventListener('click', async () => {
        const component = data.components.find(item => item.id === button.dataset.libraryDeleteComponent);
        if (!component) return;
        const confirmed = await deps.confirm('Delete component "' + component.name + '"?');
        if (!confirmed) { open(); return; }
        try { await deps.request('/api/library/components/' + component.id, { method: 'DELETE' }); deps.deleteComponentLocal(component.id); open(); deps.toast('Component deleted', 'success'); } catch (error) { open(); deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      }));
      return;
    }
    const editing = data.agentActions.find(item => item.id === editingAction);
    host.innerHTML = '<div class="library-agent-form"><div><strong>Reusable Agent actions</strong><small>Run a saved prompt against the current document and page.</small></div><div class="library-agent-inputs"><input id="libraryActionName" aria-label="Agent action name" placeholder="Action name" value="' + esc(editing?.name || '') + '"><textarea id="libraryActionPrompt" aria-label="Agent action prompt" placeholder="What should Agent do?" rows="3">' + esc(editing?.prompt || '') + '</textarea><button type="button" class="btn tiny primary" id="librarySaveAction">' + (editing ? 'Update action' : 'Save action') + '</button></div></div>' +
      (data.agentActions.length ? '<div class="library-action-list">' + data.agentActions.map(action => '<article class="library-action"><div><strong data-no-i18n>' + esc(action.name) + '</strong><p data-no-i18n>' + esc(action.prompt) + '</p></div><div class="library-card-actions"><button type="button" class="btn tiny primary" data-library-run-action="' + esc(action.id) + '">Run</button><button type="button" class="btn tiny" data-library-edit-action="' + esc(action.id) + '">Edit</button><button type="button" class="btn tiny danger" data-library-delete-action="' + esc(action.id) + '">Delete</button></div></article>').join('') + '</div>' : '<div class="library-empty">Save repeated instructions such as “Summarize this page” or “Check layout and suggest fixes”.</div>') + '<div id="libraryAgentStatus" class="library-agent-status" role="status"></div>';
    document.getElementById('librarySaveAction')?.addEventListener('click', async () => {
      const name = (document.getElementById('libraryActionName') as HTMLInputElement).value;
      const prompt = (document.getElementById('libraryActionPrompt') as HTMLTextAreaElement).value;
      try {
        const result = await deps.request<{ action: HcAgentAction }>('/api/library/agent-actions', { method: 'POST', body: JSON.stringify({ id: editingAction || undefined, name, prompt }) });
        editingAction = result.action.id;
        await load();
        editingAction = '';
        paint();
        deps.toast('Agent action saved', 'success');
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    });
    host.querySelectorAll<HTMLButtonElement>('[data-library-edit-action]').forEach(button => button.addEventListener('click', () => { editingAction = button.dataset.libraryEditAction || ''; paint(); document.getElementById('libraryActionName')?.focus(); }));
    host.querySelectorAll<HTMLButtonElement>('[data-library-delete-action]').forEach(button => button.addEventListener('click', async () => {
      const action = data.agentActions.find(item => item.id === button.dataset.libraryDeleteAction);
      if (!action) return;
      const confirmed = await deps.confirm('Delete Agent action "' + action.name + '"?');
      if (!confirmed) { open(); return; }
      try { await deps.request('/api/library/agent-actions/' + action.id, { method: 'DELETE' }); if (editingAction === action.id) editingAction = ''; open(); deps.toast('Agent action deleted', 'success'); } catch (error) { open(); deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }));
    host.querySelectorAll<HTMLButtonElement>('[data-library-run-action]').forEach(button => button.addEventListener('click', async () => {
      if (busy) return;
      const action = data.agentActions.find(item => item.id === button.dataset.libraryRunAction);
      if (!action) return;
      busy = true;
      button.disabled = true;
      const status = document.getElementById('libraryAgentStatus');
      if (status) status.textContent = 'Running ' + action.name + '…';
      try {
        const reply = await deps.runAgentAction(action);
        if (status) status.textContent = reply || 'Completed.';
      } catch (error) {
        if (status) status.textContent = error instanceof Error ? error.message : String(error);
      } finally { busy = false; button.disabled = false; }
    }));
  };

  const open = (): void => {
    if (document.querySelector('.library-modal')) return;
    if (!isHcanvasAgentUiEnabled()) tab = 'pages';
    const agentTab = isHcanvasAgentUiEnabled() ? '<button type="button" role="tab" data-library-tab="actions">Agent actions</button>' : '';
    const subtitle = isHcanvasAgentUiEnabled() ? 'Project templates, components and reusable Agent actions.' : 'Project templates and components.';
    deps.openModal('<div class="modal library-modal"><div class="modal-head"><div><strong>Library</strong><small>' + subtitle + '</small></div><button class="icon-btn" data-close aria-label="Close library">×</button></div><div class="library-tabs" role="tablist" aria-label="Library sections"><button type="button" role="tab" data-library-tab="pages">Pages</button><button type="button" role="tab" data-library-tab="components">Components</button>' + agentTab + '</div><div id="libraryContent" class="library-content"><div class="library-empty">Loading library…</div></div></div>');
    document.querySelectorAll<HTMLButtonElement>('[data-library-tab]').forEach(button => button.addEventListener('click', () => { tab = button.dataset.libraryTab as Tab; paint(); }));
    void load().then(paint).catch(error => {
      const host = document.getElementById('libraryContent');
      if (host) host.innerHTML = '<div class="library-empty">' + esc(error instanceof Error ? error.message : String(error)) + '</div>';
    });
  };
  return open;
}
