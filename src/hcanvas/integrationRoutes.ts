import type { IncomingMessage, ServerResponse } from 'node:http';
import { INTEGRATION_API_VERSION } from '../integrations/peers.js';

interface IntegrationContext {
  docId?: string;
  pageId?: string;
  blockIds: string[];
  selection?: unknown;
  target?: unknown;
  prompt?: string;
  updatedAt: string;
}

interface HcanvasIntegrationRoutesOptions {
  workspace: string;
  version: string;
  store: { getContext(): Promise<unknown> };
  json(res: ServerResponse, status: number, payload: unknown): void;
  readBody(req: IncomingMessage): Promise<Record<string, unknown>>;
}

export interface HcanvasIntegrationRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>;
}

export function createHcanvasIntegrationRoutes(options: HcanvasIntegrationRoutesOptions): HcanvasIntegrationRoutes {
  let context: IntegrationContext | null = null;
  return {
    async handle(req, res, pathname) {
      if (pathname === '/api/integration/v1/health' && req.method === 'GET') {
        options.json(res, 200, {
          ok: true,
          app: 'hcanvas',
          appVersion: options.version,
          integrationApi: INTEGRATION_API_VERSION,
          workspace: options.workspace,
        });
        return true;
      }
      if (pathname !== '/api/integration/v1/context') return false;
      if (req.method === 'GET') {
        const active = (await options.store.getContext() as { active?: { docId?: string; pageId?: string; blockId?: string } }).active;
        options.json(res, 200, {
          ok: true,
          workspace: options.workspace,
          active: {
            docId: context?.docId || active?.docId,
            pageId: context?.pageId || active?.pageId,
            blockIds: context?.blockIds || (active?.blockId ? [active.blockId] : []),
          },
          ...(context?.selection !== undefined ? { selection: context.selection } : {}),
          ...(context?.target !== undefined ? { target: context.target } : {}),
          ...(context?.prompt ? { prompt: context.prompt } : {}),
          updatedAt: context?.updatedAt || null,
        });
        return true;
      }
      if (req.method !== 'POST') return false;
      const body = await options.readBody(req);
      const docId = typeof body.docId === 'string' && body.docId ? body.docId : undefined;
      const pageId = typeof body.pageId === 'string' && body.pageId ? body.pageId : undefined;
      const blockIds = Array.isArray(body.blockIds) ? body.blockIds.filter((id): id is string => typeof id === 'string' && Boolean(id)).slice(0, 500) : [];
      const selection = body.selection && typeof body.selection === 'object' && !Array.isArray(body.selection) ? body.selection : undefined;
      const target = body.target && typeof body.target === 'object' && !Array.isArray(body.target) ? body.target : undefined;
      const prompt = typeof body.prompt === 'string' ? body.prompt.slice(0, 4000) : undefined;
      context = {
        ...(docId ? { docId } : {}),
        ...(pageId ? { pageId } : {}),
        blockIds,
        ...(selection ? { selection } : {}),
        ...(target ? { target } : {}),
        ...(prompt ? { prompt } : {}),
        updatedAt: new Date().toISOString(),
      };
      options.json(res, 200, { ok: true, context });
      return true;
    },
  };
}
