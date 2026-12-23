import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createHarnessContextCompactor } from '../src/hadamard/harness/compaction.js';
import { HarnessStorage, HarnessStorageCorruptionError } from '../src/hadamard/harness/storage.js';
import { AgentRuntime } from '../src/runtime-v2/agentRuntime.js';
import { ModelRegistry, createModelRef } from '../src/providers-v2/index.js';
import { nodeSqliteDriverFactory } from '../src/storage-v2/sqliteDriver.js';
import type { AgentSpec, InputItem } from '../src/core/index.js';
import { createHarnessTestStack, ScriptedProvider, textResponse, waitForTaskStatus, type HarnessTestStack } from './harness-test-support.js';

const stacks: HarnessTestStack[] = [];
const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(stacks.splice(0).map(stack => stack.cleanup()));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Harness context and storage hardening', () => {
  it('reloads AGENTS.md for each new run', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-agents-refresh-'));
    dirs.push(dir);
    await writeFile(path.join(dir, 'AGENTS.md'), 'VERSION_ONE');
    const provider = new ScriptedProvider([textResponse('first'), textResponse('second')]);
    const stack = await createHarnessTestStack({ provider, workspace: dir });
    stacks.push(stack);
    const first = stack.service.createTask({ goal: 'first' });
    await stack.service.startRun(first.id);
    await waitForTaskStatus(stack.service, first.id, ['waiting_review']);
    await writeFile(path.join(dir, 'AGENTS.md'), 'VERSION_TWO');
    const second = stack.service.createTask({ goal: 'second' });
    await stack.service.startRun(second.id);
    await waitForTaskStatus(stack.service, second.id, ['waiting_review']);
    const system = provider.requests[1]!.input.find(item => item.type === 'text' && item.role === 'system');
    expect(system?.type === 'text' && system.text).toContain('VERSION_TWO');
    expect(system?.type === 'text' && system.text).not.toContain('VERSION_ONE');
  });

  it('emits compaction evidence and counts summary usage', async () => {
    const provider = new ScriptedProvider([textResponse('cumulative summary'), textResponse('finished')]);
    const compactor = createHarnessContextCompactor({ thresholdTokens: 300 });
    const runtime = new AgentRuntime({
      models: new ModelRegistry([provider]),
      defaultModel: createModelRef('fake', 'fake-model'),
      contextCompactor: compactor,
    });
    const agent: AgentSpec = {
      id: 'compaction-test',
      name: 'Compaction test',
      instructions: 'Base instructions',
      model: createModelRef('fake', 'fake-model'),
    };
    const input: InputItem[] = [
      { type: 'text', role: 'system', text: 'system instructions' },
      ...Array.from({ length: 12 }, (_, index): InputItem => ({
        type: 'text',
        role: index % 2 === 0 ? 'user' : 'assistant',
        text: `message-${index}-` + 'x'.repeat(500),
      })),
    ];
    const handle = runtime.stream(agent, input, { runId: 'compact-run' });
    const events: string[] = [];
    for await (const event of handle) events.push(event.type);
    const result = await handle.result;
    expect(events).toContain('conversation.compacted');
    expect(result.status).toBe('completed');
    expect(result.usage.requests).toBe(2);
    expect(provider.requests).toHaveLength(2);
    expect(provider.requests[1]!.input.some(item => item.type === 'text' && item.text.includes('cumulative summary'))).toBe(true);
    await runtime.close();
  });

  it('fails closed on corrupt event JSON', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-corrupt-storage-'));
    dirs.push(dir);
    const filePath = path.join(dir, 'harness.sqlite');
    const storage = await HarnessStorage.open({ filePath });
    const session = storage.createSession({ id: 'session_corrupt', title: 'Corrupt', workspace: dir });
    storage.createTask({
      id: 'task_corrupt', sessionId: session.id, title: 'Corrupt', goal: 'Corrupt', workspace: dir,
      permissionMode: 'default', status: 'draft', verification: { commands: [], required: false },
      verificationStatus: 'not_required', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    storage.appendEvent({ taskId: 'task_corrupt', type: 'task.created', payload: {} });
    storage.close();
    const driver = await nodeSqliteDriverFactory.open(filePath);
    driver.prepare("UPDATE harness_events SET payload_json = '{' WHERE task_id = 'task_corrupt'").run();
    driver.close();
    const reopened = await HarnessStorage.open({ filePath });
    expect(() => reopened.listEvents('task_corrupt')).toThrow(HarnessStorageCorruptionError);
    reopened.close();
  });

  it('rejects a newer database schema and preserves versioned event envelopes', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-event-version-'));
    dirs.push(dir);
    const filePath = path.join(dir, 'harness.sqlite');
    const storage = await HarnessStorage.open({ filePath });
    const session = storage.createSession({ id: 'session_events', title: 'Events', workspace: dir });
    storage.createTask({
      id: 'task_events', sessionId: session.id, title: 'Events', goal: 'Events', workspace: dir,
      permissionMode: 'default', status: 'draft', verification: { commands: [], required: false },
      verificationStatus: 'not_required', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    storage.createRun({
      id: 'run_events', taskId: 'task_events', sessionId: session.id, attempt: 1,
      status: 'running', input: 'Events', output: '', startedAt: new Date().toISOString(),
    });
    for (let index = 0; index < 5; index += 1) {
      storage.appendEvent({ taskId: 'task_events', runId: 'run_events', attempt: 1, type: 'test.event', payload: { index } });
    }
    const events = storage.listEvents('task_events', 0, 2);
    expect(events.map(event => event.payload)).toEqual([{ index: 3 }, { index: 4 }]);
    expect(events.every(event => event.schemaVersion === 1 && event.sessionId === session.id && event.eventSeq === event.seq && event.attempt === 1)).toBe(true);
    expect(storage.countEvents('task_events')).toBe(5);
    storage.close();

    const driver = await nodeSqliteDriverFactory.open(filePath);
    driver.exec('PRAGMA user_version = 99');
    driver.close();
    await expect(HarnessStorage.open({ filePath })).rejects.toThrow(/newer than supported/);
  });
});
