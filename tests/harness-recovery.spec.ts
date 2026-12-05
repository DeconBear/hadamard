import { mkdtemp, rm, writeFile } from 'node:fs/promises';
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

describe('Harness restart recovery', () => {
  it('recovers a run waiting for approval after a process restart and resumes it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-recovery-'));
    dirs.push(dir);
    await writeFile(path.join(dir, 'AGENTS.md'), '# Restart rules\n\nRESTART-AGENTS-SENTINEL\n', 'utf8');
    const firstProvider = new ScriptedProvider([
      toolCallResponse('call_after_restart', 'Bash', { command: 'echo restart > restart.txt' }),
      textResponse('should not be used before restart'),
    ]);
    const first = await createHarnessTestStack({ provider: firstProvider, workspace: dir });
    const task = first.service.createTask({ goal: 'Survive restart' });
    await first.service.startRun(task.id);
    await waitForTaskStatus(first.service, task.id, ['waiting_approval'], 15_000);
    const approval = first.service.getSnapshot(task.id).runs[0]?.approval;
    expect(approval).toBeTruthy();
    await first.engine.close();
    first.storage.close();

    const secondProvider = new ScriptedProvider([textResponse('recovered and finished')]);
    const second = await createHarnessTestStack({ provider: secondProvider, workspace: dir });
    stacks.push(second);
    const recovered = second.service.getSnapshot(task.id);
    expect(recovered.task.status).toBe('waiting_approval');
    expect(recovered.runs[0]?.status).toBe('waiting_approval');
    await second.service.approve(task.id, approval!.interruptionId, 'approve');
    await waitForTaskStatus(second.service, task.id, ['waiting_review', 'failed'], 20_000);
    expect(second.service.getTask(task.id).status).toBe('waiting_review');
    expect(secondProvider.requests.length).toBe(1);
    const system = secondProvider.requests[0]?.input.find(item => item.type === 'text' && item.role === 'system');
    expect(system && system.type === 'text' ? system.text : '').toContain('RESTART-AGENTS-SENTINEL');
  });
});
