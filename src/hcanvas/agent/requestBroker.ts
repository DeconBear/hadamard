import { randomUUID } from 'node:crypto';
import type { HcAgentDispatchInput, HcAgentSuccess, HcAgentWindowDescriptor, HcAgentWindowEvent, HcAgentWindowRequest, HcAgentWindowResult } from './agentProtocol.js';

interface WindowConnection {
  session: string;
  connectedAt: number;
  connectionId: number;
  send(event: HcAgentWindowEvent, payload: unknown): void;
  pending: Set<string>;
}

interface PendingRequest {
  request: HcAgentWindowRequest;
  connection: WindowConnection;
  resolve(result: HcAgentSuccess): void;
  reject(error: Error): void;
  timer: ReturnType<typeof setTimeout>;
}

export class HcAgentRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = 'HcAgentRequestError';
  }
}

export interface HcAgentRequestBrokerOptions {
  maxPending?: number;
  now?: () => number;
  createId?: () => string;
}

export class HcAgentRequestBroker {
  private readonly windows = new Map<string, WindowConnection>();
  private readonly pending = new Map<string, PendingRequest>();
  private readonly settled = new Set<string>();
  private readonly maxPending: number;
  private readonly now: () => number;
  private readonly createId: () => string;
  private connectionSequence = 0;
  private closed = false;

  constructor(options: HcAgentRequestBrokerOptions = {}) {
    this.maxPending = Math.max(1, Math.floor(options.maxPending || 64));
    this.now = options.now || Date.now;
    this.createId = options.createId || (() => 'agent_' + randomUUID());
  }

  listWindows(): HcAgentWindowDescriptor[] {
    return [...this.windows.values()].map(connection => ({ session: connection.session, connectedAt: connection.connectedAt, active: true })).sort((left, right) => left.session.localeCompare(right.session));
  }

  listRequests(): Array<{ requestId: string; session: string; kind: string; createdAt: number; timeoutMs: number }> {
    return [...this.pending.values()].map(pending => ({ requestId: pending.request.requestId, session: pending.request.session, kind: pending.request.kind, createdAt: pending.request.createdAt, timeoutMs: pending.request.timeoutMs })).sort((left, right) => left.requestId.localeCompare(right.requestId));
  }

  connect(session: string, send: WindowConnection['send']): () => void {
    if (this.closed) throw new HcAgentRequestError('server_closed', 'The Hcanvas Agent bridge is closing.', 503);
    if (!/^session_[A-Za-z0-9_-]{1,100}$/u.test(session)) throw new HcAgentRequestError('invalid_session', 'A valid window session ID is required.', 400);
    const previous = this.windows.get(session);
    if (previous) {
      for (const id of [...previous.pending]) this.fail(id, new HcAgentRequestError('window_reconnected', 'The Hcanvas window reconnected. Retry the request.', 503), false);
      this.windows.delete(session);
    }
    const connection: WindowConnection = { session, connectedAt: this.now(), connectionId: ++this.connectionSequence, send, pending: new Set() };
    this.windows.set(session, connection);
    return () => {
      if (this.windows.get(session)?.connectionId !== connection.connectionId) return;
      this.windows.delete(session);
      for (const id of [...connection.pending]) this.fail(id, new HcAgentRequestError('window_disconnected', 'The target Hcanvas window disconnected before replying.', 503), false);
    };
  }

  private target(session: string | undefined, activate: boolean): WindowConnection {
    if (session) {
      const connection = this.windows.get(session);
      if (connection) return connection;
      if (activate && this.windows.size === 1) return this.windows.values().next().value!;
      if (activate && this.windows.size > 1) throw new HcAgentRequestError('session_required', 'The original Hcanvas window is unavailable and multiple windows are connected. Choose one of the available sessions.', 409, { requestedSession: session, availableSessions: this.listWindows().map(item => item.session) });
      throw new HcAgentRequestError('window_not_connected', 'No connected Hcanvas window has session ' + session + '.', 503, { availableSessions: this.listWindows().map(item => item.session) });
    }
    if (this.windows.size !== 1) throw new HcAgentRequestError(this.windows.size ? 'session_required' : 'window_not_connected', this.windows.size ? 'Multiple Hcanvas windows are connected. Pass --session <id>.' : 'No Hcanvas window is connected. Open Hcanvas and retry.', this.windows.size ? 409 : 503, { availableSessions: this.listWindows().map(item => item.session) });
    return this.windows.values().next().value!;
  }

  async request(input: HcAgentDispatchInput): Promise<HcAgentSuccess> {
    if (this.closed) throw new HcAgentRequestError('server_closed', 'The Hcanvas Agent bridge is closed.', 503);
    if (this.pending.size >= this.maxPending) throw new HcAgentRequestError('agent_busy', 'Too many Agent requests are pending. Retry after one completes.', 429);
    const connection = this.target(input.session, input.activate === true);
    if (connection.pending.size) throw new HcAgentRequestError('window_busy', 'The target Hcanvas window is already running Agent code. Wait or cancel that request.', 409, { session: connection.session });
    const timeoutMs = Math.max(100, Math.min(60_000, Math.floor(input.timeoutMs || 20_000)));
    if (input.kind === 'run' && (typeof input.code !== 'string' || !input.code.trim() || input.code.length > 50_000)) throw new HcAgentRequestError('invalid_code', 'Agent code must contain 1–50000 characters.', 400);
    if (input.kind === 'run' && input.selectionId !== undefined && !/^sel_[A-Za-z0-9_-]{1,100}$/u.test(input.selectionId)) throw new HcAgentRequestError('invalid_selection', 'Invalid selection ID.', 400);
    const target = input.target && input.activate ? { ...input.target, windowSessionId: connection.session } : input.target;
    const base = { requestId: this.createId(), session: connection.session, timeoutMs, createdAt: this.now(), ...(target ? { target } : {}), ...(input.activate ? { activate: true } : {}) };
    const request: HcAgentWindowRequest = input.kind === 'tree' ? { ...base, kind: 'tree', tree: input.tree || {} } : { ...base, kind: 'run', code: input.code, ...(input.selectionId ? { selectionId: input.selectionId } : {}) };
    return new Promise<HcAgentSuccess>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.fail(request.requestId, new HcAgentRequestError('agent_timeout', 'Agent request ' + request.requestId + ' timed out after ' + timeoutMs + 'ms.', 504, { requestId: request.requestId, session: connection.session }), true);
      }, timeoutMs);
      this.pending.set(request.requestId, { request, connection, resolve, reject, timer });
      connection.pending.add(request.requestId);
      try { connection.send('agent.request', request); }
      catch (error) { this.fail(request.requestId, new HcAgentRequestError('window_disconnected', error instanceof Error ? error.message : String(error), 503), false); }
    });
  }

  complete(message: HcAgentWindowResult): boolean {
    if (!message || typeof message.requestId !== 'string' || typeof message.session !== 'string') return false;
    const pending = this.pending.get(message.requestId);
    if (!pending || pending.request.session !== message.session) return false;
    clearTimeout(pending.timer);
    this.pending.delete(message.requestId);
    pending.connection.pending.delete(message.requestId);
    this.settled.add(message.requestId);
    if (this.settled.size > 128) this.settled.delete(this.settled.values().next().value!);
    if (!message.ok) {
      const error = message.error || { code: 'agent_execution_failed', message: 'The Hcanvas window rejected the request.' };
      const status = error.code === 'selection_expired' ? 410 : error.code === 'target_window_mismatch' || error.code === 'target_document_mismatch' || error.code === 'target_page_not_active' ? 409 : error.code.startsWith('selection_') || error.code.endsWith('_not_found') ? 404 : error.code === 'invalid_target' ? 400 : 422;
      pending.reject(new HcAgentRequestError(error.code, error.message, status, { requestId: message.requestId, session: message.session, ...(error.details || {}), ...(error.audit ? { audit: error.audit } : {}) }));
      return true;
    }
    pending.resolve({ ok: true, requestId: message.requestId, session: message.session, result: message.result, audit: Array.isArray(message.audit) ? message.audit : [], ...(message.target ? { target: message.target } : {}) });
    return true;
  }

  cancel(requestId: string, session?: string): boolean {
    const pending = this.pending.get(requestId);
    if (!pending || (session && pending.request.session !== session)) return false;
    return this.fail(requestId, new HcAgentRequestError('agent_cancelled', 'Agent request cancelled: ' + requestId, 409, { requestId, session: pending.request.session }), true);
  }

  private fail(requestId: string, error: HcAgentRequestError, notify: boolean): boolean {
    const pending = this.pending.get(requestId);
    if (!pending) return false;
    clearTimeout(pending.timer);
    this.pending.delete(requestId);
    pending.connection.pending.delete(requestId);
    this.settled.add(requestId);
    if (this.settled.size > 128) this.settled.delete(this.settled.values().next().value!);
    if (notify) {
      try { pending.connection.send('agent.cancel', { requestId, session: pending.request.session, reason: error.code }); } catch { /* The original error is more useful to the caller. */ }
    }
    pending.reject(error);
    return true;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const id of [...this.pending.keys()]) this.fail(id, new HcAgentRequestError('server_closed', 'The Hcanvas service closed before the window replied.', 503), false);
    this.windows.clear();
  }
}
