import type { HcSemanticTreeOptions } from './semanticTypes.js';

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
}

export type HcAgentWindowRequest = RequestBase & (
  | { kind: 'tree'; tree: HcSemanticTreeOptions }
  | { kind: 'run'; code: string; selectionId?: string }
);

export type HcAgentDispatchInput = {
  session?: string;
  timeoutMs?: number;
} & (
  | { kind: 'tree'; tree?: HcSemanticTreeOptions }
  | { kind: 'run'; code: string; selectionId?: string }
);

export type HcAgentWindowResult = {
  requestId: string;
  session: string;
} & (
  | { ok: true; result: unknown; audit: HcAgentRemoteAuditEntry[] }
  | { ok: false; error: { code: string; message: string; audit?: HcAgentRemoteAuditEntry[] } }
);

export interface HcAgentSuccess {
  ok: true;
  requestId: string;
  session: string;
  result: unknown;
  audit: HcAgentRemoteAuditEntry[];
}

export interface HcAgentWindowDescriptor {
  session: string;
  connectedAt: number;
  active: boolean;
}

export type HcAgentWindowEvent = 'agent.request' | 'agent.cancel';
