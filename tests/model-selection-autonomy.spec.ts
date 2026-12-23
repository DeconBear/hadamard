import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAgentSdk } from '../src/index.js';
import type { ExternalAgentRunRequest, ModelApi, ModelRequest } from '../src/types.js';
import type { Message } from '../src/hadamard/provider/types.js';
import { writeBridgeConfigs } from '../src/hadamard/parity/bridgeConfigs.js';

const tempDirs: string[] = [];
let counter = 0;

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

function makeMessage(
  content: unknown[],
  stopReason: 'end_turn' | 'tool_use' = 'end_turn',
): Message {
  counter += 1;
  return {
    id: `msg_${counter}`,
    type: 'message',
    role: 'assistant',
    model: 'test-model',
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    usage: {
      cache_creation: null,
      cache_creation_input_tokens: null,
      cache_read_input_tokens: null,
      inference_geo: null,
      input_tokens: 10,
      output_tokens: 5,
    },
  } as Message;
}

class MockModelApi implements ModelApi {
  readonly requests: ModelRequest[] = [];

  constructor(private readonly handler?: (request: ModelRequest, index: number) => Message) {}

  async createMessage(request: ModelRequest): Promise<Message> {
    this.requests.push(request);
    if (this.handler) return this.handler(request, this.requests.length - 1);
    return makeMessage([{ type: 'text', text: 'ok' }]);
  }

  streamMessage(): never {
    throw new Error('streamMessage is not used in these tests.');
  }
}

async function createConfiguredHome(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-model-select-'));
  tempDirs.push(root);
  const homeDir = path.join(root, '.hadamard');
  await mkdir(homeDir, { recursive: true });
  await mkdir(path.join(homeDir, 'work'), { recursive: true });
  writeBridgeConfigs({
    configs: [
      {
        name: 'provider:deepseek',
        runtime: 'hadamard',
        execution: 'api',
        provider: 'openai',
        apiKey: 'synthetic-deepseek-key',
        baseURL: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
        models: [
          { name: 'deepseek-flash', modality: 'multimodal', contextWindowTokens: 1_048_576 },
          { name: 'deepseek-v4-pro', modality: 'text', contextWindowTokens: 1_048_576 },
        ],
      },
      {
        name: 'provider:other',
        runtime: 'hadamard',
        execution: 'api',
        provider: 'openai',
        apiKey: 'synthetic-other-key',
        baseURL: 'https://other.example.test/v1',
        model: 'other-pro',
        models: [{ name: 'other-pro' }],
      },
    ],
  }, homeDir);
  await writeFile(path.join(homeDir, 'settings.json'), JSON.stringify({
    bridge: {
      enabled: true,
      defaultConfig: 'provider:deepseek',
      preferredModel: { config: 'provider:deepseek', model: 'deepseek-flash' },
    },
  }, null, 2), 'utf8');
  return homeDir;
}

function openAiCompletion(model: string, content: string): Response {
  return new Response(JSON.stringify({
    id: 'chatcmpl-test',
    object: 'chat.completion',
    created: 1,
    model,
    choices: [{
      index: 0,
      message: { role: 'assistant', content },
      finish_reason: 'stop',
    }],
    usage: { prompt_tokens: 5, completion_tokens: 2, total_tokens: 7 },
  }), { status: 200, headers: { 'content-type': 'application/json' } });
}

describe('SelectModel autonomous model selection', () => {
  it('switches the main conversation to another configured provider config mid-run and persists the selection', async () => {
    const homeDir = await createConfiguredHome();
    const workDir = path.join(homeDir, 'work');
    const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}'));
      calls.push({ url: String(url), headers: (init?.headers ?? {}) as Record<string, string>, body });
      return openAiCompletion(String(body.model), 'SWITCHED_OK');
    }));
    const modelApi = new MockModelApi((_request, index) => {
      if (index === 0) {
        return makeMessage([{
          type: 'tool_use',
          id: 'toolu_select_model_1',
          name: 'SelectModel',
          input: { config: 'provider:other', model: 'other-pro', reason: 'needs the other provider' },
        }], 'tool_use');
      }
      return makeMessage([{ type: 'text', text: 'unexpected second mock request' }]);
    });
    const sdk = await createAgentSdk({
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      model: 'deepseek-flash',
      modelApi,
      disableDefaultAgents: true,
      permissionMode: 'bypassPermissions',
    });
    try {
      const tool = sdk.getTool('SelectModel');
      expect(tool).toBeDefined();
      const prompt = await tool!.prompt?.({ workDir } as never);
      expect(String(prompt)).toContain('Preferred model: provider:deepseek · deepseek-flash');
      expect(String(prompt)).toContain('provider:other · other-pro');
      expect(String(prompt)).not.toContain('synthetic-');

      const session = await sdk.createSession({ title: 'model selection' });
      const run = await session.send('Pick the best configured model for this task.');
      expect(run.model).toBe('other-pro');
      expect(run.text).toContain('SWITCHED_OK');
      expect(modelApi.requests).toHaveLength(1);
      expect(calls).toHaveLength(1);
      expect(calls[0]?.url).toContain('https://other.example.test/v1/chat/completions');
      expect(calls[0]?.body.model).toBe('other-pro');
      expect(calls[0]?.headers.authorization).toBe('Bearer synthetic-other-key');
      expect(run.toolCalls[0]).toMatchObject({ name: 'SelectModel', isError: false });
      expect(run.toolCalls[0]?.outputText).toContain('Switched model to');
      expect(session.model).toBe('other-pro');
      expect(session.metadata.__hadamardAgentModelSelection).toMatchObject({
        config: 'provider:other',
        model: 'other-pro',
      });
    } finally {
      await sdk.close();
    }
  });

  it('rejects unknown models with the configured catalog and lets the run recover', async () => {
    const homeDir = await createConfiguredHome();
    const workDir = path.join(homeDir, 'work');
    const modelApi = new MockModelApi((_request, index) => {
      if (index === 0) {
        return makeMessage([{
          type: 'tool_use',
          id: 'toolu_select_unknown',
          name: 'SelectModel',
          input: { model: 'not-configured' },
        }], 'tool_use');
      }
      return makeMessage([{ type: 'text', text: 'RECOVERED' }]);
    });
    const sdk = await createAgentSdk({
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      model: 'deepseek-flash',
      modelApi,
      disableDefaultAgents: true,
      permissionMode: 'bypassPermissions',
    });
    try {
      const run = await sdk.run('Try to switch to an unknown model.');
      expect(run.text).toBe('RECOVERED');
      expect(run.model).toBe('deepseek-flash');
      expect(run.toolCalls[0]?.isError).toBe(true);
      expect(run.toolCalls[0]?.outputText).toContain('not one of the configured models');
      expect(run.toolCalls[0]?.outputText).toContain('provider:deepseek · deepseek-v4-pro');
    } finally {
      await sdk.close();
    }
  });

  it('forbids subagents from changing the parent conversation model', async () => {
    const homeDir = await createConfiguredHome();
    const workDir = path.join(homeDir, 'work');
    const modelApi = new MockModelApi((_request, index) => {
      if (index === 0) {
        return makeMessage([{
          type: 'tool_use',
          id: 'toolu_subagent_switch',
          name: 'SelectModel',
          input: { model: 'deepseek-v4-pro' },
        }], 'tool_use');
      }
      return makeMessage([{ type: 'text', text: 'SUBAGENT_DONE' }]);
    });
    const sdk = await createAgentSdk({
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      model: 'deepseek-flash',
      modelApi,
      permissionMode: 'bypassPermissions',
    });
    try {
      expect(sdk.listAgentDefinitions().some(definition => definition.name === 'general-purpose')).toBe(true);
      const result = await sdk.runWithAgent('general-purpose', 'Try to switch models from a subagent.');
      expect(result.text).toBe('SUBAGENT_DONE');
      expect(result.toolCalls[0]?.isError).toBe(true);
      expect(result.toolCalls[0]?.outputText).toContain('only be called by the main conversation agent');
      expect(result.model).toBe('deepseek-flash');
    } finally {
      await sdk.close();
    }
  });
});
