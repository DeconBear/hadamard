import { randomUUID } from 'node:crypto';

import type { InterruptionDecision, SerializedRunState } from '../runtime-v2/state.js';
import type { RunHandle } from '../runtime-v2/agentRuntime.js';
import type { RunEvent } from '../events/runEvents.js';
import { runHarnessCommand } from './command.js';
import type {
  HarnessApproval,
  HarnessCreateTaskRequest,
  HarnessDiff,
  HarnessEvent,
  HarnessPermissionMode,
  HarnessRun,
  HarnessRunAccepted,
  HarnessSession,
  HarnessTask,
  HarnessTaskSnapshot,
  HarnessTaskStatus,
  HarnessUsage,
  HarnessVerificationRecord,
  HarnessVerificationSpec,
} from './contracts.js';
import { isHarnessPermissionMode } from './contracts.js';
import { computeHarnessDiff } from './diff.js';
import type { HarnessEngine } from './engine.js';
import type { HarnessFileJournal } from './fileJournal.js';
import { HarnessStorage } from './storage.js';

export class HarnessConflictError extends Error {
  constructor(message: string) { super(message); this.name = 'HarnessConflictError'; }
}

export class HarnessNotFoundError extends Error {
  constructor(message: string) { super(message); this.name = 'HarnessNotFoundError'; }
}

interface ActiveRun {
  taskId: string;
  handle: RunHandle<string>;
  promise: Promise<void>;
}

type HarnessEventListener = (event: HarnessEvent) => void;

export interface HarnessTaskServiceOptions {
  storage: HarnessStorage;
  engine: HarnessEngine;
  journal: HarnessFileJournal;
  workspace: string;
  artifactsDir: string;
  defaultPermissionMode?: HarnessPermissionMode;
}

function id(prefix: string): string { return prefix + '_' + randomUUID().replace(/-/g, '').slice(0, 16); }
function nowIso(): string { return new Date().toISOString(); }
function titleFromGoal(goal: string): string {
  const line = goal.split(/\r?\n/u).map(item => item.trim()).find(Boolean) || 'Untitled task';
  return line.length > 80 ? line.slice(0, 77) + '…' : line;
}
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function normalizeModel(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= 200 ? trimmed : undefined;
}

export class HarnessTaskService {
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly cancelRequested = new Set<string>();
  private readonly listeners = new Set<HarnessEventListener>();

  constructor(private readonly options: HarnessTaskServiceOptions) {}

  subscribe(listener: HarnessEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async close(): Promise<void> {
    for (const active of this.activeRuns.values()) {
      try { active.handle.cancel('Harness is shutting down.'); } catch { /* already settled */ }
    }
    await Promise.allSettled([...this.activeRuns.values()].map(active => active.promise));
  }

  listTasks(): HarnessTask[] { return this.options.storage.listTasks(); }

  getTask(taskId: string): HarnessTask {
    const task = this.options.storage.getTask(taskId);
    if (!task) throw new HarnessNotFoundError('Task not found: ' + taskId);
    return task;
  }

  getSnapshot(taskId: string): HarnessTaskSnapshot {
    const task = this.getTask(taskId);
    const session = this.options.storage.getSession(task.sessionId);
    if (!session) throw new HarnessNotFoundError('Session not found: ' + task.sessionId);
    return {
      task,
      session,
      runs: this.options.storage.listRuns(taskId),
      events: this.options.storage.listEvents(taskId),
    };
  }

  events(taskId: string, afterSeq = 0): HarnessEvent[] {
    this.getTask(taskId);
    return this.options.storage.listEvents(taskId, afterSeq);
  }

  createTask(input: HarnessCreateTaskRequest): HarnessTask {
    const goal = String(input.goal ?? '').trim();
    if (!goal) throw new Error('A task goal is required.');
    if (goal.length > 100_000) throw new Error('Task goal is too long.');
    const requestedModel = normalizeModel(input.model) ?? this.options.engine.defaultModel;
    const permissionMode = isHarnessPermissionMode(input.permissionMode)
      ? input.permissionMode
      : (this.options.defaultPermissionMode ?? 'default');
    const commands = (input.verificationCommands ?? [])
      .map(command => command.trim())
      .filter(Boolean)
      .slice(0, 20);
    const verification: HarnessVerificationSpec = {
      commands,
      required: typeof input.verificationRequired === 'boolean' ? input.verificationRequired : commands.length > 0,
    };
    const createdAt = nowIso();
    const session: HarnessSession = this.options.storage.createSession({
      id: id('session'),
      title: titleFromGoal(goal),
      workspace: this.options.workspace,
    });
    const task: HarnessTask = {
      id: id('task'),
      sessionId: session.id,
      title: (input.title?.trim() || titleFromGoal(goal)).slice(0, 200),
      goal,
      workspace: this.options.workspace,
      permissionMode,
      status: 'draft',
      verification,
      verificationStatus: verification.commands.length ? 'not_run' : 'not_required',
      createdAt,
      updatedAt: createdAt,
      model: requestedModel,
    };
    this.options.storage.createTask(task);
    this.emit(task.id, 'task.created', { task });
    return task;
  }

  async startRun(taskId: string, input?: string, model?: string): Promise<HarnessRunAccepted> {
    const task = this.getTask(taskId);
    if (this.activeRuns.has(task.currentRunId ?? '')) throw new HarnessConflictError('A run is already active for this task.');
    if (task.status === 'waiting_approval') throw new HarnessConflictError('Approve or reject the pending tool first.');
    if (task.status === 'interrupted') throw new HarnessConflictError('Resume the interrupted run first.');
    const runs = this.options.storage.listRuns(taskId);
    const attempt = runs.length + 1;
    const startedAt = nowIso();
    const runInput = (input ?? '').trim() || task.goal;
    const selectedModel = normalizeModel(model) ?? task.model ?? this.options.engine.defaultModel;
    const run: HarnessRun = {
      id: id('run'),
      taskId,
      sessionId: task.sessionId,
      attempt,
      status: 'running',
      input: runInput,
      output: '',
      startedAt,
      model: selectedModel,
    };
    this.options.storage.createRun(run);
    const runningTask: HarnessTask = {
      ...task,
      status: 'running',
      currentRunId: run.id,
      updatedAt: nowIso(),
      lastError: undefined,
      model: selectedModel,
    };
    delete runningTask.lastError;
    this.options.storage.updateTask(runningTask);
    this.emit(taskId, 'run.started', { runId: run.id, attempt, input: runInput }, run.id);
    this.emit(taskId, 'task.updated', { task: runningTask }, run.id);
    try {
      await this.options.journal.beginRun({ sessionId: task.sessionId, runId: run.id, label: task.title });
    } catch (error) {
      this.emit(taskId, 'error', { message: 'Checkpoint journal unavailable: ' + errorMessage(error) }, run.id);
    }
    const handle = this.options.engine.runtime.stream(this.options.engine.agentFor(selectedModel), runInput, {
      runId: run.id,
      sessionId: task.sessionId,
      tenantId: 'local',
      workspaceId: task.workspace,
      metadata: {
        harnessSessionId: task.sessionId,
        harnessPermissionMode: task.permissionMode,
        harnessTaskId: task.id,
        harnessAttempt: attempt,
      },
    });
    const active: ActiveRun = { taskId, handle, promise: Promise.resolve() };
    this.activeRuns.set(run.id, active);
    active.promise = this.consumeRun(taskId, run.id, handle).catch(async error => {
      await this.failRun(taskId, run.id, error);
    }).finally(() => { this.activeRuns.delete(run.id); });
    return { runId: run.id, taskId, attempt, status: 'running' };
  }

  async cancel(taskId: string): Promise<{ ok: true }> {
    const task = this.getTask(taskId);
    if (!task.currentRunId) {
      this.updateTaskStatus(task, 'cancelled');
      return { ok: true };
    }
    const run = this.options.storage.getRun(task.currentRunId);
    if (!run) return { ok: true };
    const active = this.activeRuns.get(run.id);
    if (active) {
      this.cancelRequested.add(run.id);
      try { active.handle.cancel('Cancelled by user.'); } catch { /* already settled */ }
      const current = this.options.storage.getRun(run.id);
      if (current && (current.status === 'waiting_approval' || current.status === 'interrupted')) {
        this.cancelRequested.delete(run.id);
        this.finalizeCancelledRun(task, current);
      }
      return { ok: true };
    }
    if (run.status === 'waiting_approval' || run.status === 'interrupted' || run.status === 'running') {
      this.finalizeCancelledRun(task, run);
    }
    return { ok: true };
  }

  private finalizeCancelledRun(task: HarnessTask, run: HarnessRun): void {
    run.status = 'cancelled';
    run.finishedAt = nowIso();
    this.options.storage.updateRun(run);
    this.options.storage.deleteRunState(run.id);
    this.updateTaskStatus(task, 'cancelled');
    this.emit(task.id, 'run.cancelled', { runId: run.id, reason: 'Cancelled by user.' }, run.id);
  }

  async approve(taskId: string, interruptionId: string, outcome: 'approve' | 'reject', reason?: string): Promise<{ ok: true }> {
    const task = this.getTask(taskId);
    if (!task.currentRunId) throw new HarnessConflictError('No current run.');
    const run = this.options.storage.getRun(task.currentRunId);
    if (!run) throw new HarnessNotFoundError('Run not found: ' + task.currentRunId);
    if (!run.approval || run.approval.interruptionId !== interruptionId) {
      throw new HarnessConflictError('No matching pending approval.');
    }
    const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
    if (!state) throw new HarnessConflictError('The interrupted run state is missing.');
    const decision: InterruptionDecision = {
      interruptionId,
      outcome,
      ...(reason ? { reason } : {}),
    };
    run.status = 'waiting_approval';
    this.options.storage.updateRun(run);
    this.emit(taskId, 'approval.resolved', { runId: run.id, interruptionId, outcome, reason: reason ?? '' }, run.id);
    const resumedRun: HarnessRun = { ...run, status: 'running', approval: undefined };
    delete resumedRun.approval;
    this.options.storage.updateRun(resumedRun);
    this.updateTaskStatus(task, 'running');
    this.emit(taskId, 'run.resumed', { runId: run.id }, run.id);
    this.options.engine.agentFor(run.model ?? task.model);
    const handle = this.options.engine.runtime.resume(state, [decision]);
    this.trackActive(taskId, resumedRun.id, handle);
    return { ok: true };
  }

  async resume(taskId: string): Promise<HarnessRunAccepted> {
    const task = this.getTask(taskId);
    if (!task.currentRunId) throw new HarnessConflictError('No current run to resume.');
    const run = this.options.storage.getRun(task.currentRunId);
    if (!run) throw new HarnessNotFoundError('Run not found: ' + task.currentRunId);
    const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
    if (!state) throw new HarnessConflictError('No resumable run state was found.');
    this.options.engine.agentFor(run.model ?? task.model);
    const handle = this.options.engine.runtime.resume(state);
    run.status = 'running';
    this.options.storage.updateRun(run);
    this.updateTaskStatus(task, 'running');
    this.emit(taskId, 'run.resumed', { runId: run.id, recovered: true }, run.id);
    this.trackActive(taskId, run.id, handle);
    return { runId: run.id, taskId, attempt: run.attempt, status: 'running' };
  }

  async retry(taskId: string, model?: string): Promise<HarnessRunAccepted> {
    return this.startRun(taskId, undefined, model);
  }

  async accept(taskId: string): Promise<HarnessTask> {
    const task = this.getTask(taskId);
    if (task.status !== 'waiting_review') throw new HarnessConflictError('Only a task waiting for review can be accepted.');
    if (task.verification.commands.length > 0 && task.verificationStatus === 'not_run') {
      throw new HarnessConflictError('Verification is still running for this task.');
    }
    if (task.verificationStatus === 'failed') {
      throw new HarnessConflictError('Verification failed; fix the workspace and rerun or re-verify before accepting.');
    }
    task.status = 'completed';
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'task.completed', { task }, task.currentRunId);
    return task;
  }

  async verify(taskId: string): Promise<{ task: HarnessTask; records: HarnessVerificationRecord[] }> {
    const task = this.getTask(taskId);
    const records = await this.runVerification(task);
    return { task: this.getTask(taskId), records };
  }

  async getDiff(taskId: string): Promise<HarnessDiff> {
    const task = this.getTask(taskId);
    const gitDiff = await computeHarnessDiff(this.options.workspace);
    if (gitDiff.available) return gitDiff;
    const checkpoints = await this.options.journal.list(task.sessionId).catch(() => []);
    const latest = checkpoints[0];
    if (!latest) return gitDiff;
    const preview = await this.options.journal.preview(task.sessionId, latest.id).catch(() => null);
    if (!preview || preview.files.length === 0) return gitDiff;
    return {
      available: true,
      source: 'checkpoint',
      files: preview.files.map(file => ({ path: file.path, status: file.action })),
      patch: '',
      truncated: false,
      computedAt: new Date().toISOString(),
      note: 'The workspace is not a git repository; showing files recorded by the latest file checkpoint.',
    };
  }

  listCheckpoints(taskId: string) {
    const task = this.getTask(taskId);
    return this.options.journal.list(task.sessionId);
  }

  async restoreCheckpoint(taskId: string, checkpointId: string, mode: 'files' | 'conversation' | 'both') {
    const task = this.getTask(taskId);
    const result = await this.options.journal.restore({
      sessionId: task.sessionId,
      checkpointId,
      mode,
      confirm: true,
      force: false,
    });
    this.emit(taskId, 'task.updated', { task, checkpointRestored: checkpointId });
    return result;
  }

  async recover(): Promise<void> {
    const runs = this.options.storage.listRunsByStatus(['running', 'waiting_approval', 'interrupted']);
    for (const run of runs) {
      const task = this.options.storage.getTask(run.taskId);
      if (!task) continue;
      const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
      if (run.status === 'running') {
        if (state) {
          run.status = 'interrupted';
          task.status = 'interrupted';
          task.lastError = 'The Harness process restarted while this run was active. Resume it from the checkpoint.';
          this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: true }, run.id);
        } else {
          run.status = 'failed';
          run.error = 'The Harness process restarted and no checkpoint was found.';
          task.status = 'failed';
          task.lastError = run.error;
          this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: false }, run.id);
        }
      } else if (run.status === 'interrupted') {
        task.status = 'interrupted';
        this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: true }, run.id);
      } else if (run.status === 'waiting_approval') {
        task.status = 'waiting_approval';
      }
      task.updatedAt = nowIso();
      this.options.storage.updateTask(task);
      this.options.storage.updateRun(run);
    }
  }

  private trackActive(taskId: string, runId: string, handle: RunHandle<string>): void {
    const active: ActiveRun = { taskId, handle, promise: Promise.resolve() };
    this.activeRuns.set(runId, active);
    active.promise = this.consumeRun(taskId, runId, handle)
      .catch(async error => { await this.failRun(taskId, runId, error); })
      .finally(() => { this.activeRuns.delete(runId); });
  }

  private async consumeRun(taskId: string, runId: string, handle: RunHandle<string>): Promise<void> {
    try {
      for await (const event of handle) {
        await this.recordRuntimeEvent(taskId, runId, event);
      }
      const result = await handle.result;
      await this.finishRun(taskId, runId, result);
    } catch (error) {
      await this.failRun(taskId, runId, error);
    } finally {
      const run = this.options.storage.getRun(runId);
      const status = run?.status === 'completed' ? 'completed' : run?.status === 'failed' ? 'failed' : 'aborted';
      await this.options.journal.sealRun(runId, status).catch(() => undefined);
    }
  }

  private async recordRuntimeEvent(taskId: string, runId: string, event: RunEvent): Promise<void> {
    const payload = {
      eventId: event.eventId,
      sequence: event.sequence,
      type: event.type,
      data: event.data,
      timestamp: event.timestamp,
    };
    this.emit(taskId, 'run.event', payload, runId);
  }

  private async finishRun(taskId: string, runId: string, result: { status: 'completed' | 'interrupted' | 'cancelled'; output: string; usage: { inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number } }): Promise<void> {
    const task = this.getTask(taskId);
    const run = this.options.storage.getRun(runId);
    if (!run) return;
    if (this.cancelRequested.delete(runId)) {
      this.finalizeCancelledRun(task, run);
      return;
    }
    run.usage = mapUsage(result.usage);
    if (result.status === 'interrupted') {
      const state = this.options.storage.loadRunState<SerializedRunState>(runId);
      const pending = state?.pendingTool;
      const interruptionId = pending?.interruptionId;
      run.status = 'waiting_approval';
      run.finishedAt = nowIso();
      if (interruptionId) {
        run.approval = {
          interruptionId,
          runId,
          taskId,
          toolName: pending?.call?.name ?? 'tool',
          toolInput: pending?.call?.input ?? null,
          reason: 'This tool requires approval before it can run.',
          requestedAt: nowIso(),
        } satisfies HarnessApproval;
      }
      this.options.storage.updateRun(run);
      task.status = interruptionId ? 'waiting_approval' : 'interrupted';
      task.updatedAt = nowIso();
      this.options.storage.updateTask(task);
      if (run.approval) {
        this.emit(taskId, 'run.waiting_approval', { runId, approval: run.approval }, runId);
      } else {
        this.emit(taskId, 'run.interrupted', { runId, request: 'This run was interrupted. It can be resumed.' }, runId);
      }
      this.emit(taskId, 'task.updated', { task }, runId);
      return;
    }
    run.finishedAt = nowIso();
    if (result.status === 'cancelled') {
      run.status = 'cancelled';
      this.options.storage.updateRun(run);
      this.updateTaskStatus(task, 'cancelled');
      this.emit(taskId, 'run.cancelled', { runId, reason: 'Cancelled by user.' }, runId);
      return;
    }
    run.status = 'completed';
    run.output = typeof result.output === 'string' ? result.output : String(result.output ?? '');
    this.options.storage.updateRun(run);
    task.status = 'waiting_review';
    task.verificationStatus = task.verification.commands.length ? 'not_run' : 'not_required';
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'run.completed', { runId, output: run.output, usage: run.usage }, runId);
    this.emit(taskId, 'task.review', { task }, runId);
    if (task.verification.commands.length) {
      await this.runVerification(task);
    }
  }

  private async failRun(taskId: string, runId: string, error: unknown): Promise<void> {
    const task = this.options.storage.getTask(taskId);
    const run = this.options.storage.getRun(runId);
    if (!task || !run) return;
    const message = errorMessage(error);
    run.status = 'failed';
    run.error = message;
    run.finishedAt = nowIso();
    this.options.storage.updateRun(run);
    task.status = 'failed';
    task.lastError = message;
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'run.failed', { runId, error: message }, runId);
    this.emit(taskId, 'task.updated', { task }, runId);
  }

  private updateTaskStatus(task: HarnessTask, status: HarnessTaskStatus): void {
    task.status = status;
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(task.id, 'task.updated', { task }, task.currentRunId);
  }

  private async runVerification(task: HarnessTask): Promise<HarnessVerificationRecord[]> {
    const commands = task.verification.commands;
    const runId = task.currentRunId;
    if (!commands.length) {
      task.verificationStatus = task.verificationStatus === 'not_required' ? 'not_required' : 'not_run';
      this.options.storage.updateTask(task);
      return [];
    }
    this.emit(task.id, 'verification.started', { commands }, runId);
    const records: HarnessVerificationRecord[] = [];
    for (const command of commands) {
      const startedAt = nowIso();
      const result = await runHarnessCommand({
        workspace: this.options.workspace,
        command,
        timeoutMs: task.verification.timeoutMs ?? 600_000,
        artifactsDir: this.options.artifactsDir,
        runId,
        callId: 'verify',
      }).catch(error => ({
        command,
        exitCode: null,
        stdout: '',
        stderr: errorMessage(error),
        durationMs: 0,
        timedOut: false,
        truncated: false,
      }));
      const record: HarnessVerificationRecord = {
        id: id('verification'),
        taskId: task.id,
        ...(runId ? { runId } : {}),
        command,
        status: result.exitCode === 0 ? 'passed' : 'failed',
        exitCode: result.exitCode,
        durationMs: result.durationMs,
        stdout: result.stdout.slice(0, 20_000),
        stderr: result.stderr.slice(0, 20_000),
        truncated: result.truncated,
        startedAt,
        completedAt: nowIso(),
      };
      records.push(record);
      this.emit(task.id, 'verification.record', { record }, runId);
    }
    const passed = records.every(record => record.status === 'passed');
    task.verificationStatus = passed ? 'passed' : 'failed';
    task.status = 'waiting_review';
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    if (runId) {
      const run = this.options.storage.getRun(runId);
      if (run) {
        run.verification = [...(run.verification ?? []), ...records];
        this.options.storage.updateRun(run);
      }
    }
    this.emit(task.id, 'verification.completed', { passed, records }, runId);
    this.emit(task.id, 'task.review', { task }, runId);
    return records;
  }

  private emit(taskId: string, type: string, payload: unknown, runId?: string): HarnessEvent {
    const event = this.options.storage.appendEvent({ taskId, ...(runId ? { runId } : {}), type, payload });
    for (const listener of this.listeners) {
      try { listener(event); } catch { /* one broken SSE client must not break the run */ }
    }
    return event;
  }

}

function mapUsage(usage: { inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number }): HarnessUsage {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    costUsd: usage.costUsd,
  };
}
