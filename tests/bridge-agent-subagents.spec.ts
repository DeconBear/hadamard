import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { createAgentSdk } from '../src/index.js';
import type { ExternalAgentRunRequest, ModelApi, ModelRequest } from '../src/types.js';
import type { Message } from '../src/hadamard/provider/types.js';

const tempDirs: string[] = [];
let messageCounter = 0;

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

function makeMessage(
  content: unknown[],
  stopReason: 'end_turn' | 'tool_use' = 'end_turn',
): Message {
  messageCounter += 1;
  return {
    id: `msg_${messageCounter}`,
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

async function createBridgeHome(): Promise<string> {
  const homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-bridge-subagent-'));
  tempDirs.push(homeDir);
  await mkdir(homeDir, { recursive: true });
  await writeFile(path.join(homeDir, 'bridge-configs.json'), JSON.stringify({
    configs: [
      {
        name: 'mcode-cli',
        runtime: 'mcode',
        execution: 'cli',
        authSource: 'apiKey',
        apiKey: 'secret-bridge-key',
        baseURL: 'https://mcode.example.test',
        credentialProvider: 'openai',
        trustProjectResources: true,
        provider: 'openai',
        model: 'bridge-model',
      },
      {
        name: 'api-only',
        runtime: 'claude',
        execution: 'api',
        provider: 'anthropic',
        apiKey: 'api-key',
        model: 'api-model',
      },
    ],
  }), 'utf8');
  return homeDir;
}

describe('bridge CLI agents as Agent/Task subagents', () => {
  it('exposes configured CLI configs and detected runtimes while excluding API-only configs', async () => {
    const homeDir = await createBridgeHome();
    const workDir = path.join(homeDir, 'work');
    await mkdir(workDir, { recursive: true });
    const sdk = await createAgentSdk({
      model: 'test-model',
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      modelApi: new MockModelApi(),
      externalAgentRunner: async () => ({ text: 'unused' }),
      bridgeRuntimeProbe: async () => [
        { runtime: 'codex', available: true },
        { runtime: 'claude', available: true },
        { runtime: 'opencode', available: false },
      ],
      disableDefaultAgents: true,
    });
    try {
      const names = sdk.listAgentDefinitions().map(definition => definition.name);
      expect(names).toContain('bridge:mcode-cli');
      expect(names).toContain('bridge:codex');
      expect(names).toContain('bridge:claude');
      expect(names).not.toContain('bridge:api-only');
      expect(names).not.toContain('bridge:opencode');
      const mcode = sdk.listAgentDefinitions().find(definition => definition.name === 'bridge:mcode-cli');
      expect(mcode?.description).toContain('mcode');
      expect(mcode?.description).toContain('bridge-model');
    } finally {
      await sdk.close();
    }
  });

  it('routes configured bridge agents through the external runner with full bridge auth/model context', async () => {
    const homeDir = await createBridgeHome();
    const workDir = path.join(homeDir, 'work');
    await mkdir(workDir, { recursive: true });
    const captured: ExternalAgentRunRequest[] = [];
    const sdk = await createAgentSdk({
      model: 'test-model',
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      modelApi: new MockModelApi(),
      externalAgentRunner: async (request) => {
        captured.push(request);
        return { text: 'external result' };
      },
      bridgeRuntimeProbe: async () => [{ runtime: 'codex', available: true }],
      disableDefaultAgents: true,
    });
    try {
      const result = await sdk.runWithAgent('bridge:mcode-cli', 'do bridge work');
      expect(result.text).toBe('external result');
      expect(captured[0]).toMatchObject({
        runtime: 'mcode',
        agentName: 'bridge:mcode-cli',
        prompt: 'do bridge work',
        model: 'bridge-model',
        bridgeConfigName: 'mcode-cli',
        authSource: 'apiKey',
        apiKey: 'secret-bridge-key',
        baseURL: 'https://mcode.example.test',
        credentialProvider: 'openai',
        trustProjectResources: true,
      });

      const detected = await sdk.runWithAgent('bridge:codex', 'native auth work');
      expect(detected.text).toBe('external result');
      expect(captured[1]).toMatchObject({ runtime: 'codex', agentName: 'bridge:codex', prompt: 'native auth work' });
      expect(captured[1]?.bridgeConfigName).toBeUndefined();
      expect(captured[1]?.apiKey).toBeUndefined();
    } finally {
      await sdk.close();
    }
  });

  it('lets the conversation Agent tool delegate to bridge agents in the foreground and background', async () => {
    const homeDir = await createBridgeHome();
    const workDir = path.join(homeDir, 'work');
    await mkdir(workDir, { recursive: true });
    const captured: ExternalAgentRunRequest[] = [];
    const modelApi = new MockModelApi((_request, index) => {
      if (index === 0) {
        return makeMessage([{
          type: 'tool_use',
          id: 'toolu_bridge_1',
          name: 'Agent',
          input: { subagent_type: 'bridge:codex', description: 'delegate', prompt: 'delegate to codex' },
        }], 'tool_use');
      }
      return makeMessage([{ type: 'text', text: 'Main agent received external summary.' }]);
    });
    const sdk = await createAgentSdk({
      model: 'test-model',
      homeDir,
      workDir,
      sessionDirectory: path.join(homeDir, 'sessions'),
      modelApi,
      externalAgentRunner: async (request) => {
        captured.push(request);
        return { text: 'foreground external summary' };
      },
      bridgeRuntimeProbe: async () => [{ runtime: 'codex', available: true }],
      disableDefaultAgents: true,
    });
    try {
      const run = await sdk.run('Delegate this to the bridge agent.');
      expect(captured[0]).toMatchObject({ runtime: 'codex', agentName: 'bridge:codex', prompt: 'delegate to codex' });
      expect(run.toolCalls[0]?.outputText).toContain('foreground external summary');

      const launched = await sdk.agents.launchBackground('bridge:mcode-cli', 'background bridge task', { parentRunId: 'run-bg' });
      const completed = await sdk.tasks.wait(launched.id, { timeoutMs: 5_000 });
      expect(completed.status).toBe('completed');
      expect(completed.text).toContain('foreground external summary');
      const bgCall = captured.find(request => request.prompt === 'background bridge task');
      expect(bgCall).toMatchObject({
        runtime: 'mcode',
        agentName: 'bridge:mcode-cli',
        bridgeConfigName: 'mcode-cli',
        authSource: 'apiKey',
        apiKey: 'secret-bridge-key',
      });
    } finally {
      await sdk.close();
    }
  });
});
