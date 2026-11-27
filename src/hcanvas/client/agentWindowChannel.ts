import type { HcAgentWindowRequest, HcAgentWindowResult } from '../agent/agentProtocol.js';
import type { HcanvasAgentBridge } from './agentBridge.js';
import { selectionErrorCode } from './agentHandoff.js';

export interface HcAgentWindowChannelDeps {
  bridge: HcanvasAgentBridge;
  session: string;
  token(): string;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

export function installAgentWindowChannel(deps: HcAgentWindowChannelDeps): () => void {
  const active = new Map<string, AbortController>();
  let disposed = false;
  const source = new EventSource('/api/agent/events?token=' + encodeURIComponent(deps.token()) + '&session=' + encodeURIComponent(deps.session));

  const reply = async (message: HcAgentWindowResult): Promise<void> => {
    if (disposed) return;
    try { await deps.request('/api/agent/results', { method: 'POST', keepalive: true, body: JSON.stringify(message) }); }
    catch (error) { console.warn('Hcanvas Agent result could not be delivered:', error instanceof Error ? error.message : String(error)); }
  };
  const parse = <T>(event: Event): T | null => {
    try { return JSON.parse((event as MessageEvent).data) as T; } catch { return null; }
  };
  const onRequest = (event: Event): void => {
    const request = parse<HcAgentWindowRequest>(event);
    if (!request || request.session !== deps.session || active.has(request.requestId)) return;
    const controller = new AbortController();
    active.set(request.requestId, controller);
    void (async () => {
      try {
        if (request.kind === 'tree') {
          const snapshot = deps.bridge.snapshot(request.tree);
          await reply({ requestId: request.requestId, session: deps.session, ok: true, result: snapshot, audit: [] });
          return;
        }
        const execution = await deps.bridge.runCode(request.code, { selectionId: request.selectionId, timeoutMs: request.timeoutMs, signal: controller.signal });
        await reply({ requestId: request.requestId, session: deps.session, ok: true, result: execution.result, audit: execution.audit });
      } catch (error) {
        const failure = error as Error & { audit?: import('../agent/agentProtocol.js').HcAgentRemoteAuditEntry[] };
        const audit = Array.isArray(failure.audit) ? failure.audit : undefined;
        const message = failure.message || String(failure);
        const code = message.includes('timed out') ? 'agent_timeout' : /cancel(?:led|ed)/iu.test(message) ? 'agent_cancelled' : selectionErrorCode(error);
        await reply({ requestId: request.requestId, session: deps.session, ok: false, error: { code, message, ...(audit ? { audit } : {}) } });
      } finally { active.delete(request.requestId); }
    })();
  };
  const onCancel = (event: Event): void => {
    const request = parse<{ requestId?: string; session?: string }>(event);
    if (!request?.requestId || request.session !== deps.session) return;
    active.get(request.requestId)?.abort();
  };
  source.addEventListener('agent.request', onRequest);
  source.addEventListener('agent.cancel', onCancel);
  return () => {
    disposed = true;
    source.close();
    for (const controller of active.values()) controller.abort();
    active.clear();
  };
}
