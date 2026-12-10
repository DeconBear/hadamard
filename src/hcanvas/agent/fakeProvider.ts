import { MINIMAL_MODEL_CAPABILITIES, mergeModelCapabilities, type ModelCallContext, type ModelCapabilities, type ModelProvider, type ModelRequest, type ModelResponse, type ModelStream, type ResolvedModel } from '../../providers-v2/index.js';
import type { AgentSpec, OutputItem, Usage } from '../../core/index.js';

const CAPABILITIES: ModelCapabilities = mergeModelCapabilities(MINIMAL_MODEL_CAPABILITIES, { tools: { function: true, parallel: false }, streaming: true });
const USAGE: Usage = { requests: 1, inputTokens: 20, outputTokens: 8, totalTokens: 28, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, audioInputTokens: 0, audioOutputTokens: 0, costUsd: 0 };
let counter = 0;
function lastUser(request: ModelRequest): { index: number; text: string } {
  for (let index = request.input.length - 1; index >= 0; index -= 1) {
    const item = request.input[index];
    if (item?.type === 'text' && item.role === 'user') return { index, text: item.text };
  }
  return { index: -1, text: '' };
}
function docId(request: ModelRequest): string {
  for (const item of request.input) {
    if (item.type !== 'text') continue;
    const match = item.text.match(/doc_[A-Za-z0-9]+/u);
    if (match) return match[0];
  }
  throw new Error('Fake Hcanvas provider could not locate a document ID');
}
function output(request: ModelRequest): OutputItem[] {
  const user = lastUser(request);
  const results = request.input.slice(user.index + 1).filter(item => item.type === 'tool_result');
  if (user.text.includes('[write]') && results.length === 0) return [{ type: 'tool_call', id: 'call_write_read', name: 'document_read', input: { docId: docId(request) } }];
  if (user.text.includes('[write]') && results.length === 1) return [{ type: 'tool_call', id: 'call_write_apply', name: 'document_apply', input: { docId: docId(request), baseRevision: 0, summary: 'Fake write', ops: [{ op: 'add_page', page: { id: 'page_fake_agent', name: 'Agent page', mode: 'canvas', width: 800, height: 600, background: '#ffffff', blocks: [] } }] } }];
  if (user.text.includes('[loop]') && results.length < 10) return [{ type: 'tool_call', id: 'call_loop_' + results.length, name: 'document_read', input: { docId: docId(request) } }];
  if (user.text.includes('[read]') && results.length === 0) return [{ type: 'tool_call', id: 'call_read', name: 'document_read', input: { docId: docId(request) } }];
  if (user.text.includes('[search]') && results.length === 0) return [{ type: 'tool_call', id: 'call_search', name: 'workspace_search', input: { query: 'Quantum' } }];
  return [{ type: 'text', role: 'assistant', text: results.length ? 'Fake Hcanvas: tool work completed with ' + results.length + ' result(s).' : 'Fake Hcanvas: request completed.' }];
}

export class FakeHcanvasProvider implements ModelProvider {
  readonly id = 'fake-hcanvas';
  readonly requests: ModelRequest[] = [];
  async resolve(ref: AgentSpec['model']): Promise<ResolvedModel> {
    const modelId = typeof ref === 'string' ? ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref : ref?.model || 'fake-model';
    return { providerId: this.id, modelId, ref: { provider: this.id, model: modelId } };
  }
  async capabilities(): Promise<ModelCapabilities> { return CAPABILITIES; }
  async generate(request: ModelRequest, context: ModelCallContext = {}): Promise<ModelResponse> {
    this.requests.push(request);
    if (lastUser(request).text.includes('[slow]')) {
      const signal = context.signal;
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, 30000);
        signal?.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason || new Error('cancelled')); }, { once: true });
      });
    }
    const items = output(request);
    return {
      id: 'fake_hcanvas_' + (++counter), model: { providerId: this.id, modelId: 'fake-model', ref: { provider: this.id, model: 'fake-model' } },
      output: items, finishReason: items.some(item => item.type === 'tool_call') ? 'tool_calls' : 'stop', usage: USAGE,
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
        for (const item of response.output) if (item.type === 'text') yield { type: 'text.delta' as const, delta: item.text };
        yield { type: 'response.completed' as const, response };
      },
    };
  }
}
