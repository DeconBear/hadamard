import { describe, expect, it, vi } from 'vitest';
import { HcAgentRequestBroker, HcAgentRequestError } from '../src/hcanvas/agent/requestBroker.js';
import type { HcAgentWindowRequest } from '../src/hcanvas/agent/agentProtocol.js';

function fixture() {
  let sequence = 0;
  const broker = new HcAgentRequestBroker({ maxPending: 2, now: () => 1000, createId: () => 'agent_' + ++sequence });
  const events: Array<{ event: string; payload: HcAgentWindowRequest }> = [];
  const send = vi.fn((event: string, payload: HcAgentWindowRequest) => { events.push({ event, payload }); });
  return { broker, events, send };
}

describe('Hcanvas window Agent request broker', () => {
  it('routes a tree request to the only window and returns its result', async () => {
    const { broker, events, send } = fixture();
    broker.connect('session_one', send);
    const result = broker.request({ kind: 'tree', tree: { limit: 10 } });
    expect(events[0]?.event).toBe('agent.request');
    expect(events[0]?.payload.kind).toBe('tree');
    expect(broker.complete({ requestId: 'agent_1', session: 'session_one', ok: true, result: { nodes: [] }, audit: [] })).toBe(true);
    await expect(result).resolves.toMatchObject({ ok: true, session: 'session_one', result: { nodes: [] } });
    expect(broker.complete({ requestId: 'agent_1', session: 'session_one', ok: true, result: {}, audit: [] })).toBe(false);
    broker.close();
  });

  it('requires an explicit connected session when multiple windows exist', async () => {
    const { broker, send } = fixture();
    broker.connect('session_one', send);
    broker.connect('session_two', send);
    await expect(broker.request({ kind: 'tree' })).rejects.toMatchObject({ code: 'session_required', status: 409, details: { availableSessions: ['session_one', 'session_two'] } });
    const disconnected = broker.request({ kind: 'tree', session: 'session_missing' });
    await expect(disconnected).rejects.toMatchObject({ code: 'window_not_connected', status: 503 });
    broker.close();
  });

  it('rebinds a stale activation target to the only connected window', async () => {
    const { broker, events, send } = fixture();
    broker.connect('session_new', send);
    const target = { version: 1 as const, document: { id: 'doc_one', title: 'Doc' }, page: { id: 'page_one', title: 'Page' }, revision: 1, windowSessionId: 'session_old' };
    const result = broker.request({ kind: 'tree', session: 'session_old', target, activate: true });
    expect(events[0]?.payload).toMatchObject({ session: 'session_new', activate: true, target: { windowSessionId: 'session_new' } });
    broker.complete({ requestId: 'agent_1', session: 'session_new', ok: true, result: { nodes: [] }, audit: [] });
    await expect(result).resolves.toMatchObject({ ok: true, session: 'session_new' });
    broker.close();
  });

  it('does not guess a replacement window when several are connected', async () => {
    const { broker, send } = fixture();
    broker.connect('session_one', send);
    broker.connect('session_two', send);
    await expect(broker.request({ kind: 'tree', session: 'session_old', activate: true })).rejects.toMatchObject({ code: 'session_required', status: 409, details: { requestedSession: 'session_old', availableSessions: ['session_one', 'session_two'] } });
    broker.close();
  });

  it('rejects pending work on disconnect and bounds one execution per window', async () => {
    const { broker, send } = fixture();
    const disconnect = broker.connect('session_one', send);
    const pending = broker.request({ kind: 'run', code: 'return 1' });
    await expect(broker.request({ kind: 'run', code: 'return 2' })).rejects.toMatchObject({ code: 'window_busy' });
    disconnect();
    await expect(pending).rejects.toMatchObject({ code: 'window_disconnected' });
    broker.close();
  });

  it('cancels and times out requests, then ignores late or forged results', async () => {
    const { broker, events, send } = fixture();
    broker.connect('session_one', send);
    const cancelled = broker.request({ kind: 'run', code: 'while(true){}' });
    expect(broker.cancel('agent_1', 'session_two')).toBe(false);
    expect(broker.cancel('agent_1', 'session_one')).toBe(true);
    await expect(cancelled).rejects.toMatchObject({ code: 'agent_cancelled' });
    expect(events.at(-1)?.event).toBe('agent.cancel');
    const timedOut = broker.request({ kind: 'run', code: 'while(true){}', timeoutMs: 100 });
    await expect(timedOut).rejects.toMatchObject({ code: 'agent_timeout', status: 504 });
    expect(broker.complete({ requestId: 'agent_2', session: 'session_one', ok: true, result: 'late', audit: [] })).toBe(false);
    broker.close();
  });

  it('preserves selection diagnostics and Worker audit on remote failures', async () => {
    const { broker, send } = fixture();
    broker.connect('session_one', send);
    const result = broker.request({ kind: 'run', code: 'return hc.selection.get()', selectionId: 'sel_old' });
    expect(broker.complete({ requestId: 'agent_1', session: 'session_one', ok: false, error: { code: 'selection_expired', message: 'Selection expired', audit: [{ action: 'selection.get', ok: false, at: 1000, durationMs: 1 }] } })).toBe(true);
    await expect(result).rejects.toMatchObject({ code: 'selection_expired', status: 410, details: { audit: [{ action: 'selection.get' }] } });
    broker.close();
  });

  it('caps global pending requests and settles all work on service shutdown', async () => {
    const { broker, send } = fixture();
    broker.connect('session_one', send);
    broker.connect('session_two', send);
    const first = broker.request({ kind: 'tree', session: 'session_one' });
    const second = broker.request({ kind: 'tree', session: 'session_two' });
    await expect(broker.request({ kind: 'tree', session: 'session_one' })).rejects.toMatchObject({ code: 'agent_busy' });
    broker.close();
    await expect(first).rejects.toMatchObject({ code: 'server_closed' });
    await expect(second).rejects.toMatchObject({ code: 'server_closed' });
    expect(broker.listWindows()).toEqual([]);
    expect(() => broker.connect('session_three', send)).toThrow(HcAgentRequestError);
  });
});
