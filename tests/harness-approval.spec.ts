import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createHarnessTestStack, ScriptedProvider, textResponse, toolCallResponse, waitForTaskStatus, type HarnessTestStack } from './harness-test-support.js';

const stacks: HarnessTestStack[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(stacks.splice(0).map(stack => stack.cleanup()));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function exists(filePath: string): Promise<boolean> {
  try { await access(filePath); return true; } catch { return false; }
}

describe('Harness approval flow', () => {
  it('waits for approval, then executes the approved Bash tool and completes', async () => {
    const provider = new ScriptedProvider([
      toolCallResponse('call_write', 'Bash', { command: 'echo approved > approved.txt' }),
      textResponse('approved and done'),
    ]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Create a marker' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_approval'], 15_000);
    const waiting = stack.service.getSnapshot(task.id);
    expect(waiting.task.status).toBe('waiting_approval');
    expect(waiting.runs[0]?.approval?.toolName).toBe('Bash');
    const approval = waiting.runs[0]?.approval;
    expect(approval).toBeTruthy();
    await stack.service.approve(task.id, approval!.interruptionId, 'approve');
    await waitForTaskStatus(stack.service, task.id, ['waiting_review', 'failed'], 20_000);
    expect(stack.service.getTask(task.id).status).toBe('waiting_review');
    expect(await exists(path.join(stack.dir, 'approved.txt'))).toBe(true);
    expect(await readFile(path.join(stack.dir, 'approved.txt'), 'utf8')).toContain('approved');
  });

  it('rejects a tool without executing it and lets the agent continue', async () => {
    const provider = new ScriptedProvider([
      toolCallResponse('call_write', 'Bash', { command: 'echo rejected > rejected.txt' }),
      textResponse('I did not run the command.'),
    ]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Try a rejected command' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_approval'], 15_000);
    const approval = stack.service.getSnapshot(task.id).runs[0]?.approval;
    await stack.service.approve(task.id, approval!.interruptionId, 'reject', 'Not needed.');
    await waitForTaskStatus(stack.service, task.id, ['waiting_review', 'failed'], 20_000);
    expect(stack.service.getTask(task.id).status).toBe('waiting_review');
    expect(await exists(path.join(stack.dir, 'rejected.txt'))).toBe(false);
    const events = stack.service.events(task.id).map(event => event.type);
    expect(events).toContain('approval.resolved');
  });

  it('cancels a task that is waiting for approval', async () => {
    const provider = new ScriptedProvider([
      toolCallResponse('call_write', 'Write', { file_path: 'never.txt', content: 'x' }),
      textResponse('ignored'),
    ]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Cancel me' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_approval'], 15_000);
    await stack.service.cancel(task.id);
    await waitForTaskStatus(stack.service, task.id, ['cancelled'], 10_000);
    expect(stack.service.getTask(task.id).status).toBe('cancelled');
  });
});
