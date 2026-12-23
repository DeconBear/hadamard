import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startHadamardGuiServer, type HadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { HADAMARD_COMPOSER_DRAFTS_V1, type HcanvasReferenceV1 } from '../src/integrations/hcanvas/references.js';
import { liveHadamardClient } from '../src/integrations/hadamard/client.js';

let root = '';
let hcanvas: HcServer;
let hadamard: HadamardGuiServer;
let previousHome: string | undefined;
let previousIntegration: string | undefined;
let previousTest: string | undefined;
beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-drafts-'));
  previousHome = process.env.HADAMARD_HOME;
  previousIntegration = process.env.HADAMARD_INTEGRATION_HOME;
  previousTest = process.env.HADAMARD_INTEGRATION_TEST;
  process.env.HADAMARD_HOME = path.join(root, 'home');
  process.env.HADAMARD_INTEGRATION_HOME = path.join(root, 'integration');
  process.env.HADAMARD_INTEGRATION_TEST = '1';
  const workspace = path.join(root, 'workspace');
  hcanvas = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(root, 'config'), port: 0 });
  hadamard = await startHadamardGuiServer({ workDir: workspace, homeDir: path.join(root, 'home'), port: 0 });
});
afterAll(async () => {
  await hadamard?.close().catch(() => undefined);
  await hcanvas?.close().catch(() => undefined);
  if (previousHome === undefined) delete process.env.HADAMARD_HOME; else process.env.HADAMARD_HOME = previousHome;
  if (previousIntegration === undefined) delete process.env.HADAMARD_INTEGRATION_HOME; else process.env.HADAMARD_INTEGRATION_HOME = previousIntegration;
  if (previousTest === undefined) delete process.env.HADAMARD_INTEGRATION_TEST; else process.env.HADAMARD_INTEGRATION_TEST = previousTest;
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
});
async function api(pathname: string, init: RequestInit = {}) {
  const response = await fetch(new URL(pathname, hadamard.url), {
    ...init,
    headers: { 'x-hadamard-token': hadamard.token, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json() as Record<string, any> };
}
async function firstReference(): Promise<HcanvasReferenceV1> {
  const docs = await api('/api/integrations/hcanvas/documents');
  expect(docs.status).toBe(200);
  expect(docs.body.capabilities).toContain('hcanvas.snapshots.v1');
  const docId = docs.body.docs[0].id;
  const reference = await api('/api/integrations/hcanvas/reference', {
    method: 'POST', body: JSON.stringify({ version: 1, kind: 'document', docId, maxBytes: 65536 }),
  });
  expect(reference.status).toBe(200);
  return reference.body.reference as HcanvasReferenceV1;
}

describe('Hcanvas references and Hadamard composer drafts', () => {
  it('advertises draft capability and proxies document snapshots', async () => {
    const health = await api('/api/integration/v1/health');
    expect(health.body.capabilities).toContain(HADAMARD_COMPOSER_DRAFTS_V1);
    const reference = await firstReference();
    expect(reference).toMatchObject({ schema: 'hcanvas-reference/1', kind: 'document' });
    expect(reference.snapshot.content.length).toBeGreaterThan(0);
  });

  it('writes only a pending draft, deduplicates retries and acknowledges idempotently', async () => {
    const reference = await firstReference();
    const client = await liveHadamardClient();
    expect(client.hasCapability(HADAMARD_COMPOSER_DRAFTS_V1)).toBe(true);
    const input = {
      version: 1 as const, draftId: 'draft-one', target: { kind: 'new' as const },
      text: 'Review the referenced document', references: [reference],
    };
    const first = await client.draft(input);
    const second = await client.draft(input);
    expect(second.sessionId).toBe(first.sessionId);
    const pending = await api('/api/state');
    expect(pending.body.session.id).toBe(first.sessionId);
    expect(pending.body.pendingComposerDraft).toMatchObject({ draftId: 'draft-one', text: input.text, sessionId: first.sessionId });
    expect(pending.body.pendingComposerDraft.references).toHaveLength(1);
    expect(pending.body.runs ?? []).toHaveLength(0);
    const wrongAck = await api('/api/session/draft/ack', {
      method: 'POST', body: JSON.stringify({ draftId: 'draft-one', sessionId: 'wrong' }),
    });
    expect(wrongAck.body.acknowledged).toBe(false);
    const ack = await api('/api/session/draft/ack', {
      method: 'POST', body: JSON.stringify({ draftId: 'draft-one', sessionId: first.sessionId }),
    });
    expect(ack.body.acknowledged).toBe(true);
    const after = await api('/api/state');
    expect(after.body.pendingComposerDraft).toBeNull();
    const retryAfterAck = await client.draft(input);
    expect(retryAfterAck.sessionId).toBe(first.sessionId);
    expect((await api('/api/state')).body.pendingComposerDraft).toBeNull();
  });

  it('lists visible sessions and rejects unknown existing targets', async () => {
    const sessions = await api('/api/integration/v1/sessions?limit=50');
    expect(sessions.status).toBe(200);
    expect(Array.isArray(sessions.body.sessions)).toBe(true);
    const reference = await firstReference();
    const missing = await api('/api/integration/v1/composer/draft', {
      method: 'PUT',
      body: JSON.stringify({ version: 1, draftId: 'draft-missing', target: { kind: 'existing', sessionId: 'missing' }, text: '', references: [reference] }),
    });
    expect(missing.status).toBe(404);
  });

  it('enforces draft text and reference validation', async () => {
    const reference = await firstReference();
    const invalid = await api('/api/integration/v1/composer/draft', {
      method: 'PUT',
      body: JSON.stringify({ version: 1, draftId: 'draft-large', target: { kind: 'new' }, text: 'x'.repeat(17 * 1024), references: [reference] }),
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe('DRAFT_INVALID');
  });
});
