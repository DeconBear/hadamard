import { randomUUID } from 'node:crypto';

import type { InterruptionDecision, SerializedRunState } from '../../runtime-v2/state.js';
import type { RunHandle } from '../../runtime-v2/agentRuntime.js';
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

interface ActiveVerification {
  controller: AbortController;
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
  private readonly activeVerifications = new Map<string, ActiveVerification>();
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
    for (const active of this.activeVerifications.values()) active.controller.abort('Harness is shutting down.');
    await Promise.allSettled([
      ...[...this.activeRuns.values()].map(active => active.promise),
      ...[...this.activeVerifications.values()].map(active => active.promise),
    ]);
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
    const events = this.options.storage.listEvents(taskId, 0, 2_000);
    return {
      task,
      session,
      runs: this.options.storage.listRuns(taskId),
      events,
      eventsTruncated: this.options.storage.countEvents(taskId) > events.length,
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
    if (this.activeVerifications.has(taskId)) throw new HarnessConflictError('Verification is still running for this task.');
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
      const failure = new Error('Checkpoint journal unavailable: ' + errorMessage(error));
      await this.failRun(taskId, run.id, failure);
      throw failure;
    }
    const agent = await this.options.engine.refreshAgent(selectedModel);
    const handle = this.options.engine.runtime.stream(agent, runInput, {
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
    const verification = this.activeVerifications.get(taskId);
    if (verification) {
      verification.controller.abort('Cancelled by user.');
      await verification.promise;
      const current = this.getTask(taskId);
      if (current.status !== 'cancelled') this.updateTaskStatus(current, 'cancelled');
      return { ok: true };
    }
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

  private async settleFinishingRun(runId: string): Promise<void> {
    const active = this.activeRuns.get(runId);
    if (!active) return;
    const run = this.options.storage.getRun(runId);
    if (run?.status !== 'waiting_approval' && run?.status !== 'interrupted') {
      throw new HarnessConflictError('This run is already being resumed.');
    }
    await active.promise;
  }

  async approve(taskId: string, interruptionId: string, outcome: 'approve' | 'reject', reason?: string): Promise<{ ok: true }> {
    const task = this.getTask(taskId);
    if (!task.currentRunId) throw new HarnessConflictError('No current run.');
    await this.settleFinishingRun(task.currentRunId);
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
    this.options.engine.agentForState(state, run.model ?? task.model);
    const handle = await this.resumeRuntime(task, resumedRun, state, [decision]);
    this.trackActive(taskId, resumedRun.id, handle);
    this.emit(taskId, 'run.resumed', { runId: run.id }, run.id);
    return { ok: true };
  }

  async resume(taskId: string): Promise<HarnessRunAccepted> {
    const task = this.getTask(taskId);
    if (!task.currentRunId) throw new HarnessConflictError('No current run to resume.');
    await this.settleFinishingRun(task.currentRunId);
    const run = this.options.storage.getRun(task.currentRunId);
    if (!run) throw new HarnessNotFoundError('Run not found: ' + task.currentRunId);
    const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
    if (!state) throw new HarnessConflictError('No resumable run state was found.');
    this.options.engine.agentForState(state, run.model ?? task.model);
    run.status = 'running';
    this.options.storage.updateRun(run);
    this.updateTaskStatus(task, 'running');
    const handle = await this.resumeRuntime(task, run, state);
    this.trackActive(taskId, run.id, handle);
    this.emit(taskId, 'run.resumed', { runId: run.id, recovered: true }, run.id);
    return { runId: run.id, taskId, attempt: run.attempt, status: 'running' };
  }

  private async resumeRuntime(task: HarnessTask, run: HarnessRun, state: SerializedRunState, decisions: readonly InterruptionDecision[] = []): Promise<RunHandle<string>> {
    const suffix = this.options.storage.listEvents(task.id).filter(event => event.type === 'run.resumed').length + 1;
    try {
      await this.options.journal.resumeRun({ sessionId: task.sessionId, runId: run.id, label: task.title, suffix });
      return this.options.engine.runtime.resume(state, decisions);
    } catch (error) {
      await this.failRun(task.id, run.id, error);
      throw error;
    }
  }

  async retry(taskId: string, model?: string): Promise<HarnessRunAccepted> {
    const input = this.options.storage.listRuns(taskId).at(-1)?.input;
    return this.startRun(taskId, input, model);
  }

  async accept(taskId: string): Promise<HarnessTask> {
    const task = this.getTask(taskId);
    if (task.status !== 'waiting_review') throw new HarnessConflictError('Only a task waiting for review can be accepted.');
    if (task.verification.commands.length > 0 && task.verificationStatus === 'not_run') {
      throw new HarnessConflictError('Verification is still running for this task.');
    }
    if (task.verification.required && task.verificationStatus === 'failed') {
      throw new HarnessConflictError('Verification failed (required); fix the workspace and rerun or re-verify before accepting.');
    }
    task.status = 'completed';
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'task.completed', { task }, task.currentRunId);
    return task;
  }

  async verify(taskId: string): Promise<{ task: HarnessTask; records: HarnessVerificationRecord[] }> {
    const task = this.getTask(taskId);
    if (this.activeVerifications.has(taskId)) throw new HarnessConflictError('Verification is already running.');
    if (task.status !== 'waiting_review' && task.status !== 'completed') {
      throw new HarnessConflictError('Verification can only run after the agent has produced a result.');
    }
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
      note: 'The workspace is not a git repository; showing only Edit/Write files recorded by the latest file checkpoint. Bash changes are not covered.',
    };
  }

  async listCheckpoints(taskId: string) {
    const task = this.getTask(taskId);
    const checkpoints = await this.options.journal.list(task.sessionId);
    const shellRuns = new Set(this.options.storage.listEvents(taskId).flatMap(event => {
      if (event.type !== 'run.event' || !event.runId) return [];
      const payload = event.payload as { type?: unknown; data?: { name?: unknown } };
      return payload.type === 'tool.started' && payload.data?.name === 'Bash' ? [event.runId] : [];
    }));
    return checkpoints.map(checkpoint => ({
      ...checkpoint,
      shellActivity: [...shellRuns].some(runId => checkpoint.turnId === runId || checkpoint.turnId.startsWith(runId + ':resume:')),
    }));
  }

  async restoreCheckpoint(taskId: string, checkpointId: string, mode: 'files' | 'conversation' | 'both', acknowledgePartial = false) {
    const task = this.getTask(taskId);
    if (task.currentRunId && this.activeRuns.has(task.currentRunId)) {
      throw new HarnessConflictError('Stop the active run before restoring files.');
    }
    if (this.activeVerifications.has(taskId)) throw new HarnessConflictError('Stop verification before restoring files.');
    const checkpoint = (await this.listCheckpoints(taskId)).find(item => item.id === checkpointId);
    if (!checkpoint) throw new HarnessNotFoundError('Checkpoint not found: ' + checkpointId);
    if (checkpoint.shellActivity && !acknowledgePartial) {
      throw new HarnessConflictError('This run executed Bash. Restoring covers only Edit/Write changes and will not roll back Shell changes; acknowledge the partial restore explicitly.');
    }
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
      } else if (run.status === 'interrupted' || run.status === 'waiting_approval') {
        if (state) {
          task.status = run.status;
          this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: true }, run.id);
        } else {
          run.status = 'failed';
          run.error = 'The saved run state is missing or unreadable; this run cannot be resumed.';
          run.finishedAt = nowIso();
          task.status = 'failed';
          task.lastError = run.error;
          this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: false }, run.id);
        }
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
      run.status = interruptionId ? 'waiting_approval' : 'interrupted';
      run.finishedAt = nowIso();
      if (interruptionId) {
        const reconciliationRequired = pending?.reconciliationRequired === true;
        run.approval = {
          interruptionId,
          runId,
          taskId,
          kind: reconciliationRequired ? 'reconciliation' : 'approval',
          toolName: pending?.call?.name ?? 'tool',
          toolInput: pending?.call?.input ?? null,
          reason: reconciliationRequired
            ? 'This tool may already have run. Approve only if you confirm it completed; it will not be executed again.'
            : 'This tool requires approval before it can run.',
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
    await this.options.journal.sealRun(runId, 'failed').catch(() => undefined);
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
    if (this.activeVerifications.has(task.id)) throw new HarnessConflictError('Verification is already running.');
    const controller = new AbortController();
    const active: ActiveVerification = { controller, promise: Promise.resolve() };
    this.activeVerifications.set(task.id, active);
    const operation = (async (): Promise<HarnessVerificationRecord[]> => {
      this.emit(task.id, 'verification.started', { commands }, runId);
      const records: HarnessVerificationRecord[] = [];
      for (const command of commands) {
        if (controller.signal.aborted) break;
        const startedAt = nowIso();
        const result = await runHarnessCommand({
          workspace: this.options.workspace,
          command,
          timeoutMs: task.verification.timeoutMs ?? 600_000,
          signal: controller.signal,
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
          status: controller.signal.aborted ? 'skipped' : result.exitCode === 0 ? 'passed' : 'failed',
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
      const cancelled = controller.signal.aborted;
      const passed = !cancelled && records.length === commands.length && records.every(record => record.status === 'passed');
      task.verificationStatus = cancelled ? 'not_run' : passed ? 'passed' : 'failed';
      task.status = cancelled ? 'cancelled' : 'waiting_review';
      task.updatedAt = nowIso();
      this.options.storage.updateTask(task);
      if (runId) {
        const run = this.options.storage.getRun(runId);
        if (run) {
          run.verification = [...(run.verification ?? []), ...records];
          this.options.storage.updateRun(run);
        }
      }
      this.emit(task.id, 'verification.completed', { passed, records, cancelled }, runId);
      this.emit(task.id, cancelled ? 'task.updated' : 'task.review', { task }, runId);
      return records;
    })();
    active.promise = operation.then(() => undefined).finally(() => {
      this.activeVerifications.delete(task.id);
    });
    return operation;
  }

  private emit(taskId: string, type: string, payload: unknown, runId?: string): HarnessEvent {
    const task = this.getTask(taskId);
    const attempt = runId ? this.options.storage.getRun(runId)?.attempt : undefined;
    const event = this.options.storage.appendEvent({
      taskId,
      sessionId: task.sessionId,
      ...(attempt !== undefined ? { attempt } : {}),
      ...(runId ? { runId } : {}),
      type,
      payload,
    });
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
