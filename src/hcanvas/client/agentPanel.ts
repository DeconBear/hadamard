import type { HcDocument, HcOp } from '../types.js';
import type {
  HcAgentApproval, HcAgentEvent, HcAgentPermissionMode, HcAgentRun, HcAgentScope, HcAgentTask, HcAgentTaskSnapshot,
} from '../agent/contracts.js';
import type { HcAgentTarget } from '../agent/targetTypes.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import { agentTargetForPage, agentTargetFromSelection } from './agentTargetResolver.js';
import { canvasSelectionInput } from './selectionCapture.js';
import { bindAgentComposer, type AgentComposerBinding } from '../../ui/agentChat/composer.js';
import { AgentTimeline } from '../../ui/agentChat/timeline.js';
import { AgentTaskList } from '../../ui/agentChat/taskList.js';
import {
  type AgentApprovalView, type AgentChatSnapshot, type AgentRunView, type AgentTaskStatus, type AgentTaskSummary,
  type AgentTaskView, type AgentUsageView,
} from '../../ui/agentChat/types.js';
import { buildProposalDiff } from './proposalPreview.js';
import { summarizeHcOps, summarizeNotebookOps } from '../opSummary.js';
import { installAgentWindowControls, isAgentWindow, type HcAgentHandoff } from './agentWindow.js';
import { esc } from './utils.js';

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
const activeStatuses = new Set(['running', 'waiting_approval', 'waiting_reconciliation']);
const LAST_TASK_KEY = 'hcanvas.agent.lastTask';

function isActive(status: AgentTaskStatus | null | undefined): boolean {
  return Boolean(status && activeStatuses.has(status));
}
function usageText(usage: AgentUsageView | undefined): string {
  if (!usage) return '';
  const parts: string[] = [];
  if (usage.inputTokens !== undefined) parts.push(usage.inputTokens.toLocaleString() + ' in');
  if (usage.outputTokens !== undefined) parts.push(usage.outputTokens.toLocaleString() + ' out');
  if (usage.costUsd !== undefined) parts.push('$' + usage.costUsd.toFixed(4));
  return parts.join(' · ');
}
function toApprovalView(approval: HcAgentApproval): AgentApprovalView {
  const input = approval.toolInput && typeof approval.toolInput === 'object' && !Array.isArray(approval.toolInput)
    ? approval.toolInput as { ops?: HcOp[] } : {};
  const ops = Array.isArray(input.ops) ? input.ops : [];
  const summary = approval.toolName === 'notebook_apply'
    ? summarizeNotebookOps(ops as Array<Record<string, unknown>>)
    : summarizeHcOps(ops as HcOp[]);
  return {
    interruptionId: approval.interruptionId,
    kind: approval.kind,
    toolName: approval.toolName,
    toolInput: approval.toolInput,
    reason: approval.reason,
    requestedAt: approval.requestedAt,
    ...(ops.length ? { opsSummary: summary } : {}),
  };
}
function toTaskView(task: HcAgentTask): AgentTaskView {
  return {
    id: task.id, title: task.title, goal: task.goal, status: task.status,
    workspace: task.workspace, scopeKind: task.scope.kind, permissionMode: task.permissionMode,
    ...(task.model ? { model: task.model } : {}),
    updatedAt: task.updatedAt, ...(task.lastError ? { lastError: task.lastError } : {}),
  };
}
function toRunView(run: HcAgentRun): AgentRunView {
  return {
    id: run.id, attempt: run.attempt, status: run.status, input: run.input, output: run.output,
    ...(run.error ? { error: run.error } : {}), ...(run.usage ? { usage: run.usage } : {}),
    ...(run.approval ? { approval: toApprovalView(run.approval) } : {}),
    ...(run.model ? { model: run.model } : {}), ...(run.changed ? { changed: true } : {}),
    startedAt: run.startedAt, ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
  };
}
function toTaskSummary(task: HcAgentTask): AgentTaskSummary {
  return { id: task.id, title: task.title, goal: task.goal, status: task.status, updatedAt: task.updatedAt, workspace: task.workspace, scopeKind: task.scope.kind };
}
function taskTitle(task: AgentTaskView | null): string {
  return (task?.title || task?.goal || 'New task').trim() || 'New task';
}

export function installHcanvasAgentPanel(deps: Deps): { open(): void; openSelection(selection: HcSelectionContext, target?: HcAgentTarget): void; openTask(taskId: string | null): void; close(): void } {
  let root: HTMLElement | null = null;
  let timeline: AgentTimeline | null = null;
  let taskList: AgentTaskList | null = null;
  let composer: AgentComposerBinding | null = null;
  let snapshot: AgentChatSnapshot | null = null;
  let rawSnapshot: HcAgentTaskSnapshot | null = null;
  let tasks: AgentTaskSummary[] = [];
  let selectedTaskId: string | null = null;
  let lastSeq = 0;
  let timelineStarted = false;
  let draftScope: HcAgentScope | null = null;
  let selectedScope: HcAgentScope['kind'] = 'page';
  let permissionMode: HcAgentPermissionMode = 'askBeforeWrite';
  let selectedModel = '';
  let models: string[] = [];
  let providerSummary = 'Provider: loading…';
  let providerTitle = 'Configure in Project Hub → Settings → Agent Provider';
  let providerConfigured = false;
  let busy = false;
  let events: EventSource | null = null;
  let refreshTimer = 0;
  let tasksTimer = 0;
  let pollTimer = 0;
  let reviewOpen = false;
  let fallbackDoc: HcDocument | null = null;
  let fallbackPageId: string | null = null;

  const selectedTask = (): AgentTaskView | null => snapshot?.task || null;
  const sendDisabled = (): boolean => busy || (!providerConfigured && !isActive(snapshot?.task.status));

  const closeEvents = (): void => {
    events?.close();
    events = null;
    if (pollTimer) window.clearInterval(pollTimer);
    pollTimer = 0;
  };
  const scheduleTasksRefresh = (): void => {
    if (tasksTimer) return;
    tasksTimer = window.setTimeout(() => { tasksTimer = 0; void loadTasks(); }, 120);
  };
  const scheduleRefresh = (): void => {
    if (refreshTimer) return;
    refreshTimer = window.setTimeout(() => { refreshTimer = 0; void refreshSnapshot(false); }, 120);
  };

  const loadTasks = async (): Promise<void> => {
    try {
      const result = await deps.request<{ tasks: HcAgentTask[] }>('/api/agent/tasks?limit=50');
      tasks = result.tasks.map(toTaskSummary);
      taskList?.setTasks(tasks, selectedTaskId);
      const count = root?.querySelector<HTMLElement>('[data-agent-task-count]');
      if (count) count.textContent = String(tasks.length);
    } catch { /* task list is best effort */ }
  };

  const ensureDocument = async (): Promise<{ doc: HcDocument; pageId: string | null }> => {
    const current = deps.getDocument();
    if (current) return { doc: current, pageId: deps.getActivePageId() };
    if (fallbackDoc) return { doc: fallbackDoc, pageId: fallbackPageId };
    const state = await deps.request<{ active?: { docId?: string; pageId?: string }; docs?: Array<{ id: string }> }>('/api/state');
    const docId = state.active?.docId || state.docs?.[0]?.id;
    if (!docId) throw new Error('Open a document before using the Agent.');
    const result = await deps.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(docId));
    fallbackDoc = result.doc;
    fallbackPageId = state.active?.pageId || result.doc.pages[0]?.id || null;
    return { doc: result.doc, pageId: fallbackPageId };
  };

  const makeScope = async (kind: HcAgentScope['kind']): Promise<HcAgentScope> => {
    if (kind === 'workspace') return { kind, workspace: deps.workspace };
    if (kind === 'selection' && draftScope?.kind === 'selection') return draftScope;
    const { doc, pageId } = await ensureDocument();
    if (kind === 'document') return { kind, docId: doc.id, baseRevision: doc.revision };
    if (!pageId) throw new Error('Open a document page first.');
    const page = doc.pages.find(item => item.id === pageId);
    if (!page) throw new Error('The active page no longer exists.');
    if (kind === 'selection') {
      const input = canvasSelectionInput(doc, page.id, deps.getSelectedBlockIds());
      const selection: HcSelectionContext = {
        version: 1, selectionId: 'sel_' + crypto.randomUUID(), ...input,
        createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      };
      return { kind, target: agentTargetFromSelection(selection, doc, page, deps.session), selection };
    }
    return { kind: 'page', target: agentTargetForPage(doc, page, deps.session) };
  };

  const runIdFor = (event: HcAgentEvent): string => {
    if (event.runId) return event.runId;
    const payload = event.payload as { runId?: unknown } | null;
    return payload && typeof payload.runId === 'string' ? payload.runId : snapshot?.runs.at(-1)?.id || '';
  };

  const applyRuntimeEvent = (event: HcAgentEvent): void => {
    const payload = event.payload as { type?: string; data?: Record<string, unknown> } | null;
    if (!payload || typeof payload.type !== 'string') return;
    const runId = runIdFor(event);
    if (!runId) return;
    const data = payload.data || {};
    switch (payload.type) {
      case 'model.text.delta':
      case 'text.delta': {
        const delta = typeof data.delta === 'string' ? data.delta : typeof data.text === 'string' ? data.text : '';
        if (delta) timeline?.apply({ type: 'text.delta', runId, delta });
        return;
      }
      case 'model.reasoning.delta': {
        const delta = typeof data.delta === 'string' ? data.delta : '';
        if (delta) timeline?.apply({ type: 'reasoning.delta', runId, delta });
        return;
      }
      case 'tool.started': {
        const name = typeof data.name === 'string' ? data.name : 'tool';
        const callId = typeof data.callId === 'string' ? data.callId : runId + ':tool:' + name;
        timeline?.apply({ type: 'tool.started', runId, callId, name, input: data.input ?? data.toolInput, effect: typeof data.effect === 'string' ? data.effect : undefined });
        return;
      }
      case 'tool.completed': {
        const callId = typeof data.callId === 'string' ? data.callId : '';
        if (callId) timeline?.apply({ type: 'tool.completed', runId, callId, name: typeof data.name === 'string' ? data.name : undefined, artifacts: data.artifacts });
        return;
      }
      case 'tool.failed': {
        const callId = typeof data.callId === 'string' ? data.callId : '';
        if (callId) timeline?.apply({ type: 'tool.failed', runId, callId, name: typeof data.name === 'string' ? data.name : undefined, failure: data.failure ?? data.error });
        return;
      }
      case 'tool.rejected': {
        const callId = typeof data.callId === 'string' ? data.callId : '';
        if (callId) timeline?.apply({ type: 'tool.rejected', runId, callId, name: typeof data.name === 'string' ? data.name : undefined });
        return;
      }
      default:
        return;
    }
  };

  const applyEvent = (event: HcAgentEvent, live: boolean): void => {
    if (event.seq <= lastSeq) return;
    lastSeq = event.seq;
    const payload = event.payload as Record<string, unknown> | null;
    switch (event.type) {
      case 'run.started': {
        const runId = runIdFor(event);
        const attempt = typeof event.attempt === 'number' ? event.attempt : 1;
        const input = payload && typeof payload.input === 'string' ? payload.input : '';
        if (runId) timeline?.apply({ type: 'run.started', runId, attempt, input, at: event.at });
        return;
      }
      case 'run.event':
        applyRuntimeEvent(event);
        return;
      case 'run.waiting_approval':
      case 'run.waiting_reconciliation': {
        const runId = runIdFor(event);
        const approval = payload && payload.approval && typeof payload.approval === 'object' ? payload.approval as HcAgentApproval : null;
        if (runId) timeline?.apply({ type: 'run.status', runId, status: event.type === 'run.waiting_approval' ? 'waiting_approval' : 'waiting_reconciliation' });
        if (approval) timeline?.apply({ type: 'approval', runId, approval: toApprovalView(approval) });
        if (live) scheduleRefresh();
        return;
      }
      case 'approval.resolved': {
        const interruptionId = payload && typeof payload.interruptionId === 'string' ? payload.interruptionId : '';
        const outcome = payload && (payload.outcome === 'approve' || payload.outcome === 'reject') ? payload.outcome : 'resolved';
        if (interruptionId) timeline?.apply({ type: 'approval.resolved', interruptionId, outcome });
        if (live) scheduleRefresh();
        return;
      }
      case 'run.completed': {
        const runId = runIdFor(event);
        const output = payload && typeof payload.output === 'string' ? payload.output : '';
        if (runId) {
          if (output) timeline?.apply({ type: 'text.final', runId, text: output });
          timeline?.apply({ type: 'run.status', runId, status: 'completed' });
        }
        const usage = payload && payload.usage && typeof payload.usage === 'object' ? payload.usage as AgentUsageView : undefined;
        const usageLabel = usageText(usage);
        if (usageLabel) timeline?.apply({ type: 'note', text: usageLabel });
        if (live) { scheduleRefresh(); scheduleTasksRefresh(); }
        return;
      }
      case 'run.failed': {
        const runId = runIdFor(event);
        const error = payload && typeof payload.error === 'string' ? payload.error : 'The run failed.';
        if (runId) timeline?.apply({ type: 'run.status', runId, status: 'failed' });
        timeline?.apply({ type: 'error', title: 'Run failed', message: error });
        if (live) { scheduleRefresh(); scheduleTasksRefresh(); }
        return;
      }
      case 'run.interrupted': {
        const runId = runIdFor(event);
        if (runId) timeline?.apply({ type: 'run.status', runId, status: 'interrupted' });
        timeline?.apply({ type: 'note', text: 'Run interrupted — resume to continue.', action: { label: 'Resume', id: 'resume' } });
        if (live) { scheduleRefresh(); scheduleTasksRefresh(); }
        return;
      }
      case 'run.cancelled': {
        const runId = runIdFor(event);
        if (runId) timeline?.apply({ type: 'run.status', runId, status: 'cancelled' });
        timeline?.apply({ type: 'note', text: 'Run cancelled' });
        if (live) { scheduleRefresh(); scheduleTasksRefresh(); }
        return;
      }
      case 'run.resumed': {
        const runId = runIdFor(event);
        if (runId) timeline?.apply({ type: 'run.status', runId, status: 'running' });
        timeline?.apply({ type: 'note', text: 'Run resumed' });
        return;
      }
      case 'recovery.detected':
        timeline?.apply({ type: 'note', text: 'Recovered an unfinished run after restart.' });
        if (live) scheduleRefresh();
        return;
      case 'task.updated': {
        const task = payload && payload.task && typeof payload.task === 'object' ? payload.task as HcAgentTask : null;
        if (task && snapshot && task.id === snapshot.task.id) {
          snapshot.task = toTaskView(task);
          if (task.status === 'waiting_review') timeline?.apply({ type: 'note', text: 'Result ready for review' });
          render();
        }
        if (live) scheduleTasksRefresh();
        return;
      }
      case 'task.completed':
        if (snapshot) { snapshot.task.status = 'completed'; render(); }
        if (live) scheduleTasksRefresh();
        return;
      case 'error': {
        const message = payload && (typeof payload.error === 'string' ? payload.error : typeof payload.message === 'string' ? payload.message : '') || 'The Agent server reported an error.';
        timeline?.apply({ type: 'error', title: 'Agent error', message });
        return;
      }
      default:
        return;
    }
  };

  const applyMissingEvents = (data: HcAgentTaskSnapshot, reset: boolean): void => {
    if (reset) {
      timeline?.reset();
      lastSeq = 0;
      timelineStarted = false;
      if (data.task.goal.trim()) timeline?.apply({ type: 'goal', text: data.task.goal });
      if (data.eventsTruncated) timeline?.apply({ type: 'note', text: 'Earlier events are truncated in this snapshot.' });
    }
    const sorted = [...data.events].sort((left, right) => left.seq - right.seq);
    for (const event of sorted) applyEvent(event, false);
    timeline?.finalize();
    for (const run of data.runs) {
      if (run.approval) timeline?.apply({ type: 'approval', runId: run.id, approval: toApprovalView(run.approval) });
      if (run.output && !sorted.some(event => event.runId === run.id && event.type === 'run.event')) {
        timeline?.apply({ type: 'text.final', runId: run.id, text: run.output });
      }
      timeline?.apply({ type: 'run.status', runId: run.id, status: run.status });
    }
    timelineStarted = true;
    if (reset) timeline?.scrollToBottom();
  };

  const refreshSnapshot = async (reset: boolean): Promise<void> => {
    const taskId = selectedTaskId;
    if (!taskId) return;
    try {
      const data = await deps.request<HcAgentTaskSnapshot>('/api/agent/tasks/' + encodeURIComponent(taskId));
      if (selectedTaskId !== taskId) return;
      rawSnapshot = data;
      if (reset && data.task.model) selectedModel = data.task.model;
      snapshot = { task: toTaskView(data.task), runs: data.runs.map(toRunView), events: data.events, ...(data.eventsTruncated ? { eventsTruncated: true } : {}) };
      applyMissingEvents(data, reset || !timelineStarted);
      render();
      scheduleTasksRefresh();
      if (isActive(data.task.status)) { if (!events) subscribe(); }
      else closeEvents();
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const loadTask = async (taskId: string): Promise<void> => {
    closeEvents();
    root?.querySelector<HTMLDetailsElement>('.agent-task-menu')?.removeAttribute('open');
    if (refreshTimer) { window.clearTimeout(refreshTimer); refreshTimer = 0; }
    selectedTaskId = taskId;
    snapshot = null;
    rawSnapshot = null;
    lastSeq = 0;
    timelineStarted = false;
    timeline?.reset();
    root?.querySelector<HTMLElement>('[data-agent-timeline]')?.classList.remove('hidden');
    try { localStorage.setItem(LAST_TASK_KEY, taskId); } catch { /* optional */ }
    render();
    await refreshSnapshot(true);
    subscribe();
    await loadTasks();
  };

  const newTask = (): void => {
    closeEvents();
    root?.querySelector<HTMLDetailsElement>('.agent-task-menu')?.removeAttribute('open');
    selectedTaskId = null;
    snapshot = null;
    rawSnapshot = null;
    lastSeq = 0;
    timelineStarted = false;
    draftScope = null;
    selectedScope = 'page';
    timeline?.reset();
    try { localStorage.removeItem(LAST_TASK_KEY); } catch { /* optional */ }
    render();
    composer?.focus();
  };

  const subscribe = (): void => {
    if (events) return;
    if (!selectedTaskId || !root || root.classList.contains('hidden')) return;
    events = new EventSource('/api/agent/task-events?taskId=' + encodeURIComponent(selectedTaskId) + '&token=' + encodeURIComponent(deps.token));
    const source = events;
    events.addEventListener('agent.task', raw => {
      try {
        const event = JSON.parse((raw as MessageEvent).data) as HcAgentEvent;
        if (!event || event.taskId !== selectedTaskId || typeof event.seq !== 'number') return;
        if (lastSeq > 0 && event.seq > lastSeq + 1) {
          void refreshSnapshot(false);
          return;
        }
        applyEvent(event, true);
        render();
      } catch { /* ignore malformed event */ }
    });
    events.onerror = () => {
      source.close();
      if (events === source) events = null;
    };
    if (!pollTimer) pollTimer = window.setInterval(() => {
      if (!selectedTaskId) return;
      void refreshSnapshot(false);
    }, 2500);
  };

  const renderModels = (): void => {
    const select = root?.querySelector<HTMLSelectElement>('[data-agent-model]');
    if (!select) return;
    const current = selectedModel || snapshot?.task.model || '';
    const options = [...new Set([current, ...models].filter(Boolean))];
    select.innerHTML = '<option value="">Provider default</option>' + options.map(item => '<option value="' + esc(item) + '">' + esc(item) + '</option>').join('');
    select.value = options.includes(current) ? current : '';
    select.disabled = isActive(snapshot?.task.status) || busy;
  };

  const render = (): void => {
    if (!root) return;
    const task = selectedTask();
    const status = task?.status || null;
    const nextStatus = status ? status.replace(/_/g, ' ') : 'New task';
    const state = root.querySelector<HTMLElement>('[data-agent-state]');
    if (state) state.textContent = nextStatus;
    root.dataset.agentStatus = status || 'new';
    root.dataset.agentTask = task?.id || '';
    root.dataset.agentSelectionId = draftScope?.kind === 'selection' ? draftScope.selection.selectionId : '';
    const label = root.querySelector<HTMLElement>('[data-agent-task-label]');
    if (label) label.textContent = taskTitle(task);
    const title = root.querySelector<HTMLElement>('[data-agent-title]');
    if (title) title.textContent = task ? taskTitle(task) : 'Agent';
    const count = root.querySelector<HTMLElement>('[data-agent-task-count]');
    if (count) count.textContent = String(tasks.length);

    const scope = root.querySelector<HTMLSelectElement>('[data-agent-scope]');
    if (scope) {
      const currentScope = task?.scopeKind || draftScope?.kind || selectedScope;
      const hasSelection = currentScope === 'selection' || deps.getSelectedBlockIds().length > 0 || draftScope?.kind === 'selection';
      scope.innerHTML = (hasSelection ? '<option value="selection">Selection</option>' : '') +
        '<option value="page">Current page</option><option value="document">Current document</option><option value="workspace">Workspace</option>';
      scope.value = currentScope;
      scope.disabled = Boolean(task);
    }
    const permission = root.querySelector<HTMLSelectElement>('[data-agent-permission]');
    if (permission) {
      permission.value = task?.permissionMode || permissionMode;
      permission.disabled = Boolean(task);
      permission.title = task ? 'Writes mode is fixed when a task is created. Start a new task to change it.' : '';
    }
    renderModels();
    const provider = root.querySelector<HTMLElement>('[data-agent-provider]');
    if (provider) { provider.textContent = providerSummary; provider.title = providerTitle; }

    const accept = root.querySelector<HTMLButtonElement>('[data-agent-accept]');
    accept?.classList.toggle('hidden', status !== 'waiting_review');
    const resume = root.querySelector<HTMLButtonElement>('[data-agent-resume]');
    resume?.classList.toggle('hidden', status !== 'interrupted');
    const retry = root.querySelector<HTMLButtonElement>('[data-agent-retry]');
    retry?.classList.toggle('hidden', !status || isActive(status) || status === 'interrupted');
    const review = root.querySelector<HTMLButtonElement>('[data-agent-review]');
    if (review) {
      review.classList.toggle('hidden', !task);
      review.setAttribute('aria-expanded', String(reviewOpen));
    }
    if (reviewOpen) renderReview();

    const active = isActive(status);
    composer?.setState({ active, disabled: sendDisabled(), sendText: task ? 'Send' : 'Send' });
    root.querySelector<HTMLElement>('[data-agent-composer-hint]')!.textContent = !providerConfigured
      ? 'Configure Agent Provider in Settings before starting a run.'
      : active
        ? 'Agent is running · Stop cancels the active run'
        : status === 'waiting_review' ? 'Review the changed document, then Accept changes.'
        : status === 'interrupted' ? 'Run interrupted · Resume to continue.'
        : 'Enter to send · Shift+Enter for a new line';
  };

  const renderReview = (): void => {
    const host = root?.querySelector<HTMLElement>('[data-agent-review-panel]');
    if (!host) return;
    if (!reviewOpen || !snapshot) { host.classList.add('hidden'); host.replaceChildren(); return; }
    const docId = scopeDocIdFor(snapshot.task);
    const rows = snapshot.runs.map(run => {
      const usage = usageText(run.usage);
      return '<article class="agent-review-run"><div class="agent-review-run-head"><strong>Run #' + run.attempt + '</strong><span class="ac-run-status status-' + esc(run.status) + '">' + esc(run.status.replace(/_/g, ' ')) + '</span>' + (run.changed ? '<span class="agent-review-changed">changed</span>' : '') + '</div>' +
        (usage ? '<small>' + esc(usage) + '</small>' : '') +
        (run.error ? '<p class="agent-review-error">' + esc(run.error) + '</p>' : '') +
        (docId ? '<button type="button" class="btn tiny" data-agent-open-doc="' + esc(docId) + '">Open document</button>' : '') + '</article>';
    }).join('');
    host.innerHTML = '<div class="agent-review-head"><div><strong>Run history</strong><small>' + (snapshot.eventsTruncated ? 'Earlier events are truncated.' : 'Review before accepting.') + '</small></div><button type="button" class="icon-btn" data-agent-review-close aria-label="Close run history">×</button></div><div class="agent-review-runs">' + (rows || '<p class="agent-review-empty">No runs yet.</p>') + '</div>';
    host.classList.remove('hidden');
    host.querySelector('[data-agent-review-close]')?.addEventListener('click', () => { reviewOpen = false; render(); });
    host.querySelectorAll<HTMLButtonElement>('[data-agent-open-doc]').forEach(button => button.addEventListener('click', () => { void focusDocument(button.dataset.agentOpenDoc || ''); }));
  };

  const scopeDocIdFor = (task: AgentTaskView | null): string => {
    if (!task) return '';
    if (task.scopeKind === 'document') return rawSnapshot?.task.scope.kind === 'document' ? rawSnapshot.task.scope.docId : '';
    if (task.scopeKind === 'selection') {
      const scope = rawSnapshot?.task.scope;
      if (!scope || scope.kind !== 'selection' || scope.target.source?.kind === 'file') return '';
      return scope.target.document.id;
    }
    if (task.scopeKind === 'page') return rawSnapshot?.task.scope.kind === 'page' ? rawSnapshot.task.scope.target.document.id : '';
    return '';
  };

  const focusDocument = async (docId: string, pageId?: string): Promise<void> => {
    if (!docId) return;
    if (isAgentWindow() && window.hcanvasDesktop?.focusDocument) {
      const ok = await window.hcanvasDesktop.focusDocument({ workspace: deps.workspace, docId, ...(pageId ? { pageId } : {}) });
      if (!ok) deps.toast('The Canvas window for this workspace is no longer open.', 'error');
      return;
    }
    await deps.openDoc(docId, pageId);
  };

  const runAction = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    render();
    try { await action(); await refreshSnapshot(false); await loadTasks(); }
    catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    finally { busy = false; render(); }
  };

  const send = (): Promise<void> => runAction(async () => {
    const task = snapshot?.task || null;
    if (task && isActive(task.status)) {
      await deps.request('/api/agent/tasks/' + encodeURIComponent(task.id) + '/cancel', { method: 'POST', body: '{}' });
      return;
    }
    if (task?.status === 'interrupted') throw new Error('Resume the interrupted run before starting another one.');
    const input = composer?.value.trim() || '';
    if (!input) throw new Error('Describe what the Agent should do first.');
    if (!task) {
      const scope = await makeScope(selectedScope || draftScope?.kind || 'page');
      const created = await deps.request<{ task: HcAgentTask }>('/api/agent/tasks', {
        method: 'POST',
        body: JSON.stringify({ goal: input, scope, permissionMode, ...(selectedModel ? { model: selectedModel } : {}) }),
      });
      await loadTask(created.task.id);
    }
    const taskId = selectedTaskId;
    if (!taskId) throw new Error('The Agent task could not be created.');
    await deps.request('/api/agent/tasks/' + encodeURIComponent(taskId) + '/runs', {
      method: 'POST', body: JSON.stringify({ input, ...(selectedModel ? { model: selectedModel } : {}) }),
    });
    composer?.clear();
    await refreshSnapshot(false);
    subscribe();
  });

  const openApprovalPreview = async (approval: AgentApprovalView): Promise<void> => {
    try {
      const result = await deps.request<{ preview: unknown }>('/api/agent/tasks/' + encodeURIComponent(selectedTaskId || '') + '/preview/' + encodeURIComponent(approval.interruptionId), { method: 'POST', body: '{}' });
      const preview = result.preview as {
        beforeDoc?: HcDocument; afterDoc?: HcDocument; ops?: HcOp[]; opsSummary?: string[]; result?: unknown;
      };
      if (preview && preview.beforeDoc && preview.afterDoc) {
        const sections = buildProposalDiff(preview.beforeDoc, preview.afterDoc);
        const ops = preview.ops || [];
        const summary = (preview.opsSummary || summarizeHcOps(ops)).map(item => '<li>' + esc(item) + '</li>').join('');
        const diff = sections.length
          ? sections.map(section => '<details class="proposal-diff-section" open><summary>' + esc(section.title) + '</summary><div class="proposal-diff"><div><h5>Before</h5><pre>' + esc(section.before || '(empty)') + '</pre></div><div><h5>After</h5><pre>' + esc(section.after || '(empty)') + '</pre></div></div></details>').join('')
          : '<p class="proposal-preview-empty">No visible page changes.</p>';
        const wrapper = document.createElement('div');
        wrapper.innerHTML = '<div class="proposal-preview"><div class="proposal-preview-head"><div><strong>Agent write preview</strong><small>base revision ' + preview.beforeDoc.revision + ' · ' + sections.length + ' change' + (sections.length === 1 ? '' : 's') + '</small></div></div><div class="proposal-preview-summary"><h5>Operations</h5><ul>' + summary + '</ul></div>' + diff + '</div>';
        timeline?.showApprovalPreview(approval.interruptionId, wrapper);
      } else {
        const wrapper = document.createElement('pre');
        wrapper.textContent = JSON.stringify(result.preview, null, 2);
        timeline?.showApprovalPreview(approval.interruptionId, wrapper);
      }
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const respondApproval = async (approval: AgentApprovalView, outcome: 'approve' | 'reject'): Promise<void> => {
    if (!selectedTaskId) return;
    timeline?.setApprovalPending(approval.interruptionId);
    try {
      if (approval.kind === 'reconciliation') {
        await deps.request('/api/agent/tasks/' + encodeURIComponent(selectedTaskId) + '/reconcile', {
          method: 'POST', body: JSON.stringify({ interruptionId: approval.interruptionId, outcome: outcome === 'approve' ? 'applied' : 'not_applied' }),
        });
      } else {
        await deps.request('/api/agent/tasks/' + encodeURIComponent(selectedTaskId) + '/approvals/' + encodeURIComponent(approval.interruptionId), {
          method: 'POST', body: JSON.stringify({ outcome }),
        });
      }
      await refreshSnapshot(false);
      await loadTasks();
    } catch (error) {
      timeline?.setApprovalEnabled(approval.interruptionId);
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
      render();
    }
  };

  const accept = (): void => { if (selectedTaskId) void runAction(async () => { await deps.request('/api/agent/tasks/' + encodeURIComponent(selectedTaskId!) + '/accept', { method: 'POST', body: '{}' }); }); };
  const resume = (): void => { if (selectedTaskId) void runAction(async () => { await deps.request('/api/agent/tasks/' + encodeURIComponent(selectedTaskId!) + '/resume', { method: 'POST', body: '{}' }); }); };
  const retry = (): void => { if (selectedTaskId) void runAction(async () => { await deps.request('/api/agent/tasks/' + encodeURIComponent(selectedTaskId!) + '/retry', { method: 'POST', body: JSON.stringify(selectedModel ? { model: selectedModel } : {}) }); }); };

  const loadProvider = async (): Promise<void> => {
    try {
      const status = await deps.request<{ configured: boolean; model: string; provider: string }>('/api/agent/status');
      providerConfigured = status.configured;
      providerSummary = status.configured ? status.provider + ' · ' + status.model : 'Provider: setup required';
      providerTitle = status.configured ? 'Active runtime Provider. Configure in Project Hub → Settings → Agent Provider' : 'Open Project Hub → Settings → Agent Provider to configure a model';
      if (!selectedModel && status.configured) selectedModel = status.model;
    } catch {
      providerConfigured = false;
      providerSummary = 'Provider: unavailable';
    }
    try {
      const config = await deps.request<{ current: { providerId: string; model?: string; hasApiKey?: boolean }; presets: Array<{ id: string; recommendedModels: string[] }> }>('/api/agent/providers');
      const preset = config.current.hasApiKey ? config.presets.find(item => item.id === config.current.providerId) : undefined;
      models = [...new Set([config.current.model || '', ...(preset?.recommendedModels || [])].filter(Boolean))];
    } catch { /* presets are optional */ }
    render();
  };

  const create = (): void => {
    root = document.createElement('aside');
    root.id = 'hcanvasAgentPanel';
    root.className = 'hc-agent-panel hidden';
    root.setAttribute('aria-label', 'Hcanvas Agent');
    root.innerHTML = '<header class="agent-panel-head"><div><span class="agent-kicker">HCANVAS AGENT</span><strong data-agent-title>Agent</strong></div><button type="button" class="icon-btn" data-agent-close aria-label="Close Agent">×</button></header>' +
      '<div class="agent-task-bar"><details class="agent-task-menu"><summary><span data-agent-task-label>New task</span><span class="agent-task-count" data-agent-task-count>0</span></summary><div class="agent-task-menu-body"><div class="agent-task-menu-head"><strong>Tasks</strong><button type="button" class="btn tiny primary" data-agent-new>+ New task</button></div><div data-agent-tasks></div></div></details><button type="button" class="icon-btn" data-agent-new-quick title="New task" aria-label="New task">+</button><span class="agent-state" data-agent-state>New task</span></div>' +
      '<div class="agent-config"><label>Scope<select data-agent-scope></select></label><label>Writes<select data-agent-permission><option value="askBeforeWrite">Ask before write</option><option value="readOnly">Read only</option><option value="allowEdits">Allow edits in scope</option></select></label><label>Model<select data-agent-model></select></label><span class="agent-provider-current" data-agent-provider>Provider: loading…</span></div>' +
      '<div class="agent-review-actions"><button type="button" class="btn tiny" data-agent-review aria-expanded="false">Review</button><button type="button" class="btn tiny primary hidden" data-agent-accept>Accept changes</button><button type="button" class="btn tiny hidden" data-agent-resume>Resume</button><button type="button" class="btn tiny hidden" data-agent-retry>Retry</button></div>' +
      '<div class="agent-timeline" data-agent-timeline aria-live="polite"></div>' +
      '<div class="agent-review-panel hidden" data-agent-review-panel></div>' +
      '<footer class="agent-composer"><textarea data-agent-input rows="3" placeholder="Ask the Agent to read, search or edit…" aria-label="Agent request"></textarea><div><small data-agent-composer-hint>Enter to send · Shift+Enter for a new line</small><button type="button" class="btn primary" data-agent-send>Send</button></div></footer>';
    document.body.appendChild(root);
    root.dataset.agentTheme = 'hcanvas';
    installAgentWindowControls(root);
    const timelineHost = root.querySelector<HTMLElement>('[data-agent-timeline]')!;
    timeline = new AgentTimeline({
      host: timelineHost,
      emptyTitle: 'Ask Hcanvas Agent',
      emptyHint: 'Read, search and edit with explicit scope, revision checks and approval.',
      onApprovalPreview: approval => { void openApprovalPreview(approval); },
      onApprovalRespond: (approval, outcome) => { void respondApproval(approval, outcome); },
      onNoteAction: id => { if (id === 'resume') resume(); },
    });
    taskList = new AgentTaskList({ host: root.querySelector<HTMLElement>('[data-agent-tasks]')!, onSelect: id => {
      root?.querySelector<HTMLDetailsElement>('.agent-task-menu')?.removeAttribute('open');
      if (id) void loadTask(id); else newTask();
    } });
    composer = bindAgentComposer({
      textarea: root.querySelector<HTMLTextAreaElement>('[data-agent-input]')!,
      sendButton: root.querySelector<HTMLButtonElement>('[data-agent-send]')!,
      enterToSend: true,
      autoGrow: true,
      maxHeight: 220,
      onSend: () => { void send(); },
      onStop: () => { void send(); },
    });
    root.querySelector('[data-agent-close]')!.addEventListener('click', close);
    root.querySelector('[data-agent-new]')!.addEventListener('click', newTask);
    root.querySelector('[data-agent-new-quick]')!.addEventListener('click', newTask);
    root.querySelector('[data-agent-accept]')!.addEventListener('click', accept);
    root.querySelector('[data-agent-resume]')!.addEventListener('click', resume);
    root.querySelector('[data-agent-retry]')!.addEventListener('click', retry);
    root.querySelector('[data-agent-review]')!.addEventListener('click', () => { reviewOpen = !reviewOpen; render(); });
    root.querySelector('[data-agent-scope]')!.addEventListener('change', event => {
      selectedScope = (event.target as HTMLSelectElement).value as HcAgentScope['kind'];
      if (selectedScope !== 'selection') draftScope = null;
      render();
    });
    root.querySelector('[data-agent-permission]')!.addEventListener('change', event => { permissionMode = (event.target as HTMLSelectElement).value as HcAgentPermissionMode; });
    root.querySelector('[data-agent-model]')!.addEventListener('change', event => { selectedModel = (event.target as HTMLSelectElement).value; });
    document.addEventListener('pointerdown', event => {
      const menu = root?.querySelector<HTMLDetailsElement>('.agent-task-menu');
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
    });
  };

  const open = (): void => {
    if (!isAgentWindow() && window.hcanvasDesktop?.openAgent) {
      void window.hcanvasDesktop.openAgent();
      return;
    }
    if (!root) create();
    root!.classList.remove('hidden');
    void loadProvider();
    void loadTasks().then(() => {
      const last = (() => { try { return localStorage.getItem(LAST_TASK_KEY); } catch { return null; } })();
      if (last && !selectedTaskId) void loadTask(last).catch(() => newTask());
    });
    if (selectedTaskId && snapshot) void refreshSnapshot(false);
    render();
  };

  const close = (): void => {
    closeEvents();
    if (isAgentWindow()) {
      if (window.hcanvasDesktop?.closeAgent) {
        window.hcanvasDesktop.closeAgent();
        window.setTimeout(() => { if (!window.closed) window.close(); }, 250);
      } else window.close();
    } else root?.classList.add('hidden');
  };

  const openTask = (taskId: string | null): void => {
    if (!taskId) { newTask(); return; }
    if (!isAgentWindow() && window.hcanvasDesktop?.openAgent) {
      void window.hcanvasDesktop.openAgent({ taskId });
      return;
    }
    if (!root) create();
    root!.classList.remove('hidden');
    void loadProvider();
    void loadTask(taskId);
  };

  const openSelection = (selection: HcSelectionContext, target?: HcAgentTarget): void => {
    if (!isAgentWindow() && window.hcanvasDesktop?.openAgent) {
      void window.hcanvasDesktop.openAgent({ selection, ...(target ? { target } : {}) });
      return;
    }
    if (!root) create();
    snapshot = null;
    selectedTaskId = null;
    selectedScope = 'selection';
    try { localStorage.removeItem(LAST_TASK_KEY); } catch { /* optional */ }
    closeEvents();
    draftScope = { kind: 'selection', target: target || agentTargetFromSelection(selection, deps.getDocument(), deps.getDocument()?.pages.find(page => page.id === deps.getActivePageId()) || null, deps.session), selection };
    root!.classList.remove('hidden');
    timeline?.reset();
    void loadProvider();
    void loadTasks();
    render();
    composer?.focus();
  };

  if (!isAgentWindow()) window.hcanvasDesktop?.onFocusDocument?.(payload => { void deps.openDoc(payload.docId, payload.pageId); });
  document.addEventListener(HC_AGENT_DRAFT_EVENT, event => {
    const detail = (event as CustomEvent<{ selection: HcSelectionContext; target?: HcAgentTarget }>).detail;
    if (detail?.selection) openSelection(detail.selection, detail.target);
  });
  document.addEventListener(HC_AGENT_OPEN_EVENT, event => {
    const taskId = (event as CustomEvent<{ taskId?: string }>).detail?.taskId;
    if (taskId) openTask(taskId);
  });

  if (isAgentWindow()) {
    window.hcanvasDesktop?.onAgentHandoff?.(payload => {
      if (payload.taskId) openTask(payload.taskId);
      else if (payload.selection) openSelection(payload.selection, payload.target);
    });
    open();
  }
  return { open, openSelection, openTask, close };
}
