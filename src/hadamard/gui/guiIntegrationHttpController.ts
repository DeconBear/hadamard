import type { ServerResponse } from 'node:http';

import type { HcanvasSnapshotRequestV1 } from '../../integrations/hcanvas/references.js';
import { parseHadamardComposerDraft, type HadamardComposerDraftRequestV1 } from '../../integrations/hadamard/drafts.js';
import { GuiBodyLimitError, json, readJson, type GuiHttpRouter } from './guiHttpRouter.js';

export interface GuiIntegrationHttpControllerPort {
  hcanvasDocuments(): Promise<unknown>;
  hcanvasDocument(docId: string): Promise<unknown>;
  hcanvasReference(input: HcanvasSnapshotRequestV1): Promise<unknown>;
  integrationSessions(limit: number): unknown;
  putComposerDraft(input: HadamardComposerDraftRequestV1): Promise<unknown>;
  ackComposerDraft(draftId: string, sessionId: string): unknown;
}
function errorBody(error: unknown): { status: number; body: unknown } {
  if (error instanceof GuiBodyLimitError) return { status: 413, body: { ok: false, code: error.code, error: error.message } };
  const candidate = error as { status?: unknown; code?: unknown; message?: unknown; name?: unknown };
  const status = typeof candidate?.status === 'number' ? candidate.status
    : candidate?.name === 'HcanvasIntegrationUnavailableError' ? 503 : 400;
  return { status, body: { ok: false, ...(typeof candidate?.code === 'string' ? { code: candidate.code } : {}), error: typeof candidate?.message === 'string' ? candidate.message : 'Integration request failed.' } };
}
export function registerGuiIntegrationHttpController(router: GuiHttpRouter, port: GuiIntegrationHttpControllerPort): void {
  const respond = async (res: ServerResponse, operation: () => Promise<unknown> | unknown, status = 200) => {
    try { json(res, status, await operation()); }
    catch (error) { const mapped = errorBody(error); json(res, mapped.status, mapped.body); }
  };
  router.route('GET', '/api/integrations/hcanvas/documents', async (_req, res) => respond(res, port.hcanvasDocuments));
  router.route('GET', '/api/integrations/hcanvas/document', async (_req, res, url) => respond(res, () =>
    port.hcanvasDocument(url.searchParams.get('docId') || '')));
  router.route('POST', '/api/integrations/hcanvas/reference', async (req, res) => respond(res, async () =>
    port.hcanvasReference(await readJson(req, 4 * 1024 * 1024) as unknown as HcanvasSnapshotRequestV1)));
  router.route('GET', '/api/integration/v1/sessions', async (_req, res, url) => {
    const limit = Math.max(1, Math.min(100, Number(url.searchParams.get('limit')) || 50));
    await respond(res, () => port.integrationSessions(limit));
  });
  router.route('PUT', '/api/integration/v1/composer/draft', async (req, res) => respond(res, async () =>
    port.putComposerDraft(parseHadamardComposerDraft(await readJson(req, 4 * 1024 * 1024)))));
  router.route('POST', '/api/session/draft/ack', async (req, res) => respond(res, async () => {
    const body = await readJson(req, 16 * 1024);
    return port.ackComposerDraft(typeof body.draftId === 'string' ? body.draftId : '', typeof body.sessionId === 'string' ? body.sessionId : '');
  }));
}
