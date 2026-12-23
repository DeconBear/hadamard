export type AgentTaskStatus =
  | 'draft' | 'running' | 'waiting_approval' | 'waiting_reconciliation' | 'interrupted'
  | 'waiting_review' | 'completed' | 'failed' | 'cancelled';

export type AgentRunStatus =
  | 'running' | 'waiting_approval' | 'waiting_reconciliation' | 'interrupted'
  | 'completed' | 'failed' | 'cancelled';

export interface AgentUsageView {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  costUsd?: number;
}

export interface AgentApprovalView {
  interruptionId: string;
  kind: 'approval' | 'reconciliation';
  toolName: string;
  toolInput?: unknown;
  reason?: string;
  requestedAt?: string;
  /** Short human-readable operation summaries, when the adapter can provide them. */
  opsSummary?: string[];
}

export interface AgentRunView {
  id: string;
  attempt: number;
  status: AgentRunStatus;
  input: string;
  output: string;
  error?: string;
  usage?: AgentUsageView;
  approval?: AgentApprovalView;
  model?: string;
  changed?: boolean;
  startedAt?: string;
  finishedAt?: string;
}

export interface AgentTaskView {
  id: string;
  title: string;
  goal: string;
  status: AgentTaskStatus;
  workspace?: string;
  scopeKind?: string;
  permissionMode?: string;
  model?: string;
  updatedAt?: string;
  lastError?: string;
}

export interface AgentChatSnapshot {
  task: AgentTaskView;
  runs: AgentRunView[];
  events: unknown[];
  eventsTruncated?: boolean;
}

export interface AgentTaskSummary {
  id: string;
  title: string;
  goal?: string;
  status: AgentTaskStatus;
  updatedAt?: string;
  workspace?: string;
  scopeKind?: string;
}

export type AgentChatEvent =
  | { type: 'goal'; text: string }
  | { type: 'run.started'; runId: string; attempt: number; input?: string; at?: string }
  | { type: 'run.status'; runId: string; status: AgentRunStatus }
  | { type: 'text.delta'; runId: string; delta: string }
  | { type: 'text.final'; runId: string; text: string }
  | { type: 'reasoning.delta'; runId: string; delta: string }
  | { type: 'tool.started'; runId: string; callId: string; name: string; input?: unknown; effect?: string }
  | { type: 'tool.completed'; runId: string; callId: string; name?: string; artifacts?: unknown }
  | { type: 'tool.failed'; runId: string; callId: string; name?: string; failure?: unknown }
  | { type: 'tool.rejected'; runId: string; callId: string; name?: string }
  | { type: 'approval'; runId?: string; approval: AgentApprovalView }
  | { type: 'approval.resolved'; interruptionId: string; outcome: 'approve' | 'reject' | 'resolved' }
  | { type: 'note'; text: string; tone?: 'status' | 'task' | 'unknown'; action?: { label: string; id: string } }
  | { type: 'error'; title: string; message: string };

export const AGENT_TASK_STATUS_LABEL: Record<AgentTaskStatus, string> = {
  draft: 'Draft', running: 'Running', waiting_approval: 'Needs approval', waiting_reconciliation: 'Needs reconciliation',
  interrupted: 'Interrupted', waiting_review: 'In review', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled',
};

export const AGENT_RUN_STATUS_LABEL: Record<AgentRunStatus, string> = {
  running: 'Running', waiting_approval: 'Needs approval', waiting_reconciliation: 'Needs reconciliation',
  interrupted: 'Interrupted', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled',
};
