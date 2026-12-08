/**
 * Hadamard Harness browser client.
 *
 * Plain DOM TypeScript (no framework). Bundled by esbuild as an IIFE and served
 * by the local Harness server. The server API is defined in ../contracts.ts.
 *
 * Resilient streaming: the SSE stream only carries live events, so this client
 * remembers the last applied event sequence and, on every (re)connect, first
 * replays missed events with GET /api/tasks/:id/events?after=lastSeq before the
 * next live stream is opened. Events are de-duplicated by seq. Important run
 * events additionally refresh the authoritative task snapshot (debounced).
 */

import type {
  HarnessApproval,
  HarnessCheckpointSummary,
  HarnessCreateTaskRequest,
  HarnessDiff,
  HarnessEvent,
  HarnessModelOption,
  HarnessPermissionMode,
  HarnessRun,
  HarnessRunAccepted,
  HarnessRunStatus,
  HarnessState,
  HarnessTask,
  HarnessTaskSnapshot,
  HarnessTaskStatus,
  HarnessVerificationRecord,
  HarnessVerificationStatus,
  HarnessWorkspaceSummary,
} from '../contracts.js';

declare global {
  interface Window {
    harnessDesktop?: {
      pickWorkspace(): Promise<string | null>;
    };
  }
}

/* ---------------------------------- types ---------------------------------- */

type ConnectionState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'offline';
type ViewTab = 'diff' | 'checkpoints' | 'verification' | 'runs';
type ToastKind = 'info' | 'success' | 'error';


interface InnerRunEvent {
  type: string;
  data: Record<string, unknown>;
}

interface TimelineEntry {
  key: string;
  element: HTMLElement;
}

interface ActiveMessage {
  entry: TimelineEntry;
  body: HTMLElement;
  runId: string;
}

interface ActiveReasoning {
  entry: TimelineEntry;
  body: HTMLElement;
  count: HTMLElement;
  chars: number;
  runId: string;
}

interface ToolCard {
  element: HTMLElement;
  state: HTMLElement;
  body: HTMLElement;
}

interface ApprovalCard {
  element: HTMLElement;
  approve: HTMLButtonElement;
  reject: HTMLButtonElement;
  status: HTMLElement;
  icon: HTMLElement;
  title: HTMLElement;
  reason: HTMLElement;
  resolved: boolean;
}

interface DrawerData {
  loading: boolean;
  diff: HarnessDiff | null;
  checkpoints: HarnessCheckpointSummary[] | null;
  diffError: string | null;
  checkpointsError: string | null;
}

interface TaskPatch {
  id: string;
  status?: HarnessTaskStatus;
  title?: string;
  updatedAt?: string;
  lastError?: string | null;
  verificationStatus?: HarnessVerificationStatus;
  currentRunId?: string;
  model?: string;
  permissionMode?: HarnessPermissionMode;
}

interface CreateTaskInput {
  goal: string;
  title?: string;
  permissionMode: HarnessPermissionMode;
  model?: string;
  verificationCommands: string[];
  verificationRequired: boolean;
}

interface ApiOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: string };

/* -------------------------------- constants -------------------------------- */

const API_BASE = '/api';
const MAX_PATCH_LINES = 3000;

const CONNECTION_LABEL: Record<ConnectionState, string> = {
  idle: 'Idle',
  connecting: 'Connecting…',
  live: 'Live',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

const TASK_STATUS_LABEL: Record<HarnessTaskStatus, string> = {
  draft: 'Draft',
  running: 'Running',
  waiting_approval: 'Needs approval',
  interrupted: 'Interrupted',
  waiting_review: 'In review',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const RUN_STATUS_LABEL: Record<HarnessRunStatus, string> = {
  running: 'Running',
  waiting_approval: 'Needs approval',
  interrupted: 'Interrupted',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

const VERIFICATION_LABEL: Record<HarnessVerificationStatus, string> = {
  not_required: 'Not required',
  not_run: 'Not run',
  passed: 'Passed',
  failed: 'Failed',
};

const PERMISSION_LABEL: Record<HarnessPermissionMode, string> = {
  default: 'Default permissions',
  acceptEdits: 'Accept edits',
  bypassPermissions: 'Bypass permissions',
};

const TOOL_GLYPHS: Record<string, string> = {
  Read: '▤',
  Glob: '⌕',
  Grep: '⌕',
  Edit: '✎',
  Write: '✎',
  Bash: '$',
};

const AUTHORITATIVE_REFRESH_TYPES = new Set<string>([
  'approval.resolved',
  'run.completed',
  'run.failed',
  'run.cancelled',
  'run.waiting_approval',
  'run.interrupted',
  'verification.completed',
  'task.completed',
  'task.review',
  'recovery.detected',
]);

const LIVE_REFRESH_TYPES = new Set<string>([
  'task.created',
  'task.updated',
  'run.started',
  'run.resumed',
  'run.waiting_approval',
  'run.interrupted',
  'run.completed',
  'run.failed',
  'run.cancelled',
  'approval.resolved',
  'verification.record',
  'verification.completed',
  'diff.updated',
  'task.completed',
  'task.review',
  'recovery.detected',
  'error',
]);

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/* -------------------------------- utilities -------------------------------- */

function esc(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return 'Unexpected error';
}

function parseJsonValue(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function jsonText(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  try {
    const serialized = JSON.stringify(value, null, 2);
    return serialized === undefined ? String(value) : serialized;
  } catch {
    return String(value);
  }
}

function errorText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value === undefined || value === null) return '';
  const record = asRecord(value);
  if (record) {
    return (asString(record.message) ?? asString(record.error) ?? jsonText(value)).trim();
  }
  return jsonText(value).trim();
}

function relativeTime(iso: string | undefined): string {
  if (!iso) return '—';
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '—';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return seconds + 's ago';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  const days = Math.round(hours / 24);
  if (days < 7) return days + 'd ago';
  return new Date(then).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function clockTime(iso: string | undefined): string {
  if (!iso) return '';
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return '';
  return new Date(then).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 1000) return Math.round(ms) + ' ms';
  if (ms < 60_000) return (ms / 1000).toFixed(1) + 's';
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return minutes + 'm ' + seconds + 's';
}

function compactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (value >= 1_000_000) return (value / 1_000_000).toFixed(1) + 'M';
  if (value >= 1_000) return (value / 1_000).toFixed(1) + 'k';
  return String(Math.round(value));
}

function truncateText(value: string, max: number): string {
  const trimmed = value.trim();
  if (trimmed.length <= max) return trimmed;
  return trimmed.slice(0, Math.max(0, max - 1)) + '…';
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element #' + id);
  return element as T;
}

function collectDom() {
  return {
    app: byId<HTMLDivElement>('app'),
    copyWorkspaceBtn: byId<HTMLButtonElement>('copyWorkspaceBtn'),
    workspaceChangeBtn: byId<HTMLButtonElement>('workspaceChangeBtn'),
    workspacePath: byId<HTMLDivElement>('workspacePath'),
    newTaskBtn: byId<HTMLButtonElement>('newTaskBtn'),
    taskCount: byId<HTMLSpanElement>('taskCount'),
    taskList: byId<HTMLDivElement>('taskList'),
    taskListEmpty: byId<HTMLDivElement>('taskListEmpty'),
    providerInfo: byId<HTMLSpanElement>('providerInfo'),
    connIndicator: byId<HTMLSpanElement>('connIndicator'),
    taskTitle: byId<HTMLHeadingElement>('taskTitle'),
    taskStatus: byId<HTMLSpanElement>('taskStatus'),
    metaModel: byId<HTMLSpanElement>('metaModel'),
    metaPermission: byId<HTMLSpanElement>('metaPermission'),
    metaWorkspace: byId<HTMLSpanElement>('metaWorkspace'),
    resumeBtn: byId<HTMLButtonElement>('resumeBtn'),
    retryBtn: byId<HTMLButtonElement>('retryBtn'),
    acceptBtn: byId<HTMLButtonElement>('acceptBtn'),
    reviewBtn: byId<HTMLButtonElement>('reviewBtn'),
    reviewDot: byId<HTMLSpanElement>('reviewDot'),
    banner: byId<HTMLDivElement>('banner'),
    bannerText: byId<HTMLSpanElement>('bannerText'),
    bannerAction: byId<HTMLButtonElement>('bannerAction'),
    timeline: byId<HTMLDivElement>('timeline'),
    timelineItems: byId<HTMLDivElement>('timelineItems'),
    timelineEmpty: byId<HTMLDivElement>('timelineEmpty'),
    timelineEmptyTitle: byId<HTMLDivElement>('timelineEmptyTitle'),
    timelineEmptyHint: byId<HTMLDivElement>('timelineEmptyHint'),
    composerInput: byId<HTMLTextAreaElement>('composerInput'),
    modelSelect: byId<HTMLSelectElement>('modelSelect'),
    sendBtn: byId<HTMLButtonElement>('sendBtn'),
    stopBtn: byId<HTMLButtonElement>('stopBtn'),
    composerHint: byId<HTMLSpanElement>('composerHint'),
    drawer: byId<HTMLElement>('drawer'),
    drawerTitle: byId<HTMLElement>('drawerTitle'),
    drawerSub: byId<HTMLSpanElement>('drawerSub'),
    drawerRefreshBtn: byId<HTMLButtonElement>('drawerRefreshBtn'),
    drawerCloseBtn: byId<HTMLButtonElement>('drawerCloseBtn'),
    drawerTabs: byId<HTMLDivElement>('drawerTabs'),
    drawerBody: byId<HTMLDivElement>('drawerBody'),
    modalScrim: byId<HTMLDivElement>('modalScrim'),
    newTaskForm: byId<HTMLFormElement>('newTaskForm'),
    modalCloseBtn: byId<HTMLButtonElement>('modalCloseBtn'),
    goalInput: byId<HTMLTextAreaElement>('goalInput'),
    titleInput: byId<HTMLInputElement>('titleInput'),
    taskModelSelect: byId<HTMLSelectElement>('taskModelSelect'),
    commandsInput: byId<HTMLTextAreaElement>('commandsInput'),
    requiredInput: byId<HTMLInputElement>('requiredInput'),
    permissionSelect: byId<HTMLSelectElement>('permissionSelect'),
    modalError: byId<HTMLParagraphElement>('modalError'),
    modalCancelBtn: byId<HTMLButtonElement>('modalCancelBtn'),
    modalCreateBtn: byId<HTMLButtonElement>('modalCreateBtn'),
    workspaceScrim: byId<HTMLDivElement>('workspaceScrim'),
    workspaceForm: byId<HTMLFormElement>('workspaceForm'),
    workspaceInput: byId<HTMLInputElement>('workspaceInput'),
    workspaceBrowseBtn: byId<HTMLButtonElement>('workspaceBrowseBtn'),
    workspaceRecent: byId<HTMLDivElement>('workspaceRecent'),
    workspaceWarning: byId<HTMLParagraphElement>('workspaceWarning'),
    workspaceError: byId<HTMLParagraphElement>('workspaceError'),
    workspaceCloseBtn: byId<HTMLButtonElement>('workspaceCloseBtn'),
    workspaceCancelBtn: byId<HTMLButtonElement>('workspaceCancelBtn'),
    workspaceOpenBtn: byId<HTMLButtonElement>('workspaceOpenBtn'),
    toastHost: byId<HTMLDivElement>('toastHost'),
  };
}

const dom = collectDom();
const token = readToken();

/* --------------------------------- API ------------------------------------- */

class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-harness-token': token };
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const response = await fetch(API_BASE + path, {
    method: options.method ?? 'GET',
    headers,
    body,
  });
  const raw = await response.text();
  const parsed = raw ? parseJsonValue(raw) : null;
  if (!response.ok) {
    const record = asRecord(parsed);
    const message = (record ? asString(record.error) : undefined) ?? 'Request failed (' + response.status + ')';
    throw new ApiError(message, response.status);
  }
  return parsed as T;
}

async function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await promise };
  } catch (error) {
    return { ok: false, error: errorMessage(error) };
  }
}

async function fetchTaskEvents(taskId: string, after: number): Promise<HarnessEvent[]> {
  const payload = await api<HarnessEvent[] | { events?: HarnessEvent[] }>(
    '/tasks/' + encodeURIComponent(taskId) + '/events?after=' + after,
  );
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.events) ? payload.events : [];
}

async function fetchTaskCheckpoints(taskId: string): Promise<HarnessCheckpointSummary[]> {
  const payload = await api<HarnessCheckpointSummary[] | { checkpoints?: HarnessCheckpointSummary[] }>(
    '/tasks/' + encodeURIComponent(taskId) + '/checkpoints',
  );
  if (Array.isArray(payload)) return payload;
  return Array.isArray(payload.checkpoints) ? payload.checkpoints : [];
}

function unwrapTask(payload: unknown): HarnessTask | null {
  const record = asRecord(payload);
  if (!record) return null;
  const nested = asRecord(record.task);
  if (nested && typeof nested.id === 'string') return nested as unknown as HarnessTask;
  if (typeof record.id === 'string') return payload as unknown as HarnessTask;
  return null;
}

function readToken(): string {
  try {
    return new URLSearchParams(window.location.search).get('token') ?? '';
  } catch {
    return '';
  }
}

/* ------------------------------ app state ---------------------------------- */

let harnessState: HarnessState | null = null;
let selectedTaskId: string | null = null;
let snapshot: HarnessTaskSnapshot | null = null;
let taskEvents: HarnessEvent[] = [];
const seenEventSeq = new Set<number>();
let lastEventSeq = 0;
let hasLoadedState = false;
let bootstrapRunning = false;
let taskLoadFailed = false;
let retryTimer: number | null = null;
let actionPending = 0;
let timelineKeySeq = 0;
let taskListSignature = '';
let activeTaskLoadGeneration = 0;
let snapshotRequestGeneration = 0;
let snapshotRefreshTimer: number | null = null;
let stateRefreshTimer: number | null = null;
let bannerActionHandler: (() => void) | null = null;
let lastToastAt = new Map<string, number>();

const timelineEntries: TimelineEntry[] = [];
let activeMessage: ActiveMessage | null = null;
let activeReasoning: ActiveReasoning | null = null;
const toolCards = new Map<string, ToolCard>();
const approvalCards = new Map<string, ApprovalCard>();
const runDividerRefs = new Map<string, HTMLElement>();
const runDividerStatuses = new Map<string, HTMLElement>();
const runDividerAttempts = new Map<string, number>();
const localRunInputs = new Map<string, string>();
const localRunAttempts = new Map<string, number>();
const terminalKinds = new Map<string, string>();

/* stream state */
let stream: EventSource | null = null;
let streamGeneration = 0;
let streamTaskId: string | null = null;
let reconnectAttempt = 0;
let reconnectTimer: number | null = null;
let catchUpInFlight = false;

/* drawer state */
let drawerOpen = false;
let drawerTab: ViewTab = 'diff';
let drawerData: DrawerData = emptyDrawerData();
let drawerLoadToken = 0;
let drawerReturnFocus: HTMLElement | null = null;
let restoreCheckpointId: string | null = null;
let verificationRunning = false;

/* modal state */
let modalReturnFocus: HTMLElement | null = null;
let workspaceModalReturnFocus: HTMLElement | null = null;
let workspaceSwitching = false;
let preferredModel = '';

function emptyDrawerData(): DrawerData {
  return { loading: false, diff: null, checkpoints: null, diffError: null, checkpointsError: null };
}

/* ------------------------------ status helpers ----------------------------- */

function asTaskStatus(value: unknown): HarnessTaskStatus | null {
  if (value === 'draft' || value === 'running' || value === 'waiting_approval' || value === 'interrupted'
    || value === 'waiting_review' || value === 'completed' || value === 'failed' || value === 'cancelled') {
    return value;
  }
  return null;
}

function asRunStatus(value: unknown): HarnessRunStatus | null {
  if (value === 'running' || value === 'waiting_approval' || value === 'interrupted'
    || value === 'completed' || value === 'failed' || value === 'cancelled') {
    return value;
  }
  return null;
}

function asPermissionMode(value: unknown): HarnessPermissionMode | null {
  if (value === 'default' || value === 'acceptEdits' || value === 'bypassPermissions') return value;
  return null;
}

function asVerificationStatus(value: unknown): HarnessVerificationStatus | null {
  if (value === 'not_required' || value === 'not_run' || value === 'passed' || value === 'failed') return value;
  return null;
}

function asViewTab(value: string | undefined): ViewTab | null {
  if (value === 'diff' || value === 'checkpoints' || value === 'verification' || value === 'runs') return value;
  return null;
}

function isTaskActive(status: HarnessTaskStatus | null | undefined): boolean {
  return status === 'running' || status === 'waiting_approval';
}

function nextKey(prefix: string): string {
  timelineKeySeq += 1;
  return prefix + ':' + timelineKeySeq;
}

function defaultPermissionMode(): HarnessPermissionMode {
  return asPermissionMode(harnessState?.permissionMode) ?? 'default';
}

/* --------------------------- connection + banner --------------------------- */

function setConnection(state: ConnectionState, label?: string): void {
  dom.connIndicator.className = 'conn ' + state;
  const labelNode = dom.connIndicator.querySelector('span');
  if (labelNode) labelNode.textContent = label ?? CONNECTION_LABEL[state];
}

function setBanner(message: string | null, action?: () => void): void {
  if (!message) {
    dom.banner.classList.add('hidden');
    dom.bannerAction.classList.add('hidden');
    bannerActionHandler = null;
    return;
  }
  dom.bannerText.textContent = message;
  dom.banner.classList.remove('hidden');
  bannerActionHandler = action ?? null;
  dom.bannerAction.classList.toggle('hidden', !action);
}

function showToast(message: string, kind: ToastKind = 'info'): void {
  const dedupeKey = kind + ':' + message;
  const now = Date.now();
  const lastAt = lastToastAt.get(dedupeKey) ?? 0;
  if (now - lastAt < 2500) return;
  lastToastAt.set(dedupeKey, now);

  const toast = make('div', 'toast ' + kind);
  const text = make('div', 'toast-text', message);
  const close = make('button', 'toast-close', '✕');
  close.type = 'button';
  close.setAttribute('aria-label', 'Dismiss notification');
  const timer = window.setTimeout(() => toast.remove(), kind === 'error' ? 9000 : 5000);
  close.addEventListener('click', () => {
    window.clearTimeout(timer);
    toast.remove();
  });
  toast.append(text, close);
  dom.toastHost.appendChild(toast);
  while (dom.toastHost.childElementCount > 4) {
    const oldest = dom.toastHost.firstElementChild;
    if (!oldest) break;
    oldest.remove();
  }
}

/* ------------------------------ shell rendering ---------------------------- */

function renderRail(): void {
  const workspace = harnessState?.workspace ?? snapshot?.task.workspace ?? '';
  dom.workspacePath.textContent = workspace || 'Not configured';
  dom.workspacePath.title = workspace;
  dom.workspaceChangeBtn.disabled = !harnessState;
  const model = harnessState ? harnessState.provider + ' · ' + harnessState.defaultModel : '';
  dom.providerInfo.textContent = model || 'No provider configured';
  dom.providerInfo.title = model;
}

function modelOptions(): HarnessModelOption[] {
  const options = harnessState?.models ?? [];
  if (options.length > 0) return options;
  const fallback = snapshot?.task.model || harnessState?.defaultModel || preferredModel;
  return fallback ? [{ model: fallback, label: fallback, provider: harnessState?.provider ?? '' }] : [];
}

function currentModelSelection(): string {
  const task = snapshot?.task ?? headerTask();
  return preferredModel || task?.model || harnessState?.defaultModel || modelOptions()[0]?.model || '';
}

function fillModelSelect(select: HTMLSelectElement, selected: string): void {
  const options = modelOptions();
  const signature = options.map(option => option.model + '|' + option.label + '|' + option.provider).join('\n') + '#selected:' + selected;
  if (select.dataset.signature === signature) return;
  select.dataset.signature = signature;
  const fragment = document.createDocumentFragment();
  let hasSelected = false;
  for (const option of options) {
    const element = document.createElement('option');
    element.value = option.model;
    element.textContent = option.label + (option.provider && option.provider !== harnessState?.provider ? ' · ' + option.provider : '');
    if (option.model === selected) { element.selected = true; hasSelected = true; }
    fragment.appendChild(element);
  }
  if (!hasSelected && selected) {
    const custom = document.createElement('option');
    custom.value = selected;
    custom.textContent = selected;
    custom.selected = true;
    fragment.appendChild(custom);
  }
  select.replaceChildren(fragment);
}

function renderModelSelects(force = false): void {
  const selected = currentModelSelection();
  if (!force) {
    const signature = modelOptions().map(option => option.model).join(',') + '#selected:' + selected;
    if (dom.modelSelect.dataset.sharedSignature === signature) {
      const task = snapshot?.task ?? headerTask();
      const status = task ? asTaskStatus(task.status) : null;
      dom.modelSelect.disabled = isTaskActive(status) || actionPending > 0;
      return;
    }
    dom.modelSelect.dataset.sharedSignature = signature;
  }
  fillModelSelect(dom.modelSelect, selected);
  fillModelSelect(dom.taskModelSelect, selected);
  const task = snapshot?.task ?? headerTask();
  const status = task ? asTaskStatus(task.status) : null;
  dom.modelSelect.disabled = isTaskActive(status) || actionPending > 0;
}

function renderWorkspaceRecent(): void {
  const workspaces: HarnessWorkspaceSummary[] = harnessState?.workspaces ?? [];
  dom.workspaceRecent.replaceChildren();
  if (workspaces.length === 0) {
    dom.workspaceRecent.appendChild(make('div', 'workspace-recent-empty', 'No recent workspaces yet.'));
    return;
  }
  for (const workspace of workspaces) {
    const button = make('button', '', '');
    button.type = 'button';
    button.appendChild(make('strong', '', workspace.name || pathLabel(workspace.path)));
    button.appendChild(make('small', '', workspace.path));
    button.addEventListener('click', () => {
      dom.workspaceInput.value = workspace.path;
      dom.workspaceInput.focus();
    });
    dom.workspaceRecent.appendChild(button);
  }
}

function pathLabel(workspacePath: string): string {
  return workspacePath.split(/[\\/]/u).filter(Boolean).pop() || workspacePath;
}

function setWorkspaceError(message: string | null): void {
  if (!message) {
    dom.workspaceError.textContent = '';
    dom.workspaceError.classList.add('hidden');
    return;
  }
  dom.workspaceError.textContent = message;
  dom.workspaceError.classList.remove('hidden');
}

function openWorkspaceModal(): void {
  workspaceModalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dom.workspaceInput.value = harnessState?.workspace ?? '';
  const activeTask = headerTask();
  const activeStatus = activeTask ? asTaskStatus(activeTask.status) : null;
  if (isTaskActive(activeStatus)) {
    dom.workspaceWarning.textContent = 'A run is active in this workspace. Switching only hides it; it keeps running. Stop it first if you do not want that.';
    dom.workspaceWarning.classList.remove('hidden');
  } else {
    dom.workspaceWarning.textContent = '';
    dom.workspaceWarning.classList.add('hidden');
  }
  setWorkspaceError(null);
  dom.workspaceOpenBtn.disabled = false;
  dom.workspaceCancelBtn.disabled = false;
  dom.workspaceCloseBtn.disabled = false;
  renderWorkspaceRecent();
  dom.workspaceScrim.classList.remove('hidden');
  dom.app.setAttribute('inert', '');
  dom.workspaceInput.focus();
  dom.workspaceInput.select();
}

function closeWorkspaceModal(): void {
  if (dom.workspaceScrim.classList.contains('hidden')) return;
  dom.workspaceScrim.classList.add('hidden');
  dom.app.removeAttribute('inert');
  if (workspaceModalReturnFocus && document.contains(workspaceModalReturnFocus)) workspaceModalReturnFocus.focus();
  workspaceModalReturnFocus = null;
}

function chooseWorkspace(): void {
  openWorkspaceModal();
}

async function switchWorkspace(workspacePath: string): Promise<boolean> {
  const pathValue = workspacePath.trim();
  if (!pathValue) {
    setWorkspaceError('Enter a workspace folder path.');
    return false;
  }
  if (workspaceSwitching) {
    showToast('A workspace switch is already in progress', 'info');
    return false;
  }
  workspaceSwitching = true;
  dom.workspaceOpenBtn.disabled = true;
  dom.workspaceCancelBtn.disabled = true;
  try {
    const next = await api<HarnessState>('/workspaces/open', {
      method: 'POST',
      body: { path: pathValue, create: true },
    });
    closeWorkspaceModal();
    closeStream();
    clearSnapshotRefreshTimer();
    selectedTaskId = null;
    snapshot = null;
    taskEvents = [];
    seenEventSeq.clear();
    lastEventSeq = 0;
    preferredModel = '';
    applyState(next);
    renderRail();
    renderTaskList(true);
    renderModelSelects(true);
    const initial = chooseInitialTask(next);
    await activateTask(initial);
    showToast('Workspace opened: ' + next.workspace, 'success');
    return true;
  } catch (error) {
    setWorkspaceError('Could not open workspace: ' + errorMessage(error));
    showToast('Could not open workspace: ' + errorMessage(error), 'error');
    return false;
  } finally {
    workspaceSwitching = false;
    dom.workspaceOpenBtn.disabled = false;
    dom.workspaceCancelBtn.disabled = false;
  }
}

async function submitWorkspaceForm(event: Event): Promise<void> {
  event.preventDefault();
  const pathValue = dom.workspaceInput.value.trim();
  if (!pathValue) {
    setWorkspaceError('Enter a workspace folder path.');
    return;
  }
  setWorkspaceError(null);
  await switchWorkspace(pathValue);
}

function renderTaskList(force = false): void {
  const tasks = harnessState?.tasks ?? [];
  dom.taskCount.textContent = String(tasks.length);
  const activeId = selectedTaskId ?? '';
  const signature = tasks
    .map((task) => task.id + '|' + task.status + '|' + task.updatedAt + '|' + task.title)
    .join('\n') + '#active:' + activeId;
  if (!force && signature === taskListSignature) {
    refreshRelativeTimes();
    return;
  }
  taskListSignature = signature;

  const fragment = document.createDocumentFragment();
  for (const task of tasks) {
    const status = asTaskStatus(task.status);
    const title = (task.title || task.goal || 'Untitled task').trim() || 'Untitled task';
    const updatedAt = task.updatedAt ?? '';
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'trow' + (task.id === activeId ? ' active' : '');
    row.dataset.taskId = task.id;
    if (task.id === activeId) row.setAttribute('aria-current', 'true');
    row.innerHTML = '<span class="trow-title">' + esc(title) + '</span>'
      + '<span class="trow-meta">'
      + '<span class="pill ' + (status ? 'status-' + status : '') + '">'
      + esc(status ? TASK_STATUS_LABEL[status] : 'Unknown') + '</span>'
      + '<span class="trow-time" data-time="' + esc(updatedAt) + '">'
      + esc(relativeTime(updatedAt)) + '</span>'
      + '</span>';
    fragment.appendChild(row);
  }
  dom.taskList.replaceChildren(fragment);
  dom.taskListEmpty.classList.toggle('hidden', tasks.length > 0);
  refreshRelativeTimes();
}

function refreshRelativeTimes(): void {
  const nodes = dom.taskList.querySelectorAll<HTMLElement>('[data-time]');
  nodes.forEach((node) => {
    node.textContent = relativeTime(node.dataset.time);
  });
}

function headerTask(): HarnessTask | null {
  if (snapshot) return snapshot.task;
  if (!selectedTaskId || !harnessState) return null;
  return harnessState.tasks.find((task) => task.id === selectedTaskId) ?? null;
}

function renderHeader(): void {
  const task = headerTask();
  if (!task) {
    dom.taskTitle.textContent = 'No task selected';
    dom.taskTitle.removeAttribute('title');
    dom.taskStatus.className = 'pill hidden';
    dom.taskStatus.textContent = '';
    return;
  }
  const title = (task.title || task.goal || 'Untitled task').trim();
  dom.taskTitle.textContent = title || 'Untitled task';
  dom.taskTitle.title = task.goal || title;
  const status = asTaskStatus(task.status);
  if (status) {
    dom.taskStatus.className = 'pill status-' + status;
    dom.taskStatus.textContent = TASK_STATUS_LABEL[status];
  } else {
    dom.taskStatus.className = 'pill hidden';
    dom.taskStatus.textContent = '';
  }
}

function renderTaskMeta(): void {
  const task = headerTask();
  const model = task?.model || harnessState?.model || '—';
  const permission = task?.permissionMode ?? harnessState?.permissionMode ?? null;
  const permissionLabel = permission ? (PERMISSION_LABEL[permission] ?? permission) : '—';
  const workspace = task?.workspace || harnessState?.workspace || '—';
  dom.metaModel.textContent = model;
  dom.metaModel.title = model;
  dom.metaPermission.textContent = permissionLabel;
  dom.metaPermission.title = permissionLabel;
  dom.metaWorkspace.textContent = workspace;
  dom.metaWorkspace.title = workspace;
}

function renderActions(): void {
  const task = snapshot?.task ?? null;
  const status = task ? asTaskStatus(task.status) : null;
  const busy = actionPending > 0;
  dom.reviewBtn.disabled = !task;
  dom.acceptBtn.classList.toggle('hidden', status !== 'waiting_review');
  dom.retryBtn.classList.toggle('hidden', !(status === 'failed' || status === 'cancelled' || status === 'waiting_review'));
  dom.resumeBtn.classList.toggle('hidden', status !== 'interrupted');
  const verificationPending = task?.verificationStatus === 'not_run' && task.verification.commands.length > 0;
  const requiredVerificationFailed = task?.verification.required === true && task.verificationStatus === 'failed';
  dom.acceptBtn.disabled = busy || verificationPending || requiredVerificationFailed;
  dom.acceptBtn.title = requiredVerificationFailed
    ? 'Required verification failed; rerun or fix the workspace first.'
    : verificationPending ? 'Verification is still running.' : 'Accept this result';
  dom.retryBtn.disabled = busy || verificationPending;
  dom.resumeBtn.disabled = busy;
}

function updateComposerState(): void {
  const task = snapshot?.task ?? null;
  const status = task ? asTaskStatus(task.status) : null;
  const verificationActive = status === 'waiting_review' && task?.verificationStatus === 'not_run' && task.verification.commands.length > 0;
  const active = isTaskActive(status) || verificationActive;
  const draft = dom.composerInput.value.trim();
  const busy = actionPending > 0;
  const loadingTask = selectedTaskId !== null && !snapshot && !taskLoadFailed;
  const failedTask = selectedTaskId !== null && !snapshot && taskLoadFailed;
  const interrupted = status === 'interrupted';
  const sendBlocked = active || interrupted;
  dom.stopBtn.classList.toggle('hidden', !active);
  dom.sendBtn.classList.toggle('hidden', sendBlocked);
  dom.sendBtn.disabled = busy || loadingTask || failedTask;
  dom.stopBtn.disabled = busy;
  if (!task) dom.sendBtn.textContent = 'Create task';
  else if (draft) dom.sendBtn.textContent = 'Send';
  else dom.sendBtn.textContent = 'Start run';
  if (failedTask) {
    dom.composerHint.textContent = 'This task could not be loaded — select it in the list to retry.';
  } else if (loadingTask) {
    dom.composerHint.textContent = 'Loading task…';
  } else if (interrupted) {
    dom.composerHint.textContent = 'Run interrupted — press Resume in the header to continue.';
  } else if (status === 'waiting_approval') {
    dom.composerHint.textContent = 'Waiting for approval — approve or reject the tool call above.';
  } else {
    dom.composerHint.textContent = active
      ? 'Agent is running · Stop cancels the active run'
      : task
        ? 'Ctrl/⌘+Enter to send · runs are additive to this task'
        : 'Ctrl/⌘+Enter to create a task and start a run';
  }
}

function updateReviewDot(): void {
  const task = snapshot?.task ?? null;
  const show = Boolean(task && (
    task.status === 'waiting_review'
    || task.status === 'completed'
    || task.verificationStatus === 'failed'
    || (drawerData.diff?.files.length ?? 0) > 0
    || (snapshot?.diff?.files.length ?? 0) > 0
  ));
  dom.reviewDot.classList.toggle('hidden', !show);
}

function renderChrome(): void {
  renderHeader();
  renderTaskMeta();
  renderActions();
  updateComposerState();
  updateReviewDot();
  renderModelSelects();
}

/* ------------------------------- timeline ---------------------------------- */

function showTimelineEmpty(title: string, hint: string): void {
  dom.timelineEmptyTitle.textContent = title;
  dom.timelineEmptyHint.textContent = hint;
  dom.timelineEmpty.classList.remove('hidden');
}

function hideTimelineEmpty(): void {
  dom.timelineEmpty.classList.add('hidden');
}

function isTimelineNearBottom(): boolean {
  const element = dom.timeline;
  return element.scrollHeight - element.scrollTop - element.clientHeight < 90;
}

function scrollTimelineToBottom(): void {
  window.requestAnimationFrame(() => {
    dom.timeline.scrollTop = dom.timeline.scrollHeight;
  });
}

function resetTimeline(): void {
  dom.timelineItems.replaceChildren();
  timelineEntries.length = 0;
  activeMessage = null;
  activeReasoning = null;
  toolCards.clear();
  approvalCards.clear();
  runDividerRefs.clear();
  runDividerStatuses.clear();
  runDividerAttempts.clear();
  localRunInputs.clear();
  localRunAttempts.clear();
  terminalKinds.clear();
  timelineKeySeq = 0;
}

function renderTimelineItem(element: HTMLElement, key: string): TimelineEntry {
  const entry: TimelineEntry = { key, element };
  const nearBottom = isTimelineNearBottom();
  dom.timelineItems.appendChild(element);
  timelineEntries.push(entry);
  hideTimelineEmpty();
  if (nearBottom) scrollTimelineToBottom();
  return entry;
}

function renderGoalCard(task: HarnessTask): void {
  const goal = task.goal.trim();
  if (!goal) return;
  const item = make('div', 'tl-item tl-goal');
  item.appendChild(make('div', 'goal-label', 'Goal'));
  item.appendChild(make('div', 'goal-body', goal));
  renderTimelineItem(item, 'goal:' + task.id);
}

function commitAssistant(): void {
  if (!activeMessage) return;
  activeMessage.entry.element.classList.remove('streaming');
  activeMessage = null;
}

function commitReasoning(): void {
  if (!activeReasoning) return;
  activeReasoning.count.textContent = activeReasoning.chars.toLocaleString() + ' chars';
  activeReasoning.entry.element.classList.remove('streaming');
  activeReasoning = null;
}

function commitStreams(): void {
  commitAssistant();
  commitReasoning();
}

function startAssistantMessage(runId: string): void {
  const item = make('div', 'tl-item tl-msg streaming');
  const head = make('div', 'msg-head');
  head.appendChild(make('span', 'msg-role', 'Assistant'));
  const suffix = runLabelFor(runId);
  if (suffix) head.appendChild(make('span', 'msg-run', suffix));
  const body = make('div', 'msg-body');
  item.append(head, body);
  const entry = renderTimelineItem(item, nextKey('msg'));
  activeMessage = { entry, body, runId };
}

function appendAssistantDelta(runId: string, delta: string): void {
  if (!delta) return;
  if (activeReasoning) commitReasoning();
  let message = activeMessage;
  if (!message || message.runId !== runId) {
    commitAssistant();
    startAssistantMessage(runId);
    message = activeMessage;
  }
  if (!message) return;
  message.body.textContent = message.body.textContent + delta;
  if (isTimelineNearBottom()) scrollTimelineToBottom();
}

function startReasoning(runId: string): void {
  const item = make('details', 'tl-item tl-reasoning');
  const summary = make('summary', 'reasoning-summary');
  summary.appendChild(make('span', 'reasoning-title', 'Reasoning'));
  const count = make('span', 'reasoning-count', 'streaming…');
  summary.appendChild(count);
  const body = make('div', 'reasoning-body');
  item.append(summary, body);
  const entry = renderTimelineItem(item, nextKey('reasoning'));
  activeReasoning = { entry, body, count, chars: 0, runId };
}

function appendReasoningDelta(runId: string, delta: string): void {
  if (!delta) return;
  if (activeMessage) commitAssistant();
  let reasoning = activeReasoning;
  if (!reasoning || reasoning.runId !== runId) {
    commitReasoning();
    startReasoning(runId);
    reasoning = activeReasoning;
  }
  if (!reasoning) return;
  reasoning.body.textContent = reasoning.body.textContent + delta;
  reasoning.chars += delta.length;
  reasoning.count.textContent = reasoning.chars.toLocaleString() + ' chars';
  if (isTimelineNearBottom()) scrollTimelineToBottom();
}

function renderNote(text: string, tone: 'status' | 'task' | 'unknown' = 'status'): void {
  const item = make('div', 'tl-item tl-note tl-note-' + tone);
  item.appendChild(make('span', 'note-text', text));
  renderTimelineItem(item, nextKey('note'));
}

function renderNoteWithAction(text: string, actionLabel: string, action: () => void): void {
  const item = make('div', 'tl-item tl-note tl-note-status');
  item.appendChild(make('span', 'note-text', text));
  const button = make('button', 'btn tiny note-action', actionLabel);
  button.type = 'button';
  button.addEventListener('click', action);
  item.appendChild(button);
  renderTimelineItem(item, nextKey('note-action'));
}

function renderErrorCard(title: string, message: string): void {
  const item = make('div', 'tl-item tl-error');
  const head = make('div', 'error-head');
  head.appendChild(make('span', 'error-icon', '!'));
  head.appendChild(make('span', 'error-title', title));
  item.appendChild(head);
  item.appendChild(make('pre', 'error-body', message || 'No error details were reported.'));
  renderTimelineItem(item, nextKey('error'));
}

function failureText(failure: unknown): string {
  const record = asRecord(failure);
  if (record) {
    const message = asString(record.message);
    if (message) return message;
    const kind = asString(record.kind);
    if (kind) return kind;
  }
  return typeof failure === 'string' ? failure : '';
}

function handleToolStarted(data: Record<string, unknown>): void {
  commitStreams();
  const name = asString(data.name) ?? 'Tool';
  const callId = asString(data.callId) ?? nextKey('call');
  if (toolCards.has(callId)) return;
  const item = make('div', 'tl-item tl-tool');
  const head = make('div', 'tool-head');
  head.appendChild(make('span', 'tool-glyph', TOOL_GLYPHS[name] ?? '◈'));
  head.appendChild(make('span', 'tool-name', name));
  const effect = asString(data.effect);
  if (effect) head.appendChild(make('span', 'tool-effect', effect));
  head.appendChild(make('span', 'tool-call', callId.slice(0, 12)));
  const state = make('span', 'tool-state running', 'running');
  head.appendChild(state);
  item.appendChild(head);
  const body = make('div', 'tool-body hidden');
  const inputValue = data.input ?? data.toolInput ?? data.args ?? data.arguments;
  if (inputValue !== undefined && inputValue !== null) {
    const details = make('details', 'tool-input');
    details.appendChild(make('summary', 'tool-input-summary', 'Input'));
    details.appendChild(make('pre', 'tool-input-pre', jsonText(inputValue)));
    body.appendChild(details);
    body.classList.remove('hidden');
    item.appendChild(body);
  }
  renderTimelineItem(item, 'tool:' + callId);
  toolCards.set(callId, { element: item, state, body });
}

function handleToolFinished(data: Record<string, unknown>, failed: boolean): void {
  commitStreams();
  const callId = asString(data.callId);
  if (!callId) return;
  let card = toolCards.get(callId);
  if (!card) {
    handleToolStarted(data);
    card = toolCards.get(callId);
  }
  if (!card) return;
  card.state.textContent = failed ? 'failed' : 'done';
  card.state.className = 'tool-state ' + (failed ? 'failed' : 'completed');
  card.element.classList.add(failed ? 'tool-fail' : 'tool-ok');
  const failure = failureText(data.failure);
  if (failed && failure) {
    card.body.appendChild(make('pre', 'tool-failure', failure));
    card.body.classList.remove('hidden');
  }
}

function handleToolRejected(data: Record<string, unknown>): void {
  commitStreams();
  const callId = asString(data.callId);
  if (!callId) return;
  const card = toolCards.get(callId);
  if (!card) return;
  card.state.textContent = 'rejected';
  card.state.className = 'tool-state rejected';
}

/* ---------------------------------- runs ----------------------------------- */

function runScopedPayload(payload: unknown): Record<string, unknown> {
  const record = asRecord(payload);
  if (!record) return {};
  return asRecord(record.run) ?? record;
}

function runLabelFor(runId: string): string {
  if (!runId) return '';
  const run = snapshot?.runs.find((candidate) => candidate.id === runId);
  const attempt = run?.attempt ?? localRunAttempts.get(runId);
  return attempt ? 'run ' + attempt : '';
}

function runInputFor(runId: string): string {
  const run = snapshot?.runs.find((candidate) => candidate.id === runId);
  return (run?.input ?? localRunInputs.get(runId) ?? '').trim();
}

function updateRunInput(runId: string): void {
  const holder = runDividerRefs.get(runId);
  if (!holder) return;
  const input = runInputFor(runId);
  const attempt = runDividerAttempts.get(runId)
    ?? snapshot?.runs.find((run) => run.id === runId)?.attempt
    ?? 1;
  const goal = snapshot?.task.goal.trim() ?? '';
  if (!input || (attempt === 1 && input === goal)) {
    holder.textContent = '';
    holder.classList.add('hidden');
    return;
  }
  if (holder.textContent !== input) holder.textContent = input;
  holder.classList.remove('hidden');
}

function syncRunInputs(): void {
  if (!snapshot) return;
  const runIds = new Set<string>();
  for (const run of snapshot.runs) runIds.add(run.id);
  for (const runId of localRunInputs.keys()) runIds.add(runId);
  for (const runId of runDividerRefs.keys()) runIds.add(runId);
  for (const runId of runIds) updateRunInput(runId);
}

function updateRunStatus(runId: string): void {
  const element = runDividerStatuses.get(runId);
  if (!element) return;
  const run = snapshot?.runs.find((candidate) => candidate.id === runId);
  const status = run ? asRunStatus(run.status) : null;
  if (!status) {
    element.textContent = '';
    element.className = 'run-status hidden';
    return;
  }
  element.textContent = RUN_STATUS_LABEL[status];
  element.className = 'run-status run-status-' + status;
}

function syncRunStatuses(): void {
  if (!snapshot) return;
  for (const runId of runDividerStatuses.keys()) updateRunStatus(runId);
}

function renderRunDivider(event: HarnessEvent, resumed: boolean): void {
  const payload = runScopedPayload(event.payload);
  const runId = event.runId ?? asString(payload.id) ?? ('event-' + event.seq);
  const attempt = asNumber(payload.attempt)
    ?? localRunAttempts.get(runId)
    ?? (runDividerAttempts.size + 1);
  const existingStatus = runDividerStatuses.get(runId);
  if (resumed && existingStatus) {
    /* A resumed run keeps its original divider; the snapshot refresher owns
       the authoritative status chip. */
    renderNote('Run resumed · run ' + attempt);
    existingStatus.textContent = RUN_STATUS_LABEL.running;
    existingStatus.className = 'run-status run-status-running';
    return;
  }
  const item = make('div', 'tl-item tl-run');
  const divider = make('div', 'run-divider');
  divider.appendChild(make('span', 'run-label', 'Run #' + attempt));
  const statusElement = make('span', 'run-status hidden');
  divider.appendChild(statusElement);
  divider.appendChild(make('span', 'run-when', clockTime(event.at)));
  item.appendChild(divider);
  const input = make('div', 'run-input hidden');
  item.appendChild(input);
  renderTimelineItem(item, 'run:' + runId);
  runDividerRefs.set(runId, input);
  runDividerStatuses.set(runId, statusElement);
  runDividerAttempts.set(runId, attempt);
  const payloadInput = asString(payload.input);
  if (payloadInput) localRunInputs.set(runId, payloadInput);
  const knownRun = snapshot?.runs.find((run) => run.id === runId);
  if (knownRun) {
    updateRunStatus(runId);
  } else {
    statusElement.textContent = RUN_STATUS_LABEL.running;
    statusElement.className = 'run-status run-status-running';
  }
  updateRunInput(runId);
}

function setRunStatusLocal(runId: string | null, status: HarnessRunStatus): void {
  if (!runId) return;
  const element = runDividerStatuses.get(runId);
  if (!element) return;
  element.textContent = RUN_STATUS_LABEL[status];
  element.className = 'run-status run-status-' + status;
}

function markTerminal(runId: string | null, kind: string): boolean {
  if (!runId) return true;
  if (terminalKinds.has(runId)) return false;
  terminalKinds.set(runId, kind);
  return true;
}

function renderTerminalNote(
  kind: 'completed' | 'failed' | 'interrupted' | 'cancelled',
  runId: string | null,
  data: Record<string, unknown>,
): void {
  if (kind === 'failed') {
    const message = errorText(data.error) || errorText(data.message) || 'The run failed without error details.';
    renderErrorCard('Run failed', message);
    return;
  }
  if (kind === 'interrupted') {
    renderNoteWithAction('Run interrupted — resume to continue this session.', 'Resume', () => doResume());
    return;
  }
  const suffix = runId ? (' · ' + (runLabelFor(runId) || runId.slice(0, 8))) : '';
  renderNote(kind === 'completed' ? 'Run completed' + suffix : 'Run cancelled' + suffix);
}

/* ------------------------------- approvals --------------------------------- */

function isHarnessApproval(value: unknown): value is HarnessApproval {
  const record = asRecord(value);
  if (!record) return false;
  return typeof record.interruptionId === 'string'
    && typeof record.runId === 'string'
    && typeof record.taskId === 'string'
    && typeof record.toolName === 'string';
}

function approvalFromPayload(payload: unknown): HarnessApproval | null {
  const record = asRecord(payload);
  if (!record) return null;
  if (isHarnessApproval(record.approval)) return record.approval;
  if (isHarnessApproval(record)) return record;
  const run = asRecord(record.run);
  if (run && isHarnessApproval(run.approval)) return run.approval;
  if (snapshot) {
    for (const candidate of snapshot.runs) {
      if (candidate.approval) return candidate.approval;
    }
  }
  return null;
}

function approvalIdFromPayload(payload: unknown): string | null {
  const record = asRecord(payload);
  if (!record) return null;
  const approval = asRecord(record.approval);
  if (approval) {
    const id = asString(approval.interruptionId);
    if (id) return id;
  }
  return asString(record.interruptionId) ?? null;
}

function renderApprovalCard(approval: HarnessApproval): void {
  if (approvalCards.has(approval.interruptionId)) return;
  const item = make('div', 'tl-item tl-approval');
  const head = make('div', 'approval-head');
  const icon = make('span', 'approval-icon', '⚠');
  const title = make('span', 'approval-title', approval.kind === 'reconciliation' ? 'Confirm interrupted tool' : 'Approval required');
  head.appendChild(icon);
  head.appendChild(title);
  head.appendChild(make('code', 'approval-tool', approval.toolName));
  item.appendChild(head);
  const reason = make('p', 'approval-reason');
  if (approval.reason) reason.textContent = approval.reason;
  else reason.classList.add('hidden');
  item.appendChild(reason);
  item.appendChild(make('pre', 'approval-input', jsonText(approval.toolInput) || '(no tool input)'));
  const actions = make('div', 'approval-actions');
  const approve = make('button', 'btn primary tiny', approval.kind === 'reconciliation' ? 'Confirm completed' : 'Approve');
  approve.type = 'button';
  const reject = make('button', 'btn danger tiny', 'Reject');
  reject.type = 'button';
  const status = make('span', 'approval-status', 'Waiting for your decision');
  actions.append(approve, reject, status);
  item.appendChild(actions);
  approve.addEventListener('click', () => {
    void respondApproval(approval, 'approve', approve, reject, status);
  });
  reject.addEventListener('click', () => {
    void respondApproval(approval, 'reject', approve, reject, status);
  });
  renderTimelineItem(item, 'approval:' + approval.interruptionId);
  approvalCards.set(approval.interruptionId, { element: item, approve, reject, status, icon, title, reason, resolved: false });
}

function markApprovalCardResolved(interruptionId: string, outcome: 'approve' | 'reject' | 'resolved'): void {
  const card = approvalCards.get(interruptionId);
  if (!card) return;
  card.resolved = true;
  card.approve.disabled = true;
  card.reject.disabled = true;
  card.approve.classList.add('hidden');
  card.reject.classList.add('hidden');
  card.icon.textContent = outcome === 'reject' ? '✕' : '✓';
  card.title.textContent = outcome === 'reject'
    ? 'Approval rejected'
    : outcome === 'approve'
      ? 'Approval granted'
      : 'Approval resolved';
  card.reason.textContent = outcome === 'reject'
    ? 'Rejected by you — this tool call was not run.'
    : outcome === 'approve'
      ? 'Approved by you — this tool call was allowed to run.'
      : 'This approval has been resolved.';
  card.reason.classList.remove('hidden');
  card.status.textContent = outcome === 'approve' ? 'Approved' : outcome === 'reject' ? 'Rejected' : 'Resolved';
  card.status.className = 'approval-status resolved';
  card.element.classList.add('resolved');
  card.element.classList.toggle('approval-rejected', outcome === 'reject');
}

function syncApprovalCards(): void {
  if (!snapshot) return;
  const pending = new Set<string>();
  for (const run of snapshot.runs) {
    if (!run.approval) continue;
    pending.add(run.approval.interruptionId);
    renderApprovalCard(run.approval);
  }
  const ids = Array.from(approvalCards.keys());
  for (const id of ids) {
    if (pending.has(id)) continue;
    const card = approvalCards.get(id);
    if (card && !card.resolved) markApprovalCardResolved(id, 'resolved');
  }
}

async function respondApproval(
  approval: HarnessApproval,
  outcome: 'approve' | 'reject',
  approveButton: HTMLButtonElement,
  rejectButton: HTMLButtonElement,
  status: HTMLElement,
): Promise<void> {
  const taskId = selectedTaskId;
  if (!taskId) return;
  approveButton.disabled = true;
  rejectButton.disabled = true;
  status.textContent = outcome === 'approve' ? 'Approving…' : 'Rejecting…';
  status.className = 'approval-status';
  try {
    await api<{ ok: boolean }>('/tasks/' + encodeURIComponent(taskId) + '/approval', {
      method: 'POST',
      body: { interruptionId: approval.interruptionId, outcome },
    });
    markApprovalCardResolved(approval.interruptionId, outcome);
    showToast(outcome === 'approve' ? 'Approved — the run is resuming' : 'Tool call rejected', outcome === 'approve' ? 'success' : 'info');
    void refreshSnapshot(taskId);
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  } catch (error) {
    approveButton.disabled = false;
    rejectButton.disabled = false;
    status.textContent = 'Action failed';
    showToast('Approval failed: ' + errorMessage(error), 'error');
  }
}

/* ------------------------------ verification ------------------------------- */

function isVerificationRecord(value: unknown): value is HarnessVerificationRecord {
  const record = asRecord(value);
  if (!record) return false;
  return typeof record.id === 'string'
    && typeof record.command === 'string'
    && (record.status === 'passed' || record.status === 'failed' || record.status === 'skipped');
}

function verificationFromPayload(payload: unknown): HarnessVerificationRecord | null {
  const record = asRecord(payload);
  if (!record) return null;
  if (isVerificationRecord(record.record)) return record.record;
  if (isVerificationRecord(record)) return record;
  return null;
}

function renderVerificationCard(record: HarnessVerificationRecord): void {
  const status = record.status === 'passed' ? 'passed' : record.status === 'failed' ? 'failed' : 'skipped';
  const item = make('div', 'tl-item tl-verify tl-verify-' + status);
  const head = make('div', 'verify-head');
  head.appendChild(make('span', 'verify-icon', status === 'passed' ? '✓' : status === 'failed' ? '✕' : '–'));
  head.appendChild(make('code', 'verify-command', record.command));
  head.appendChild(make('span', 'verify-status ' + status, status));
  head.appendChild(make('span', 'verify-exit', record.exitCode === null ? 'no exit code' : 'exit ' + record.exitCode));
  head.appendChild(make('span', 'verify-duration', formatDuration(record.durationMs)));
  item.appendChild(head);
  const output = [record.stdout.trim(), record.stderr.trim()].filter((part) => part.length > 0).join('\n');
  if (output) {
    const details = make('details', 'verify-output');
    details.appendChild(make('summary', 'verify-output-summary', 'Output' + (record.truncated ? ' (truncated)' : '')));
    details.appendChild(make('pre', 'verify-output-pre', output));
    item.appendChild(details);
  }
  renderTimelineItem(item, nextKey('verify'));
}

/* ------------------------------- event apply ------------------------------- */

function innerRunEvent(payload: unknown): InnerRunEvent | null {
  const record = asRecord(payload);
  if (!record) return null;
  const nested = asRecord(record.event) ?? record;
  const type = asString(nested.type) ?? asString(nested.eventType);
  if (!type) return null;
  return { type, data: asRecord(nested.data) ?? {} };
}

function eventRunId(event: HarnessEvent): string {
  const record = asRecord(event.payload);
  return event.runId ?? (record ? asString(record.runId) : undefined) ?? '';
}

function taskFromPayload(payload: unknown): TaskPatch | null {
  const record = asRecord(payload);
  if (!record) return null;
  const source = asRecord(record.task) ?? record;
  if (!source) return null;
  const id = asString(source.id);
  if (!id) return null;
  const patch: TaskPatch = { id };
  const status = asTaskStatus(source.status);
  if (status) patch.status = status;
  const title = asString(source.title);
  if (title !== undefined) patch.title = title;
  const updatedAt = asString(source.updatedAt);
  if (updatedAt) patch.updatedAt = updatedAt;
  const lastError = source.lastError;
  if (typeof lastError === 'string') patch.lastError = lastError;
  else if (lastError === null) patch.lastError = null;
  const verificationStatus = asVerificationStatus(source.verificationStatus);
  if (verificationStatus) patch.verificationStatus = verificationStatus;
  const currentRunId = asString(source.currentRunId);
  if (currentRunId) patch.currentRunId = currentRunId;
  const model = asString(source.model);
  if (model) patch.model = model;
  const permissionMode = asPermissionMode(source.permissionMode);
  if (permissionMode) patch.permissionMode = permissionMode;
  return patch;
}

function taskFieldsFromPatch(patch: TaskPatch): Partial<HarnessTask> {
  const fields: Partial<HarnessTask> = {};
  if (patch.status !== undefined) fields.status = patch.status;
  if (patch.title !== undefined) fields.title = patch.title;
  if (patch.updatedAt !== undefined) fields.updatedAt = patch.updatedAt;
  if (patch.lastError !== undefined) fields.lastError = patch.lastError ?? undefined;
  if (patch.verificationStatus !== undefined) fields.verificationStatus = patch.verificationStatus;
  if (patch.currentRunId !== undefined) fields.currentRunId = patch.currentRunId;
  if (patch.model !== undefined) fields.model = patch.model;
  if (patch.permissionMode !== undefined) fields.permissionMode = patch.permissionMode;
  return fields;
}

function mergeTaskPatch(patch: TaskPatch): void {
  const fields = taskFieldsFromPatch(patch);
  if (snapshot && snapshot.task.id === patch.id) {
    snapshot.task = { ...snapshot.task, ...fields };
    renderChrome();
  }
  if (harnessState) {
    harnessState = {
      ...harnessState,
      tasks: harnessState.tasks.map((task) => (task.id === patch.id ? { ...task, ...fields } : task)),
    };
    renderTaskList();
  }
}

function setTaskStatus(status: HarnessTaskStatus): void {
  if (!snapshot) return;
  if (snapshot.task.status === status) return;
  const taskId = snapshot.task.id;
  snapshot.task = { ...snapshot.task, status };
  if (harnessState) {
    harnessState = {
      ...harnessState,
      tasks: harnessState.tasks.map((task) => (task.id === taskId ? { ...task, status } : task)),
    };
  }
  renderChrome();
  renderTaskList();
}

function applyInnerRunEvent(inner: InnerRunEvent, event: HarnessEvent, live: boolean): void {
  const data = inner.data;
  const runId = eventRunId(event);
  switch (inner.type) {
    case 'model.text.delta': {
      const delta = asString(data.delta) ?? asString(data.text) ?? '';
      if (delta) appendAssistantDelta(runId, delta);
      return;
    }
    case 'model.reasoning.delta': {
      const delta = asString(data.delta) ?? '';
      if (delta) appendReasoningDelta(runId, delta);
      return;
    }
    case 'tool.started':
      handleToolStarted(data);
      return;
    case 'tool.completed':
      handleToolFinished(data, false);
      return;
    case 'tool.failed':
      handleToolFinished(data, true);
      return;
    case 'tool.rejected':
      handleToolRejected(data);
      return;
    case 'run.completed': {
      commitStreams();
      setRunStatusLocal(runId || null, 'completed');
      if (markTerminal(runId || null, 'completed')) renderTerminalNote('completed', runId || null, data);
      if (live) {
        scheduleSnapshotRefresh();
        scheduleStateRefresh();
      }
      return;
    }
    case 'run.failed': {
      commitStreams();
      setRunStatusLocal(runId || null, 'failed');
      if (markTerminal(runId || null, 'failed')) renderTerminalNote('failed', runId || null, data);
      if (live) {
        scheduleSnapshotRefresh();
        scheduleStateRefresh();
      }
      return;
    }
    case 'run.interrupted': {
      /* The task service emits its own run.waiting_approval / run.interrupted
         event after the runtime settles, including the reason and approval,
         so the outer event is the only one rendered here. */
      commitStreams();
      if (live) {
        scheduleSnapshotRefresh();
        scheduleStateRefresh();
      }
      return;
    }
    case 'run.cancelled': {
      commitStreams();
      setRunStatusLocal(runId || null, 'cancelled');
      if (markTerminal(runId || null, 'cancelled')) renderTerminalNote('cancelled', runId || null, data);
      if (live) {
        scheduleSnapshotRefresh();
        scheduleStateRefresh();
      }
      return;
    }
    default:
      return;
  }
}

function applyEvent(event: HarnessEvent, live: boolean): void {
  switch (event.type) {
    case 'task.created': {
      const patch = taskFromPayload(event.payload);
      if (patch && selectedTaskId !== null && patch.id !== selectedTaskId) break;
      if (patch && live) mergeTaskPatch(patch);
      if (!live && patch && patch.id === selectedTaskId) break;
      renderNote('Task created' + (patch && patch.title ? ': ' + patch.title : ''));
      break;
    }
    case 'task.updated': {
      const patch = taskFromPayload(event.payload);
      if (!patch) break;
      if (live) mergeTaskPatch(patch);
      break;
    }
    case 'run.started':
    case 'run.resumed': {
      commitStreams();
      renderRunDivider(event, event.type === 'run.resumed');
      if (live) setTaskStatus('running');
      break;
    }
    case 'run.event': {
      const inner = innerRunEvent(event.payload);
      if (inner) applyInnerRunEvent(inner, event, live);
      break;
    }
    case 'run.waiting_approval': {
      commitStreams();
      if (live) setTaskStatus('waiting_approval');
      const approval = approvalFromPayload(event.payload);
      setRunStatusLocal(event.runId ?? (approval ? approval.runId : null), 'waiting_approval');
      if (approval) renderApprovalCard(approval);
      else syncApprovalCards();
      break;
    }
    case 'approval.resolved': {
      const interruptionId = approvalIdFromPayload(event.payload);
      const record = asRecord(event.payload);
      const outcome = record ? asString(record.outcome) : undefined;
      if (interruptionId) {
        if (outcome === 'approve' || outcome === 'reject') markApprovalCardResolved(interruptionId, outcome);
        else markApprovalCardResolved(interruptionId, 'resolved');
      }
      break;
    }
    case 'run.interrupted': {
      commitStreams();
      setRunStatusLocal(event.runId ?? null, 'interrupted');
      if (live) {
        setTaskStatus('interrupted');
        renderNoteWithAction('Run interrupted — resume to continue this session.', 'Resume', () => doResume());
      } else {
        renderNote('Run interrupted');
      }
      break;
    }
    case 'run.completed': {
      commitStreams();
      setRunStatusLocal(event.runId ?? null, 'completed');
      if (markTerminal(event.runId ?? null, 'completed')) renderTerminalNote('completed', event.runId ?? null, runScopedPayload(event.payload));
      break;
    }
    case 'run.failed': {
      commitStreams();
      setRunStatusLocal(event.runId ?? null, 'failed');
      if (markTerminal(event.runId ?? null, 'failed')) renderTerminalNote('failed', event.runId ?? null, runScopedPayload(event.payload));
      break;
    }
    case 'run.cancelled': {
      commitStreams();
      setRunStatusLocal(event.runId ?? null, 'cancelled');
      if (markTerminal(event.runId ?? null, 'cancelled')) renderTerminalNote('cancelled', event.runId ?? null, runScopedPayload(event.payload));
      break;
    }
    case 'verification.started': {
      const record = asRecord(event.payload);
      const commands = record && Array.isArray(record.commands) ? record.commands.length : 0;
      renderNote('Verification started' + (commands > 0 ? ' · ' + commands + ' command' + (commands === 1 ? '' : 's') : ''));
      break;
    }
    case 'verification.record': {
      const record = verificationFromPayload(event.payload);
      if (record) renderVerificationCard(record);
      else renderNote('Verification record received');
      break;
    }
    case 'verification.completed': {
      const record = asRecord(event.payload);
      const passed = record ? asBoolean(record.passed) : undefined;
      renderNote('Verification ' + (passed === true ? 'passed' : passed === false ? 'failed' : 'completed'));
      break;
    }
    case 'task.completed': {
      const patch = taskFromPayload(event.payload);
      if (live) {
        if (patch) mergeTaskPatch(patch);
        setTaskStatus('completed');
      }
      renderNote('Task completed');
      break;
    }
    case 'task.review': {
      const patch = taskFromPayload(event.payload);
      if (live) {
        if (patch) mergeTaskPatch(patch);
        setTaskStatus('waiting_review');
      }
      renderNote('Result ready for review');
      break;
    }
    case 'diff.updated':
      renderNote('Diff updated');
      if (drawerOpen && drawerTab === 'diff') void loadDrawerData();
      break;
    case 'recovery.detected': {
      const patch = taskFromPayload(event.payload);
      const record = asRecord(event.payload);
      const resumable = record ? asBoolean(record.resumable) : undefined;
      if (live) {
        if (patch) mergeTaskPatch(patch);
        if (resumable === false) {
          setTaskStatus('failed');
          renderErrorCard('Run could not be recovered', 'The Harness process restarted and no resumable checkpoint was found. Retry the task.');
        } else {
          setTaskStatus('interrupted');
          renderNoteWithAction('Recovered an unfinished run after a restart.', 'Resume', () => doResume());
        }
      } else {
        renderNote('Recovered an unfinished run after a restart.');
      }
      break;
    }
    case 'error': {
      const record = asRecord(event.payload);
      const message = record ? (errorText(record.error) || errorText(record.message) || jsonText(record)) : errorText(event.payload);
      renderErrorCard('Harness error', message || 'The Harness server reported an error.');
      break;
    }
    default:
      renderNote('Unsupported event: ' + event.type, 'unknown');
      break;
  }
  if (live && LIVE_REFRESH_TYPES.has(event.type)) {
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  }
  if (live && AUTHORITATIVE_REFRESH_TYPES.has(event.type) && selectedTaskId !== null) {
    /* Terminal and approval transitions must replace any stale optimistic UI. */
    void refreshSnapshot(selectedTaskId);
  }
}

function ingestReplayEvent(event: HarnessEvent): void {
  if (event.seq <= 0) return;
  if (seenEventSeq.has(event.seq)) return;
  seenEventSeq.add(event.seq);
  lastEventSeq = Math.max(lastEventSeq, event.seq);
  taskEvents.push(event);
  applyEvent(event, false);
}

function ingestLiveEvent(event: HarnessEvent): void {
  if (event.seq <= 0) return;
  if (seenEventSeq.has(event.seq)) return;
  if (selectedTaskId !== null && event.taskId !== selectedTaskId) return;
  seenEventSeq.add(event.seq);
  lastEventSeq = Math.max(lastEventSeq, event.seq);
  taskEvents.push(event);
  applyEvent(event, true);
}

function parseHarnessEvent(value: unknown): HarnessEvent | null {
  const record = asRecord(value);
  if (!record) return null;
  const taskId = asString(record.taskId);
  const type = asString(record.type);
  const seq = asNumber(record.seq);
  if (!taskId || !type || seq === undefined) return null;
  const sessionId = asString(record.sessionId) ?? snapshot?.session.id ?? '';
  const event: HarnessEvent = {
    schemaVersion: 1,
    sessionId,
    taskId,
    seq,
    eventSeq: asNumber(record.eventSeq) ?? seq,
    type,
    payload: record.payload,
    at: asString(record.at) ?? new Date().toISOString(),
  };
  const attempt = asNumber(record.attempt);
  if (attempt !== undefined) event.attempt = attempt;
  const runId = asString(record.runId);
  if (runId) event.runId = runId;
  return event;
}

/* -------------------------------- snapshot --------------------------------- */

function mergeSnapshotTaskIntoState(): void {
  if (!snapshot || !harnessState) return;
  const task = snapshot.task;
  const exists = harnessState.tasks.some((candidate) => candidate.id === task.id);
  harnessState = {
    ...harnessState,
    tasks: exists
      ? harnessState.tasks.map((candidate) => (candidate.id === task.id ? task : candidate))
      : [task, ...harnessState.tasks],
  };
}

async function refreshSnapshot(taskId: string): Promise<void> {
  const generation = ++snapshotRequestGeneration;
  try {
    const data = await api<HarnessTaskSnapshot>('/tasks/' + encodeURIComponent(taskId));
    if (generation !== snapshotRequestGeneration || selectedTaskId !== taskId) return;
    snapshot = data;
    mergeSnapshotTaskIntoState();
    syncApprovalCards();
    syncRunInputs();
    syncRunStatuses();
    renderChrome();
    renderTaskList();
    updateDrawerAfterSnapshot();
  } catch (error) {
    if (generation === snapshotRequestGeneration) {
      showToast('Could not refresh task: ' + errorMessage(error), 'error');
    }
  }
}

function scheduleSnapshotRefresh(): void {
  const taskId = selectedTaskId;
  if (!taskId) return;
  if (snapshotRefreshTimer !== null) window.clearTimeout(snapshotRefreshTimer);
  snapshotRefreshTimer = window.setTimeout(() => {
    snapshotRefreshTimer = null;
    void refreshSnapshot(taskId);
  }, 300);
}

function clearSnapshotRefreshTimer(): void {
  if (snapshotRefreshTimer !== null) {
    window.clearTimeout(snapshotRefreshTimer);
    snapshotRefreshTimer = null;
  }
}

function applyState(next: HarnessState): void {
  harnessState = next;
  if (!preferredModel) preferredModel = next.defaultModel || next.model || '';
  renderRail();
  renderTaskList();
  renderTaskMeta();
  renderModelSelects(true);
}

function scheduleStateRefresh(): void {
  if (stateRefreshTimer !== null) return;
  stateRefreshTimer = window.setTimeout(() => {
    stateRefreshTimer = null;
    void refreshStateQuiet();
  }, 400);
}

async function refreshStateQuiet(): Promise<void> {
  try {
    const next = await api<HarnessState>('/state');
    applyState(next);
    renderChrome();
    const current = selectedTaskId;
    if (current && !next.tasks.some((task) => task.id === current)) {
      void activateTask(null);
    }
  } catch {
    /* state refresh is best effort; the SSE connection reports its own health */
  }
}

function chooseInitialTask(state: HarnessState): string | null {
  const active = state.activeTaskId;
  if (active && state.tasks.some((task) => task.id === active)) return active;
  const first = state.tasks[0];
  return first ? first.id : null;
}

/* --------------------------------- stream ---------------------------------- */

function ingestStreamMessage(raw: string): void {
  const event = parseHarnessEvent(parseJsonValue(raw));
  if (!event) return;
  if (selectedTaskId !== null && event.taskId !== selectedTaskId) return;
  ingestLiveEvent(event);
}

function openStream(taskId: string, generation: number): void {
  if (generation !== streamGeneration) return;
  if (typeof EventSource === 'undefined') {
    setConnection('offline', 'Streaming unsupported');
    return;
  }
  clearReconnectTimer();
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (lastEventSeq > 0) params.set('after', String(lastEventSeq));
  const url = API_BASE + '/tasks/' + encodeURIComponent(taskId) + '/stream?' + params.toString();
  let source: EventSource;
  try {
    source = new EventSource(url);
  } catch (error) {
    setConnection('reconnecting');
    scheduleReconnect(taskId, generation);
    return;
  }
  stream = source;
  setConnection(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');
  source.addEventListener('harness', (rawEvent) => {
    if (generation !== streamGeneration) return;
    const message = rawEvent as MessageEvent<string>;
    ingestStreamMessage(message.data);
  });
  source.onmessage = (rawEvent) => {
    if (generation !== streamGeneration) return;
    ingestStreamMessage((rawEvent as MessageEvent<string>).data);
  };
  source.addEventListener('ping', () => {
    if (generation !== streamGeneration) return;
    setConnection('live');
  });
  source.onopen = () => {
    if (generation !== streamGeneration) return;
    reconnectAttempt = 0;
    setConnection('live');
    void catchUp();
  };
  source.onerror = () => {
    if (generation !== streamGeneration) return;
    source.close();
    if (stream === source) stream = null;
    scheduleReconnect(taskId, generation);
  };
}

function connectStream(taskId: string): void {
  closeStream();
  streamGeneration += 1;
  streamTaskId = taskId;
  reconnectAttempt = 0;
  openStream(taskId, streamGeneration);
}

function ensureStream(taskId: string): void {
  if (stream && streamTaskId === taskId) return;
  connectStream(taskId);
}

function closeStream(): void {
  streamGeneration += 1;
  streamTaskId = null;
  clearReconnectTimer();
  if (stream) {
    stream.close();
    stream = null;
  }
  reconnectAttempt = 0;
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function scheduleReconnect(taskId: string, generation: number): void {
  if (generation !== streamGeneration) return;
  reconnectAttempt += 1;
  if (reconnectAttempt >= 4) setConnection('offline', 'Offline — retrying');
  else setConnection('reconnecting');
  clearReconnectTimer();
  const delay = Math.min(8000, 500 * Math.pow(2, Math.min(reconnectAttempt - 1, 4)));
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (generation !== streamGeneration || selectedTaskId !== taskId) return;
    void catchUp().then(() => {
      if (generation === streamGeneration) openStream(taskId, generation);
    });
  }, delay);
}

async function catchUp(): Promise<void> {
  const taskId = selectedTaskId;
  if (!taskId || catchUpInFlight) return;
  const generation = streamGeneration;
  const since = lastEventSeq;
  catchUpInFlight = true;
  try {
    const events = await fetchTaskEvents(taskId, since);
    if (generation !== streamGeneration || selectedTaskId !== taskId) return;
    for (const event of events) ingestLiveEvent(event);
  } catch {
    /* the stream reconnect loop is the source of truth for connection health */
  } finally {
    catchUpInFlight = false;
  }
}

/* ------------------------------ task lifecycle ----------------------------- */

async function activateTask(taskId: string | null): Promise<void> {
  if (taskId !== null && taskId === selectedTaskId && snapshot && snapshot.task.id === taskId) {
    renderChrome();
    return;
  }
  const generation = ++activeTaskLoadGeneration;
  closeStream();
  clearSnapshotRefreshTimer();
  selectedTaskId = taskId;
  snapshot = null;
  taskLoadFailed = false;
  taskEvents = [];
  seenEventSeq.clear();
  lastEventSeq = 0;
  drawerData = emptyDrawerData();
  drawerLoadToken += 1;
  restoreCheckpointId = null;
  resetTimeline();
  renderChrome();
  renderTaskList(true);
  if (drawerOpen) {
    renderDrawerHeader();
    renderDrawerTabs();
    renderDrawerBody();
  }
  if (!taskId) {
    if (drawerOpen) toggleDrawer(false);
    showTimelineEmpty('No task selected', 'Create a task to start the Harness agent, or pick one from the left.');
    setConnection('idle');
    return;
  }
  showTimelineEmpty('Loading task…', 'Fetching the event timeline and latest run state.');
  setConnection('connecting');
  try {
    const data = await api<HarnessTaskSnapshot>('/tasks/' + encodeURIComponent(taskId));
    if (generation !== activeTaskLoadGeneration || selectedTaskId !== taskId) return;
    snapshot = data;
    preferredModel = data.task.model || harnessState?.defaultModel || '';
    mergeSnapshotTaskIntoState();
    resetTimeline();
    renderGoalCard(data.task);
    if (data.eventsTruncated) renderNote('Earlier events are omitted from this snapshot. New events will continue from the latest sequence.');
    const sortedEvents = [...data.events].sort((left, right) => left.seq - right.seq);
    for (const event of sortedEvents) ingestReplayEvent(event);
    syncApprovalCards();
    syncRunInputs();
    syncRunStatuses();
    renderChrome();
    renderTaskList(true);
    if (timelineEntries.length === 0) {
      showTimelineEmpty('No activity yet', 'Describe a run below and press Start run.');
    } else {
      hideTimelineEmpty();
    }
    connectStream(taskId);
    if (drawerOpen) {
      drawerData = emptyDrawerData();
      void loadDrawerData();
    } else {
      updateDrawerAfterSnapshot();
    }
  } catch (error) {
    if (generation !== activeTaskLoadGeneration || selectedTaskId !== taskId) return;
    taskLoadFailed = true;
    setConnection('offline');
    showTimelineEmpty('Could not load task', errorMessage(error));
    showToast('Could not load task: ' + errorMessage(error), 'error');
    renderChrome();
  }
}

async function performAction(label: string, work: () => Promise<void>): Promise<boolean> {
  if (actionPending > 0) {
    showToast('Another action is still in progress', 'info');
    return false;
  }
  actionPending += 1;
  renderChrome();
  try {
    await work();
    return true;
  } catch (error) {
    showToast(label + ' failed: ' + errorMessage(error), 'error');
    return false;
  } finally {
    actionPending -= 1;
    renderChrome();
  }
}

function rememberStartedRun(accepted: HarnessRunAccepted, input: string): void {
  localRunInputs.set(accepted.runId, input);
  localRunAttempts.set(accepted.runId, accepted.attempt);
}

function autoGrowComposer(): void {
  const input = dom.composerInput;
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 200) + 'px';
}

async function onSend(): Promise<void> {
  const text = dom.composerInput.value.trim();
  if (!selectedTaskId) {
    if (!text) {
      openNewTaskModal();
      return;
    }
    const created = await createAndStart({
      goal: text,
      permissionMode: defaultPermissionMode(),
      model: dom.modelSelect.value || currentModelSelection(),
      verificationCommands: [],
      verificationRequired: false,
    });
    if (created) {
      dom.composerInput.value = '';
      autoGrowComposer();
      updateComposerState();
    }
    return;
  }
  const taskId = selectedTaskId;
  if (!snapshot || snapshot.task.id !== taskId) return;
  const status = asTaskStatus(snapshot.task.status);
  if (isTaskActive(status)) {
    showToast('The agent is still running. Stop it before sending another message.', 'info');
    return;
  }
  if (status === 'interrupted') {
    showToast('Resume the interrupted run before starting another one.', 'info');
    return;
  }
  await performAction(text ? 'Send' : 'Start run', async () => {
    const model = currentModelSelection();
    const accepted = await api<HarnessRunAccepted>('/tasks/' + encodeURIComponent(taskId) + '/runs', {
      method: 'POST',
      body: { ...(text ? { input: text } : {}), ...(model ? { model } : {}) },
    });
    rememberStartedRun(accepted, text);
    if (text) {
      dom.composerInput.value = '';
      autoGrowComposer();
      updateComposerState();
    }
    ensureStream(taskId);
    showToast(text ? 'Message sent' : 'Run started', 'success');
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  });
}

async function createAndStart(input: CreateTaskInput): Promise<boolean> {
  return performAction('Create task', async () => {
    const body: HarnessCreateTaskRequest = {
      goal: input.goal,
      permissionMode: input.permissionMode,
    };
    if (input.title) body.title = input.title;
    if (input.model) body.model = input.model;
    if (input.verificationCommands.length > 0) {
      body.verificationCommands = input.verificationCommands;
      body.verificationRequired = input.verificationRequired;
    }
    const created = await api<HarnessTask>('/tasks', { method: 'POST', body });
    await refreshStateQuiet();
    await activateTask(created.id);
    try {
      const accepted = await api<HarnessRunAccepted>('/tasks/' + encodeURIComponent(created.id) + '/runs', {
        method: 'POST',
        body: {},
      });
      rememberStartedRun(accepted, '');
      showToast('Task created — first run started', 'success');
      scheduleSnapshotRefresh();
      scheduleStateRefresh();
    } catch (error) {
      showToast('Task created, but the first run did not start: ' + errorMessage(error), 'error');
    }
  });
}

function doStop(): void {
  const taskId = selectedTaskId;
  if (!taskId) return;
  void performAction('Stop', async () => {
    await api<{ ok: boolean }>('/tasks/' + encodeURIComponent(taskId) + '/cancel', { method: 'POST' });
    showToast('Cancellation requested', 'info');
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  });
}

function doRetry(): void {
  const taskId = selectedTaskId;
  if (!taskId) return;
  void performAction('Retry', async () => {
    const model = currentModelSelection();
    const accepted = await api<HarnessRunAccepted>('/tasks/' + encodeURIComponent(taskId) + '/retry', {
      method: 'POST',
      body: model ? { model } : {},
    });
    rememberStartedRun(accepted, '');
    ensureStream(taskId);
    showToast('Retry started (attempt ' + accepted.attempt + ')', 'success');
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  });
}

function doResume(): void {
  const taskId = selectedTaskId;
  if (!taskId) return;
  void performAction('Resume', async () => {
    const accepted = await api<HarnessRunAccepted>('/tasks/' + encodeURIComponent(taskId) + '/resume', { method: 'POST' });
    rememberStartedRun(accepted, '');
    ensureStream(taskId);
    showToast('Resuming run (attempt ' + accepted.attempt + ')', 'success');
    scheduleSnapshotRefresh();
    scheduleStateRefresh();
  });
}

function doAccept(): void {
  const taskId = selectedTaskId;
  if (!taskId) return;
  void performAction('Accept', async () => {
    const payload = await api<unknown>('/tasks/' + encodeURIComponent(taskId) + '/accept', { method: 'POST' });
    const accepted = unwrapTask(payload);
    if (!accepted) throw new Error('The server returned an unexpected accept response.');
    if (snapshot && snapshot.task.id === accepted.id) snapshot.task = accepted;
    mergeSnapshotTaskIntoState();
    const acceptedStatus = asTaskStatus(accepted.status);
    mergeTaskPatch(acceptedStatus ? { id: accepted.id, status: acceptedStatus } : { id: accepted.id });
    showToast('Task accepted', 'success');
    await refreshSnapshot(taskId);
    scheduleStateRefresh();
  });
}

async function copyWorkspacePath(): Promise<void> {
  const workspace = harnessState?.workspace ?? snapshot?.task.workspace ?? '';
  if (!workspace) {
    showToast('No workspace path available yet', 'info');
    return;
  }
  try {
    if (!navigator.clipboard) throw new Error('Clipboard API unavailable');
    await navigator.clipboard.writeText(workspace);
    showToast('Workspace path copied', 'success');
  } catch (error) {
    showToast('Copy failed: ' + errorMessage(error), 'error');
  }
}

/* ---------------------------------- modal ---------------------------------- */

function setModalError(message: string | null): void {
  if (!message) {
    dom.modalError.textContent = '';
    dom.modalError.classList.add('hidden');
    return;
  }
  dom.modalError.textContent = message;
  dom.modalError.classList.remove('hidden');
}

function setModalBusy(busy: boolean): void {
  dom.modalCreateBtn.disabled = busy;
  dom.modalCancelBtn.disabled = busy;
  dom.modalCloseBtn.disabled = busy;
  dom.modalCreateBtn.textContent = busy ? 'Creating…' : 'Create & start';
}

function openNewTaskModal(prefillGoal?: string): void {
  if (actionPending > 0) return;
  modalReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dom.goalInput.value = prefillGoal ?? dom.composerInput.value.trim();
  dom.titleInput.value = '';
  dom.commandsInput.value = '';
  dom.requiredInput.checked = false;
  dom.permissionSelect.value = defaultPermissionMode();
  fillModelSelect(dom.taskModelSelect, currentModelSelection());
  setModalError(null);
  setModalBusy(false);
  dom.modalScrim.classList.remove('hidden');
  dom.app.setAttribute('inert', '');
  dom.goalInput.focus();
  const length = dom.goalInput.value.length;
  dom.goalInput.setSelectionRange(length, length);
}

function closeNewTaskModal(): void {
  if (dom.modalScrim.classList.contains('hidden')) return;
  dom.modalScrim.classList.add('hidden');
  dom.app.removeAttribute('inert');
  if (modalReturnFocus && document.contains(modalReturnFocus)) modalReturnFocus.focus();
  modalReturnFocus = null;
}

async function submitNewTask(event: Event): Promise<void> {
  event.preventDefault();
  const goal = dom.goalInput.value.trim();
  if (!goal) {
    setModalError('Describe the task goal first.');
    dom.goalInput.focus();
    return;
  }
  const commands = dom.commandsInput.value
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const permissionMode = asPermissionMode(dom.permissionSelect.value) ?? defaultPermissionMode();
  const title = dom.titleInput.value.trim();
  const model = dom.taskModelSelect.value || currentModelSelection();
  setModalError(null);
  setModalBusy(true);
  const input: CreateTaskInput = {
    goal,
    permissionMode,
    ...(model ? { model } : {}),
    verificationCommands: commands,
    verificationRequired: dom.requiredInput.checked,
  };
  if (title) input.title = title;
  const created = await createAndStart(input);
  setModalBusy(false);
  if (created) closeNewTaskModal();
  else setModalError('Could not create the task. Check the notification and try again.');
}

/* ---------------------------------- drawer --------------------------------- */

function emptyDrawer(message: string, hint: string): void {
  const wrapper = make('div', 'drawer-empty');
  wrapper.appendChild(make('div', 'drawer-empty-title', message));
  wrapper.appendChild(make('div', '', hint));
  dom.drawerBody.appendChild(wrapper);
}

function drawerLoading(message: string): void {
  const wrapper = make('div', 'drawer-empty');
  wrapper.appendChild(make('div', 'skeleton sk-row'));
  wrapper.appendChild(make('div', 'drawer-empty-title', message));
  dom.drawerBody.appendChild(wrapper);
}

function drawerError(message: string): void {
  const wrapper = make('div', 'drawer-error');
  wrapper.appendChild(document.createTextNode(message));
  const retry = make('button', 'btn tiny', 'Retry');
  retry.type = 'button';
  retry.dataset.action = 'reload-drawer';
  wrapper.appendChild(retry);
  dom.drawerBody.appendChild(wrapper);
}

function toggleDrawer(forceOpen?: boolean): void {
  const open = forceOpen ?? !drawerOpen;
  if (open && !snapshot) return;
  drawerOpen = open;
  dom.app.classList.toggle('drawer-open', open);
  dom.drawer.classList.toggle('hidden', !open);
  dom.reviewBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) {
    drawerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    renderDrawerHeader();
    renderDrawerTabs();
    setDrawerTab(drawerTab);
    dom.drawerCloseBtn.focus();
    void loadDrawerData();
  } else {
    if (drawerReturnFocus && document.contains(drawerReturnFocus)) drawerReturnFocus.focus();
    drawerReturnFocus = null;
  }
}

function setDrawerTab(tab: ViewTab): void {
  drawerTab = tab;
  const tabs = dom.drawerTabs.querySelectorAll<HTMLButtonElement>('button[data-tab]');
  tabs.forEach((button) => {
    const active = button.dataset.tab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  renderDrawerBody();
}

function renderDrawerHeader(): void {
  const task = snapshot?.task ?? null;
  dom.drawerSub.textContent = task ? truncateText(task.title || task.goal, 56) : 'No task';
  dom.drawerRefreshBtn.disabled = !task;
}

function collectVerificationRecords(): HarnessVerificationRecord[] {
  const records = new Map<string, HarnessVerificationRecord>();
  if (snapshot) {
    for (const run of snapshot.runs) {
      for (const record of run.verification ?? []) records.set(record.id, record);
    }
  }
  for (const event of taskEvents) {
    if (event.type !== 'verification.record') continue;
    const record = verificationFromPayload(event.payload);
    if (record) records.set(record.id, record);
  }
  return Array.from(records.values()).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
}

function findTabButton(tab: ViewTab): HTMLButtonElement | null {
  return dom.drawerTabs.querySelector<HTMLButtonElement>('button[data-tab="' + tab + '"]');
}

function renderDrawerTabs(): void {
  const records = snapshot ? collectVerificationRecords() : [];
  const failedVerification = Boolean(
    snapshot && (snapshot.task.verificationStatus === 'failed' || records.some((record) => record.status === 'failed')),
  );
  const diffCount = drawerData.diff && drawerData.diff.available ? drawerData.diff.files.length : null;
  const entries: Array<{ tab: ViewTab; label: string; count: number | null; failure: boolean }> = [
    { tab: 'diff', label: 'Diff', count: diffCount, failure: false },
    { tab: 'checkpoints', label: 'Checkpoints', count: drawerData.checkpoints ? drawerData.checkpoints.length : null, failure: false },
    { tab: 'verification', label: 'Verification', count: snapshot ? records.length : null, failure: failedVerification },
    { tab: 'runs', label: 'Runs', count: snapshot ? snapshot.runs.length : null, failure: false },
  ];
  for (const entry of entries) {
    const button = findTabButton(entry.tab);
    if (!button) continue;
    button.textContent = '';
    button.appendChild(document.createTextNode(entry.label));
    if (entry.count !== null) button.appendChild(make('span', 'tab-count', String(entry.count)));
    button.classList.toggle('has-failure', entry.failure);
  }
}

function updateDrawerAfterSnapshot(): void {
  if (!drawerOpen || drawerData.loading) return;
  renderDrawerHeader();
  renderDrawerTabs();
  if (drawerTab === 'runs' || drawerTab === 'verification') renderDrawerBody();
}

async function loadDrawerData(): Promise<void> {
  const taskId = selectedTaskId;
  if (!taskId) return;
  const generation = ++drawerLoadToken;
  drawerData = { loading: true, diff: null, checkpoints: null, diffError: null, checkpointsError: null };
  renderDrawerHeader();
  renderDrawerTabs();
  renderDrawerBody();
  const diffPromise = settle(api<HarnessDiff>('/tasks/' + encodeURIComponent(taskId) + '/diff'));
  const checkpointsPromise = settle(fetchTaskCheckpoints(taskId));
  const snapshotPromise = settle(refreshSnapshot(taskId));
  const [diffResult, checkpointsResult] = await Promise.all([diffPromise, checkpointsPromise, snapshotPromise]);
  if (generation !== drawerLoadToken || selectedTaskId !== taskId) return;
  drawerData = {
    loading: false,
    diff: diffResult.ok ? diffResult.value : null,
    checkpoints: checkpointsResult.ok ? checkpointsResult.value : null,
    diffError: diffResult.ok ? null : diffResult.error,
    checkpointsError: checkpointsResult.ok ? null : checkpointsResult.error,
  };
  renderDrawerHeader();
  renderDrawerTabs();
  renderDrawerBody();
  updateReviewDot();
}

function renderDrawerBody(): void {
  dom.drawerBody.replaceChildren();
  if (!snapshot || !selectedTaskId) {
    emptyDrawer('No task selected', 'Pick a task to review its diff, checkpoints, verification and runs.');
    return;
  }
  renderDrawerHeader();
  if (drawerTab === 'diff') {
    renderDiffPanel();
    return;
  }
  if (drawerTab === 'checkpoints') {
    renderCheckpointsPanel();
    return;
  }
  if (drawerTab === 'verification') {
    renderVerificationPanel();
    return;
  }
  renderRunsPanel();
}

function patchLineClass(line: string): string {
  if (line.startsWith('diff --git') || line.startsWith('+++') || line.startsWith('---')) return 'diff-file-head';
  if (line.startsWith('@@')) return 'diff-hunk';
  if (line.startsWith('+')) return 'diff-add';
  if (line.startsWith('-')) return 'diff-del';
  return '';
}

function diffStatusCode(status: string): string {
  const first = status.trim().charAt(0).toUpperCase();
  if (first === 'A') return 'status-added';
  if (first === 'D') return 'status-deleted';
  if (first === 'M' || first === 'R') return 'status-modified';
  return 'status-unknown';
}

function renderPatch(patch: string): void {
  const pre = make('pre', 'diff-patch');
  const lines = patch.split('\n');
  const shown = Math.min(lines.length, MAX_PATCH_LINES);
  const fragment = document.createDocumentFragment();
  for (let index = 0; index < shown; index += 1) {
    const line = lines[index] ?? '';
    const span = make('span', patchLineClass(line), line.length > 0 ? line : ' ');
    fragment.appendChild(span);
  }
  pre.appendChild(fragment);
  dom.drawerBody.appendChild(pre);
  if (lines.length > shown) {
    dom.drawerBody.appendChild(make('p', 'diff-truncated',
      'Showing the first ' + shown.toLocaleString() + ' of ' + lines.length.toLocaleString() + ' patch lines.'));
  }
}

function renderDiffPanel(): void {
  if (drawerData.loading) {
    drawerLoading('Loading diff…');
    return;
  }
  if (drawerData.diffError) {
    drawerError(drawerData.diffError);
    return;
  }
  const diff = drawerData.diff;
  if (!diff || !diff.available) {
    emptyDrawer('No diff available', diff?.note || 'The diff appears after the agent edits files in the workspace.');
    return;
  }
  const meta = make('div', 'diff-meta');
  meta.appendChild(make('span', 'chip', diff.source));
  meta.appendChild(make('span', '', diff.files.length + ' file' + (diff.files.length === 1 ? '' : 's')));
  meta.appendChild(make('span', '', 'computed ' + relativeTime(diff.computedAt)));
  dom.drawerBody.appendChild(meta);
  if (diff.note) dom.drawerBody.appendChild(make('p', 'diff-note', diff.note));
  dom.drawerBody.appendChild(make('div', 'section-label', 'Changed files'));
  if (diff.files.length === 0) {
    dom.drawerBody.appendChild(make('p', 'diff-note', 'No changed files were reported.'));
  } else {
    const fileList = make('div', 'diff-files');
    for (const file of diff.files) {
      const status = (file.status || '?').trim() || '?';
      const row = make('div', 'diff-file');
      row.appendChild(make('span', 'diff-status ' + diffStatusCode(status), status.slice(0, 2)));
      row.appendChild(make('span', 'diff-path', file.path || '(unnamed file)'));
      const stats: string[] = [];
      if (file.additions !== undefined) stats.push('+' + file.additions);
      if (file.deletions !== undefined) stats.push('-' + file.deletions);
      row.appendChild(make('span', 'diff-stats', stats.join(' ')));
      fileList.appendChild(row);
    }
    dom.drawerBody.appendChild(fileList);
  }
  if (diff.patch) {
    dom.drawerBody.appendChild(make('div', 'section-label', 'Patch'));
    renderPatch(diff.patch);
  } else {
    dom.drawerBody.appendChild(make('p', 'diff-note', 'No textual patch is available for this change.'));
  }
  if (diff.truncated) {
    dom.drawerBody.appendChild(make('p', 'diff-truncated', 'The patch was truncated by the server.'));
  }
}

function renderCheckpointItem(checkpoint: HarnessCheckpointSummary): HTMLElement {
  const item = make('div', 'cp-item');
  const head = make('div', 'cp-head');
  head.appendChild(make('span', 'cp-label', checkpoint.label || checkpoint.id));
  const status = checkpoint.status;
  head.appendChild(make('span', 'cp-status ' + status, status));
  head.appendChild(make('span', 'cp-files', checkpoint.fileCount + ' file' + (checkpoint.fileCount === 1 ? '' : 's')));
  head.appendChild(make('span', 'cp-time', relativeTime(checkpoint.createdAt)));
  item.appendChild(head);
  item.appendChild(make('div', 'cp-meta', checkpoint.id + ' · updated ' + clockTime(checkpoint.updatedAt)));
  if (checkpoint.shellActivity) {
    item.appendChild(make('p', 'diff-note', 'This run executed Bash. Checkpoint coverage is limited to Edit/Write; Shell changes are not rolled back.'));
  }
  if (restoreCheckpointId === checkpoint.id) {
    const confirm = make('div', 'cp-confirm');
    confirm.appendChild(make('p', 'cp-confirm-text', checkpoint.shellActivity
      ? 'Restore only the Edit/Write files in this checkpoint? Shell changes will remain. This partial restore rewrites workspace files and cannot be undone from the UI.'
      : 'Restore the files changed in this checkpoint? This rewrites workspace files and cannot be undone from the UI. Conversation restore is not available in the minimal Harness.'));
    const row = make('div', 'cp-confirm-row');
    const confirmButton = make('button', 'btn danger tiny', 'Restore checkpoint');
    confirmButton.type = 'button';
    confirmButton.dataset.action = 'confirm-restore';
    confirmButton.dataset.checkpointId = checkpoint.id;
    const cancelButton = make('button', 'btn tiny', 'Cancel');
    cancelButton.type = 'button';
    cancelButton.dataset.action = 'cancel-restore';
    row.append(confirmButton, cancelButton);
    confirm.appendChild(row);
    item.appendChild(confirm);
  } else {
    const actions = make('div', 'cp-actions');
    const restoreButton = make('button', 'btn tiny', 'Restore');
    restoreButton.type = 'button';
    restoreButton.dataset.action = 'restore-checkpoint';
    restoreButton.dataset.checkpointId = checkpoint.id;
    actions.appendChild(restoreButton);
    item.appendChild(actions);
  }
  return item;
}

function renderCheckpointsPanel(): void {
  if (drawerData.loading) {
    drawerLoading('Loading checkpoints…');
    return;
  }
  if (drawerData.checkpointsError) {
    drawerError(drawerData.checkpointsError);
    return;
  }
  const checkpoints = drawerData.checkpoints ?? [];
  if (checkpoints.length === 0) {
    emptyDrawer('No checkpoints yet', 'File checkpoints appear after the agent makes edits.');
    return;
  }
  dom.drawerBody.appendChild(make('p', 'diff-note', 'Restore is explicit and confirmed before it runs.'));
  const list = make('div', 'cp-list');
  for (const checkpoint of checkpoints) list.appendChild(renderCheckpointItem(checkpoint));
  dom.drawerBody.appendChild(list);
}

function renderVerificationRecordItem(record: HarnessVerificationRecord): HTMLElement {
  const status = record.status;
  const item = make('div', 'rec-item ' + status);
  const head = make('div', 'rec-head');
  head.appendChild(make('code', 'rec-command', record.command));
  head.appendChild(make('span', 'rec-status ' + status, status));
  head.appendChild(make('span', 'rec-exit', record.exitCode === null ? 'no exit code' : 'exit ' + record.exitCode));
  head.appendChild(make('span', 'rec-duration', formatDuration(record.durationMs)));
  item.appendChild(head);
  const output = [record.stdout.trim(), record.stderr.trim()].filter((part) => part.length > 0).join('\n');
  if (output) {
    const details = make('details', 'rec-output');
    details.appendChild(make('summary', '', 'Output' + (record.truncated ? ' (truncated)' : '')));
    details.appendChild(make('pre', '', output));
    item.appendChild(details);
  }
  return item;
}

function renderVerificationPanel(): void {
  const task = snapshot?.task;
  if (!task) return;
  const records = collectVerificationRecords();
  const status = asVerificationStatus(task.verificationStatus) ?? 'not_run';
  const summary = make('div', 'verify-summary');
  summary.appendChild(make('span', 'verify-summary-status ' + status, VERIFICATION_LABEL[status]));
  const commands = task.verification.commands;
  if (commands.length > 0) {
    summary.appendChild(make('span', 'chip', commands.length + ' command' + (commands.length === 1 ? '' : 's')));
  }
  const runButton = make('button', 'btn tiny primary', verificationRunning ? 'Running…' : 'Run verification');
  runButton.type = 'button';
  runButton.dataset.action = 'run-verification';
  runButton.disabled = verificationRunning || actionPending > 0 || isTaskActive(asTaskStatus(task.status));
  summary.appendChild(runButton);
  dom.drawerBody.appendChild(summary);

  if (commands.length > 0) {
    const commandList = make('ul', 'verify-commands');
    for (const command of commands) commandList.appendChild(make('li', '', command));
    dom.drawerBody.appendChild(commandList);
  } else {
    dom.drawerBody.appendChild(make('p', 'diff-note', 'This task was created without verification commands.'));
  }
  if (verificationRunning) dom.drawerBody.appendChild(make('p', 'verify-running', 'Verification is running…'));
  if (records.length === 0) {
    dom.drawerBody.appendChild(make('p', 'diff-note', 'Verification has not run yet.'));
    return;
  }
  dom.drawerBody.appendChild(make('div', 'section-label', 'Records'));
  const list = make('div', 'rec-list');
  for (const record of records) list.appendChild(renderVerificationRecordItem(record));
  dom.drawerBody.appendChild(list);
}

function runUsageText(run: HarnessRun): string {
  const usage = run.usage;
  if (!usage) return '';
  const parts: string[] = [];
  if (usage.inputTokens !== undefined) parts.push(compactNumber(usage.inputTokens) + ' in');
  if (usage.outputTokens !== undefined) parts.push(compactNumber(usage.outputTokens) + ' out');
  if (usage.costUsd !== undefined) parts.push('$' + usage.costUsd.toFixed(4));
  return parts.join(' · ');
}

function renderRunsPanel(): void {
  const runs = snapshot?.runs ?? [];
  if (runs.length === 0) {
    emptyDrawer('No runs yet', 'Start a run to see attempts, usage and outputs here.');
    return;
  }
  const list = make('div', 'run-list');
  const ordered = [...runs].sort((left, right) => right.attempt - left.attempt);
  for (const run of ordered) {
    const item = make('div', 'run-item');
    const head = make('div', 'run-item-head');
    head.appendChild(make('span', 'run-attempt', 'Run #' + run.attempt));
    const status = asRunStatus(run.status);
    head.appendChild(make('span', 'pill ' + (status ? 'status-' + status : ''), status ? RUN_STATUS_LABEL[status] : 'Unknown'));
    head.appendChild(make('span', 'run-when', clockTime(run.startedAt) + (run.finishedAt ? ' → ' + clockTime(run.finishedAt) : '')));
    if (run.model) head.appendChild(make('span', 'chip', run.model));
    const usage = runUsageText(run);
    if (usage) head.appendChild(make('span', 'run-usage', usage));
    item.appendChild(head);
    if (run.output.trim()) {
      const details = make('details', 'run-output');
      details.appendChild(make('summary', '', 'Output (' + run.output.length.toLocaleString() + ' chars)'));
      details.appendChild(make('pre', '', run.output));
      item.appendChild(details);
    }
    if (run.error) item.appendChild(make('pre', 'run-error', run.error));
    const verification = run.verification ?? [];
    if (verification.length > 0) {
      const chips = make('div', 'run-verify-chips');
      for (const record of verification) {
        chips.appendChild(make('span', 'chip', truncateText(record.command, 40) + ' · ' + record.status));
      }
      item.appendChild(chips);
    }
    list.appendChild(item);
  }
  dom.drawerBody.appendChild(list);
}

async function restoreCheckpoint(checkpointId: string, mode: 'files', button: HTMLButtonElement | null): Promise<void> {
  const taskId = selectedTaskId;
  if (!taskId) return;
  if (button) button.disabled = true;
  try {
    const result = await api<{ ok?: boolean; restoredFiles?: string[]; conflicts?: unknown[] }>(
      '/tasks/' + encodeURIComponent(taskId) + '/checkpoints/' + encodeURIComponent(checkpointId) + '/restore',
      { method: 'POST', body: { mode, confirm: true, acknowledgePartial: true } },
    );
    restoreCheckpointId = null;
    const files = result.restoredFiles ?? [];
    const conflicts = result.conflicts ?? [];
    if (result.ok === false || conflicts.length > 0) {
      showToast(conflicts.length > 0
        ? conflicts.length + ' restore conflict(s) — review the diff before accepting'
        : 'Checkpoint restore reported a conflict', 'error');
    } else {
      showToast(files.length > 0 ? 'Checkpoint restored — ' + files.length + ' file(s) updated' : 'Checkpoint restored', 'success');
    }
    await refreshSnapshot(taskId);
    if (selectedTaskId === taskId) await loadDrawerData();
    scheduleStateRefresh();
  } catch (error) {
    showToast('Restore failed: ' + errorMessage(error), 'error');
    if (button) button.disabled = false;
  }
}

async function runVerification(): Promise<void> {
  const taskId = selectedTaskId;
  if (!taskId || verificationRunning || actionPending > 0) return;
  verificationRunning = true;
  renderDrawerBody();
  try {
    const result = await api<{ task: HarnessTask; records: HarnessVerificationRecord[] }>(
      '/tasks/' + encodeURIComponent(taskId) + '/verify',
      { method: 'POST' },
    );
    if (selectedTaskId !== taskId) return;
    if (snapshot && snapshot.task.id === taskId) {
      snapshot.task = result.task;
      const recordsByRun = new Map<string, HarnessVerificationRecord[]>();
      for (const record of result.records) {
        if (!record.runId) continue;
        const existing = recordsByRun.get(record.runId) ?? [];
        existing.push(record);
        recordsByRun.set(record.runId, existing);
      }
      snapshot.runs = snapshot.runs.map((run) => {
        const records = recordsByRun.get(run.id);
        return records ? { ...run, verification: records } : run;
      });
    }
    mergeSnapshotTaskIntoState();
    const verificationStatus = result.task.verificationStatus;
    showToast(
      'Verification ' + (verificationStatus === 'passed' ? 'passed' : verificationStatus === 'failed' ? 'failed' : 'finished'),
      verificationStatus === 'failed' ? 'error' : 'success',
    );
    await refreshSnapshot(taskId);
    scheduleStateRefresh();
  } catch (error) {
    showToast('Verification failed to run: ' + errorMessage(error), 'error');
  } finally {
    verificationRunning = false;
    if (selectedTaskId === taskId) {
      renderChrome();
      if (drawerOpen) {
        renderDrawerTabs();
        renderDrawerBody();
      }
    }
  }
}

/* -------------------------------- bootstrap -------------------------------- */

async function bootstrap(): Promise<void> {
  if (bootstrapRunning) return;
  bootstrapRunning = true;
  setConnection('connecting', 'Connecting…');
  try {
    const next = await api<HarnessState>('/state');
    hasLoadedState = true;
    applyState(next);
    setBanner(null);
    renderChrome();
    const initialTaskId = chooseInitialTask(next);
    bootstrapRunning = false;
    await activateTask(initialTaskId);
  } catch (error) {
    bootstrapRunning = false;
    setConnection('offline');
    const authFailure = error instanceof ApiError && (error.status === 401 || error.status === 403);
    if (authFailure) {
      setBanner('The Harness server rejected this session (' + errorMessage(error) + '). Reopen the Harness URL with a valid token.');
      showTimelineEmpty('Session token required', 'Reopen the Harness URL with its ?token= query parameter.');
      return;
    }
    setBanner('Cannot reach the Harness server (' + errorMessage(error) + '). Retrying…', () => {
      void bootstrap();
    });
    if (!hasLoadedState) {
      showTimelineEmpty('Waiting for the Harness server', 'Start the Harness server or check the URL. Retrying automatically.');
    }
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    retryTimer = window.setTimeout(() => {
      retryTimer = null;
      void bootstrap();
    }, 3000);
  }
}

/* --------------------------------- events ---------------------------------- */

function handleTaskListClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.trow[data-task-id]') : null;
  if (!target) return;
  const taskId = target.dataset.taskId;
  if (!taskId) return;
  void activateTask(taskId);
}

function handleDrawerTabClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-tab]') : null;
  if (!target) return;
  const tab = asViewTab(target.dataset.tab);
  if (!tab) return;
  setDrawerTab(tab);
}

function handleDrawerBodyClick(event: MouseEvent): void {
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-action]') : null;
  if (!target) return;
  const action = target.dataset.action;
  if (action === 'reload-drawer') {
    void loadDrawerData();
    return;
  }
  if (action === 'run-verification') {
    void runVerification();
    return;
  }
  if (action === 'restore-checkpoint') {
    restoreCheckpointId = target.dataset.checkpointId ?? null;
    renderDrawerBody();
    return;
  }
  if (action === 'cancel-restore') {
    restoreCheckpointId = null;
    renderDrawerBody();
    return;
  }
  if (action === 'confirm-restore') {
    const checkpointId = target.dataset.checkpointId;
    if (!checkpointId) return;
    void restoreCheckpoint(checkpointId, 'files', target instanceof HTMLButtonElement ? target : null);
  }
}

function handleGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return;
  if (!dom.workspaceScrim.classList.contains('hidden')) {
    event.preventDefault();
    closeWorkspaceModal();
    return;
  }
  if (!dom.modalScrim.classList.contains('hidden')) {
    event.preventDefault();
    closeNewTaskModal();
    return;
  }
  if (drawerOpen) {
    event.preventDefault();
    toggleDrawer(false);
    return;
  }
  if (restoreCheckpointId) {
    restoreCheckpointId = null;
    renderDrawerBody();
  }
}

function handleVisibilityChange(): void {
  if (document.visibilityState !== 'visible') return;
  if (selectedTaskId) {
    ensureStream(selectedTaskId);
    void catchUp();
  }
  if (hasLoadedState) void refreshStateQuiet();
}

function handleOnline(): void {
  if (selectedTaskId) {
    ensureStream(selectedTaskId);
    void catchUp();
  }
  if (hasLoadedState) void refreshStateQuiet();
}

function handleOffline(): void {
  setConnection('offline');
}

function startTicker(): void {
  window.setInterval(() => {
    refreshRelativeTimes();
    if (!selectedTaskId || document.visibilityState !== 'visible') return;
    const task = snapshot?.task;
    if (task && isTaskActive(asTaskStatus(task.status))) void catchUp();
  }, 15000);
}

function bindEvents(): void {
  dom.newTaskBtn.addEventListener('click', () => openNewTaskModal());
  dom.copyWorkspaceBtn.addEventListener('click', () => {
    void copyWorkspacePath();
  });
  dom.workspaceChangeBtn.addEventListener('click', () => {
    void chooseWorkspace();
  });
  dom.workspaceForm.addEventListener('submit', (event) => {
    void submitWorkspaceForm(event);
  });
  dom.workspaceCloseBtn.addEventListener('click', closeWorkspaceModal);
  dom.workspaceCancelBtn.addEventListener('click', closeWorkspaceModal);
  dom.workspaceScrim.addEventListener('mousedown', (event) => {
    if (event.target === dom.workspaceScrim) closeWorkspaceModal();
  });
  dom.workspaceBrowseBtn.addEventListener('click', () => {
    const picker = window.harnessDesktop?.pickWorkspace;
    if (!picker) {
      setWorkspaceError('The native folder picker is available in the desktop app. Type or paste a folder path here.');
      return;
    }
    void picker().then((selected) => {
      if (selected) dom.workspaceInput.value = selected;
    }).catch((error: unknown) => setWorkspaceError(errorMessage(error)));
  });
  dom.modelSelect.addEventListener('change', () => {
    preferredModel = dom.modelSelect.value;
    dom.modelSelect.dataset.sharedSignature = '';
    renderModelSelects(true);
  });
  dom.taskModelSelect.addEventListener('change', () => {
    preferredModel = dom.taskModelSelect.value;
    renderModelSelects(true);
  });
  dom.sendBtn.addEventListener('click', () => {
    void onSend();
  });
  dom.stopBtn.addEventListener('click', doStop);
  dom.resumeBtn.addEventListener('click', doResume);
  dom.retryBtn.addEventListener('click', doRetry);
  dom.acceptBtn.addEventListener('click', doAccept);
  dom.reviewBtn.addEventListener('click', () => toggleDrawer());
  dom.composerInput.addEventListener('input', () => {
    autoGrowComposer();
    updateComposerState();
  });
  dom.composerInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.isComposing) {
      event.preventDefault();
      void onSend();
    }
  });
  dom.taskList.addEventListener('click', handleTaskListClick);
  dom.drawerCloseBtn.addEventListener('click', () => toggleDrawer(false));
  dom.drawerRefreshBtn.addEventListener('click', () => {
    void loadDrawerData();
  });
  dom.drawerTabs.addEventListener('click', handleDrawerTabClick);
  dom.drawerBody.addEventListener('click', handleDrawerBodyClick);
  dom.modalScrim.addEventListener('mousedown', (event) => {
    if (event.target === dom.modalScrim) closeNewTaskModal();
  });
  dom.newTaskForm.addEventListener('submit', (event) => {
    void submitNewTask(event);
  });
  dom.modalCancelBtn.addEventListener('click', closeNewTaskModal);
  dom.modalCloseBtn.addEventListener('click', closeNewTaskModal);
  dom.bannerAction.addEventListener('click', () => {
    if (bannerActionHandler) bannerActionHandler();
  });
  document.addEventListener('keydown', handleGlobalKeydown);
  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);
}

function init(): void {
  bindEvents();
  dom.drawer.classList.add('hidden');
  setConnection('connecting', 'Connecting…');
  renderRail();
  renderTaskMeta();
  renderActions();
  updateComposerState();
  updateReviewDot();
  showTimelineEmpty('Loading workspace…', 'Connecting to the Harness server.');
  autoGrowComposer();
  startTicker();
  void bootstrap();
}

init();
