import type { HcSelectionContext } from './selectionTypes.js';
import type { HcAgentTarget } from './targetTypes.js';

export const HCANVAS_AGENT_API_VERSION = 1 as const;

export type HcAgentPermissionMode = 'readOnly' | 'askBeforeWrite' | 'allowEdits';
export type HcAgentTaskStatus =
  | 'draft'
  | 'running'
  | 'waiting_approval'
  | 'waiting_reconciliation'
  | 'interrupted'
  | 'waiting_review'
  | 'completed'
  | 'failed'
  | 'cancelled';
export type HcAgentRunStatus =
  | 'running'
  | 'waiting_approval'
  | 'waiting_reconciliation'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type HcAgentScope =
  | { kind: 'selection'; target: HcAgentTarget; selection: HcSelectionContext }
  | { kind: 'page'; target: HcAgentTarget }
  | { kind: 'document'; docId: string; baseRevision: number }
  | { kind: 'workspace'; workspace: string };

export interface HcAgentUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface HcAgentApproval {
  interruptionId: string;
  taskId: string;
  runId: string;
  kind: 'approval' | 'reconciliation';
  toolName: string;
  toolInput: unknown;
  reason: string;
  requestedAt: string;
}

export interface HcAgentSession {
  id: string;
  workspace: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface HcAgentTask {
  id: string;
  sessionId: string;
  title: string;
  goal: string;
  workspace: string;
  scope: HcAgentScope;
  permissionMode: HcAgentPermissionMode;
  status: HcAgentTaskStatus;
  createdAt: string;
  updatedAt: string;
  currentRunId?: string;
  lastError?: string;
  model?: string;
}

export interface HcAgentRun {
  id: string;
  taskId: string;
  sessionId: string;
  attempt: number;
  status: HcAgentRunStatus;
  input: string;
  output: string;
  error?: string;
  usage?: HcAgentUsage;
  approval?: HcAgentApproval;
  /** True when this run completed at least one document/Notebook write. */
  changed?: boolean;
  startedAt: string;
  finishedAt?: string;
  model?: string;
}

export interface HcAgentEvent<T = unknown> {
  schemaVersion: typeof HCANVAS_AGENT_API_VERSION;
  sessionId: string;
  taskId: string;
  seq: number;
  eventSeq: number;
  runId?: string;
  attempt?: number;
  type: string;
  payload: T;
  at: string;
}

export interface HcAgentTaskSnapshot {
  task: HcAgentTask;
  session: HcAgentSession;
  runs: HcAgentRun[];
  events: HcAgentEvent[];
  eventsTruncated?: boolean;
}

export interface HcAgentCreateTaskRequest {
  goal: string;
  title?: string;
  scope: HcAgentScope;
  permissionMode?: HcAgentPermissionMode;
  model?: string;
  sessionId?: string;
}

export interface HcAgentStartRunRequest {
  input?: string;
  model?: string;
}

export interface HcAgentRunAccepted {
  taskId: string;
  runId: string;
  attempt: number;
  status: HcAgentRunStatus;
}

export interface HcAgentApprovalRequest {
  outcome: 'approve' | 'reject';
  reason?: string;
}

export interface HcAgentReconcileRequest {
  outcome: 'applied' | 'not_applied';
  reason?: string;
}

export function isHcAgentPermissionMode(value: unknown): value is HcAgentPermissionMode {
  return value === 'readOnly' || value === 'askBeforeWrite' || value === 'allowEdits';
}

export function isHcAgentScope(value: unknown): value is HcAgentScope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const scope = value as Partial<HcAgentScope>;
  if (scope.kind === 'workspace') return typeof scope.workspace === 'string' && scope.workspace.length > 0;
  if (scope.kind === 'document') return typeof scope.docId === 'string' && /^doc_[A-Za-z0-9]+$/u.test(scope.docId) && Number.isInteger(scope.baseRevision) && Number(scope.baseRevision) >= 0;
  if (scope.kind === 'page') return Boolean(scope.target && typeof scope.target === 'object');
  if (scope.kind === 'selection') return Boolean(scope.target && scope.selection && typeof scope.selection === 'object');
  return false;
}

export function isHcAgentTerminalStatus(status: HcAgentRunStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
