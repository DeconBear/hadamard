import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import { afterEach, describe, expect, it } from 'vitest';

import {
  createAgentSdk,
  GOAL_METADATA_KEY,
  tool,
  type ModelApi,
  type ModelRequest,
  type ModelStreamHandle,
} from '../src/index.js';
import type { Message, MessageStreamEvent } from '../src/hadamard/provider/types.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function createSessionDirectory(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-goal-ctx-'));
  tempDirs.push(dir);
  return dir;
}

let messageCounter = 0;
function makeMessage(content: unknown[], stopReason: 'end_turn' | 'tool_use' = 'end_turn'): Message {
  messageCounter += 1;
  return {
    id: `msg_${messageCounter}`,
    type: 'message',
    role: 'assistant',
    model: 'test-model',
    content: content as Message['content'],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { cache_creation: null, cache_creation_input_tokens: null, cache_read_input_tokens: null, inference_geo: null, input_tokens: 10, output_tokens: 5 },
  } as Message;
}

class MockStream implements ModelStreamHandle {
  constructor(private readonly message: Message) {}
  async finalMessage(): Promise<Message> { return this.message; }
  async *[Symbol.asyncIterator](): AsyncIterator<MessageStreamEvent> { /* no events */ }
}

class MockModelApi implements ModelApi {
  readonly createCalls: ModelRequest[] = [];
  async createMessage(request: ModelRequest): Promise<Message> {
    this.createCalls.push(structuredClone(request));
    return makeMessage([{ type: 'text', text: 'done' }]);
  }
  streamMessage(request: ModelRequest): ModelStreamHandle {
    this.createCalls.push(structuredClone(request));
    return new MockStream(makeMessage([{ type: 'text', text: 'done' }]));
  }
}

describe('goal runtime context injection', () => {
  it('injects the goal prompt and goal tools when an active goal exists', async () => {
    const sessionDirectory = await createSessionDirectory();
    const modelApi = new MockModelApi();
    const sdk = await createAgentSdk({
      model: 'test-model',
      sessionDirectory,
      workDir: sessionDirectory,
      modelApi,
    });
    try {
      const session = await sdk.createSession({ title: 'goal ctx' });
      // Seed a goal via the legacy metadata shape (the service normalizes it).
      await session.mergeMetadata({
        [GOAL_METADATA_KEY]: {
          objective: 'ship the checkpoint feature',
          status: 'active',
          setAt: '2026-07-29T00:00:00Z',
        },
      });
      await session.send('what should I do?');

      const request = modelApi.createCalls[0]!;
      expect(request.system).toContain('Active goal');
      expect(request.system).toContain('ship the checkpoint feature');
      expect(request.tools?.some(t => t.name === 'GetGoal')).toBe(true);
      expect(request.tools?.some(t => t.name === 'CreateGoal')).toBe(true);
      expect(request.tools?.some(t => t.name === 'UpdateGoal')).toBe(true);
      const persisted = (await sdk.goals.status(session.id)).goal!;
      expect(persisted.evidence).toEqual([]);
      expect(persisted.consumption).toEqual({ turns: 1, toolIterations: 0, tokens: 15 });
      expect(persisted.turnReceipts.at(-1)?.outcome).toBe('no_change');
    } finally {
      await sdk.close();
    }
  });

  it('does not inject goal context when no goal is set', async () => {
    const sessionDirectory = await createSessionDirectory();
    const modelApi = new MockModelApi();
    const sdk = await createAgentSdk({
      model: 'test-model',
      sessionDirectory,
      workDir: sessionDirectory,
      modelApi,
    });
    try {
      const session = await sdk.createSession({ title: 'no goal' });
      await session.send('hello');

      const request = modelApi.createCalls[0]!;
      expect(String(request.system ?? '')).not.toContain('Active goal');
      expect(request.tools?.some(t => t.name === 'GetGoal')).toBe(true);
      expect(request.tools?.some(t => t.name === 'CreateGoal')).toBe(true);
    } finally {
      await sdk.close();
    }
  });

  it('stops the current run when the Goal requires replanning after a tool boundary', async () => {
    const sessionDirectory = await createSessionDirectory();
    let modelCalls = 0;
    const modelApi: ModelApi = {
      async createMessage() {
        modelCalls += 1;
        if (modelCalls > 1) throw new Error('replanning must not make another model request');
        return makeMessage([{
          type: 'tool_use',
          id: 'force-replan-call',
          name: 'force_replan',
          input: {},
        }], 'tool_use');
      },
      streamMessage(): ModelStreamHandle { throw new Error('not used'); },
    };
    const sdk = await createAgentSdk({
      model: 'test-model',
      sessionDirectory,
      workDir: sessionDirectory,
      modelApi,
    });
    try {
      const session = await sdk.createSession({ title: 'replan boundary' });
      await session.mergeMetadata({
        [GOAL_METADATA_KEY]: { objective: 'ship', status: 'active', setAt: '2026-07-29T00:00:00Z' },
      });
      const force = tool(
        { name: 'force_replan', description: 'Force replan.', inputSchema: z.strictObject({}) },
        async () => {
          await (await sdk.goals.serviceForSession(session)).forceReplan('test_boundary');
          return 'replan requested';
        },
      );
      const result = await session.send('work', { tools: [force] });
      expect(result.incompleteReason).toBe('goal_stopped:replan_required');
      expect(modelCalls).toBe(1);
    } finally {
      await sdk.close();
    }
  });

  it('blocks a complete goal before making another model request', async () => {
    const sessionDirectory = await createSessionDirectory();
    const modelApi = new MockModelApi();
    const sdk = await createAgentSdk({
      model: 'test-model',
      sessionDirectory,
      workDir: sessionDirectory,
      modelApi,
    });
    try {
      const session = await sdk.createSession({ title: 'done goal' });
      await session.mergeMetadata({
        [GOAL_METADATA_KEY]: {
          version: 1,
          objective: 'finished',
          status: 'complete',
          evidence: [],
          blockAudit: [],
          createdAt: '2026-07-29T00:00:00Z',
          updatedAt: '2026-07-29T00:00:00Z',
          revision: 1,
        },
      });
      await expect(session.send('anything else?')).rejects.toMatchObject({
        code: 'goal_execution_blocked',
      });
      expect(modelApi.createCalls).toHaveLength(0);
    } finally {
      await sdk.close();
    }
  });
});
