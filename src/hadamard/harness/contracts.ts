/**
 * Hadamard Harness public contract (API v1).
 *
 * The Harness is a standalone single-agent product. These types are the
 * canonical boundary between its server, client and future App Server/ACP
 * adapters; they must stay independent from the full GUI and Team/Workflow.
 */

export const HARNESS_API_VERSION = 1 as const;
export const HARNESS_PRODUCT = 'hadamard-harness' as const;

export type HarnessPermissionMode = 'default' | 'acceptEdits' | 'bypassPermissions';
export type HarnessTaskStatus =
  | 'draft'
  | 'running'
  | 'waiting_approval'
  | 'interrupted'
  | 'waiting_review'
  | 'completed'
  | 'failed'
  | 'cancelled';
export type HarnessRunStatus =
  | 'running'
  | 'waiting_approval'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'cancelled';
export type HarnessVerificationStatus = 'not_required' | 'not_run' | 'passed' | 'failed';

export interface HarnessVerificationSpec {
  /** Host commands executed after a successful model run. Empty means not_required. */
  commands: string[];
  required: boolean;
  timeoutMs?: number;
}

export interface HarnessVerificationRecord {
  id: string;
  taskId: string;
  runId?: string;
  command: string;
  status: 'passed' | 'failed' | 'skipped';
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
  startedAt: string;
  completedAt: string;
}

export interface HarnessUsage {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface HarnessApproval {
  interruptionId: string;
  runId: string;
  taskId: string;
  kind?: 'approval' | 'reconciliation';
  toolName: string;
  toolInput: unknown;
  reason: string;
  requestedAt: string;
}

export interface HarnessRun {
  id: string;
  taskId: string;
  sessionId: string;
  attempt: number;
  status: HarnessRunStatus;
  input: string;
  output: string;
  error?: string;
  usage?: HarnessUsage;
  approval?: HarnessApproval;
  verification?: HarnessVerificationRecord[];
  startedAt: string;
  finishedAt?: string;
  model?: string;
}

export interface HarnessDiffFile {
  path: string;
  status: string;
  additions?: number;
  deletions?: number;
}

export interface HarnessDiff {
  available: boolean;
  source: 'git' | 'checkpoint' | 'none';
  files: HarnessDiffFile[];
  patch: string;
  truncated: boolean;
  computedAt: string;
  note?: string;
}

export interface HarnessCheckpointSummary {
  id: string;
  turnId: string;
  label: string;
  status: 'open' | 'completed' | 'failed' | 'aborted';
  fileCount: number;
  /** Shell writes are not covered by this file-tool checkpoint. */
  shellActivity?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface HarnessEvent<T = unknown> {
  schemaVersion: 1;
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

export interface HarnessSession {
  id: string;
  title: string;
  workspace: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface HarnessTask {
  id: string;
  sessionId: string;
  title: string;
  goal: string;
  workspace: string;
  permissionMode: HarnessPermissionMode;
  status: HarnessTaskStatus;
  verification: HarnessVerificationSpec;
  verificationStatus: HarnessVerificationStatus;
  createdAt: string;
  updatedAt: string;
  currentRunId?: string;
  lastError?: string;
  model?: string;
}

export interface HarnessModelOption {
  /** Model identifier passed to the provider. */
  model: string;
  label: string;
  provider: string;
  tier?: 'min' | 'medium' | 'max';
  isDefault?: boolean;
}

export interface HarnessWorkspaceSummary {
  path: string;
  name: string;
  lastOpenedAt: string;
}

export interface HarnessTaskSnapshot {
  task: HarnessTask;
  session: HarnessSession;
  runs: HarnessRun[];
  events: HarnessEvent[];
  eventsTruncated?: boolean;
  diff?: HarnessDiff;
  checkpoints?: HarnessCheckpointSummary[];
}

export interface HarnessState {
  apiVersion: typeof HARNESS_API_VERSION;
  product: typeof HARNESS_PRODUCT;
  workspace: string;
  model: string;
  provider: string;
  permissionMode: HarnessPermissionMode;
  tasks: HarnessTask[];
  models: HarnessModelOption[];
  defaultModel: string;
  workspaces: HarnessWorkspaceSummary[];
  activeTaskId?: string;
}

export interface HarnessCreateTaskRequest {
  goal: string;
  title?: string;
  permissionMode?: HarnessPermissionMode;
  model?: string;
  verificationCommands?: string[];
  verificationRequired?: boolean;
}

export interface HarnessStartRunRequest {
  input?: string;
  model?: string;
}

export interface HarnessWorkspaceOpenRequest {
  path: string;
  create?: boolean;
}

export interface HarnessApprovalRequest {
  interruptionId: string;
  outcome: 'approve' | 'reject';
  reason?: string;
}

export interface HarnessRunAccepted {
  runId: string;
  taskId: string;
  attempt: number;
  status: HarnessRunStatus;
}

export interface HarnessApiError {
  error: string;
  code?: string;
}

export interface HarnessServerInfo {
  url: string;
  token: string;
  workspace: string;
  model: string;
  provider: string;
}

/** Event types emitted by the Harness task service. */
export type HarnessEventType =
  | 'task.created'
  | 'task.updated'
  | 'run.started'
  | 'run.resumed'
  | 'run.event'
  | 'run.waiting_approval'
  | 'run.interrupted'
  | 'run.completed'
  | 'run.failed'
  | 'run.cancelled'
  | 'approval.resolved'
  | 'verification.started'
  | 'verification.record'
  | 'verification.completed'
  | 'task.completed'
  | 'task.review'
  | 'diff.updated'
  | 'recovery.detected'
  | 'error';

/** Tool names exposed to the model. Keep this list minimal and frozen. */
export const HARNESS_TOOL_NAMES = ['Read', 'Glob', 'Grep', 'Edit', 'Write', 'Bash'] as const;
export type HarnessToolName = (typeof HARNESS_TOOL_NAMES)[number];

export function isHarnessPermissionMode(value: unknown): value is HarnessPermissionMode {
  return value === 'default' || value === 'acceptEdits' || value === 'bypassPermissions';
}

export function isHarnessVerificationSpec(value: unknown): value is HarnessVerificationSpec {
  if (!value || typeof value !== 'object') return false;
  const input = value as Partial<HarnessVerificationSpec>;
  return Array.isArray(input.commands)
    && input.commands.every(item => typeof item === 'string')
    && typeof input.required === 'boolean';
}

export function emptyVerificationSpec(): HarnessVerificationSpec {
  return { commands: [], required: false };
}
