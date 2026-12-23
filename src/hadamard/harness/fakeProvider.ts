import {
  MINIMAL_MODEL_CAPABILITIES,
  mergeModelCapabilities,
  type ModelCallContext,
  type ModelCapabilities,
  type ModelProvider,
  type ModelRequest,
  type ModelResponse,
  type ModelStream,
  type ResolvedModel,
} from '../../providers-v2/index.js';
import type { AgentSpec, OutputItem, Usage } from '../../core/index.js';

const CAPABILITIES: ModelCapabilities = mergeModelCapabilities(MINIMAL_MODEL_CAPABILITIES, {
  tools: { function: true, parallel: false },
  streaming: true,
});

const USAGE: Usage = {
  requests: 1, inputTokens: 20, outputTokens: 8, totalTokens: 28, cacheReadTokens: 0, cacheWriteTokens: 0,
  reasoningTokens: 0, audioInputTokens: 0, audioOutputTokens: 0, costUsd: 0,
};

let counter = 0;

function lastUserIndex(request: ModelRequest): number {
  for (let index = request.input.length - 1; index >= 0; index -= 1) {
    const item = request.input[index];
    if (item?.type === 'text' && item.role === 'user') return index;
  }
  return -1;
}

function lastUserText(request: ModelRequest): string {
  const index = lastUserIndex(request);
  const item = index >= 0 ? request.input[index] : undefined;
  return item?.type === 'text' ? item.text : '';
}

function script(request: ModelRequest): OutputItem[] {
  const task = lastUserText(request);
  const userIndex = lastUserIndex(request);
  const hasToolResult = request.input.slice(userIndex + 1).some(item => item.type === 'tool_result');
  if (hasToolResult) return [{ type: 'text', role: 'assistant', text: 'Fake Harness: the tool finished; this task is ready for review.' }];
  if (task.includes('[reject]')) {
    return [{ type: 'tool_call', id: 'call_reject', name: 'Bash', input: { command: 'echo rejected > rejected.txt' } }];
  }
  if (task.includes('[approve]')) {
    return [{ type: 'tool_call', id: 'call_approve', name: 'Bash', input: { command: 'echo approved > approved.txt' } }];
  }
  if (task.includes('[write]')) {
    return [{ type: 'tool_call', id: 'call_write', name: 'Bash', input: { command: 'echo e2e > e2e.txt' } }];
  }
  return [{ type: 'text', role: 'assistant', text: 'Fake Harness: I inspected the workspace and completed the request.' }];
}

/** Deterministic provider used by the Harness E2E suite (no credentials required). */
export class FakeHarnessProvider implements ModelProvider {
  readonly id = 'fake';
  readonly requests: ModelRequest[] = [];

  async resolve(ref: AgentSpec['model']): Promise<ResolvedModel> {
    const modelId = typeof ref === 'string'
      ? ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref
      : ref?.model ?? 'fake-model';
    return { providerId: this.id, modelId, ref: { provider: this.id, model: modelId } };
  }

  async capabilities(): Promise<ModelCapabilities> { return CAPABILITIES; }

  async generate(request: ModelRequest, _context: ModelCallContext = {}): Promise<ModelResponse> {
    this.requests.push(request);
    const output = script(request);
    return {
      id: 'fake_' + (++counter),
      model: { providerId: this.id, modelId: 'fake-model', ref: { provider: this.id, model: 'fake-model' } },
      output,
      finishReason: output.some(item => item.type === 'tool_call') ? 'tool_calls' : 'stop',
      usage: USAGE,
    };
  }

  stream(request: ModelRequest, context: ModelCallContext = {}): ModelStream {
    const pending = this.generate(request, context);
    let cancelled = false;
    return {
      cancel: () => { cancelled = true; },
      finalResponse: () => pending,
      async *[Symbol.asyncIterator]() {
        const response = await pending;
        if (cancelled) return;
        for (const item of response.output) {
          if (item.type === 'text') yield { type: 'text.delta' as const, delta: item.text };
        }
        yield { type: 'response.completed' as const, response };
      },
    };
  }
}

export function createFakeHarnessProvider(): FakeHarnessProvider {
  return new FakeHarnessProvider();
}
