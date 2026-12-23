import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { runHarnessCommand } from '../src/hadamard/harness/command.js';
import {
  createHarnessTestStack,
  ScriptedProvider,
  textResponse,
  toolCallResponse,
  waitForTaskStatus,
  waitForVerification,
  type HarnessTestStack,
} from './harness-test-support.js';

const stacks: HarnessTestStack[] = [];
const dirs: string[] = [];

afterEach(async () => {
  await Promise.all(stacks.splice(0).map(stack => stack.cleanup()));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Harness reliability hardening', () => {
  it('reconciles a started side effect without executing it again', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-reconcile-'));
    dirs.push(dir);
    const firstProvider = new ScriptedProvider([
      toolCallResponse('call_side_effect', 'Bash', { command: 'node -e "process.exit(0)"' }),
      textResponse('unused'),
    ]);
    const first = await createHarnessTestStack({ provider: firstProvider, workspace: dir });
    const task = first.service.createTask({ goal: 'Reconcile interrupted work' });
    await first.service.startRun(task.id);
    await waitForTaskStatus(first.service, task.id, ['waiting_approval']);
    const run = first.service.getSnapshot(task.id).runs[0]!;
    const state = first.storage.loadRunState<any>(run.id);
    state.status = 'running';
    state.pendingTool.status = 'started';
    state.pendingTool.effect = 'side-effect';
    delete state.pendingTool.interruptionId;
    first.storage.saveRunState(run.id, state);
    run.status = 'interrupted';
    delete run.approval;
    first.storage.updateRun(run);
    const interruptedTask = first.service.getTask(task.id);
    interruptedTask.status = 'interrupted';
    first.storage.updateTask(interruptedTask);
    await first.engine.close();
    first.storage.close();

    const secondProvider = new ScriptedProvider([textResponse('reconciled')]);
    const second = await createHarnessTestStack({ provider: secondProvider, workspace: dir });
    stacks.push(second);
    await second.service.resume(task.id);
    await waitForTaskStatus(second.service, task.id, ['waiting_approval']);
    const approval = second.service.getSnapshot(task.id).runs[0]?.approval;
    expect(approval?.kind).toBe('reconciliation');
    await second.service.approve(task.id, approval!.interruptionId, 'approve');
    await waitForTaskStatus(second.service, task.id, ['waiting_review', 'failed']);
    expect(second.service.getTask(task.id).status).toBe('waiting_review');
    expect(secondProvider.requests).toHaveLength(1);
    const finalUser = secondProvider.requests[0]!.input.at(-1);
    expect(JSON.stringify(finalUser)).toContain('reconciled');
    await expect.poll(async () => (await second.service.listCheckpoints(task.id))[0]?.status).toBe('completed');
  });

  it('seals a new checkpoint segment after a restarted Write', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-resume-journal-'));
    dirs.push(dir);
    const file = path.join(dir, 'resumed.txt');
    const firstProvider = new ScriptedProvider([
      toolCallResponse('call_resume_write', 'Write', { file_path: file, content: 'after restart' }),
      textResponse('unused'),
    ]);
    const first = await createHarnessTestStack({ provider: firstProvider, workspace: dir });
    const task = first.service.createTask({ goal: 'Resume checkpoint' });
    await first.service.startRun(task.id);
    await waitForTaskStatus(first.service, task.id, ['waiting_approval']);
    const approval = first.service.getSnapshot(task.id).runs[0]?.approval;
    await first.engine.close();
    first.storage.close();

    const second = await createHarnessTestStack({ provider: new ScriptedProvider([textResponse('finished')]), workspace: dir });
    stacks.push(second);
    await second.service.approve(task.id, approval!.interruptionId, 'approve');
    await waitForTaskStatus(second.service, task.id, ['waiting_review', 'failed']);
    expect(second.service.getTask(task.id).status).toBe('waiting_review');
    await expect.poll(async () => (await second.service.listCheckpoints(task.id))[0]?.status).toBe('completed');
    expect(await readFile(file, 'utf8')).toBe('after restart');
  });

  it('allows optional verification failures but still blocks required failures', async () => {
    const optionalStack = await createHarnessTestStack({ provider: new ScriptedProvider([textResponse('done')]) });
    stacks.push(optionalStack);
    const optional = optionalStack.service.createTask({
      goal: 'Optional verification',
      verificationCommands: ['node -e "process.exit(3)"'],
      verificationRequired: false,
    });
    await optionalStack.service.startRun(optional.id);
    await waitForTaskStatus(optionalStack.service, optional.id, ['waiting_review']);
    await waitForVerification(optionalStack.service, optional.id);
    expect(optionalStack.service.getTask(optional.id).verificationStatus).toBe('failed');
    expect((await optionalStack.service.accept(optional.id)).status).toBe('completed');

    const requiredStack = await createHarnessTestStack({ provider: new ScriptedProvider([textResponse('done')]) });
    stacks.push(requiredStack);
    const required = requiredStack.service.createTask({
      goal: 'Required verification',
      verificationCommands: ['node -e "process.exit(3)"'],
      verificationRequired: true,
    });
    await requiredStack.service.startRun(required.id);
    await waitForTaskStatus(requiredStack.service, required.id, ['waiting_review']);
    await waitForVerification(requiredStack.service, required.id);
    await expect(requiredStack.service.accept(required.id)).rejects.toThrow(/Verification failed \(required\)/);
  });

  it('cancels an active verification command and preserves the completed model run', async () => {
    const stack = await createHarnessTestStack({ provider: new ScriptedProvider([textResponse('done')]) });
    stacks.push(stack);
    const task = stack.service.createTask({
      goal: 'Cancel verification',
      verificationCommands: ['node -e "setTimeout(() => process.exit(0), 30000)"'],
      verificationRequired: true,
    });
    await stack.service.startRun(task.id);
    await expect.poll(() => stack.service.events(task.id).some(event => event.type === 'verification.started')).toBe(true);
    const started = Date.now();
    await stack.service.cancel(task.id);
    expect(Date.now() - started).toBeLessThan(5_000);
    const snapshot = stack.service.getSnapshot(task.id);
    expect(snapshot.task.status).toBe('cancelled');
    expect(snapshot.runs[0]?.status).toBe('completed');
    expect(snapshot.runs[0]?.verification?.at(-1)?.status).toBe('skipped');
  });

  it('requires explicit acknowledgement for a partial Shell checkpoint restore', async () => {
    const provider = new ScriptedProvider([
      toolCallResponse('call_shell', 'Bash', { command: 'echo shell > shell.txt' }),
      textResponse('done'),
    ]);
    const stack = await createHarnessTestStack({ provider, permissionMode: 'bypassPermissions' });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Shell checkpoint warning' });
    await stack.service.startRun(task.id);
    await waitForTaskStatus(stack.service, task.id, ['waiting_review']);
    await expect.poll(async () => (await stack.service.listCheckpoints(task.id))[0]?.status).toBe('completed');
    const checkpoint = (await stack.service.listCheckpoints(task.id))[0]!;
    expect(checkpoint.shellActivity).toBe(true);
    await expect(stack.service.restoreCheckpoint(task.id, checkpoint.id, 'files')).rejects.toThrow(/partial restore/);
    await expect(stack.service.restoreCheckpoint(task.id, checkpoint.id, 'files', true)).resolves.toMatchObject({ conflicts: [] });
  });

  it('writes complete command output to the artifact while bounding the preview', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-artifact-'));
    dirs.push(dir);
    const result = await runHarnessCommand({
      workspace: dir,
      command: 'node -e "process.stdout.write(Buffer.alloc(300000,120))"',
      artifactsDir: dir,
      runId: 'run',
      callId: 'call',
    });
    expect(result.truncated).toBe(true);
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(256 * 1024);
    const artifact = await readFile(result.artifactPath!);
    expect(artifact.includes(Buffer.alloc(300000, 120))).toBe(true);
  });

  it('fails clearly when a pending run has no recoverable state', async () => {
    const stack = await createHarnessTestStack({ provider: new ScriptedProvider([textResponse('unused')]) });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'Missing state' });
    const run = {
      id: 'run_missing_state',
      taskId: task.id,
      sessionId: task.sessionId,
      attempt: 1,
      status: 'waiting_approval' as const,
      input: task.goal,
      output: '',
      startedAt: new Date().toISOString(),
    };
    stack.storage.createRun(run);
    task.status = 'waiting_approval';
    task.currentRunId = run.id;
    stack.storage.updateTask(task);
    await stack.service.recover();
    expect(stack.service.getTask(task.id).status).toBe('failed');
    expect(stack.service.getTask(task.id).lastError).toContain('cannot be resumed');
  });
});
