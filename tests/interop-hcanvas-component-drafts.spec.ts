import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { startHadamardGuiServer, type HadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { createHcanvasTools } from '../src/hadamard/integrations/hcanvasTools.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { HCANVAS_COMPONENT_DRAFTS_V1 } from '../src/integrations/hcanvas/componentDrafts.js';

let root = '';
let hcanvas: HcServer;
let hadamard: HadamardGuiServer;
let workspace = '';
let previous: Record<string, string | undefined> = {};

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-draft-interop-'));
  workspace = path.join(root, 'workspace');
  previous = {
    HADAMARD_HOME: process.env.HADAMARD_HOME,
    HADAMARD_INTEGRATION_HOME: process.env.HADAMARD_INTEGRATION_HOME,
    HADAMARD_INTEGRATION_TEST: process.env.HADAMARD_INTEGRATION_TEST,
    HCANVAS_CONFIG_HOME: process.env.HCANVAS_CONFIG_HOME,
  };
  process.env.HADAMARD_HOME = path.join(root, 'home');
  process.env.HADAMARD_INTEGRATION_HOME = path.join(root, 'integration');
  process.env.HADAMARD_INTEGRATION_TEST = '1';
  process.env.HCANVAS_CONFIG_HOME = path.join(root, 'hcanvas-config');
  hcanvas = await startHcanvasServer({ workspace, port: 0 });
  hadamard = await startHadamardGuiServer({ workDir: workspace, homeDir: path.join(root, 'home'), port: 0 });
});
afterAll(async () => {
  await hadamard?.close().catch(() => undefined);
  await hcanvas?.close().catch(() => undefined);
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }).catch(() => undefined);
});

async function hcanvasApi(pathname: string, init: RequestInit = {}) {
  const response = await fetch(new URL(pathname, hcanvas.url), {
    ...init,
    headers: { 'x-hcanvas-token': hcanvas.token, ...(init.body ? { 'content-type': 'application/json' } : {}) },
  });
  return { status: response.status, body: await response.json() as Record<string, any> };
}
async function hadamardApi(pathname: string) {
  const response = await fetch(new URL(pathname, hadamard.url), { headers: { 'x-hadamard-token': hadamard.token } });
  return response.json() as Promise<Record<string, any>>;
}
const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><rect width="120" height="60" fill="#e8eefc"/><text x="8" y="34" fill="#111111">AI Badge</text></svg>';

describe('Hcanvas and Hadamard component draft loop', () => {
  it('forwards a component draft request to the Hadamard composer without auto-running it', async () => {
    const health = await hadamardApi('/api/integration/v1/health');
    expect(health.capabilities).toContain('hadamard.composer-drafts.v1');
    const hcanvasHealth = await hcanvasApi('/api/integration/v1/health');
    expect(hcanvasHealth.body.capabilities).toContain(HCANVAS_COMPONENT_DRAFTS_V1);
    const requested = await hcanvasApi('/api/integration/v1/hadamard/component-draft', {
      method: 'POST',
      body: JSON.stringify({ prompt: 'Create a compact calibration badge', target: { kind: 'new' } }),
    });
    expect(requested.status).toBe(200);
    expect(requested.body.ok).toBe(true);
    expect(requested.body.requestId).toMatch(/^creq_/);
    expect(requested.body.prompt).toContain('hcanvas_component_draft');
    expect(requested.body.prompt).toContain(requested.body.requestId);
    const state = await hadamardApi('/api/state');
    expect(state.pendingComposerDraft).toMatchObject({ text: expect.stringContaining(requested.body.requestId), sessionId: requested.body.sessionId });
    expect(state.runs ?? []).toHaveLength(0);
  });

  it('submits a pending draft through the Hadamard hcanvas_component_draft tool and requires manual Hcanvas save', async () => {
    const tools = createHcanvasTools({ workspace });
    const tool = tools.find(item => item.name === 'hcanvas_component_draft');
    expect(tool).toBeTruthy();
    const result = await tool!.execute({ version: 1, requestId: 'req-interop', summary: 'Interop badge', name: 'Interop Badge', svg: SAFE_SVG, width: 120, height: 60 }, {} as never) as Record<string, any>;
    expect(result.ok).toBe(true);
    expect(result.status).toBe('pending');
    expect(result.pack).toMatchObject({ id: 'ai/interop-badge', version: '1.0.0', components: 1 });
    const drafts = await hcanvasApi('/api/component-library/drafts');
    expect(drafts.body.drafts).toHaveLength(1);
    expect(drafts.body.drafts[0]).toMatchObject({ requestId: 'req-interop', summary: 'Interop badge', status: 'pending' });
    await expect(tool!.execute({ version: 1, name: 'Unsafe', svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' }, {} as never)).rejects.toThrow();
    expect((await hcanvasApi('/api/component-library/drafts')).body.drafts).toHaveLength(1);
    const saved = await hcanvasApi('/api/component-library/drafts/' + result.draftId + '/save', { method: 'POST', body: JSON.stringify({ scope: 'user' }) });
    expect(saved.body.ok).toBe(true);
    expect(saved.body.entry).toMatchObject({ id: 'ai/interop-badge', name: 'Interop Badge', activeVersion: '1.0.0' });
    expect((await hcanvasApi('/api/component-library/drafts')).body.drafts).toHaveLength(0);
    const library = await hcanvasApi('/api/component-library');
    expect(library.body.user).toHaveLength(1);
    expect(library.body.project).toHaveLength(0);
  }, 30_000);
});
