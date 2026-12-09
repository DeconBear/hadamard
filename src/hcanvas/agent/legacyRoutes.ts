import type { IncomingMessage, ServerResponse } from 'node:http';
import { resolveLlmConfig, runAgentChat, type AgentChatMessage } from '../agentChat.js';
import type { HcStore } from '../store.js';

interface LegacyAgentRouteDeps {
  store: HcStore;
  json: (res: ServerResponse, status: number, payload: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
}

export async function handleLegacyAgentRoutes(pathname: string, req: IncomingMessage, res: ServerResponse, deps: LegacyAgentRouteDeps): Promise<boolean> {
  if (pathname === '/api/agent/status' && req.method === 'GET') {
    const config = await resolveLlmConfig(deps.store.root);
    deps.json(res, 200, { ok: true, configured: Boolean(config), model: config?.model || null, baseUrl: config?.baseUrl || null, provider: config?.provider || null, source: config?.source || null });
    return true;
  }
  if (pathname === '/api/agent/chat' && req.method === 'POST') {
    const body = await deps.readBody(req);
    const messages = Array.isArray(body.messages) ? body.messages.filter(message => message && (message.role === 'user' || message.role === 'assistant') && typeof message.content === 'string') as AgentChatMessage[] : [];
    try {
      const result = await runAgentChat(deps.store, deps.store.root, {
        docId: typeof body.docId === 'string' ? body.docId : undefined,
        pageId: typeof body.pageId === 'string' ? body.pageId : undefined,
        messages,
      });
      deps.json(res, 200, { ok: true, ...result });
    } catch (error) {
      deps.json(res, 503, { ok: false, error: error instanceof Error ? error.message : String(error) });
    }
    return true;
  }
  return false;
}
