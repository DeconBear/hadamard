import { describe, expect, it } from 'vitest';

import { emptyUsage, type AgentSpec, type InputItem, type OutputItem } from '../src/core/index.js';
import { createRootTraceContext } from '../src/hadamard/events/index.js';
import { resumePendingTool } from '../src/runtime-v2/pendingToolRecovery.js';
import type { SerializedRunState } from '../src/runtime-v2/state.js';
import { createHarnessContextCompactor } from '../src/hadamard/harness/compaction.js';
import { AgentRuntime } from '../src/runtime-v2/agentRuntime.js';
import { ModelRegistry, createModelRef } from '../src/providers-v2/index.js';
import { ScriptedProvider, textResponse } from './harness-test-support.js';

function stateWith(pendingTool?: SerializedRunState['pendingTool'], transcript: SerializedRunState['transcript'] = []): SerializedRunState {
  return {
    schemaVersion: 1,
    runId: 'run',
    agentId: 'agent',
    agentConfigDigest: 'digest',
    status: 'interrupted',
    trace: createRootTraceContext('run'),
    startedAt: new Date().toISOString(),
    turn: 1,
    input: [],
    transcript,
    generatedItems: [],
    usage: emptyUsage(),
    childRunIds: [],
    ...(pendingTool ? { pendingTool } : {}),
    metadata: {},
  };
}

function callResult(): OutputItem {
  return { type: 'tool_result', callId: 'call', name: 'Bash', status: 'success', output: { ok: true } };
}

function call() {
  return { type: 'tool_call' as const, id: 'call', name: 'Bash', input: { command: 'echo ok' } };
}

describe('SDK v2 pending tool recovery coverage', () => {
  it('restores a committed result once and handles an empty pending state', async () => {
    const result = callResult();
    const pendingTool = { call: call(), effect: 'idempotent-write' as const, status: 'committed' as const, result };
    const first = await resumePendingTool([], stateWith(pendingTool), async () => undefined, async () => undefined);
    expect(first?.generatedItems).toEqual([result]);
    expect(first?.pendingTool).toBeUndefined();
    const second = await resumePendingTool([], stateWith(pendingTool, [result]), async () => undefined, async () => undefined);
    expect(second?.generatedItems).toEqual([]);
    expect(second?.transcript).toEqual([result]);
    await expect(resumePendingTool([], stateWith(), async () => undefined, async () => undefined)).resolves.toBeUndefined();
  });

  it('requires reconciliation before exposing a side-effect decision', async () => {
    const pendingTool = { call: call(), effect: 'side-effect' as const, status: 'started' as const };
    const state = stateWith(pendingTool);
    let updated: SerializedRunState | undefined;
    await expect(resumePendingTool([], state, async patch => { updated = { ...state, ...patch }; }, async () => undefined)).rejects.toThrow(/confirm its outcome/);
    expect(updated?.pendingTool?.status).toBe('awaiting_approval');
    expect(updated?.pendingTool?.reconciliationRequired).toBe(true);
    expect(updated?.pendingTool?.interruptionId).toBe('run:call:reconcile');
  });

  it('accepts a reconciled side effect without replay', async () => {
    const emitted: string[] = [];
    const next = await resumePendingTool(
      [{ interruptionId: 'run:call:reconcile', outcome: 'approve' }],
      stateWith({ call: call(), effect: 'side-effect', status: 'started' }),
      async () => undefined,
      async type => { emitted.push(type); },
    );
    expect(next?.transcript.at(-1)).toMatchObject({ status: 'success', output: { kind: 'reconciled' } });
    expect(emitted).toEqual(['tool.completed']);
  });

  it('rejects a reconciled side effect without executing it', async () => {
    const emitted: string[] = [];
    const next = await resumePendingTool(
      [{ interruptionId: 'approval_reconcile', outcome: 'reject', reason: 'Outcome is unknown' }],
      stateWith({ call: call(), effect: 'side-effect', status: 'awaiting_approval', reconciliationRequired: true, interruptionId: 'approval_reconcile' }),
      async () => undefined,
      async type => { emitted.push(type); },
    );
    expect(next?.transcript.at(-1)).toMatchObject({ status: 'error', output: { kind: 'denied', message: 'Outcome is unknown' } });
    expect(emitted).toEqual(['tool.rejected']);
  });

  it('handles ordinary approval missing, rejection, approval and non-pending states', async () => {
    const pendingTool = { call: call(), effect: 'side-effect' as const, status: 'awaiting_approval' as const, interruptionId: 'approval_1' };
    await expect(resumePendingTool([], stateWith(pendingTool), async () => undefined, async () => undefined)).rejects.toThrow(/still requires a decision/);
    const rejected = await resumePendingTool(
      [{ interruptionId: 'approval_1', outcome: 'reject' }],
      stateWith(pendingTool),
      async () => undefined,
      async () => undefined,
    );
    expect(rejected?.transcript.at(-1)).toMatchObject({ status: 'error', output: { kind: 'denied', message: 'Approval rejected.' } });
    const approved = await resumePendingTool(
      [{ interruptionId: 'approval_1', outcome: 'approve' }],
      stateWith(pendingTool),
      async () => undefined,
      async () => undefined,
    );
    expect(approved?.pendingTool?.status).toBe('prepared');
    await expect(resumePendingTool([], stateWith({ call: call(), effect: 'read', status: 'prepared' }), async () => undefined, async () => undefined)).resolves.toBeUndefined();
  });
});

describe('SDK v2 compaction coverage', () => {
  it('emits compaction and counts summary usage', async () => {
    const provider = new ScriptedProvider([textResponse('cumulative summary'), textResponse('finished')]);
    const runtime = new AgentRuntime({
      models: new ModelRegistry([provider]),
      defaultModel: createModelRef('fake', 'fake-model'),
      contextCompactor: createHarnessContextCompactor({ thresholdTokens: 300 }),
    });
    const agent: AgentSpec = { id: 'compact', name: 'Compact', instructions: 'Base', model: createModelRef('fake', 'fake-model') };
    const input: InputItem[] = [
      { type: 'text', role: 'system', text: 'instructions' },
      ...Array.from({ length: 12 }, (_, index): InputItem => ({ type: 'text', role: index % 2 ? 'assistant' : 'user', text: `message-${index}-` + 'x'.repeat(500) })),
    ];
    const handle = runtime.stream(agent, input, { runId: 'compact-run' });
    const events: string[] = [];
    for await (const event of handle) events.push(event.type);
    const result = await handle.result;
    expect(events).toContain('conversation.compacted');
    expect(result.usage.requests).toBe(2);
    await runtime.close();
  });

  it('does not compact a small context or charge for a summary', async () => {
    const provider = new ScriptedProvider([textResponse('small')]);
    const runtime = new AgentRuntime({
      models: new ModelRegistry([provider]),
      defaultModel: createModelRef('fake', 'fake-model'),
      contextCompactor: createHarnessContextCompactor({ thresholdTokens: 10_000 }),
    });
    const agent: AgentSpec = { id: 'small', name: 'Small', instructions: 'Base', model: createModelRef('fake', 'fake-model') };
    const handle = runtime.stream(agent, 'short task', { runId: 'small-run' });
    const events: string[] = [];
    for await (const event of handle) events.push(event.type);
    const result = await handle.result;
    expect(events).not.toContain('conversation.compacted');
    expect(result.usage.requests).toBe(1);
    await runtime.close();
  });
});
