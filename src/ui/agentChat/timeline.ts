import type { AgentApprovalView, AgentChatEvent, AgentRunStatus } from './types.js';
import { AGENT_RUN_STATUS_LABEL } from './types.js';

export interface AgentTimelineOptions {
  host: HTMLElement;
  emptyTitle?: string;
  emptyHint?: string;
  onApprovalPreview?(approval: AgentApprovalView): void;
  onApprovalRespond?(approval: AgentApprovalView, outcome: 'approve' | 'reject'): void;
  onNoteAction?(id: string): void;
}

interface RunEntry {
  element: HTMLElement;
  status: HTMLElement;
  input: HTMLElement | null;
  activeMessage: HTMLElement | null;
  activeBody: HTMLElement | null;
  reasoning: { element: HTMLDetailsElement; body: HTMLElement; count: HTMLElement; chars: number } | null;
  hasText: boolean;
}

interface ApprovalEntry {
  element: HTMLElement;
  approve: HTMLButtonElement;
  reject: HTMLButtonElement;
  status: HTMLElement;
  title: HTMLElement;
  reason: HTMLElement;
  previewHost: HTMLElement;
  resolved: boolean;
}

const MAX_PREVIEW = 12000;

function text(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    const serialized = JSON.stringify(value, null, 2);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function clipped(value: string): string {
  return value.length > MAX_PREVIEW ? value.slice(0, MAX_PREVIEW) + '\n…' : value;
}

function formatTime(value: string | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, value?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

export class AgentTimeline {
  private readonly host: HTMLElement;
  private readonly items: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly options: AgentTimelineOptions;
  private readonly runs = new Map<string, RunEntry>();
  private readonly approvals = new Map<string, ApprovalEntry>();
  private readonly tools = new Map<string, { element: HTMLElement; state: HTMLElement; body: HTMLElement }>();
  private goal = '';

  constructor(options: AgentTimelineOptions) {
    this.options = options;
    this.host = options.host;
    this.host.classList.add('ac-timeline');
    this.items = element('div', 'ac-items');
    this.empty = element('div', 'ac-empty');
    this.empty.append(element('strong', '', options.emptyTitle || 'Ask the Agent'), element('p', '', options.emptyHint || 'Describe a task to begin.'));
    this.host.replaceChildren(this.empty, this.items);
  }

  reset(): void {
    this.runs.clear();
    this.approvals.clear();
    this.tools.clear();
    this.goal = '';
    this.items.replaceChildren();
    this.empty.classList.remove('hidden');
    this.host.scrollTop = 0;
  }

  showEmpty(title: string, hint: string): void {
    this.empty.querySelector('strong')!.textContent = title;
    this.empty.querySelector('p')!.textContent = hint;
    this.empty.classList.remove('hidden');
  }

  finalize(): void {
    for (const run of this.runs.values()) this.finishRunStreams(run);
  }

  apply(event: AgentChatEvent): void {
    switch (event.type) {
      case 'goal':
        this.goal = event.text.trim();
        if (this.goal) this.appendGoal(this.goal);
        return;
      case 'run.started':
        this.startRun(event.runId, event.attempt, event.input, event.at);
        return;
      case 'run.status':
        this.setRunStatus(event.runId, event.status);
        return;
      case 'text.delta':
        this.appendText(event.runId, event.delta);
        return;
      case 'text.final':
        this.finishText(event.runId, event.text);
        return;
      case 'reasoning.delta':
        this.appendReasoning(event.runId, event.delta);
        return;
      case 'tool.started':
        this.startTool(event);
        return;
      case 'tool.completed':
        this.finishTool(event.callId, event.name, 'completed');
        return;
      case 'tool.failed':
        this.finishTool(event.callId, event.name, 'failed', event.failure);
        return;
      case 'tool.rejected':
        this.finishTool(event.callId, event.name, 'rejected');
        return;
      case 'approval':
        if (event.runId) this.ensureRun(event.runId);
        this.addApproval(event.approval);
        return;
      case 'approval.resolved':
        this.markApproval(event.interruptionId, event.outcome);
        return;
      case 'note':
        this.appendNote(event.text, event.tone, event.action);
        return;
      case 'error':
        this.appendError(event.title, event.message);
        return;
      default:
        return;
    }
  }

  showApprovalPreview(interruptionId: string, content: string | Node): void {
    const entry = this.approvals.get(interruptionId);
    if (!entry) return;
    entry.previewHost.replaceChildren();
    if (typeof content === 'string') entry.previewHost.textContent = content;
    else entry.previewHost.appendChild(content);
    entry.previewHost.classList.remove('hidden');
    // Keep the approval header visible when the preview expands; the user can
    // scroll inside the preview/card from there.
    window.requestAnimationFrame(() => {
      this.host.scrollTop = Math.max(0, entry.element.offsetTop - 10);
    });
  }

  setApprovalPending(interruptionId: string): void {
    const entry = this.approvals.get(interruptionId);
    if (!entry) return;
    entry.approve.disabled = true;
    entry.reject.disabled = true;
    entry.status.textContent = 'Working…';
  }

  setApprovalEnabled(interruptionId: string): void {
    const entry = this.approvals.get(interruptionId);
    if (!entry || entry.resolved) return;
    entry.approve.disabled = false;
    entry.reject.disabled = false;
    entry.status.textContent = 'Waiting for your decision';
  }

  scrollToBottom(): void {
    window.requestAnimationFrame(() => { this.host.scrollTop = this.host.scrollHeight; });
  }

  private isNearBottom(): boolean {
    return this.host.scrollHeight - this.host.scrollTop - this.host.clientHeight < 90;
  }

  private append(node: HTMLElement, key?: string, before?: HTMLElement): void {
    const near = this.isNearBottom();
    if (key) node.dataset.timelineKey = key;
    if (before && before.parentElement === this.items) this.items.insertBefore(node, before);
    else this.items.appendChild(node);
    this.empty.classList.add('hidden');
    if (near) this.scrollToBottom();
  }

  private appendGoal(goal: string): void {
    if (this.items.querySelector('.ac-goal')) return;
    const card = element('section', 'ac-goal');
    card.append(element('div', 'ac-eyebrow', 'Goal'), element('p', 'ac-goal-text', goal));
    this.append(card, 'goal');
  }

  private ensureRun(runId: string): RunEntry {
    const existing = this.runs.get(runId);
    if (existing) return existing;
    const section = element('section', 'ac-run');
    section.dataset.runId = runId;
    const head = element('div', 'ac-run-head');
    const label = element('span', 'ac-run-label', 'Run');
    const status = element('span', 'ac-run-status status-running', AGENT_RUN_STATUS_LABEL.running);
    head.append(label, status);
    const input = element('div', 'ac-run-input hidden');
    section.append(head, input);
    this.append(section, 'run:' + runId);
    const entry: RunEntry = { element: section, status, input, activeMessage: null, activeBody: null, reasoning: null, hasText: false };
    this.runs.set(runId, entry);
    return entry;
  }

  private startRun(runId: string, attempt: number, input?: string, at?: string): void {
    const run = this.ensureRun(runId);
    const label = run.element.querySelector('.ac-run-label');
    if (label) label.textContent = 'Run #' + attempt;
    const head = run.element.querySelector('.ac-run-head');
    if (head && at) {
      let time = head.querySelector('.ac-run-time');
      if (!time) {
        time = element('span', 'ac-run-time');
        head.appendChild(time);
      }
      time.textContent = formatTime(at);
    }
    if (run.input) {
      const value = (input || '').trim();
      const show = value.length > 0 && value !== this.goal;
      run.input.classList.toggle('hidden', !show);
      if (show) run.input.textContent = value;
    }
    this.setRunStatus(runId, 'running');
  }

  private setRunStatus(runId: string, status: AgentRunStatus): void {
    const run = this.ensureRun(runId);
    run.status.textContent = AGENT_RUN_STATUS_LABEL[status] || status;
    run.status.className = 'ac-run-status status-' + status;
    if (status !== 'running' && status !== 'waiting_approval' && status !== 'waiting_reconciliation') {
      this.finishRunStreams(run);
    }
  }

  private finishRunStreams(run: RunEntry): void {
    if (run.activeMessage) run.activeMessage.classList.remove('streaming');
    run.activeMessage = null;
    run.activeBody = null;
    if (run.reasoning) {
      run.reasoning.element.classList.remove('streaming');
      run.reasoning = null;
    }
  }

  private appendText(runId: string, delta: string): void {
    if (!delta) return;
    const run = this.ensureRun(runId);
    if (run.reasoning) {
      run.reasoning.element.classList.remove('streaming');
      run.reasoning = null;
    }
    if (!run.activeMessage || !run.activeBody) {
      const message = element('article', 'ac-message streaming');
      const role = element('div', 'ac-message-role', 'Assistant');
      const body = element('div', 'ac-message-body');
      message.append(role, body);
      this.append(message, 'message:' + runId + ':' + this.items.childElementCount);
      run.activeMessage = message;
      run.activeBody = body;
    }
    run.activeBody.textContent += delta;
    run.hasText = true;
  }

  private finishText(runId: string, value: string): void {
    const run = this.ensureRun(runId);
    const textValue = value || '';
    if (run.hasText) {
      // The streamed text is the authoritative transcript. Older runs without
      // streaming events fall back to the persisted run output below.
      this.finishRunStreams(run);
      return;
    }
    if (!textValue.trim()) return;
    const message = element('article', 'ac-message');
    const role = element('div', 'ac-message-role', 'Assistant');
    const body = element('div', 'ac-message-body', textValue);
    message.append(role, body);
    this.append(message, 'final:' + runId);
    run.hasText = true;
    this.finishRunStreams(run);
  }

  private appendReasoning(runId: string, delta: string): void {
    if (!delta) return;
    const run = this.ensureRun(runId);
    if (run.activeMessage) {
      run.activeMessage.classList.remove('streaming');
      run.activeMessage = null;
      run.activeBody = null;
    }
    if (!run.reasoning) {
      const details = element('details', 'ac-reasoning streaming');
      const summary = element('summary', 'ac-reasoning-summary');
      const title = element('span', 'ac-reasoning-title', 'Reasoning');
      const count = element('span', 'ac-reasoning-count', 'streaming…');
      summary.append(title, count);
      const body = element('div', 'ac-reasoning-body');
      details.append(summary, body);
      this.append(details, 'reasoning:' + runId + ':' + this.items.childElementCount);
      run.reasoning = { element: details, body, count, chars: 0 };
    }
    run.reasoning.body.textContent += delta;
    run.reasoning.chars += delta.length;
    run.reasoning.count.textContent = run.reasoning.chars.toLocaleString() + ' chars';
  }

  private startTool(event: Extract<AgentChatEvent, { type: 'tool.started' }>): void {
    const run = this.ensureRun(event.runId);
    this.finishRunStreams(run);
    const existing = this.tools.get(event.callId);
    if (existing) {
      this.fillToolBody(existing.body, event.input, undefined);
      return;
    }
    const card = element('section', 'ac-tool running');
    card.dataset.callId = event.callId;
    const head = element('div', 'ac-tool-head');
    head.append(element('code', 'ac-tool-name', event.name || 'tool'));
    if (event.effect) head.append(element('span', 'ac-tool-effect', event.effect));
    const state = element('span', 'ac-tool-state', 'Running');
    head.append(state);
    const body = element('div', 'ac-tool-body hidden');
    card.append(head, body);
    this.append(card, 'tool:' + event.callId);
    this.tools.set(event.callId, { element: card, state, body });
    this.fillToolBody(body, event.input, undefined);
  }

  private fillToolBody(body: HTMLElement, input: unknown, failure: unknown): void {
    if (input !== undefined && input !== null) {
      const details = element('details', 'ac-tool-detail');
      details.open = false;
      details.append(element('summary', '', 'Input'));
      const pre = element('pre', '', clipped(text(input)));
      details.appendChild(pre);
      body.appendChild(details);
      body.classList.remove('hidden');
    }
    if (failure !== undefined && failure !== null) {
      const pre = element('pre', 'ac-tool-failure', clipped(text(failure)));
      body.appendChild(pre);
      body.classList.remove('hidden');
    }
  }

  private finishTool(callId: string, name: string | undefined, state: 'completed' | 'failed' | 'rejected', failure?: unknown): void {
    const existing = this.tools.get(callId);
    const card = existing || (() => {
      const runId = [...this.runs.keys()].at(-1) || '';
      const run = this.ensureRun(runId);
      this.finishRunStreams(run);
      const node = element('section', 'ac-tool running');
      node.dataset.callId = callId;
      const head = element('div', 'ac-tool-head');
      head.append(element('code', 'ac-tool-name', name || 'tool'));
      const status = element('span', 'ac-tool-state', 'Running');
      head.append(status);
      const body = element('div', 'ac-tool-body hidden');
      node.append(head, body);
      this.append(node, 'tool:' + callId);
      const created = { element: node, state: status, body };
      this.tools.set(callId, created);
      return created;
    })();
    card.element.classList.remove('running', 'completed', 'failed', 'rejected');
    card.element.classList.add(state);
    card.state.textContent = state === 'completed' ? 'Completed' : state === 'failed' ? 'Failed' : 'Rejected';
    if (name) {
      const nameNode = card.element.querySelector('.ac-tool-name');
      if (nameNode) nameNode.textContent = name;
    }
    if (failure !== undefined && failure !== null) this.fillToolBody(card.body, undefined, failure);
  }

  private addApproval(approval: AgentApprovalView): void {
    if (this.approvals.has(approval.interruptionId)) return;
    const card = element('section', 'ac-approval');
    card.dataset.approval = approval.interruptionId;
    const head = element('div', 'ac-approval-head');
    head.append(element('span', 'ac-approval-icon', approval.kind === 'reconciliation' ? '↻' : '!'));
    const title = element('strong', 'ac-approval-title', approval.kind === 'reconciliation' ? 'Confirm the interrupted write' : 'Approve this write?');
    head.append(title, element('code', 'ac-approval-tool', approval.toolName));
    card.appendChild(head);
    const reason = element('p', 'ac-approval-reason', approval.reason || 'Review the operation and current revision before continuing.');
    card.appendChild(reason);
    if (approval.opsSummary?.length) {
      const list = element('ul', 'ac-approval-ops');
      for (const item of approval.opsSummary) list.appendChild(element('li', '', item));
      card.appendChild(list);
    }
    const inputDetails = element('details', 'ac-approval-input');
    inputDetails.append(element('summary', '', 'Tool input'));
    inputDetails.appendChild(element('pre', '', clipped(text(approval.toolInput) || '(no input)')));
    card.appendChild(inputDetails);
    const previewHost = element('div', 'ac-approval-preview hidden');
    previewHost.dataset.agentPreview = 'true';
    card.appendChild(previewHost);
    const actions = element('div', 'ac-approval-actions');
    const preview = element('button', 'btn tiny', 'Preview changes');
    preview.type = 'button';
    preview.dataset.agentPreviewBtn = 'true';
    const approve = element('button', 'btn tiny primary', approval.kind === 'reconciliation' ? 'Confirm applied' : 'Approve');
    approve.type = 'button';
    approve.dataset.agentApprove = 'true';
    const reject = element('button', 'btn tiny danger', approval.kind === 'reconciliation' ? 'Not applied' : 'Reject');
    reject.type = 'button';
    reject.dataset.agentReject = 'true';
    const status = element('span', 'ac-approval-status', 'Waiting for your decision');
    actions.append(preview, approve, reject, status);
    card.appendChild(actions);
    preview.addEventListener('click', () => this.options.onApprovalPreview?.(approval));
    approve.addEventListener('click', () => this.options.onApprovalRespond?.(approval, 'approve'));
    reject.addEventListener('click', () => this.options.onApprovalRespond?.(approval, 'reject'));
    this.append(card, 'approval:' + approval.interruptionId);
    this.approvals.set(approval.interruptionId, { element: card, approve, reject, status, title, reason, previewHost, resolved: false });
  }

  private markApproval(interruptionId: string, outcome: 'approve' | 'reject' | 'resolved'): void {
    const entry = this.approvals.get(interruptionId);
    if (!entry || entry.resolved) return;
    entry.resolved = true;
    entry.approve.disabled = true;
    entry.reject.disabled = true;
    entry.approve.classList.add('hidden');
    entry.reject.classList.add('hidden');
    entry.title.textContent = outcome === 'reject' ? 'Approval rejected' : outcome === 'approve' ? 'Approval granted' : 'Approval resolved';
    entry.reason.textContent = outcome === 'reject' ? 'Rejected by you — this tool call was not run.'
      : outcome === 'approve' ? 'Approved by you — this tool call was allowed to run.' : 'This approval has been resolved.';
    entry.status.textContent = outcome === 'approve' ? 'Approved' : outcome === 'reject' ? 'Rejected' : 'Resolved';
    entry.status.className = 'ac-approval-status resolved';
    entry.element.classList.add('resolved');
    entry.element.classList.toggle('rejected', outcome === 'reject');
    entry.element.querySelectorAll('.ac-approval-input, .ac-approval-preview').forEach(node => node.classList.add('hidden'));
  }

  private appendNote(textValue: string, tone: 'status' | 'task' | 'unknown' = 'status', action?: { label: string; id: string }): void {
    const note = element('div', 'ac-note tone-' + tone);
    note.appendChild(element('span', '', textValue));
    if (action) {
      const button = element('button', 'btn tiny', action.label);
      button.type = 'button';
      button.addEventListener('click', () => this.options.onNoteAction?.(action.id));
      note.appendChild(button);
    }
    this.append(note);
  }

  private appendError(title: string, message: string): void {
    const card = element('section', 'ac-error');
    const head = element('div', 'ac-error-head');
    head.append(element('span', 'ac-error-icon', '!'), element('strong', '', title));
    card.append(head, element('pre', 'ac-error-body', message || 'No error details were reported.'));
    this.append(card);
  }
}

/** @deprecated Use AgentTimeline for incremental rendering. Kept for Harness tool cards. */
export interface AgentToolCard {
  element: HTMLElement;
  state: HTMLElement;
  body: HTMLElement;
}

/** @deprecated Use AgentTimeline for incremental rendering. Kept for compatibility. */
export function createAgentToolCard(name: string): AgentToolCard {
  const element = document.createElement('article');
  element.className = 'agent-tool';
  const code = document.createElement('code');
  code.textContent = name;
  const state = document.createElement('span');
  state.textContent = 'Running';
  const body = document.createElement('div');
  body.className = 'agent-tool-body';
  element.append(code, state, body);
  return { element, state, body };
}

/** @deprecated Use AgentTimeline. Kept for the legacy shared-timeline contract test. */
export function renderAgentTimelineEvent(event: { type: string; payload?: unknown }): string {
  if (event.type === 'run.event') {
    const payload = event.payload as { type?: string; data?: { type?: string; name?: string; delta?: string; error?: { message?: string } } };
    const data = payload.data || {};
    const type = payload.type === 'model.text.delta' ? 'text.delta' : payload.type;
    if (type === 'text.delta' && data.delta) return '<article class="agent-message assistant"><p>' + escape(data.delta) + '</p></article>';
    if (type === 'tool.started') return '<article class="agent-tool"><code>' + escape(data.name || 'tool') + '</code><span>Running</span></article>';
    if (type === 'tool.completed') return '<article class="agent-tool success"><code>' + escape(data.name || 'tool') + '</code><span>Completed</span></article>';
    if (type === 'tool.failed' || type === 'run.failed') return '<article class="agent-error">' + escape(data.error?.message || 'Tool failed') + '</article>';
    return '';
  }
  if (event.type === 'run.resumed') return '<div class="agent-status-line">Run resumed</div>';
  if (event.type === 'recovery.detected') return '<div class="agent-status-line">Recovered runtime state</div>';
  if (event.type === 'approval.resolved') return '<div class="agent-status-line">Approval resolved</div>';
  return '';
}

function escape(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
