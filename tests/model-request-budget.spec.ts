import { describe, expect, it } from 'vitest';
import type { Message } from '../src/hadamard/provider/types.js';
import type { ModelApi, ModelRequest } from '../src/types.js';
import {
  createModelRequestBudget,
  ModelRequestBudgetExceededError,
  withModelRequestBudget,
} from '../src/hadamard/runtime/modelRequestBudget.js';

function message(content: Message['content'] = [], usage: Message['usage'] = {
  input_tokens: 3,
  output_tokens: 2,
}): Message {
  return {
    id: 'budget-message', type: 'message', role: 'assistant', model: 'test',
    content, stop_reason: 'tool_use', stop_sequence: null, usage,
  };
}

describe('model request budget', () => {
  it('keeps the SDK and benchmark default uncapped without an explicit budget', () => {
    const budget = createModelRequestBudget();
    for (let index = 0; index < 101; index += 1) {
      budget.assertCanRequest();
      budget.record(message());
    }
    expect(budget.snapshot().requestCount).toBe(101);
  });

  it('allows an explicit lower iteration limit', () => {
    const budget = createModelRequestBudget({ maxToolIterations: 2 });
    budget.assertCanRequest();
    budget.assertCanRequest();
    expect(() => budget.assertCanRequest()).toThrow(ModelRequestBudgetExceededError);
  });

  it('counts repeated tools and rejects another dispatch', () => {
    const budget = createModelRequestBudget({ maxToolUsesPerTool: 2 });
    budget.assertCanRequest();
    budget.record(message([{ type: 'tool_use', id: 'one', name: 'read', input: {} }]));
    budget.assertCanRequest();
    expect(() => budget.record(message([
      { type: 'tool_use', id: 'two', name: 'read', input: {} },
      { type: 'tool_use', id: 'three', name: 'read', input: {} },
    ]))).toThrow('maxToolUsesPerTool=2 (read)');
  });

  it('accumulates token and provider cost across requests', () => {
    const budget = createModelRequestBudget({ maxBudgetUsd: 0.02 });
    budget.assertCanRequest();
    budget.record(message([], {
      input_tokens: 3, output_tokens: 2, total_tokens: 10, total_cost_usd: 0.01,
    } as Message['usage']));
    budget.assertCanRequest();
    expect(() => budget.record(message([], {
      input_tokens: 3, output_tokens: 2, total_cost_usd: 0.011,
    } as Message['usage']))).toThrow('maxBudgetUsd=0.02');
    expect(budget.snapshot().totalTokens).toBe(15);
  });

  it('enforces elapsed wall time without waiting for a provider timeout', () => {
    let now = 100;
    const budget = createModelRequestBudget({ maxDurationMs: 50 }, () => now);
    budget.assertCanRequest();
    now += 50;
    expect(() => budget.assertCanRequest()).toThrow('maxDurationMs=50');
  });

  it('applies the same per-tool guard to streamed final messages', async () => {
    const modelApi: ModelApi = {
      createMessage: async () => message(),
      streamMessage: () => ({
        finalMessage: async () => message([
          { type: 'tool_use', id: 'stream-tool', name: 'write', input: {} },
        ]),
        async * [Symbol.asyncIterator]() {},
      }),
    };
    const budgeted = withModelRequestBudget(modelApi, { maxToolUsesPerTool: 0 });
    const stream = budgeted.streamMessage({ model: 'test' } as ModelRequest);
    await expect(stream.finalMessage()).rejects.toThrow('maxToolUsesPerTool=0 (write)');
  });
});
