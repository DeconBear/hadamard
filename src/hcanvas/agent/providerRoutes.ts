import type { IncomingMessage, ServerResponse } from 'node:http';
import { HcValidationError } from '../store.js';
import { agentProviderPresets, fetchAgentProviderModels, readAgentProviderPublicConfig, saveAgentProvider } from './providerSettings.js';

interface ProviderRouteDeps {
  json: (res: ServerResponse, status: number, payload: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
}

export async function handleHcanvasAgentProviderRoutes(pathname: string, req: IncomingMessage, res: ServerResponse, deps: ProviderRouteDeps): Promise<boolean> {
  if (pathname === '/api/agent/providers' && req.method === 'GET') {
    deps.json(res, 200, { ok: true, presets: agentProviderPresets(), current: await readAgentProviderPublicConfig() });
    return true;
  }
  if (pathname === '/api/agent/providers/models' && req.method === 'POST') {
    const body = await deps.readBody(req);
    if (typeof body.baseUrl !== 'string' || !body.baseUrl) throw new HcValidationError('baseUrl is required to load models.');
    const models = await fetchAgentProviderModels({ baseUrl: body.baseUrl, ...(typeof body.apiKey === 'string' && body.apiKey ? { apiKey: body.apiKey } : {}) });
    deps.json(res, 200, { ok: true, models });
    return true;
  }
  if (pathname === '/api/agent/providers' && (req.method === 'PUT' || req.method === 'POST')) {
    const body = await deps.readBody(req);
    if (typeof body.providerId !== 'string' || !body.providerId) throw new HcValidationError('providerId is required.');
    const result = await saveAgentProvider({
      providerId: body.providerId,
      ...(typeof body.baseUrl === 'string' ? { baseUrl: body.baseUrl } : {}),
      ...(typeof body.model === 'string' ? { model: body.model } : {}),
      ...(typeof body.apiKey === 'string' ? { apiKey: body.apiKey } : {}),
      ...(body.clearApiKey === true ? { clearApiKey: true } : {}),
      ...(body.loadModels === false ? { loadModels: false } : {}),
    });
    deps.json(res, 200, { ok: true, ...result });
    return true;
  }
  return false;
}
