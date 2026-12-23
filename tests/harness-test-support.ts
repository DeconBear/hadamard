import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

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
} from '../src/providers-v2/index.js';
import type { AgentSpec, JsonObject, OutputItem, Usage } from '../src/core/index.js';
import { HarnessStorage } from '../src/hadamard/harness/storage.js';
import { HarnessFileJournal } from '../src/hadamard/harness/fileJournal.js';
import { createHarnessEngine, type HarnessEngine } from '../src/hadamard/harness/engine.js';
import { HarnessTaskService } from '../src/hadamard/harness/taskService.js';

export interface HarnessTestStack {
  dir: string;
  storagePath: string;
  storage: HarnessStorage;
  journal: HarnessFileJournal;
  engine: HarnessEngine;
  service: HarnessTaskService;
  cleanup(): Promise<void>;
}

const CAPABILITIES: ModelCapabilities = mergeModelCapabilities(MINIMAL_MODEL_CAPABILITIES, {
  tools: { function: true, parallel: false },
  streaming: true,
});

function usage(values: Partial<Usage> = {}): Usage {
  return {
    requests: 1,
    inputTokens: 10,
    outputTokens: 5,
    totalTokens: 15,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    reasoningTokens: 0,
    audioInputTokens: 0,
    audioOutputTokens: 0,
    costUsd: 0,
    ...values,
  };
}

let responseCounter = 0;
export function textResponse(text: string): OutputItem[] {
  return [{ type: 'text', role: 'assistant', text }];
}
export function toolCallResponse(id: string, name: string, input: JsonObject): OutputItem[] {
  return [{ type: 'tool_call', id, name, input }];
}

export class ScriptedProvider implements ModelProvider {
  readonly id = 'fake';
  readonly requests: ModelRequest[] = [];
  private readonly responses: Array<() => OutputItem[]>;
  private index = 0;

  constructor(responses: Array<() => OutputItem[]> | OutputItem[][], private readonly delayMs = 0) {
    this.responses = responses.map(response => typeof response === 'function' ? response as () => OutputItem[] : () => response);
  }

  async resolve(ref: AgentSpec['model']): Promise<ResolvedModel> {
    const modelId = typeof ref === 'string'
      ? ref.includes(':') ? ref.slice(ref.indexOf(':') + 1) : ref
      : ref?.model ?? 'fake-model';
    return { providerId: this.id, modelId, ref: { provider: this.id, model: modelId } };
  }

  async capabilities(): Promise<ModelCapabilities> { return CAPABILITIES; }

  async generate(request: ModelRequest, _context: ModelCallContext): Promise<ModelResponse> {
    this.requests.push(request);
    const items = this.responses[Math.min(this.index, this.responses.length - 1)]?.() ?? textResponse('done');
    this.index += 1;
    if (this.delayMs) await new Promise(resolve => setTimeout(resolve, this.delayMs));
    return {
      id: 'response_' + (++responseCounter),
      model: { providerId: this.id, modelId: 'fake-model', ref: { provider: this.id, model: 'fake-model' } },
      output: items,
      finishReason: items.some(item => item.type === 'tool_call') ? 'tool_calls' : 'stop',
      usage: usage(),
    };
  }

  stream(request: ModelRequest, context: ModelCallContext): ModelStream {
    const response = this.generate(request, context);
    let cancelled = false;
    return {
      cancel: () => { cancelled = true; },
      finalResponse: () => response,
      async *[Symbol.asyncIterator]() {
        const value = await response;
        if (cancelled) return;
        for (const item of value.output) {
          if (item.type === 'text') yield { type: 'text.delta' as const, delta: item.text };
        }
        yield { type: 'response.completed' as const, response: value };
      },
    };
  }

  remaining(): number { return this.responses.length - this.index; }
}

export async function createHarnessTestStack(options: {
  provider: ModelProvider;
  workspace?: string;
  permissionMode?: 'default' | 'acceptEdits' | 'bypassPermissions';
}): Promise<HarnessTestStack> {
  const dir = options.workspace ?? await mkdtemp(path.join(os.tmpdir(), 'harness-test-'));
  const storagePath = path.join(dir, 'harness.sqlite');
  const storage = await HarnessStorage.open({ filePath: storagePath });
  const journal = new HarnessFileJournal({ workspace: dir, storageRoot: path.join(dir, 'checkpoints') });
  const engine = await createHarnessEngine({
    workspace: dir,
    storage,
    journal,
    artifactsDir: path.join(dir, 'artifacts'),
    provider: options.provider,
    providerModel: 'fake-model',
  });
  const service = new HarnessTaskService({
    storage,
    engine,
    journal,
    workspace: dir,
    artifactsDir: path.join(dir, 'artifacts'),
    ...(options.permissionMode ? { defaultPermissionMode: options.permissionMode } : {}),
  });
  await service.recover();
  return {
    dir,
    storagePath,
    storage,
    journal,
    engine,
    service,
    async cleanup() {
      await service.close().catch(() => undefined);
      await engine.close().catch(() => undefined);
      storage.close();
      if (!options.workspace) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
}

export async function waitForVerification(service: HarnessTaskService, taskId: string, timeoutMs = 20_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const task = service.getTask(taskId);
    if (task.verificationStatus === 'passed' || task.verificationStatus === 'failed' || task.verificationStatus === 'not_required') return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for verification. Current: ' + service.getTask(taskId).verificationStatus);
}

export async function waitForTaskStatus(service: HarnessTaskService, taskId: string, statuses: string[], timeoutMs = 10_000): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const task = service.getTask(taskId);
    if (statuses.includes(task.status)) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for task status. Current: ' + service.getTask(taskId).status);
}
