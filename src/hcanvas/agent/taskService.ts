import { randomUUID } from 'node:crypto';
import type { InterruptionDecision, SerializedRunState } from '../../runtime-v2/state.js';
import type { RunHandle } from '../../runtime-v2/agentRuntime.js';
import type { JsonObject } from '../../core/index.js';
import type { AgentSpec } from '../../core/agent-spec.js';
import type {
  HcAgentApprovalRequest, HcAgentCreateTaskRequest, HcAgentEvent, HcAgentReconcileRequest, HcAgentRun,
  HcAgentRunAccepted, HcAgentSession, HcAgentTask, HcAgentTaskSnapshot,
} from './contracts.js';
import { isHcAgentPermissionMode, isHcAgentScope } from './contracts.js';
import { summarizeHcOps, summarizeNotebookOps } from '../opSummary.js';
import type { HcDocument, HcOp } from '../types.js';
import type { HcanvasAgentStorage } from './storage.js';
import type { HcanvasAgentEngine } from './runtimeEngine.js';
import type { HcStore } from '../store.js';
import { scopeDocId } from './scope.js';

function id(prefix: string): string { return prefix + '_' + randomUUID().replace(/-/g, '').slice(0, 20); }
function nowIso(): string { return new Date().toISOString(); }
function message(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function title(goal: string): string { const line = goal.split(/\r?\n/u).find(line => line.trim())?.trim() || 'Hcanvas Agent task'; return line.length > 80 ? line.slice(0, 77) + '…' : line; }
interface ActiveRun { taskId: string; handle: RunHandle<string>; promise: Promise<void> }
type Listener = (event: HcAgentEvent) => void;

export class HcanvasAgentTaskService {
  private readonly active = new Map<string, ActiveRun>();
  private readonly cancelled = new Set<string>();
  private readonly listeners = new Set<Listener>();
  constructor(private readonly options: { storage: HcanvasAgentStorage; engine: HcanvasAgentEngine; workspace: string; store: HcStore }) {}

  subscribe(listener: Listener): () => void { this.listeners.add(listener); return () => this.listeners.delete(listener); }
  listTasks(limit?: number): HcAgentTask[] { return this.options.storage.listTasks(limit); }
  getTask(taskId: string): HcAgentTask { const task = this.options.storage.getTask(taskId); if (!task) throw new Error('Agent task not found: ' + taskId); return task; }
  getSnapshot(taskId: string): HcAgentTaskSnapshot {
    const task = this.getTask(taskId);
    const session = this.options.storage.getSession(task.sessionId);
    if (!session) throw new Error('Agent session not found: ' + task.sessionId);
    const events = this.options.storage.listEvents(taskId, 0, 2000);
    return { task, session, runs: this.options.storage.listRuns(taskId), events, eventsTruncated: this.options.storage.countEvents(taskId) > events.length };
  }
  events(taskId: string, afterSeq = 0, limit?: number): HcAgentEvent[] { this.getTask(taskId); return this.options.storage.listEvents(taskId, afterSeq, limit); }
  readArtifact<T>(artifactId: string): { id: string; runId: string; mediaType?: string; name?: string; content: T } | null { return this.options.storage.readArtifact<T>(artifactId); }
  async previewApproval(taskId: string, interruptionId: string): Promise<unknown> {
    const task = this.getTask(taskId);
    const run = task.currentRunId ? this.options.storage.getRun(task.currentRunId) : null;
    const approval = run?.approval;
    if (!run || !approval || approval.interruptionId !== interruptionId) throw new Error('Approval preview is not available for this interruption.');
    if (!approval.toolInput || typeof approval.toolInput !== 'object' || Array.isArray(approval.toolInput)) throw new Error('Approval tool input is not previewable.');
    if (approval.toolName !== 'document_apply' && approval.toolName !== 'notebook_apply') throw new Error('This tool does not support Dry Run preview.');
    const tool = this.options.engine.runtime.tools.resolve(approval.toolName);
    if (!tool) throw new Error('The interrupted tool is no longer available.');
    const input = approval.toolInput as Record<string, unknown>;
    const ops = Array.isArray(input.ops) ? input.ops as HcOp[] : [];
    const docId = typeof input.docId === 'string' ? input.docId : scopeDocId(task);
    let beforeDoc: HcDocument | null = null;
    if (docId) {
      try { beforeDoc = await this.options.store.readDoc(docId); }
      catch { /* A file Notebook or a removed document has no page-level diff. */ }
    }
    const result = await tool.execute({
      runId: run.id, callId: 'preview_' + interruptionId, signal: new AbortController().signal,
      context: { task }, metadata: { hcanvasTaskId: task.id, preview: true },
    }, { ...input, dryRun: true, idempotencyKey: undefined });
    const afterDoc = result && typeof result === 'object' && 'doc' in result ? (result as { doc?: HcDocument }).doc ?? null : null;
    return {
      dryRun: true,
      toolName: approval.toolName,
      ops,
      opsSummary: approval.toolName === 'notebook_apply' ? summarizeNotebookOps(ops as Array<Record<string, unknown>>) : summarizeHcOps(ops),
      ...(beforeDoc ? { beforeDoc } : {}),
      ...(afterDoc ? { doc: afterDoc, afterDoc } : {}),
      result,
    };
  }

  createTask(input: HcAgentCreateTaskRequest): HcAgentTask {
    const goal = String(input.goal || '').trim();
    if (!goal) throw new Error('An Agent task goal is required.');
    if (goal.length > 100000) throw new Error('Agent task goal is too long.');
    if (!isHcAgentScope(input.scope)) throw new Error('A valid Agent scope is required.');
    const at = nowIso();
    let session: HcAgentSession | null = null;
    if (input.sessionId) {
      session = this.options.storage.getSession(input.sessionId);
      if (!session) throw new Error('Agent session not found: ' + input.sessionId);
    }
    if (!session) session = this.options.storage.createSession({ id: id('asession'), workspace: this.options.workspace });
    const task: HcAgentTask = {
      id: id('atask'), sessionId: session.id, title: String(input.title || title(goal)).slice(0, 200), goal,
      workspace: this.options.workspace, scope: input.scope,
      permissionMode: isHcAgentPermissionMode(input.permissionMode) ? input.permissionMode : 'askBeforeWrite',
      status: 'draft', createdAt: at, updatedAt: at,
      ...(input.model?.trim() ? { model: input.model.trim().slice(0, 200) } : {}),
    };
    this.options.storage.createTask(task);
    this.emit(task.id, 'task.created', { task });
    return task;
  }

  async startRun(taskId: string, input?: string, model?: string): Promise<HcAgentRunAccepted> {
    const task = this.getTask(taskId);
    if (this.active.has(task.currentRunId || '')) throw new Error('A run is already active for this task.');
    if (['waiting_approval', 'waiting_reconciliation', 'interrupted'].includes(task.status)) throw new Error('Resolve or resume the current run before starting another.');
    const attempt = Math.max(0, ...this.options.storage.listRuns(taskId).map(run => run.attempt)) + 1;
    const runInput = (input || '').trim() || task.goal;
    const selectedModel = model?.trim() || task.model || this.options.engine.defaultModel;
    const running: HcAgentTask = { ...task, status: 'running', updatedAt: nowIso(), model: selectedModel };
    delete running.lastError;
    // Resolve the agent before persisting a run. A missing Provider or an invalid
    // model must leave the task in its previous state instead of creating a run
    // that can never be tracked or settled.
    let agent: AgentSpec;
    try {
      agent = await this.options.engine.agentFor(running, selectedModel);
    } catch (error) {
      task.lastError = message(error);
      task.updatedAt = nowIso();
      this.options.storage.updateTask(task);
      this.emit(taskId, 'task.updated', { task });
      throw error;
    }
    const run: HcAgentRun = { id: id('arun'), taskId, sessionId: task.sessionId, attempt, status: 'running', input: runInput, output: '', changed: false, startedAt: nowIso(), model: selectedModel };
    this.options.storage.createRun(run);
    running.currentRunId = run.id;
    this.options.storage.updateTask(running);
    this.emit(taskId, 'run.started', { runId: run.id, attempt, input: runInput }, run.id);
    try {
      const handle = this.options.engine.runtime.stream(agent, runInput, {
        runId: run.id, sessionId: task.sessionId, tenantId: 'local', workspaceId: task.workspace,
        context: { task: running },
        metadata: { hcanvasTaskId: task.id, hcanvasAttempt: attempt, hcanvasPermissionMode: task.permissionMode, hcanvasAgentSpec: agent as unknown as JsonObject },
      });
      this.track(taskId, run.id, handle);
      return { taskId, runId: run.id, attempt, status: 'running' };
    } catch (error) {
      await this.fail(taskId, run.id, error);
      throw error;
    }
  }

  private track(taskId: string, runId: string, handle: RunHandle<string>): void {
    const active: ActiveRun = { taskId, handle, promise: Promise.resolve() };
    this.active.set(runId, active);
    active.promise = this.consume(taskId, runId, handle).catch(async error => { await this.fail(taskId, runId, error); }).finally(() => { this.active.delete(runId); });
  }

  private async consume(taskId: string, runId: string, handle: RunHandle<string>): Promise<void> {
    for await (const event of handle) {
      this.emit(taskId, 'run.event', { eventId: event.eventId, sequence: event.sequence, type: event.type, data: event.data, timestamp: event.timestamp }, runId);
      if (event.type === 'tool.completed') {
        const data = event.data as { name?: unknown } | undefined;
        const name = typeof data?.name === 'string' ? data.name : '';
        if (name === 'document_apply' || name === 'notebook_apply') this.markRunChanged(runId);
      }
    }
    const result = await handle.result;
    await this.finish(taskId, runId, result);
  }

  private markRunChanged(runId: string): void {
    const run = this.options.storage.getRun(runId);
    if (!run || run.changed === true) return;
    run.changed = true;
    this.options.storage.updateRun(run);
  }

  private async finish(taskId: string, runId: string, result: { status: 'completed' | 'interrupted' | 'cancelled'; output: string; usage: { inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number } }): Promise<void> {
    const task = this.getTask(taskId);
    const run = this.options.storage.getRun(runId);
    if (!run) return;
    if (this.cancelled.delete(runId) || result.status === 'cancelled') { this.finishCancelled(task, run); return; }
    run.usage = result.usage;
    if (result.status === 'interrupted') {
      const state = this.options.storage.loadRunState<SerializedRunState>(runId);
      const pending = state?.pendingTool;
      const interruptionId = pending?.interruptionId;
      const reconciliation = pending?.reconciliationRequired === true;
      run.status = reconciliation ? 'waiting_reconciliation' : interruptionId ? 'waiting_approval' : 'interrupted';
      run.finishedAt = nowIso();
      if (interruptionId) run.approval = {
        interruptionId, taskId, runId, kind: reconciliation ? 'reconciliation' : 'approval',
        toolName: pending?.call?.name || 'tool', toolInput: pending?.call?.input ?? null,
        reason: reconciliation ? 'This write may already have happened. Confirm its outcome; it will not be replayed.' : 'Approve or reject this Hcanvas write.',
        requestedAt: nowIso(),
      };
      this.options.storage.updateRun(run);
      task.status = run.status;
      task.updatedAt = nowIso();
      this.options.storage.updateTask(task);
      this.emit(taskId, reconciliation ? 'run.waiting_reconciliation' : interruptionId ? 'run.waiting_approval' : 'run.interrupted', { runId, ...(run.approval ? { approval: run.approval } : {}) }, runId);
      return;
    }
    run.status = 'completed';
    run.output = String(result.output || '');
    run.finishedAt = nowIso();
    this.options.storage.updateRun(run);
    task.status = run.changed === true ? 'waiting_review' : 'completed';
    task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'run.completed', { runId, output: run.output, usage: run.usage }, runId);
    this.emit(taskId, 'task.updated', { task }, runId);
  }

  private async fail(taskId: string, runId: string, error: unknown): Promise<void> {
    const task = this.options.storage.getTask(taskId);
    const run = this.options.storage.getRun(runId);
    if (!task || !run) return;
    run.status = 'failed'; run.error = message(error); run.finishedAt = nowIso();
    this.options.storage.updateRun(run);
    task.status = 'failed'; task.lastError = run.error; task.updatedAt = nowIso();
    this.options.storage.updateTask(task);
    this.emit(taskId, 'run.failed', { runId, error: run.error }, runId);
  }

  private finishCancelled(task: HcAgentTask, run: HcAgentRun): void {
    run.status = 'cancelled'; run.finishedAt = nowIso(); this.options.storage.updateRun(run);
    task.status = 'cancelled'; task.updatedAt = nowIso(); this.options.storage.updateTask(task);
    this.emit(task.id, 'run.cancelled', { runId: run.id, reason: 'Cancelled by user.' }, run.id);
  }

  async cancel(taskId: string): Promise<{ ok: true }> {
    const task = this.getTask(taskId);
    const run = task.currentRunId ? this.options.storage.getRun(task.currentRunId) : null;
    if (!run || ['completed', 'failed', 'cancelled'].includes(run.status)) { task.status = 'cancelled'; this.options.storage.updateTask(task); return { ok: true }; }
    const active = this.active.get(run.id);
    if (active) {
      this.cancelled.add(run.id);
      active.handle.cancel('Cancelled by Hcanvas user.');
      await active.promise;
    } else this.finishCancelled(task, run);
    return { ok: true };
  }

  async resume(taskId: string): Promise<HcAgentRunAccepted> {
    const task = this.getTask(taskId);
    const run = task.currentRunId ? this.options.storage.getRun(task.currentRunId) : null;
    if (!run || !['interrupted', 'waiting_approval'].includes(run.status)) throw new Error('This run is not resumable.');
    const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
    if (!state) throw new Error('The saved run state is missing; start a new run instead.');
    run.status = 'running'; delete run.finishedAt; delete run.approval;
    this.options.storage.updateRun(run);
    task.status = 'running'; task.updatedAt = nowIso(); this.options.storage.updateTask(task);
    try {
      this.options.engine.agentForState(state, task);
      const handle = await this.options.engine.runtime.resume(state, [], { context: { task } });
      this.track(taskId, run.id, handle);
      this.emit(taskId, 'run.resumed', { runId: run.id, recovered: true }, run.id);
      return { taskId, runId: run.id, attempt: run.attempt, status: 'running' };
    } catch (error) {
      await this.fail(taskId, run.id, error);
      throw error;
    }
  }

  async respondApproval(taskId: string, interruptionId: string, input: HcAgentApprovalRequest): Promise<{ ok: true }> {
    const task = this.getTask(taskId);
    const run = task.currentRunId ? this.options.storage.getRun(task.currentRunId) : null;
    if (!run || !['waiting_approval', 'waiting_reconciliation'].includes(run.status)) throw new Error('No pending approval for this task.');
    const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
    if (!state || state.pendingTool?.interruptionId !== interruptionId) throw new Error('Approval not found or already settled.');
    const decision: InterruptionDecision = { interruptionId, outcome: input.outcome, ...(input.reason ? { reason: input.reason } : {}) };
    run.status = 'running'; delete run.finishedAt; delete run.approval;
    this.options.storage.updateRun(run);
    task.status = 'running'; this.options.storage.updateTask(task);
    this.emit(taskId, 'approval.resolved', { runId: run.id, interruptionId, outcome: input.outcome, reason: input.reason || '' }, run.id);
    try {
      this.options.engine.agentForState(state, task);
      const handle = await this.options.engine.runtime.resume(state, [decision], { context: { task } });
      this.track(taskId, run.id, handle);
      return { ok: true };
    } catch (error) {
      await this.fail(taskId, run.id, error);
      throw error;
    }
  }

  async reconcile(taskId: string, interruptionId: string, input: HcAgentReconcileRequest): Promise<{ ok: true }> {
    return this.respondApproval(taskId, interruptionId, { outcome: input.outcome === 'applied' ? 'approve' : 'reject', ...(input.reason ? { reason: input.reason } : {}) });
  }

  accept(taskId: string): HcAgentTask {
    const task = this.getTask(taskId);
    if (task.status !== 'waiting_review' && task.status !== 'completed') throw new Error('Only a completed or reviewable task can be accepted.');
    task.status = 'completed'; task.updatedAt = nowIso(); this.options.storage.updateTask(task);
    this.emit(taskId, 'task.completed', { task });
    return task;
  }

  async retry(taskId: string, model?: string): Promise<HcAgentRunAccepted> {
    const input = this.options.storage.listRuns(taskId).at(-1)?.input;
    return this.startRun(taskId, input, model);
  }

  async waitForIdle(taskId: string): Promise<HcAgentTaskSnapshot> {
    const task = this.getTask(taskId);
    const active = task.currentRunId ? this.active.get(task.currentRunId) : null;
    if (active) await active.promise;
    return this.getSnapshot(taskId);
  }

  async recover(): Promise<void> {
    for (const task of this.options.storage.listTasks(1000)) {
      const run = task.currentRunId ? this.options.storage.getRun(task.currentRunId) : null;
      if (!run || !['running', 'waiting_approval', 'waiting_reconciliation', 'interrupted'].includes(run.status)) continue;
      const state = this.options.storage.loadRunState<SerializedRunState>(run.id);
      if (state) {
        const reconciliation = state.pendingTool?.reconciliationRequired === true;
        const approval = state.pendingTool?.interruptionId;
        run.status = reconciliation ? 'waiting_reconciliation' : approval ? 'waiting_approval' : 'interrupted';
        task.status = run.status;
        this.options.storage.updateRun(run);
        this.options.storage.updateTask(task);
        this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: true, reconciliation }, run.id);
      } else if (run.status === 'running') {
        run.status = 'failed'; run.error = 'The saved run state is missing after restart.'; run.finishedAt = nowIso();
        task.status = 'failed'; task.lastError = run.error;
        this.options.storage.updateRun(run); this.options.storage.updateTask(task);
        this.emit(task.id, 'recovery.detected', { runId: run.id, resumable: false }, run.id);
      }
    }
  }

  async close(): Promise<void> {
    for (const active of this.active.values()) {
      this.cancelled.add(active.handle.runId);
      active.handle.cancel('Hcanvas is shutting down.');
    }
    await Promise.allSettled([...this.active.values()].map(active => active.promise));
  }

  private emit(taskId: string, type: string, payload: unknown, runId?: string): HcAgentEvent {
    const task = this.getTask(taskId);
    const run = runId ? this.options.storage.getRun(runId) : null;
    const event = this.options.storage.appendEvent({ taskId, sessionId: task.sessionId, ...(runId ? { runId } : {}), ...(run ? { attempt: run.attempt } : {}), type, payload });
    for (const listener of this.listeners) { try { listener(event); } catch { /* isolated subscriber */ } }
    return event;
  }
}
