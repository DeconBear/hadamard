import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { nodeSqliteDriverFactory, type SqliteDriver } from '../../storage-v2/sqliteDriver.js';
import type { InputItem } from '../../core/index.js';
import type { SerializedRunState } from '../../runtime-v2/state.js';
import { HCANVAS_AGENT_API_VERSION, type HcAgentEvent, type HcAgentRun, type HcAgentSession, type HcAgentTask } from './contracts.js';

export class HcanvasAgentCorruptionError extends Error {
  constructor(message: string) { super(message); this.name = 'HcanvasAgentCorruptionError'; }
}
export class HcanvasAgentConflictError extends Error {
  constructor(message: string) { super(message); this.name = 'HcanvasAgentConflictError'; }
}
function json(value: unknown): string { return JSON.stringify(value ?? null); }
function parse<T>(value: unknown, label: string): T {
  try { return JSON.parse(String(value || 'null')) as T; }
  catch (error) { throw new HcanvasAgentCorruptionError('Could not read ' + label + ': ' + (error instanceof Error ? error.message : String(error))); }
}
function nowIso(): string { return new Date().toISOString(); }
function optional(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined; }
function rowToSession(row: Record<string, unknown>): HcAgentSession {
  return { id: String(row.id), workspace: String(row.workspace), createdAt: String(row.created_at), updatedAt: String(row.updated_at), revision: Number(row.revision) };
}
function rowToTask(row: Record<string, unknown>): HcAgentTask {
  return {
    id: String(row.id), sessionId: String(row.session_id), title: String(row.title), goal: String(row.goal), workspace: String(row.workspace),
    scope: parse(row.scope_json, 'agent task scope'), permissionMode: row.permission_mode as HcAgentTask['permissionMode'], status: row.status as HcAgentTask['status'],
    createdAt: String(row.created_at), updatedAt: String(row.updated_at),
    ...(optional(row.current_run_id) ? { currentRunId: optional(row.current_run_id) } : {}),
    ...(optional(row.last_error) ? { lastError: optional(row.last_error) } : {}),
    ...(optional(row.model) ? { model: optional(row.model) } : {}),
  };
}
function rowToRun(row: Record<string, unknown>): HcAgentRun {
  return {
    id: String(row.id), taskId: String(row.task_id), sessionId: String(row.session_id), attempt: Number(row.attempt), status: row.status as HcAgentRun['status'],
    input: String(row.input), output: String(row.output), ...(optional(row.error) ? { error: optional(row.error) } : {}),
    ...(row.usage_json ? { usage: parse(row.usage_json, 'agent run usage') } : {}),
    ...(row.approval_json ? { approval: parse(row.approval_json, 'agent approval') } : {}),
    ...(Number(row.changed) === 1 ? { changed: true } : {}),
    startedAt: String(row.started_at), ...(optional(row.finished_at) ? { finishedAt: optional(row.finished_at) } : {}),
    ...(optional(row.model) ? { model: optional(row.model) } : {}),
  };
}

export class HcanvasAgentStorage {
  private constructor(private readonly driver: SqliteDriver, readonly filePath: string) {}
  static async open(options: { filePath: string; legacyFilePath?: string }): Promise<HcanvasAgentStorage> {
    await mkdir(path.dirname(options.filePath), { recursive: true });
    const existed = existsSync(options.filePath);
    const driver = await nodeSqliteDriverFactory.open(options.filePath);
    const storage = new HcanvasAgentStorage(driver, options.filePath);
    try {
      storage.migrate();
      if (!existed && options.legacyFilePath && options.legacyFilePath !== options.filePath && existsSync(options.legacyFilePath)) {
        storage.importLegacyAgentTables(options.legacyFilePath);
      }
      return storage;
    }
    catch (error) { driver.close(); throw error; }
  }
  private migrate(): void {
    const version = Number(this.driver.prepare('PRAGMA user_version').get()?.user_version || 0);
    if (version > HCANVAS_AGENT_API_VERSION) throw new HcanvasAgentCorruptionError('Hcanvas runtime database version ' + version + ' is newer than supported version 1.');
    this.driver.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS agent_sessions (
        id TEXT PRIMARY KEY, workspace TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS agent_session_items (
        session_id TEXT NOT NULL, seq INTEGER NOT NULL, item_json TEXT NOT NULL, PRIMARY KEY(session_id,seq)
      );
      CREATE TABLE IF NOT EXISTS agent_tasks (
        id TEXT PRIMARY KEY, session_id TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL, workspace TEXT NOT NULL,
        scope_json TEXT NOT NULL, permission_mode TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL, current_run_id TEXT, last_error TEXT, model TEXT
      );
      CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY, task_id TEXT NOT NULL, session_id TEXT NOT NULL, attempt INTEGER NOT NULL, status TEXT NOT NULL,
        input TEXT NOT NULL, output TEXT NOT NULL, error TEXT, usage_json TEXT, approval_json TEXT,
        started_at TEXT NOT NULL, finished_at TEXT, model TEXT, changed INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS agent_run_states (run_id TEXT PRIMARY KEY, state_json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS agent_events (
        task_id TEXT NOT NULL, seq INTEGER NOT NULL, session_id TEXT NOT NULL, run_id TEXT, attempt INTEGER,
        type TEXT NOT NULL, payload_json TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(task_id,seq)
      );
      CREATE TABLE IF NOT EXISTS agent_artifacts (
        id TEXT PRIMARY KEY, run_id TEXT NOT NULL, media_type TEXT, name TEXT, content_json TEXT NOT NULL, created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS agent_tool_results (
        task_id TEXT NOT NULL, run_id TEXT NOT NULL, idempotency_key TEXT NOT NULL,
        fingerprint TEXT NOT NULL, result_json TEXT NOT NULL, created_at TEXT NOT NULL,
        PRIMARY KEY(task_id,run_id,idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS agent_tasks_updated ON agent_tasks(updated_at DESC);
      CREATE INDEX IF NOT EXISTS agent_runs_task ON agent_runs(task_id,attempt);
      CREATE INDEX IF NOT EXISTS agent_events_task ON agent_events(task_id,seq);
      PRAGMA user_version = 1;
    `);
    const runColumns = new Set(this.driver.prepare('PRAGMA table_info(agent_runs)').all().map(row => String(row.name)));
    if (!runColumns.has('changed')) this.driver.exec('ALTER TABLE agent_runs ADD COLUMN changed INTEGER NOT NULL DEFAULT 0');
  }

  private importLegacyAgentTables(legacyFilePath: string): void {
    const tables: Array<{ name: string; columns: string }> = [
      { name: 'agent_sessions', columns: 'id,workspace,created_at,updated_at,revision' },
      { name: 'agent_session_items', columns: 'session_id,seq,item_json' },
      { name: 'agent_tasks', columns: 'id,session_id,title,goal,workspace,scope_json,permission_mode,status,created_at,updated_at,current_run_id,last_error,model' },
      { name: 'agent_runs', columns: 'id,task_id,session_id,attempt,status,input,output,error,usage_json,approval_json,started_at,finished_at,model' },
      { name: 'agent_run_states', columns: 'run_id,state_json,updated_at' },
      { name: 'agent_events', columns: 'task_id,seq,session_id,run_id,attempt,type,payload_json,created_at' },
      { name: 'agent_artifacts', columns: 'id,run_id,media_type,name,content_json,created_at' },
      { name: 'agent_tool_results', columns: 'task_id,run_id,idempotency_key,fingerprint,result_json,created_at' },
    ];
    const escaped = legacyFilePath.replace(/'/g, "''");
    this.driver.exec("ATTACH DATABASE '" + escaped + "' AS legacy");
    try {
      const available = new Set(this.driver.prepare("SELECT name FROM legacy.sqlite_master WHERE type='table'").all().map(row => String(row.name)));
      for (const table of tables) {
        if (!available.has(table.name)) continue;
        this.driver.exec('INSERT OR IGNORE INTO main.' + table.name + ' (' + table.columns + ') SELECT ' + table.columns + ' FROM legacy.' + table.name);
      }
    } finally {
      this.driver.exec('DETACH DATABASE legacy');
    }
  }
  close(): void { this.driver.close(); }

  createSession(input: { id: string; workspace: string }): HcAgentSession {
    const at = nowIso();
    this.driver.prepare('INSERT INTO agent_sessions (id,workspace,created_at,updated_at,revision) VALUES (?,?,?,?,0)').run(input.id, input.workspace, at, at);
    return { ...input, createdAt: at, updatedAt: at, revision: 0 };
  }
  getSession(id: string): HcAgentSession | null { const row = this.driver.prepare('SELECT * FROM agent_sessions WHERE id=?').get(id); return row ? rowToSession(row) : null; }
  touchSession(id: string): void { this.driver.prepare('UPDATE agent_sessions SET updated_at=? WHERE id=?').run(nowIso(), id); }
  loadSessionItems(id: string): { items: readonly InputItem[]; revision: number } {
    const session = this.getSession(id);
    if (!session) return { items: [], revision: 0 };
    const items = this.driver.prepare('SELECT item_json FROM agent_session_items WHERE session_id=? ORDER BY seq').all(id).map(row => parse<InputItem>(row.item_json, 'agent session item'));
    return { items, revision: session.revision };
  }
  appendSessionItems(id: string, items: readonly InputItem[], expectedRevision: number): number {
    return this.driver.transaction(() => {
      const session = this.getSession(id);
      if (!session) throw new HcanvasAgentConflictError('Agent session does not exist: ' + id);
      if (session.revision !== expectedRevision) throw new HcanvasAgentConflictError('Agent session revision conflict: ' + id);
      let seq = Number(this.driver.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM agent_session_items WHERE session_id=?').get(id)?.seq || 0);
      const insert = this.driver.prepare('INSERT INTO agent_session_items (session_id,seq,item_json) VALUES (?,?,?)');
      for (const item of items) insert.run(id, ++seq, json(item));
      const revision = session.revision + 1;
      this.driver.prepare('UPDATE agent_sessions SET revision=?,updated_at=? WHERE id=?').run(revision, nowIso(), id);
      return revision;
    });
  }

  createTask(task: HcAgentTask): void {
    this.driver.prepare(`INSERT INTO agent_tasks (id,session_id,title,goal,workspace,scope_json,permission_mode,status,created_at,updated_at,current_run_id,last_error,model)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(task.id, task.sessionId, task.title, task.goal, task.workspace, json(task.scope), task.permissionMode, task.status,
      task.createdAt, task.updatedAt, task.currentRunId ?? null, task.lastError ?? null, task.model ?? null);
  }
  updateTask(task: HcAgentTask): void {
    this.driver.prepare(`UPDATE agent_tasks SET title=?,goal=?,scope_json=?,permission_mode=?,status=?,updated_at=?,current_run_id=?,last_error=?,model=? WHERE id=?`).run(
      task.title, task.goal, json(task.scope), task.permissionMode, task.status, nowIso(), task.currentRunId ?? null, task.lastError ?? null, task.model ?? null, task.id);
  }
  getTask(id: string): HcAgentTask | null { const row = this.driver.prepare('SELECT * FROM agent_tasks WHERE id=?').get(id); return row ? rowToTask(row) : null; }
  listTasks(limit = 100): HcAgentTask[] { return this.driver.prepare('SELECT * FROM agent_tasks ORDER BY updated_at DESC,id DESC LIMIT ?').all(Math.max(1, Math.min(1000, Math.floor(limit)))).map(rowToTask); }

  createRun(run: HcAgentRun): void {
    this.driver.prepare(`INSERT INTO agent_runs (id,task_id,session_id,attempt,status,input,output,error,usage_json,approval_json,started_at,finished_at,model,changed)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(run.id, run.taskId, run.sessionId, run.attempt, run.status, run.input, run.output, run.error ?? null,
      run.usage ? json(run.usage) : null, run.approval ? json(run.approval) : null, run.startedAt, run.finishedAt ?? null, run.model ?? null, run.changed === true ? 1 : 0);
  }
  updateRun(run: HcAgentRun): void {
    this.driver.prepare(`UPDATE agent_runs SET status=?,output=?,error=?,usage_json=?,approval_json=?,finished_at=?,model=?,changed=? WHERE id=?`).run(
      run.status, run.output, run.error ?? null, run.usage ? json(run.usage) : null, run.approval ? json(run.approval) : null, run.finishedAt ?? null, run.model ?? null,
      run.changed === true ? 1 : 0, run.id);
  }
  getRun(id: string): HcAgentRun | null { const row = this.driver.prepare('SELECT * FROM agent_runs WHERE id=?').get(id); return row ? rowToRun(row) : null; }
  listRuns(taskId: string): HcAgentRun[] { return this.driver.prepare('SELECT * FROM agent_runs WHERE task_id=? ORDER BY attempt').all(taskId).map(rowToRun); }

  saveRunState(runId: string, state: SerializedRunState): void {
    this.driver.prepare('INSERT INTO agent_run_states (run_id,state_json,updated_at) VALUES (?,?,?) ON CONFLICT(run_id) DO UPDATE SET state_json=excluded.state_json,updated_at=excluded.updated_at').run(runId, json(state), nowIso());
  }
  loadRunState<T>(runId: string): T | null { const row = this.driver.prepare('SELECT state_json FROM agent_run_states WHERE run_id=?').get(runId); return row ? parse<T>(row.state_json, 'agent run state') : null; }
  deleteRunState(runId: string): void { this.driver.prepare('DELETE FROM agent_run_states WHERE run_id=?').run(runId); }

  appendEvent(input: { taskId: string; sessionId: string; runId?: string; attempt?: number; type: string; payload: unknown; at?: string }): HcAgentEvent {
    return this.driver.transaction(() => {
      const seq = Number(this.driver.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM agent_events WHERE task_id=?').get(input.taskId)?.seq || 0) + 1;
      const at = input.at || nowIso();
      this.driver.prepare('INSERT INTO agent_events (task_id,seq,session_id,run_id,attempt,type,payload_json,created_at) VALUES (?,?,?,?,?,?,?,?)').run(
        input.taskId, seq, input.sessionId, input.runId ?? null, input.attempt ?? null, input.type, json(input.payload), at);
      return { schemaVersion: HCANVAS_AGENT_API_VERSION, sessionId: input.sessionId, taskId: input.taskId, seq, eventSeq: seq,
        ...(input.runId ? { runId: input.runId } : {}), ...(input.attempt ? { attempt: input.attempt } : {}), type: input.type, payload: input.payload, at };
    });
  }
  listEvents(taskId: string, afterSeq = 0, limit = 2000): HcAgentEvent[] {
    return this.driver.prepare('SELECT * FROM agent_events WHERE task_id=? AND seq>? ORDER BY seq LIMIT ?').all(taskId, Math.max(0, afterSeq), Math.max(1, Math.min(10000, limit))).map(row => ({
      schemaVersion: HCANVAS_AGENT_API_VERSION,
      sessionId: String(row.session_id), taskId, seq: Number(row.seq), eventSeq: Number(row.seq),
      ...(optional(row.run_id) ? { runId: optional(row.run_id) } : {}),
      ...(typeof row.attempt === 'number' ? { attempt: row.attempt } : {}),
      type: String(row.type), payload: parse(row.payload_json, 'agent event'), at: String(row.created_at),
    }));
  }
  countEvents(taskId: string): number { return Number(this.driver.prepare('SELECT COUNT(*) AS count FROM agent_events WHERE task_id=?').get(taskId)?.count || 0); }

  saveArtifact(input: { id: string; runId: string; mediaType?: string; name?: string; content: unknown }): void {
    this.driver.prepare('INSERT INTO agent_artifacts (id,run_id,media_type,name,content_json,created_at) VALUES (?,?,?,?,?,?)').run(input.id, input.runId, input.mediaType ?? null, input.name ?? null, json(input.content), nowIso());
  }
  readArtifact<T>(id: string): { id: string; runId: string; mediaType?: string; name?: string; content: T } | null {
    const row = this.driver.prepare('SELECT * FROM agent_artifacts WHERE id=?').get(id);
    return row ? { id, runId: String(row.run_id), ...(optional(row.media_type) ? { mediaType: optional(row.media_type) } : {}), ...(optional(row.name) ? { name: optional(row.name) } : {}), content: parse<T>(row.content_json, 'agent artifact') } : null;
  }
  idempotentResult<T>(taskId: string, runId: string, key: string, fingerprint: string): { result: T; fingerprint: string } | null {
    const row = this.driver.prepare('SELECT * FROM agent_tool_results WHERE task_id=? AND run_id=? AND idempotency_key=?').get(taskId, runId, key);
    if (!row) return null;
    return { result: parse<T>(row.result_json, 'idempotent tool result'), fingerprint: String(row.fingerprint) };
  }
  saveIdempotentResult(input: { taskId: string; runId: string; key: string; fingerprint: string; result: unknown }): void {
    this.driver.prepare('INSERT INTO agent_tool_results (task_id,run_id,idempotency_key,fingerprint,result_json,created_at) VALUES (?,?,?,?,?,?)').run(
      input.taskId, input.runId, input.key, input.fingerprint, json(input.result), nowIso());
  }
}
