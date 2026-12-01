import type { HcSemanticTreeOptions } from './semanticTypes.js';
import type { HcAgentTarget } from './targetTypes.js';

export interface HcAgentRemoteAuditEntry {
  action: string;
  ref?: string;
  ok: boolean;
  at: number;
  durationMs: number;
  error?: string;
}

interface RequestBase {
  requestId: string;
  session: string;
  timeoutMs: number;
  createdAt: number;
  target?: HcAgentTarget;
  activate?: boolean;
}

export type HcAgentWindowRequest = RequestBase & (
  | { kind: 'tree'; tree: HcSemanticTreeOptions }
  | { kind: 'run'; code: string; selectionId?: string }
);

export type HcAgentDispatchInput = {
  session?: string;
  timeoutMs?: number;
  target?: HcAgentTarget;
  activate?: boolean;
} & (
  | { kind: 'tree'; tree?: HcSemanticTreeOptions }
  | { kind: 'run'; code: string; selectionId?: string }
);

export type HcAgentWindowResult = {
  requestId: string;
  session: string;
} & (
  | { ok: true; result: unknown; audit: HcAgentRemoteAuditEntry[]; target?: HcAgentTarget }
  | { ok: false; error: { code: string; message: string; audit?: HcAgentRemoteAuditEntry[]; details?: Record<string, unknown> } }
);

export interface HcAgentSuccess {
  ok: true;
  requestId: string;
  session: string;
  result: unknown;
  audit: HcAgentRemoteAuditEntry[];
  target?: HcAgentTarget;
}

export interface HcAgentWindowDescriptor {
  session: string;
  connectedAt: number;
  active: boolean;
}

export type HcAgentWindowEvent = 'agent.request' | 'agent.cancel';
