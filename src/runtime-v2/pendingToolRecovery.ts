import type { OutputItem } from '../core/index.js';
import type { InterruptionDecision, SerializedRunState } from './state.js';
import { ToolInterruptionRequiredError } from './tools.js';

export async function resumePendingTool(
  decisions: readonly InterruptionDecision[],
  state: SerializedRunState,
  update: (patch?: Partial<SerializedRunState>) => Promise<void>,
  emit: (type: string, data: unknown) => Promise<void>,
): Promise<SerializedRunState | undefined> {
  const pending = state.pendingTool;
  if (!pending) return undefined;
  if (pending.status === 'committed' && pending.result) {
    const alreadyPresent = state.transcript.some(
      item => item.type === 'tool_result' && item.callId === pending.call.id,
    );
    if (!alreadyPresent) {
      const next = cloneState({
        ...state,
        transcript: [...state.transcript, pending.result],
        generatedItems: [...state.generatedItems, pending.result],
        pendingTool: undefined,
      });
      await update(next);
      return next;
    }
    await update({ pendingTool: undefined });
    return cloneState({ ...state, pendingTool: undefined });
  }
  if ((pending.status === 'started' || pending.reconciliationRequired === true) && pending.effect === 'side-effect') {
    const interruptionId = pending.interruptionId ?? `${state.runId}:${pending.call.id}:reconcile`;
    const decision = decisions.find(item => item.interruptionId === interruptionId);
    if (!decision) {
      await update({
        pendingTool: {
          ...pending,
          status: 'awaiting_approval',
          interruptionId,
          reconciliationRequired: true,
        },
      });
      throw new ToolInterruptionRequiredError({
        type: 'interrupt',
        interruptionId,
        reason: `Side-effect tool "${pending.call.name}" may have started; confirm its outcome without running it again.`,
      }, pending.call.name, pending.call.id);
    }
    const result: OutputItem = {
      type: 'tool_result',
      callId: pending.call.id,
      name: pending.call.name,
      status: decision.outcome === 'approve' ? 'success' : 'error',
      output: decision.outcome === 'approve'
        ? {
            kind: 'reconciled',
            message: 'The user confirmed that the interrupted side effect completed. The tool was not executed again.',
          }
        : {
            kind: 'denied',
            message: decision.reason ?? 'The user did not confirm the interrupted side effect. Do not retry it automatically.',
            retryable: false,
          },
    };
    const next = cloneState({
      ...state,
      pendingTool: undefined,
      transcript: [...state.transcript, result],
      generatedItems: [...state.generatedItems, result],
    });
    await update(next);
    await emit(decision.outcome === 'approve' ? 'tool.completed' : 'tool.rejected', {
      callId: pending.call.id,
      name: pending.call.name,
      reconciled: true,
    });
    return next;
  }
  if (pending.status !== 'awaiting_approval' || !pending.interruptionId) return undefined;
  const decision = decisions.find(item => item.interruptionId === pending.interruptionId);
  if (!decision) {
    throw new ToolInterruptionRequiredError({
      type: 'interrupt',
      interruptionId: pending.interruptionId,
      reason: `Tool "${pending.call.name}" still requires a decision.`,
    }, pending.call.name, pending.call.id);
  }
  if (decision.outcome === 'reject') {
    const result: OutputItem = {
      type: 'tool_result', callId: pending.call.id, name: pending.call.name, status: 'error',
      output: { kind: 'denied', message: decision.reason ?? 'Approval rejected.', retryable: false },
    };
    const next = cloneState({
      ...state,
      pendingTool: undefined,
      transcript: [...state.transcript, result],
      generatedItems: [...state.generatedItems, result],
    });
    await update(next);
    await emit('tool.rejected', { callId: pending.call.id, name: pending.call.name });
    return next;
  }
  await update({ pendingTool: { ...pending, status: 'prepared' } });
  return cloneState({ ...state, pendingTool: { ...pending, status: 'prepared' } });
}

function cloneState(state: SerializedRunState): SerializedRunState {
  return structuredClone(state);
}
