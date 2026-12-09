import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { nodeSqliteDriverFactory, type SqliteDriver } from '../../storage-v2/sqliteDriver.js';
import { HCANVAS_AUDIT_SCHEMA_VERSION, type HcAuditEvent, type HcAuditOperation, type HcAuditQuery, type HcAuditStatus } from './contracts.js';
import { hcanvasRuntimeDirectory } from './runtimePaths.js';
import { normalizeAuditAction, normalizeAuditActor, redactAuditText } from './sanitize.js';

export class HcanvasAuditCorruptionError extends Error {
  constructor(message: string) { super(message); this.name = 'HcanvasAuditCorruptionError'; }
}

function id(prefix: string): string { return prefix + '_' + randomUUID().replace(/-/g, ''); }
function nowIso(): string { return new Date().toISOString(); }
function json(value: unknown): string { return JSON.stringify(value ?? null); }
function parse<T>(value: unknown, label: string): T {
  try { return JSON.parse(String(value || 'null')) as T; }
  catch (error) { throw new HcanvasAuditCorruptionError('Could not read ' + label + ': ' + (error instanceof Error ? error.message : String(error))); }
}
function optional(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined; }
function rowToOperation(row: Record<string, unknown>): HcAuditOperation {
  return {
    schemaVersion: HCANVAS_AUDIT_SCHEMA_VERSION,
    operationId: String(row.operation_id),
    requestId: String(row.request_id),
    ...(optional(row.parent_operation_id) ? { parentOperationId: optional(row.parent_operation_id) } : {}),
    ...(optional(row.correlation_id) ? { correlationId: optional(row.correlation_id) } : {}),
    ...(optional(row.task_id) ? { taskId: optional(row.task_id) } : {}),
    ...(optional(row.run_id) ? { runId: optional(row.run_id) } : {}),
    source: row.source as HcAuditOperation['source'],
    actor: String(row.actor),
    action: String(row.action),
    ...(row.target_json ? { target: parse(String(row.target_json), 'audit target') } : {}),
    ...(row.safe_args_json ? { safeArgs: parse(String(row.safe_args_json), 'audit arguments') } : {}),
    ...(typeof row.base_revision === 'number' ? { baseRevision: row.base_revision } : {}),
    ...(typeof row.result_revision === 'number' ? { resultRevision: row.result_revision } : {}),
    status: row.status as HcAuditStatus,
    ...(optional(row.error_code) ? { errorCode: optional(row.error_code) } : {}),
    ...(optional(row.error_message) ? { errorMessage: optional(row.error_message) } : {}),
    startedAt: String(row.started_at),
    ...(optional(row.finished_at) ? { finishedAt: optional(row.finished_at) } : {}),
    ...(typeof row.duration_ms === 'number' ? { durationMs: row.duration_ms } : {}),
  };
}

export type HcAuditStartInput = Omit<HcAuditOperation, 'schemaVersion' | 'operationId' | 'status' | 'startedAt'> & { operationId?: string; startedAt?: string };
export type HcAuditSettleInput = Partial<Pick<HcAuditOperation, 'resultRevision' | 'errorCode' | 'errorMessage' | 'safeArgs' | 'target'>> & { finishedAt?: string };

export class HcanvasAuditStore {
  private constructor(private readonly driver: SqliteDriver, readonly filePath: string) {}

  static async open(options: { workspace: string; configHome?: string; filePath?: string }): Promise<HcanvasAuditStore> {
    const filePath = options.filePath || path.join(await hcanvasRuntimeDirectory(options.workspace, options.configHome), 'runtime.sqlite');
    await mkdir(path.dirname(filePath), { recursive: true });
    const driver = await nodeSqliteDriverFactory.open(filePath);
    const store = new HcanvasAuditStore(driver, filePath);
    try {
      store.migrate();
      store.recoverInterrupted();
      return store;
    } catch (error) {
      driver.close();
      throw error;
    }
  }

  private migrate(): void {
    const version = Number(this.driver.prepare('PRAGMA user_version').get()?.user_version || 0);
    if (version > HCANVAS_AUDIT_SCHEMA_VERSION) throw new HcanvasAuditCorruptionError('Hcanvas runtime database version ' + version + ' is newer than supported version 1.');
    this.driver.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS audit_operations (
        operation_id TEXT PRIMARY KEY,
        request_id TEXT NOT NULL,
        parent_operation_id TEXT,
        correlation_id TEXT,
        task_id TEXT,
        run_id TEXT,
        source TEXT NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        target_json TEXT,
        safe_args_json TEXT,
        base_revision INTEGER,
        result_revision INTEGER,
        status TEXT NOT NULL,
        error_code TEXT,
        error_message TEXT,
        started_at TEXT NOT NULL,
        finished_at TEXT,
        duration_ms INTEGER
      );
      CREATE TABLE IF NOT EXISTS audit_events (
        operation_id TEXT NOT NULL,
        seq INTEGER NOT NULL,
        type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (operation_id, seq)
      );
      CREATE INDEX IF NOT EXISTS audit_started ON audit_operations(started_at DESC, operation_id DESC);
      CREATE INDEX IF NOT EXISTS audit_source ON audit_operations(source, started_at DESC);
      CREATE INDEX IF NOT EXISTS audit_task ON audit_operations(task_id, run_id);
      PRAGMA user_version = 1;
    `);
  }

  close(): void { this.driver.close(); }

  start(input: HcAuditStartInput): HcAuditOperation {
    const operation: HcAuditOperation = {
      ...input,
      schemaVersion: HCANVAS_AUDIT_SCHEMA_VERSION,
      operationId: input.operationId || id('op'),
      action: normalizeAuditAction(input.action),
      actor: normalizeAuditActor(input.actor),
      status: 'running',
      startedAt: input.startedAt || nowIso(),
    };
    this.driver.transaction(() => {
      this.driver.prepare(`INSERT INTO audit_operations (
        operation_id,request_id,parent_operation_id,correlation_id,task_id,run_id,source,actor,action,target_json,safe_args_json,
        base_revision,result_revision,status,error_code,error_message,started_at,finished_at,duration_ms
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        operation.operationId, operation.requestId, operation.parentOperationId ?? null, operation.correlationId ?? null,
        operation.taskId ?? null, operation.runId ?? null, operation.source, operation.actor, operation.action,
        operation.target ? json(operation.target) : null, operation.safeArgs ? json(operation.safeArgs) : null,
        operation.baseRevision ?? null, operation.resultRevision ?? null, operation.status, operation.errorCode ?? null,
        operation.errorMessage ? redactAuditText(operation.errorMessage) : null, operation.startedAt, null, null,
      );
      this.appendEvent(operation.operationId, 'operation.started', { operation }, operation.startedAt);
    });
    return operation;
  }

  enrich(operationId: string, input: Partial<Pick<HcAuditOperation, 'action' | 'target' | 'safeArgs' | 'baseRevision' | 'taskId' | 'runId' | 'parentOperationId' | 'correlationId'>>): void {
    const current = this.get(operationId);
    if (!current || current.status !== 'running') return;
    const next = {
      ...current,
      ...input,
      ...(input.action ? { action: normalizeAuditAction(input.action) } : {}),
      target: input.target ? { ...current.target, ...input.target } : current.target,
      safeArgs: input.safeArgs ? { ...current.safeArgs, ...input.safeArgs } : current.safeArgs,
    };
    this.driver.prepare(`UPDATE audit_operations SET action=?,target_json=?,safe_args_json=?,base_revision=?,task_id=?,run_id=?,parent_operation_id=?,correlation_id=? WHERE operation_id=? AND status='running'`).run(
      next.action, next.target ? json(next.target) : null, next.safeArgs ? json(next.safeArgs) : null,
      next.baseRevision ?? null, next.taskId ?? null, next.runId ?? null, next.parentOperationId ?? null, next.correlationId ?? null, operationId,
    );
  }

  settle(operationId: string, status: Exclude<HcAuditStatus, 'running'>, input: HcAuditSettleInput = {}): HcAuditOperation {
    const current = this.get(operationId);
    if (!current) throw new HcanvasAuditCorruptionError('Audit operation not found: ' + operationId);
    if (current.status !== 'running') return current;
    const finishedAt = input.finishedAt || nowIso();
    const durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(current.startedAt));
    return this.driver.transaction(() => {
      this.driver.prepare(`UPDATE audit_operations SET status=?,result_revision=?,error_code=?,error_message=?,safe_args_json=?,target_json=?,finished_at=?,duration_ms=? WHERE operation_id=?`).run(
        status, input.resultRevision ?? current.resultRevision ?? null, input.errorCode ?? current.errorCode ?? null,
        input.errorMessage ? redactAuditText(input.errorMessage) : current.errorMessage ?? null,
        input.safeArgs || current.safeArgs ? json(input.safeArgs || current.safeArgs) : null,
        input.target || current.target ? json(input.target || current.target) : null,
        finishedAt, durationMs, operationId,
      );
      this.appendEvent(operationId, 'operation.' + status as HcAuditEvent['type'], { status, ...input }, finishedAt);
      return this.get(operationId)!;
    });
  }

  private appendEvent(operationId: string, type: HcAuditEvent['type'], payload: unknown, at: string): void {
    const seq = Number(this.driver.prepare('SELECT COALESCE(MAX(seq),0) AS seq FROM audit_events WHERE operation_id=?').get(operationId)?.seq || 0) + 1;
    this.driver.prepare('INSERT INTO audit_events (operation_id,seq,type,payload_json,created_at) VALUES (?,?,?,?,?)').run(operationId, seq, type, json(payload), at);
  }

  recoverInterrupted(): void {
    const running = this.driver.prepare("SELECT operation_id FROM audit_operations WHERE status='running'").all();
    for (const row of running) this.settle(String(row.operation_id), 'needs_reconciliation', { errorCode: 'process_interrupted', errorMessage: 'The Hcanvas service stopped before this operation was settled. Inspect document history before retrying.' });
  }

  get(operationId: string): HcAuditOperation | null {
    const row = this.driver.prepare('SELECT * FROM audit_operations WHERE operation_id=?').get(operationId);
    return row ? rowToOperation(row) : null;
  }

  listEvents(operationId: string): HcAuditEvent[] {
    return this.driver.prepare('SELECT * FROM audit_events WHERE operation_id=? ORDER BY seq').all(operationId).map(row => ({
      schemaVersion: HCANVAS_AUDIT_SCHEMA_VERSION,
      operationId,
      seq: Number(row.seq),
      type: row.type as HcAuditEvent['type'],
      payload: parse(row.payload_json, 'audit event'),
      at: String(row.created_at),
    }));
  }

  list(query: HcAuditQuery = {}): HcAuditOperation[] {
    const where: string[] = [];
    const parameters: unknown[] = [];
    if (query.source) { where.push('source=?'); parameters.push(query.source); }
    if (query.action) { where.push('action=?'); parameters.push(query.action); }
    if (query.status) { where.push('status=?'); parameters.push(query.status); }
    if (query.docId) { where.push("json_extract(target_json,'$.docId')=?"); parameters.push(query.docId); }
    if (query.taskId) { where.push('task_id=?'); parameters.push(query.taskId); }
    if (query.after) {
      const cursor = this.get(query.after);
      if (!cursor) throw new HcanvasAuditCorruptionError('Audit cursor not found: ' + query.after);
      where.push('(started_at<? OR (started_at=? AND operation_id<?))');
      parameters.push(cursor.startedAt, cursor.startedAt, cursor.operationId);
    }
    const limit = Math.max(1, Math.min(1000, Math.floor(query.limit || 50)));
    const sql = 'SELECT * FROM audit_operations' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY started_at DESC,operation_id DESC LIMIT ' + limit;
    return this.driver.prepare(sql).all(...parameters).map(rowToOperation);
  }

  export(query: HcAuditQuery = {}): HcAuditOperation[] {
    const result: HcAuditOperation[] = [];
    let after = query.after;
    for (;;) {
      const page = this.list({ ...query, limit: 1000, ...(after ? { after } : {}) });
      result.push(...page);
      if (page.length < 1000) break;
      after = page.at(-1)?.operationId;
    }
    return result.reverse();
  }
}
