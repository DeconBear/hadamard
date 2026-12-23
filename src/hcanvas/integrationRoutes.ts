import type { IncomingMessage, ServerResponse } from 'node:http';
import { INTEGRATION_API_VERSION } from '../integrations/peers.js';
import { HADAMARD_COMPOSER_DRAFTS_V1, HCANVAS_SNAPSHOTS_V1, type HcanvasSnapshotRequestV1 } from '../integrations/hcanvas/references.js';
import { liveHadamardClient } from '../integrations/hadamard/client.js';
import type { HadamardComposerDraftRequestV1 } from '../integrations/hadamard/drafts.js';
import { HcanvasReferenceSnapshotter, HcanvasSnapshotError, type HcanvasReferenceSnapshotStore } from './referenceSnapshots.js';

export const HCANVAS_INTEGRATION_CAPABILITIES = [HCANVAS_SNAPSHOTS_V1] as const;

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
  store: HcanvasReferenceSnapshotStore & { getContext(): Promise<unknown> };
  json(res: ServerResponse, status: number, payload: unknown): void;
  readBody(req: IncomingMessage): Promise<Record<string, unknown>>;
}

export interface HcanvasIntegrationRoutes {
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean>;
}

export function createHcanvasIntegrationRoutes(options: HcanvasIntegrationRoutesOptions): HcanvasIntegrationRoutes {
  const snapshots = new HcanvasReferenceSnapshotter(options.store);
  const draftClient = async () => {
    const client = await liveHadamardClient(options.workspace);
    if (!client.hasCapability(HADAMARD_COMPOSER_DRAFTS_V1)) {
      throw Object.assign(new Error('The connected Hadamard version does not support composer drafts.'), { status: 409, code: 'CAPABILITY_UNAVAILABLE' });
    }
    return client;
  };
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
          capabilities: HCANVAS_INTEGRATION_CAPABILITIES,
        });
        return true;
      }
      if (pathname === '/api/integration/v1/hadamard/sessions' && req.method === 'GET') {
        try { options.json(res, 200, await (await draftClient()).sessions()); }
        catch (error) {
          const candidate = error as { status?: number; code?: string; message?: string };
          options.json(res, candidate.status ?? 503, { ok: false, ...(candidate.code ? { code: candidate.code } : {}), error: candidate.message || 'Hadamard is unavailable.' });
        }
        return true;
      }
      if (pathname === '/api/integration/v1/hadamard/draft' && req.method === 'POST') {
        try {
          const body = await options.readBody(req);
          const referenceInput = body.reference && typeof body.reference === 'object' && !Array.isArray(body.reference)
            ? body.reference as Record<string, unknown>
            : {};
          const reference = await snapshots.capture({ ...referenceInput, version: 1 } as HcanvasSnapshotRequestV1);
          const input = {
            version: 1,
            draftId: body.draftId,
            target: body.target,
            text: body.text,
            references: [reference],
          } as HadamardComposerDraftRequestV1;
          options.json(res, 200, await (await draftClient()).draft(input));
        } catch (error) {
          if (error instanceof HcanvasSnapshotError) options.json(res, error.status, { ok: false, code: error.code, error: error.message });
          else {
            const candidate = error as { status?: number; code?: string; message?: string };
            options.json(res, candidate.status ?? 503, { ok: false, ...(candidate.code ? { code: candidate.code } : {}), error: candidate.message || 'Hadamard draft delivery failed.' });
          }
        }
        return true;
      }
      if (pathname === '/api/integration/v1/snapshot' && req.method === 'POST') {
        try {
          const body = await options.readBody(req) as unknown as HcanvasSnapshotRequestV1;
          const reference = await snapshots.capture(body);
          options.json(res, 200, { ok: true, reference });
        } catch (error) {
          if (error instanceof HcanvasSnapshotError) options.json(res, error.status, { ok: false, code: error.code, error: error.message });
          else options.json(res, 500, { ok: false, error: 'Could not create the Hcanvas reference snapshot.' });
        }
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
