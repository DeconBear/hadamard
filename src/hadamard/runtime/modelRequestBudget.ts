import type { Message } from '../provider/types.js';
import type { ModelApi, ModelRequestBudget } from '../../types.js';
export type { ModelRequestBudget } from '../../types.js';
import { HadamardSdkError } from '../../errors.js';

export class ModelRequestBudgetExceededError extends HadamardSdkError {
  constructor(readonly reason: string) {
    super(`Model request budget exhausted: ${reason}`);
    this.name = 'ModelRequestBudgetExceededError';
  }
}

export function createModelRequestBudget(
  limits: ModelRequestBudget = {},
  now: () => number = Date.now,
) {
  const startedAt = now();
  let requestCount = 0;
  let totalTokens = 0;
  let totalCostUsd = 0;
  const toolUses = new Map<string, number>();
  const exceeded = (reason: string): never => {
    throw new ModelRequestBudgetExceededError(reason);
  };
  return {
    assertCanRequest(): void {
      if (limits.maxToolIterations !== undefined && requestCount >= limits.maxToolIterations) {
        exceeded(`maxToolIterations=${limits.maxToolIterations}`);
      }
      if (limits.maxDurationMs !== undefined && now() - startedAt >= limits.maxDurationMs) {
        exceeded(`maxDurationMs=${limits.maxDurationMs}`);
      }
      if (limits.maxBudgetUsd !== undefined && totalCostUsd >= limits.maxBudgetUsd) {
        exceeded(`maxBudgetUsd=${limits.maxBudgetUsd}`);
      }
      requestCount += 1;
    },
    record(message: Message): void {
      const usage = message.usage as Message['usage'] & {
        total_cost_usd?: number;
        cost_usd?: number;
      } | undefined;
      totalTokens += typeof usage?.total_tokens === 'number'
        ? usage.total_tokens
        : (usage?.input_tokens ?? 0) + (usage?.output_tokens ?? 0);
      const cost = [usage?.total_cost_usd, usage?.cost_usd]
        .find((value): value is number => typeof value === 'number' && Number.isFinite(value));
      totalCostUsd += cost ?? 0;
      for (const block of message.content) {
        if (block.type !== 'tool_use') continue;
        const name = (block as { name?: unknown }).name;
        if (typeof name !== 'string') continue;
        const count = (toolUses.get(name) ?? 0) + 1;
        toolUses.set(name, count);
        if (limits.maxToolUsesPerTool !== undefined && count > limits.maxToolUsesPerTool) {
          exceeded(`maxToolUsesPerTool=${limits.maxToolUsesPerTool} (${name})`);
        }
      }
      if (limits.maxBudgetUsd !== undefined && totalCostUsd > limits.maxBudgetUsd) {
        exceeded(`maxBudgetUsd=${limits.maxBudgetUsd}`);
      }
    },
    snapshot() {
      return { requestCount, totalTokens, totalCostUsd, toolUses: Object.fromEntries(toolUses) };
    },
  };
}

/** Apply the same accounting to buffered and streaming provider requests. */
export function withModelRequestBudget(modelApi: ModelApi, limits?: ModelRequestBudget): ModelApi {
  const budget = createModelRequestBudget(limits);
  const record = (message: Message): Message => {
    budget.record(message);
    return message;
  };
  return {
    ...(modelApi.web ? { web: modelApi.web } : {}),
    async createMessage(request) {
      budget.assertCanRequest();
      return record(await modelApi.createMessage(request));
    },
    streamMessage(request) {
      budget.assertCanRequest();
      const stream = modelApi.streamMessage(request);
      return {
        finalMessage: async () => record(await stream.finalMessage()),
        [Symbol.asyncIterator]: () => stream[Symbol.asyncIterator](),
      };
    },
  };
}
