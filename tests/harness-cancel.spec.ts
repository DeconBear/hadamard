import { describe, expect, it } from 'vitest';

import { createHarnessTestStack, ScriptedProvider, textResponse, waitForTaskStatus, type HarnessTestStack } from './harness-test-support.js';
import { afterEach } from 'vitest';

const stacks: HarnessTestStack[] = [];
afterEach(async () => { await Promise.all(stacks.splice(0).map(stack => stack.cleanup())); });

describe('Harness cancellation', () => {
  it('cancels an active model run', async () => {
    const provider = new ScriptedProvider([textResponse('too late')], 2_000);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Cancel an active run' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['running'], 5_000);
    await stack.service.cancel(task.id);
    await waitForTaskStatus(stack.service, task.id, ['cancelled'], 10_000);
    expect(stack.service.getTask(task.id).status).toBe('cancelled');
    const run = stack.service.getSnapshot(task.id).runs[0];
    expect(run?.status).toBe('cancelled');
    const events = stack.service.events(task.id).map(event => event.type);
    expect(events).toContain('run.cancelled');
  });
});
