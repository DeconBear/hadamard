import type { HcAgentRunStatus, HcAgentTaskStatus } from '../../src/hcanvas/agent/contracts.js';

export interface HcAgentLifecycleFixture {
  name: string;
  events: Array<{
    schemaVersion: number;
    type: string;
    runStatus: HcAgentRunStatus;
    taskStatus: HcAgentTaskStatus;
  }>;
}

export const HCANVAS_AGENT_LIFECYCLE_FIXTURES: readonly HcAgentLifecycleFixture[] = [
  { name: 'read-only success', events: [{ schemaVersion: 1, type: 'run.completed', runStatus: 'completed', taskStatus: 'completed' }] },
  { name: 'write failure', events: [{ schemaVersion: 1, type: 'run.failed', runStatus: 'failed', taskStatus: 'failed' }] },
  { name: 'revision conflict', events: [{ schemaVersion: 1, type: 'tool.failed', runStatus: 'running', taskStatus: 'running' }, { schemaVersion: 1, type: 'run.failed', runStatus: 'failed', taskStatus: 'failed' }] },
  { name: 'cancel', events: [{ schemaVersion: 1, type: 'run.cancelled', runStatus: 'cancelled', taskStatus: 'cancelled' }] },
  { name: 'approval restart', events: [{ schemaVersion: 1, type: 'run.waiting_approval', runStatus: 'waiting_approval', taskStatus: 'waiting_approval' }, { schemaVersion: 1, type: 'run.resumed', runStatus: 'running', taskStatus: 'running' }] },
  { name: 'side effect crash', events: [{ schemaVersion: 1, type: 'run.waiting_reconciliation', runStatus: 'waiting_reconciliation', taskStatus: 'waiting_reconciliation' }] },
  { name: 'future event preserved', events: [{ schemaVersion: 2, type: 'run.future_capability', runStatus: 'interrupted', taskStatus: 'interrupted' }] },
] as const;
