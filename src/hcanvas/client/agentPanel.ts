import type { HcDocument } from '../types.js';
import type { HcAgentEvent, HcAgentPermissionMode, HcAgentScope, HcAgentTaskSnapshot } from '../agent/contracts.js';
import type { HcAgentTarget } from '../agent/targetTypes.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import { agentTargetForPage, agentTargetFromSelection } from './agentTargetResolver.js';
import { canvasSelectionInput } from './selectionCapture.js';
import { bindAgentComposer, type AgentComposerBinding } from '../../ui/agentChat/composer.js';
import { renderAgentTimelineEvent } from '../../ui/agentChat/timeline.js';
import { installAgentWindowControls, isAgentWindow } from './agentWindow.js';

export const HC_AGENT_DRAFT_EVENT = 'hcanvas:agent-task-draft';
export const HC_AGENT_OPEN_EVENT = 'hcanvas:agent-open-task';
type Request = <T = Record<string, unknown>>(pathname: string, init?: RequestInit) => Promise<T>;
interface Deps {
  request: Request;
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  getSelectedBlockIds(): string[];
  session: string;
  token: string;
  workspace: string;
  openDoc(docId: string, pageId?: string): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}
const esc = (value: unknown): string => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const activeStatuses = new Set(['running', 'waiting_approval', 'waiting_reconciliation']);

export function installHcanvasAgentPanel(deps: Deps): { open(): void; openSelection(selection: HcSelectionContext, target?: HcAgentTarget): void; close(): void } {
  let root: HTMLElement | null = null;
  let composer: AgentComposerBinding | null = null;
  let snapshot: HcAgentTaskSnapshot | null = null;
  let draftScope: HcAgentScope | null = null;
  let selectedScope: HcAgentScope['kind'] = 'page';
  let permissionMode: HcAgentPermissionMode = 'askBeforeWrite';
  let busy = false;
  let providerSummary = 'Provider: loading…';
  let providerTitle = 'Configure in Project Hub → Settings → Agent Provider';
  let events: EventSource | null = null;
  let refreshTimer = 0;
  let pollTimer = 0;
  let refreshedRun = '';
  let approvalPreview: { id: string; text: string } | null = null;
  const closeEvents = (): void => {
    events?.close();
    events = null;
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = 0;
  };
  const scheduleRefresh = (): void => {
    if (refreshTimer) return;
    refreshTimer = window.setTimeout(() => { refreshTimer = 0; void refresh(); }, 60);
  };
  const subscribe = (): void => {
    closeEvents();
    if (!snapshot || root?.classList.contains('hidden')) return;
    events = new EventSource('/api/agent/task-events?taskId=' + encodeURIComponent(snapshot.task.id) + '&token=' + encodeURIComponent(deps.token));
    events.addEventListener('agent.task', scheduleRefresh);
    events.onerror = () => { events?.close(); events = null; };
    pollTimer = window.setInterval(() => { if (snapshot && activeStatuses.has(snapshot.task.status)) void refresh(); }, 2000);
  };
  const task = (): HcAgentTaskSnapshot['task'] | null => snapshot?.task || null;
  const makeScope = (kind: HcAgentScope['kind']): HcAgentScope => {
    if (kind === 'selection' && draftScope?.kind === 'selection') return draftScope;
    const doc = deps.getDocument();
    const pageId = deps.getActivePageId();
    if (!doc || !pageId) throw new Error('Open a document and page first.');
    const page = doc.pages.find(item => item.id === pageId);
    if (!page) throw new Error('The active page no longer exists.');
    if (kind === 'workspace') return { kind, workspace: deps.workspace };
    if (kind === 'document') return { kind, docId: doc.id, baseRevision: doc.revision };
    if (kind === 'selection') {
      const input = canvasSelectionInput(doc, pageId, deps.getSelectedBlockIds());
      const selection: HcSelectionContext = { version: 1, selectionId: 'sel_' + crypto.randomUUID(), ...input, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() };
      return { kind, target: agentTargetFromSelection(selection, doc, page, deps.session), selection };
    }
    return { kind: 'page', target: agentTargetForPage(doc, page, deps.session) };
  };
  const scopeKind = (): HcAgentScope['kind'] => snapshot?.task.scope?.kind || draftScope?.kind || selectedScope;
  const render = (): void => {
    if (!root) return;
    const current = task();
    const scopeSelect = root.querySelector<HTMLSelectElement>('[data-agent-scope]')!;
    const scope = scopeKind();
    const hasSelection = scope === 'selection' || deps.getSelectedBlockIds().length > 0;
    scopeSelect.innerHTML = (hasSelection ? '<option value="selection">Selection</option>' : '') + '<option value="page">Current page</option><option value="document">Current document</option><option value="workspace">Workspace</option>';
    scopeSelect.value = scope;
    scopeSelect.disabled = Boolean(current);
    root.querySelector<HTMLSelectElement>('[data-agent-permission]')!.value = current?.permissionMode || permissionMode;
    root.querySelector<HTMLSelectElement>('[data-agent-permission]')!.disabled = Boolean(current && activeStatuses.has(current.status));
    root.querySelector<HTMLElement>('[data-agent-state]')!.textContent = current ? current.status?.replace(/_/g, ' ') || 'Loading' : 'New task';
    const provider = root.querySelector<HTMLElement>('[data-agent-provider]')!;
    provider.textContent = providerSummary;
    provider.title = providerTitle;
    root.querySelector<HTMLElement>('[data-agent-scope-summary]')!.textContent = current
      ? (current.scope?.kind || 'task') + ' · ' + (current.workspace || 'loading')
      : scope + ' · scoped access only';
    const timeline = root.querySelector<HTMLElement>('[data-agent-timeline]')!;
    if (!snapshot) {
      timeline.innerHTML = '<div class="agent-empty"><strong>Ask Hcanvas Agent</strong><p>Read, search and edit with explicit scope, revision checks and approval.</p></div>';
    } else {
      const rows: string[] = [];
      for (const run of snapshot.runs) rows.push('<article class="agent-message user"><small>Run ' + run.attempt + ' · you</small><p>' + esc(run.input) + '</p></article>');
      for (const event of snapshot.events) rows.push(renderEvent(event));
      const latest = snapshot.runs.at(-1);
      if (latest?.output) rows.push('<article class="agent-message assistant"><small>Agent</small><p>' + esc(latest.output) + '</p></article>');
      if (latest?.error) rows.push('<article class="agent-error" role="alert">' + esc(latest.error) + '</article>');
      if (latest?.approval) rows.push(renderApproval(latest.approval.interruptionId, latest.approval.kind));
      timeline.innerHTML = rows.join('') || '<div class="agent-empty">Waiting for runtime events…</div>';
    }
    composer?.setState({ active: current?.status === 'running', disabled: busy || current?.status === 'waiting_approval' || current?.status === 'waiting_reconciliation', sendText: current ? 'Run' : 'Send' });
    root.querySelector<HTMLButtonElement>('[data-agent-accept]')!.classList.toggle('hidden', current?.status !== 'waiting_review');
    root.querySelector<HTMLButtonElement>('[data-agent-resume]')!.classList.toggle('hidden', current?.status !== 'interrupted');
    root.querySelector<HTMLButtonElement>('[data-agent-retry]')!.classList.toggle('hidden', !current || activeStatuses.has(current.status) || current.status === 'waiting_review');
    timeline.scrollTop = timeline.scrollHeight;
  };
  const renderApproval = (interruptionId: string, kind: string): string => {
    const preview = approvalPreview?.id === interruptionId ? approvalPreview.text : '';
    return '<section class="agent-approval" data-approval="' + esc(interruptionId) + '"><strong>' + (kind === 'reconciliation' ? 'Confirm the interrupted write' : 'Approve this write?') + '</strong><p>Review the operation and current revision before continuing.</p><div class="agent-preview' + (preview ? '' : ' hidden') + '" data-agent-preview>' + esc(preview) + '</div><div class="agent-inline-actions"><button type="button" class="btn tiny" data-agent-preview-btn>Preview</button><button type="button" class="btn tiny primary" data-agent-approve>Approve</button><button type="button" class="btn tiny danger" data-agent-reject>Reject</button></div></section>';
  };
  const renderEvent = (event: HcAgentEvent): string => renderAgentTimelineEvent(event);
  const refresh = async (): Promise<void> => {
    if (!snapshot) { render(); return; }
    try {
      snapshot = await deps.request<HcAgentTaskSnapshot>('/api/agent/tasks/' + snapshot.task.id);
      const latest = snapshot.runs.at(-1);
      if (snapshot.task.status === 'waiting_review' && latest && refreshedRun !== latest.id) {
        refreshedRun = latest.id;
        const docId = snapshot.task.scope.kind === 'document' ? snapshot.task.scope.docId : snapshot.task.scope.kind === 'workspace' ? null : snapshot.task.scope.target.document.id;
        if (docId) await deps.openDoc(docId);
      }
      render();
      if (activeStatuses.has(snapshot.task.status)) subscribe();
      else closeEvents();
    } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };
  const loadTasks = async (): Promise<void> => {
    const result = await deps.request<{ tasks: Array<{ id: string; title: string; status: string }> }>('/api/agent/tasks?limit=50');
    const select = root?.querySelector<HTMLSelectElement>('[data-agent-tasks]');
    if (!select) return;
    const selected = snapshot?.task.id || '';
    select.innerHTML = '<option value="">+ New task</option>' + result.tasks.map(item => '<option value="' + esc(item.id) + '">' + esc(item.title + ' · ' + item.status) + '</option>').join('');
    select.value = selected;
  };
  const loadProvider = async (): Promise<void> => {
    try {
      const status = await deps.request<{ configured: boolean; model: string; provider: string }>('/api/agent/status');
      providerSummary = status.configured ? status.provider + ' · ' + status.model : 'Provider: setup required';
      providerTitle = status.configured ? 'Active runtime Provider. Configure in Project Hub → Settings → Agent Provider' : 'Open Project Hub → Settings → Agent Provider to configure a model';
    } catch {
      providerSummary = 'Provider: unavailable';
    }
    render();
  };
  const open = (): void => {
    if (!isAgentWindow() && window.hcanvasDesktop?.openAgent) {
      void window.hcanvasDesktop.openAgent();
      return;
    }
    if (!root) create();
    root!.classList.remove('hidden');
    void loadProvider();
    void loadTasks().then(() => snapshot ? subscribe() : undefined);
    render();
  };
  const close = (): void => {
    closeEvents();
    if (isAgentWindow()) window.close();
    else root?.classList.add('hidden');
  };
  const openSelection = (selection: HcSelectionContext, target?: HcAgentTarget): void => {
    snapshot = null;
    selectedScope = 'selection';
    closeEvents();
    draftScope = { kind: 'selection', target: target || agentTargetFromSelection(selection, deps.getDocument(), deps.getDocument()?.pages.find(page => page.id === deps.getActivePageId()) || null, deps.session), selection };
    try { localStorage.setItem('hcanvas.agent.selection.draft', JSON.stringify({ selection, target: draftScope.target })); } catch { /* same-window fallback */ }
    open();
    root?.querySelector<HTMLTextAreaElement>('[data-agent-input]')?.focus();
  };
  const runAction = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    try { await action(); await loadTasks(); await refresh(); }
    catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    finally { busy = false; render(); }
  };
  const send = (): Promise<void> => runAction(async () => {
    if (snapshot?.task.status === 'running') { await deps.request('/api/agent/tasks/' + snapshot.task.id + '/cancel', { method: 'POST', body: '{}' }); return; }
    const input = composer?.value.trim() || '';
    if (!input) throw new Error('Describe what Agent should do first.');
    if (!snapshot) {
      const scope = makeScope(scopeKind());
      const created = await deps.request<{ task: HcAgentTaskSnapshot['task'] }>('/api/agent/tasks', { method: 'POST', body: JSON.stringify({ goal: input, scope, permissionMode }) });
      snapshot = { task: created.task, session: { id: '', workspace: deps.workspace, createdAt: '', updatedAt: '', revision: 0 }, runs: [], events: [] };
    }
    await deps.request('/api/agent/tasks/' + snapshot!.task.id + '/runs', { method: 'POST', body: JSON.stringify({ input }) });
    composer?.clear();
    subscribe();
  });
  const create = (): void => {
    root = document.createElement('aside');
    root.id = 'hcanvasAgentPanel';
    root.className = 'hc-agent-panel hidden';
    root.setAttribute('aria-label', 'Hcanvas Agent');
    root.innerHTML = '<header class="agent-panel-head"><div><span class="agent-kicker">HCANVAS AGENT</span><strong>Workspace tasks</strong></div><button type="button" class="icon-btn" data-agent-close aria-label="Close Agent">×</button></header>' +
      '<div class="agent-task-picker"><select data-agent-tasks aria-label="Agent tasks"><option value="">+ New task</option></select><span data-agent-state>New task</span></div>' +
      '<div class="agent-run-config"><label>Scope<select data-agent-scope></select></label><label>Writes<select data-agent-permission><option value="askBeforeWrite">Ask before write</option><option value="readOnly">Read only</option><option value="allowEdits">Allow edits in scope</option></select></label><span class="agent-provider-current" data-agent-provider>Provider: loading…</span></div>' +
      '<div class="agent-scope-summary" data-agent-scope-summary></div><div class="agent-timeline" data-agent-timeline aria-live="polite"></div>' +
      '<div class="agent-inline-actions agent-review-actions"><button type="button" class="btn tiny primary hidden" data-agent-accept>Accept changes</button><button type="button" class="btn tiny hidden" data-agent-resume>Resume</button><button type="button" class="btn tiny hidden" data-agent-retry>Retry</button></div>' +
      '<footer class="agent-composer"><textarea data-agent-input rows="3" placeholder="Ask Agent to read, search or edit…" aria-label="Agent request"></textarea><div><small>Ctrl/Cmd+Enter</small><button type="button" class="btn primary" data-agent-send>Send</button></div></footer>';
    document.body.appendChild(root);
    root.dataset.agentTheme = 'hcanvas';
    installAgentWindowControls(root);
    composer = bindAgentComposer({ textarea: root.querySelector<HTMLTextAreaElement>('[data-agent-input]')!, sendButton: root.querySelector<HTMLButtonElement>('[data-agent-send]')!, onSend: () => { void send(); }, onStop: () => { void send(); } });
    root.querySelector('[data-agent-close]')!.addEventListener('click', close);
    root.querySelector('[data-agent-accept]')!.addEventListener('click', () => { if (snapshot) void runAction(async () => { await deps.request('/api/agent/tasks/' + snapshot!.task.id + '/accept', { method: 'POST', body: '{}' }); }); });
    root.querySelector('[data-agent-resume]')!.addEventListener('click', () => { if (snapshot) void runAction(async () => { await deps.request('/api/agent/tasks/' + snapshot!.task.id + '/resume', { method: 'POST', body: '{}' }); }); });
    root.querySelector('[data-agent-retry]')!.addEventListener('click', () => { if (snapshot) void runAction(async () => { await deps.request('/api/agent/tasks/' + snapshot!.task.id + '/retry', { method: 'POST', body: '{}' }); }); });
    root.querySelector('[data-agent-tasks]')!.addEventListener('change', event => {
      const id = (event.target as HTMLSelectElement).value;
      closeEvents();
      if (!id) { snapshot = null; draftScope = null; selectedScope = 'page'; render(); return; }
      snapshot = { task: { id } as HcAgentTaskSnapshot['task'], session: {} as HcAgentTaskSnapshot['session'], runs: [], events: [] };
      void refresh().then(subscribe);
    });
    root.querySelector('[data-agent-scope]')!.addEventListener('change', event => { const kind = (event.target as HTMLSelectElement).value as HcAgentScope['kind']; selectedScope = kind; if (kind !== 'selection') draftScope = null; render(); });
    root.querySelector('[data-agent-permission]')!.addEventListener('change', event => { permissionMode = (event.target as HTMLSelectElement).value as HcAgentPermissionMode; });
    root.querySelector('[data-agent-timeline]')!.addEventListener('click', event => {
      const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
      const approval = button?.closest<HTMLElement>('[data-approval]')?.dataset.approval;
      if (!button || !approval || !snapshot) return;
      if (button.hasAttribute('data-agent-preview-btn')) {
        button.disabled = true;
        void (async () => {
          try {
            const result = await deps.request<{ preview: unknown }>('/api/agent/tasks/' + snapshot!.task.id + '/preview/' + encodeURIComponent(approval), { method: 'POST', body: '{}' });
            const host = button.closest('[data-approval]')!.querySelector<HTMLElement>('[data-agent-preview]')!;
            approvalPreview = { id: approval, text: JSON.stringify(result.preview, null, 2) };
            host.textContent = approvalPreview.text;
            host.classList.remove('hidden');
          } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
          finally { button.disabled = false; }
        })();
      } else if (button.hasAttribute('data-agent-approve') || button.hasAttribute('data-agent-reject')) {
        void runAction(async () => { await deps.request('/api/agent/tasks/' + snapshot!.task.id + '/approvals/' + encodeURIComponent(approval), { method: 'POST', body: JSON.stringify({ outcome: button.hasAttribute('data-agent-approve') ? 'approve' : 'reject' }) }); });
      }
    });
  };
  document.addEventListener(HC_AGENT_DRAFT_EVENT, event => {
    const detail = (event as CustomEvent<{ selection: HcSelectionContext; target?: HcAgentTarget }>).detail;
    if (detail?.selection) openSelection(detail.selection, detail.target);
  });
  document.addEventListener(HC_AGENT_OPEN_EVENT, event => {
    const taskId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
    if (!taskId) return;
    closeEvents();
    snapshot = { task: { id: taskId } as HcAgentTaskSnapshot['task'], session: {} as HcAgentTaskSnapshot['session'], runs: [], events: [] };
    open();
    void refresh().then(subscribe);
  });
  if (isAgentWindow()) open();
  try {
    const pending = localStorage.getItem('hcanvas.agent.selection.draft');
    if (pending) {
      const draft = JSON.parse(pending) as { selection: HcSelectionContext; target?: HcAgentTarget };
      localStorage.removeItem('hcanvas.agent.selection.draft');
      openSelection(draft.selection, draft.target);
    }
  } catch { /* invalid or unavailable draft storage */ }
  return { open, openSelection, close };
}
