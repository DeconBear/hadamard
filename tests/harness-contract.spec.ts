import { mkdtemp, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { HARNESS_TOOL_NAMES } from '../src/hadamard/harness/contracts.js';
import { createHarnessTestStack, ScriptedProvider, textResponse, waitForTaskStatus, waitForVerification, type HarnessTestStack } from './harness-test-support.js';

const stacks: HarnessTestStack[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(stacks.splice(0).map(stack => stack.cleanup()));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Harness contract', () => {
  it('runs a text task with exactly six tools and AGENTS.md-only instructions', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-contract-'));
    dirs.push(dir);
    await writeFile(path.join(dir, 'AGENTS.md'), '# Project rules\n\nAGENTS-SENTINEL: be precise.\n', 'utf8');
    await writeFile(path.join(dir, 'CLAUDE.md'), '# legacy context\n\nCLAUDE-SENTINEL: never inject me.\n', 'utf8');
    const provider = new ScriptedProvider([textResponse('hello harness')]);
    const stack = await createHarnessTestStack({ provider, workspace: dir });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Say hello' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_review'], 15_000);
    expect(stack.service.getTask(task.id).status).toBe('waiting_review');
    expect(provider.requests).toHaveLength(1);
    const request = provider.requests[0]!;
    expect(request.tools?.map(tool => tool.name)).toEqual([...HARNESS_TOOL_NAMES]);
    const system = request.input.find(item => item.type === 'text' && item.role === 'system');
    expect(system && system.type === 'text' ? system.text : '').toContain('AGENTS-SENTINEL');
    expect(system && system.type === 'text' ? system.text : '').not.toContain('CLAUDE-SENTINEL');
    expect(stack.engine.runtime.tools.list().map(tool => tool.name).sort()).toEqual([...HARNESS_TOOL_NAMES].sort());
    const session = stack.storage.loadSessionItems(task.sessionId);
    expect(session.items.length).toBeGreaterThan(0);
    const accepted = await stack.service.accept(task.id);
    expect(accepted.status).toBe('completed');
  });

  it('runs host verification commands and records evidence', async () => {
    const provider = new ScriptedProvider([textResponse('implemented')]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Do work', verificationCommands: ['node -e "process.exit(0)"'], verificationRequired: true });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_review'], 20_000);
    await waitForVerification(stack.service, task.id);
    const current = stack.service.getTask(task.id);
    expect(current.verificationStatus).toBe('passed');
    const records = stack.service.getSnapshot(task.id).runs[0]?.verification ?? [];
    expect(records).toHaveLength(1);
    expect(records[0]?.exitCode).toBe(0);
    const events = stack.service.events(task.id).map(event => event.type);
    expect(events).toContain('verification.record');
    expect(events).toContain('verification.completed');
  });

  it('marks failing verification without claiming success', async () => {
    const provider = new ScriptedProvider([textResponse('done')]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Do work', verificationCommands: ['node -e "process.exit(3)"'], verificationRequired: true });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_review'], 20_000);
    await waitForVerification(stack.service, task.id);
    expect(stack.service.getTask(task.id).verificationStatus).toBe('failed');
    expect(stack.service.getTask(task.id).status).toBe('waiting_review');
    await expect(stack.service.accept(task.id)).rejects.toThrow(/Verification failed/);
  });
});
