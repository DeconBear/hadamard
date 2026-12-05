import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { nodeSqliteDriverFactory, type SqliteDriver } from '../storage-v2/sqliteDriver.js';
import type { HarnessApproval, HarnessEvent, HarnessPermissionMode, HarnessRun, HarnessRunStatus, HarnessSession, HarnessTask, HarnessTaskStatus, HarnessUsage, HarnessVerificationRecord, HarnessVerificationSpec } from './contracts.js';

export class HarnessStorageConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HarnessStorageConflictError';
  }
}

export interface HarnessStorageOptions {
  filePath: string;
}

export interface StoredSessionItems {
  items: readonly unknown[];
  revision: number;
}

function json<T>(value: T): string {
  return JSON.stringify(value);
}

function parseJson<T>(value: string | null | undefined, fallback: T): T {
  if (!value) return fallback;
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function nowIso(): string {
  return new Date().toISOString();
}

export class HarnessStorage {
  private constructor(
    private readonly driver: SqliteDriver,
    private readonly filePath: string,
  ) {}

  static async open(options: HarnessStorageOptions): Promise<HarnessStorage> {
    await mkdir(path.dirname(options.filePath), { recursive: true });
    const driver = await nodeSqliteDriverFactory.open(options.filePath);
    const storage = new HarnessStorage(driver, options.filePath);
    storage.migrate();
    return storage;
  }

  get path(): string { return this.filePath; }

  private migrate(): void {
    this.driver.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS harness_sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        workspace TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS harness_session_items (
        session_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        item_json TEXT NOT NULL,
        PRIMARY KEY (session_id, seq)
      );
      CREATE TABLE IF NOT EXISTS harness_tasks (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        title TEXT NOT NULL,
        goal TEXT NOT NULL,
        workspace TEXT NOT NULL,
        permission_mode TEXT NOT NULL,
        status TEXT NOT NULL,
        verification_json TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        current_run_id TEXT,
        last_error TEXT,
        model TEXT
      );
      CREATE TABLE IF NOT EXISTS harness_runs (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        status TEXT NOT NULL,
        input TEXT NOT NULL,
        output TEXT NOT NULL,
        error TEXT,
        usage_json TEXT,
        approval_json TEXT,
        verification_json TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        model TEXT
      );
      CREATE TABLE IF NOT EXISTS harness_run_states (
        run_id TEXT PRIMARY KEY,
        state_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS harness_events (
        task_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        run_id TEXT,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (task_id, seq)
      );
      CREATE INDEX IF NOT EXISTS harness_tasks_updated ON harness_tasks(updated_at DESC);
      CREATE INDEX IF NOT EXISTS harness_runs_task ON harness_runs(task_id, attempt);
      CREATE INDEX IF NOT EXISTS harness_events_task ON harness_events(task_id, seq);
    `);
  }

  close(): void { this.driver.close(); }

  createSession(input: { id: string; title: string; workspace: string }): HarnessSession {
    const at = nowIso();
    this.driver.prepare('INSERT INTO harness_sessions (id,title,workspace,created_at,updated_at,revision) VALUES (?,?,?,?,?,0)')
      .run(input.id, input.title, input.workspace, at, at);
    return { id: input.id, title: input.title, workspace: input.workspace, createdAt: at, updatedAt: at, revision: 0 };
  }

  getSession(id: string): HarnessSession | null {
    const row = this.driver.prepare('SELECT * FROM harness_sessions WHERE id = ?').get(id);
    return row ? rowToSession(row) : null;
  }

  listSessions(): HarnessSession[] {
    return this.driver.prepare('SELECT * FROM harness_sessions ORDER BY updated_at DESC').all().map(rowToSession);
  }

  touchSession(id: string): void {
    this.driver.prepare('UPDATE harness_sessions SET updated_at = ? WHERE id = ?').run(nowIso(), id);
  }

  loadSessionItems(sessionId: string): StoredSessionItems {
    const session = this.getSession(sessionId);
    if (!session) return { items: [], revision: 0 };
    const rows = this.driver.prepare('SELECT item_json FROM harness_session_items WHERE session_id = ? ORDER BY seq').all(sessionId);
    return { items: rows.map(row => parseJson(String(row.item_json), null as unknown)).filter(item => item !== null), revision: session.revision };
  }

  appendSessionItems(sessionId: string, items: readonly unknown[], expectedRevision: number): number {
    return this.driver.transaction(() => {
      const session = this.getSession(sessionId);
      if (!session) throw new HarnessStorageConflictError('Session does not exist: ' + sessionId);
      if (session.revision !== expectedRevision) throw new HarnessStorageConflictError('Session revision conflict.');
      const last = this.driver.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM harness_session_items WHERE session_id = ?').get(sessionId);
      let seq = Number(last?.seq ?? 0);
      const insert = this.driver.prepare('INSERT INTO harness_session_items (session_id, seq, item_json) VALUES (?,?,?)');
      for (const item of items) {
        seq += 1;
        insert.run(sessionId, seq, json(item));
      }
      const revision = session.revision + 1;
      this.driver.prepare('UPDATE harness_sessions SET revision = ?, updated_at = ? WHERE id = ?').run(revision, nowIso(), sessionId);
      return revision;
    });
  }

  createTask(task: HarnessTask): void {
    this.driver.prepare(`INSERT INTO harness_tasks
      (id, session_id, title, goal, workspace, permission_mode, status, verification_json, verification_status, created_at, updated_at, current_run_id, last_error, model)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      task.id, task.sessionId, task.title, task.goal, task.workspace, task.permissionMode, task.status,
      json(task.verification), task.verificationStatus, task.createdAt, task.updatedAt,
      task.currentRunId ?? null, task.lastError ?? null, task.model ?? null,
    );
  }

  updateTask(task: HarnessTask): void {
    this.driver.prepare(`UPDATE harness_tasks SET title=?, goal=?, workspace=?, permission_mode=?, status=?, verification_json=?,
      verification_status=?, updated_at=?, current_run_id=?, last_error=?, model=? WHERE id=?`).run(
      task.title, task.goal, task.workspace, task.permissionMode, task.status, json(task.verification),
      task.verificationStatus, task.updatedAt, task.currentRunId ?? null, task.lastError ?? null, task.model ?? null, task.id,
    );
  }

  getTask(id: string): HarnessTask | null {
    const row = this.driver.prepare('SELECT * FROM harness_tasks WHERE id = ?').get(id);
    return row ? rowToTask(row) : null;
  }

  listTasks(): HarnessTask[] {
    return this.driver.prepare('SELECT * FROM harness_tasks ORDER BY updated_at DESC').all().map(rowToTask);
  }

  createRun(run: HarnessRun): void {
    this.driver.prepare(`INSERT INTO harness_runs
      (id, task_id, session_id, attempt, status, input, output, error, usage_json, approval_json, verification_json, started_at, finished_at, model)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      run.id, run.taskId, run.sessionId, run.attempt, run.status, run.input, run.output,
      run.error ?? null, run.usage ? json(run.usage) : null, run.approval ? json(run.approval) : null,
      run.verification ? json(run.verification) : null, run.startedAt, run.finishedAt ?? null, run.model ?? null,
    );
  }

  updateRun(run: HarnessRun): void {
    this.driver.prepare(`UPDATE harness_runs SET status=?, output=?, error=?, usage_json=?, approval_json=?, verification_json=?, finished_at=?, model=? WHERE id=?`).run(
      run.status, run.output, run.error ?? null, run.usage ? json(run.usage) : null,
      run.approval ? json(run.approval) : null, run.verification ? json(run.verification) : null,
      run.finishedAt ?? null, run.model ?? null, run.id,
    );
  }

  getRun(id: string): HarnessRun | null {
    const row = this.driver.prepare('SELECT * FROM harness_runs WHERE id = ?').get(id);
    return row ? rowToRun(row) : null;
  }

  listRuns(taskId: string): HarnessRun[] {
    return this.driver.prepare('SELECT * FROM harness_runs WHERE task_id = ? ORDER BY attempt').all(taskId).map(rowToRun);
  }

  listRunsByStatus(statuses: readonly HarnessRunStatus[]): HarnessRun[] {
    if (!statuses.length) return [];
    const placeholders = statuses.map(() => '?').join(',');
    return this.driver.prepare('SELECT * FROM harness_runs WHERE status IN (' + placeholders + ') ORDER BY started_at').all(...statuses).map(rowToRun);
  }

  saveRunState(runId: string, state: unknown): void {
    this.driver.prepare('INSERT INTO harness_run_states (run_id, state_json, updated_at) VALUES (?,?,?) ON CONFLICT(run_id) DO UPDATE SET state_json=excluded.state_json, updated_at=excluded.updated_at')
      .run(runId, json(state), nowIso());
  }

  loadRunState<T = unknown>(runId: string): T | null {
    const row = this.driver.prepare('SELECT state_json FROM harness_run_states WHERE run_id = ?').get(runId);
    return row ? parseJson<T | null>(String(row.state_json), null) : null;
  }

  deleteRunState(runId: string): void {
    this.driver.prepare('DELETE FROM harness_run_states WHERE run_id = ?').run(runId);
  }

  appendEvent(input: { taskId: string; runId?: string; type: string; payload: unknown; at?: string }): HarnessEvent {
    return this.driver.transaction(() => {
      const last = this.driver.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM harness_events WHERE task_id = ?').get(input.taskId);
      const seq = Number(last?.seq ?? 0) + 1;
      const at = input.at ?? nowIso();
      this.driver.prepare('INSERT INTO harness_events (task_id, seq, run_id, type, payload_json, created_at) VALUES (?,?,?,?,?,?)')
        .run(input.taskId, seq, input.runId ?? null, input.type, json(input.payload ?? null), at);
      return { taskId: input.taskId, seq, ...(input.runId ? { runId: input.runId } : {}), type: input.type, payload: input.payload ?? null, at };
    });
  }

  listEvents(taskId: string, afterSeq = 0): HarnessEvent[] {
    return this.driver.prepare('SELECT * FROM harness_events WHERE task_id = ? AND seq > ? ORDER BY seq').all(taskId, afterSeq).map(row => ({
      taskId: String(row.task_id), seq: Number(row.seq), ...(row.run_id ? { runId: String(row.run_id) } : {}), type: String(row.type),
      payload: parseJson(row.payload_json as string, null), at: String(row.created_at),
    }));
  }
}

function rowToSession(row: Record<string, unknown>): HarnessSession {
  return { id: String(row.id), title: String(row.title), workspace: String(row.workspace), createdAt: String(row.created_at), updatedAt: String(row.updated_at), revision: Number(row.revision) };
}

function rowToTask(row: Record<string, unknown>): HarnessTask {
  return {
    id: String(row.id), sessionId: String(row.session_id), title: String(row.title), goal: String(row.goal), workspace: String(row.workspace),
    permissionMode: String(row.permission_mode) as HarnessPermissionMode, status: String(row.status) as HarnessTaskStatus,
    verification: parseJson(row.verification_json as string, { commands: [], required: false } satisfies HarnessVerificationSpec),
    verificationStatus: String(row.verification_status) as HarnessTask['verificationStatus'],
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
    ...(row.current_run_id ? { currentRunId: String(row.current_run_id) } : {}),
    ...(row.last_error ? { lastError: String(row.last_error) } : {}),
    ...(row.model ? { model: String(row.model) } : {}),
  };
}

function rowToRun(row: Record<string, unknown>): HarnessRun {
  return {
    id: String(row.id), taskId: String(row.task_id), sessionId: String(row.session_id), attempt: Number(row.attempt),
    status: String(row.status) as HarnessRunStatus, input: String(row.input), output: String(row.output),
    ...(row.error ? { error: String(row.error) } : {}),
    ...(row.usage_json ? { usage: parseJson<HarnessUsage>(row.usage_json as string, {}) } : {}),
    ...(row.approval_json ? { approval: parseJson<HarnessApproval>(row.approval_json as string, {} as HarnessApproval) } : {}),
    ...(row.verification_json ? { verification: parseJson<HarnessVerificationRecord[]>(row.verification_json as string, []) } : {}),
    startedAt: String(row.started_at),
    ...(row.finished_at ? { finishedAt: String(row.finished_at) } : {}),
    ...(row.model ? { model: String(row.model) } : {}),
  };
}
