import { HadamardSdkError } from '../../errors.js';
import type { AgentRunResult } from '../../types.js';
import { nowIso } from './helpers.js';
import { runTypedLifecycleHooks } from './conversationLifecycle.js';
import type { ExecuteConversationOptions } from './conversationPorts.js';
import { aggregateRequestUsage } from './modelRequestPolicy.js';
import { extractTextFromContent } from './messageUtils.js';
import type { TrajectoryEventPayload } from './trajectoryEvents.js';

interface ConversationGoalStopState {
  iteration: number;
  model: string;
  startedAt: string;
  finalMessage?: AgentRunResult['message'];
  messages: AgentRunResult['messages'];
  hookStopReason?: string;
  toolCalls: AgentRunResult['toolCalls'];
  requestSummaries: AgentRunResult['requests'];
  permissionDecisions: NonNullable<AgentRunResult['permissionDecisions']>;
  loopCompactions: NonNullable<AgentRunResult['loopCompactions']>;
  emitTrajectory(payload: TrajectoryEventPayload): void;
  closeStepAndTurn(stopReason: string | null, incompleteReason?: string): void;
}

/** Evaluate Goal control and, when stopped, close the same turn/step envelope. */
export async function completeConversationGoalStop(
  options: ExecuteConversationOptions,
  state: ConversationGoalStopState,
): Promise<AgentRunResult | undefined> {
  const decision = await options.goalControl?.beforeStep({
    iteration: state.iteration,
    toolCallCount: state.toolCalls.length,
    usage: aggregateRequestUsage(state.requestSummaries),
  });
  if (decision?.kind !== 'stop') return undefined;

  const incompleteReason = 'goal_stopped:' + decision.reason;
  state.emitTrajectory({
    type: 'goal.stopped',
    runId: options.runId,
    iteration: state.iteration,
    reason: decision.reason,
    message: decision.message,
  });
  const finalMessage = state.finalMessage;
  if (!finalMessage) {
    state.closeStepAndTurn(null, incompleteReason);
    await runTypedLifecycleHooks(options, 'Stop', {
      iteration: state.iteration,
      stopReason: incompleteReason,
    });
    await runTypedLifecycleHooks(options, 'TurnEnd', {
      iteration: state.iteration,
      stopReason: incompleteReason,
      toolCalls: state.toolCalls.length,
    });
    throw decision.error ?? new HadamardSdkError(decision.message);
  }

  const result: AgentRunResult = {
    runId: options.runId,
    sessionId: options.sessionId,
    model: state.model,
    text: extractTextFromContent(finalMessage.content),
    message: finalMessage,
    messages: state.messages,
    stopReason: finalMessage.stop_reason ?? null,
    incompleteReason,
    hookStopReason: state.hookStopReason,
    usage: aggregateRequestUsage(state.requestSummaries),
    requests: state.requestSummaries,
    toolCalls: state.toolCalls,
    permissionDecisions: state.permissionDecisions,
    ...(state.loopCompactions.length > 0 ? { loopCompactions: state.loopCompactions } : {}),
    startedAt: state.startedAt,
    completedAt: nowIso(),
  };
  state.closeStepAndTurn(result.stopReason, incompleteReason);
  state.emitTrajectory({
    type: 'run.completed',
    runId: options.runId,
    stopReason: result.stopReason,
    incompleteReason,
  });
  await runTypedLifecycleHooks(options, 'Stop', {
    iteration: state.iteration,
    stopReason: incompleteReason,
  });
  await runTypedLifecycleHooks(options, 'TurnEnd', {
    iteration: state.iteration,
    stopReason: incompleteReason,
    toolCalls: state.toolCalls.length,
  });
  return result;
}
