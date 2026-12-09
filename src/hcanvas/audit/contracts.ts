export const HCANVAS_AUDIT_SCHEMA_VERSION = 1 as const;

export type HcAuditSource = 'cli' | 'gui' | 'agent' | 'extension' | 'bridge' | 'unknown';
export type HcAuditStatus = 'running' | 'succeeded' | 'failed' | 'cancelled' | 'interrupted' | 'needs_reconciliation';

export interface HcAuditTarget {
  workspace?: string;
  docId?: string;
  pageId?: string;
  blockId?: string;
  cellId?: string;
  figureId?: string;
  rootId?: string;
  path?: string;
}

export interface HcAuditOperation {
  schemaVersion: typeof HCANVAS_AUDIT_SCHEMA_VERSION;
  operationId: string;
  requestId: string;
  parentOperationId?: string;
  correlationId?: string;
  taskId?: string;
  runId?: string;
  source: HcAuditSource;
  actor: string;
  action: string;
  target?: HcAuditTarget;
  safeArgs?: Record<string, unknown>;
  baseRevision?: number;
  resultRevision?: number;
  status: HcAuditStatus;
  errorCode?: string;
  errorMessage?: string;
  startedAt: string;
  finishedAt?: string;
  durationMs?: number;
}

export interface HcAuditEvent<T = unknown> {
  schemaVersion: typeof HCANVAS_AUDIT_SCHEMA_VERSION;
  operationId: string;
  seq: number;
  type: 'operation.started' | 'operation.succeeded' | 'operation.failed' | 'operation.cancelled' | 'operation.interrupted' | 'operation.needs_reconciliation';
  payload: T;
  at: string;
}

export interface HcAuditQuery {
  source?: HcAuditSource;
  action?: string;
  status?: HcAuditStatus;
  docId?: string;
  taskId?: string;
  after?: string;
  limit?: number;
}

export interface HcCliInvocation {
  schemaVersion: typeof HCANVAS_AUDIT_SCHEMA_VERSION;
  invocationId: string;
  requestId: string;
  parentInvocationId?: string;
  command: string;
  action: string;
  phase: 'started' | 'settled';
  status: HcAuditStatus;
  workspace?: string;
  safeArgs?: Record<string, unknown>;
  errorCode?: string;
  errorMessage?: string;
  at: string;
  durationMs?: number;
}

export function isHcAuditSource(value: unknown): value is HcAuditSource {
  return value === 'cli' || value === 'gui' || value === 'agent' || value === 'extension' || value === 'bridge' || value === 'unknown';
}

export function isHcAuditStatus(value: unknown): value is HcAuditStatus {
  return value === 'running' || value === 'succeeded' || value === 'failed' || value === 'cancelled' || value === 'interrupted' || value === 'needs_reconciliation';
}
