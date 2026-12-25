import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildComponentPack } from '../src/hcanvas/componentPack.js';
import { HcComponentDraftStore } from '../src/hcanvas/componentDraftStore.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { HCANVAS_COMPONENT_DRAFTS_V1 } from '../src/integrations/hcanvas/componentDrafts.js';
import type { HcBlock } from '../src/hcanvas/types.js';

const dirs: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

const SAFE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 60"><rect data-field="fill" data-field-label="Fill" data-field-kind="color" data-field-attr="fill" width="120" height="60" fill="#e8eefc"/><text data-field="label" data-field-label="Label" data-field-kind="text" x="8" y="34" fill="#111111">Badge</text></svg>';

describe('hcanvas component drafts', () => {
  it('validates submissions, wraps raw SVG, deduplicates requestId and removes resolved drafts', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-drafts-'));
    dirs.push(dir);
    const store = new HcComponentDraftStore(dir);
    await store.init();
    const draft = await store.createFromSubmission({ version: 1, requestId: 'req-1', summary: 'A badge', name: 'AI Badge', svg: SAFE_SVG, width: 120, height: 60 });
    expect(draft.id).toMatch(/^cdraft_/);
    expect(draft.requestId).toBe('req-1');
    expect(draft.status).toBe('pending');
    expect(draft.pack.id).toBe('ai/ai-badge');
    expect(draft.pack.license).toBe('LicenseRef-Proprietary');
    expect(draft.pack.components[0]?.parameters.map(parameter => parameter.key)).toContain('label');
    const retried = await store.createFromSubmission({ version: 1, requestId: 'req-1', summary: 'Updated summary', name: 'AI Badge', svg: SAFE_SVG, width: 120, height: 60 });
    expect(retried.id).toBe(draft.id);
    expect(retried.summary).toBe('Updated summary');
    expect(await store.list()).toHaveLength(1);
    await expect(store.createFromSubmission({ version: 1, name: 'Unsafe', svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' })).rejects.toThrow();
    await expect(store.createFromSubmission({ version: 1, name: 'No svg' })).rejects.toThrow();
    await expect(store.createFromSubmission({ version: 1, pack: { schema: 'wrong' } })).rejects.toThrow(/schema/);
    const block: HcBlock = { id: 'b1', type: 'svg', name: 'Badge', x: 0, y: 0, w: 80, h: 40, z: 1, data: { title: 'Badge', background: 'transparent', svg: SAFE_SVG } };
    const pack = buildComponentPack([block], [block.id], { id: 'ai/packed-badge', name: 'Packed badge', license: 'MIT' });
    const packed = await store.createFromSubmission({ version: 1, pack });
    expect(packed.pack.id).toBe('ai/packed-badge');
    await store.remove(packed.id);
    expect((await store.list()).map(item => item.id)).toEqual([draft.id]);
    await expect(store.remove('cdraft_missing')).rejects.toThrow(/not found/i);
  });

  it('accepts submissions, saves and discards drafts over HTTP with the advertised capability', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-drafts-http-'));
    dirs.push(root);
    const previousConfig = process.env.HCANVAS_CONFIG_HOME;
    process.env.HCANVAS_CONFIG_HOME = path.join(root, 'config');
    try {
      const server = await startHcanvasServer({ workspace: path.join(root, 'workspace'), port: 0 });
      servers.push(server);
      const base = server.url.replace(/\/$/, '');
      const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
      const health = await (await fetch(base + '/api/integration/v1/health', { headers })).json();
      expect(health.capabilities).toContain(HCANVAS_COMPONENT_DRAFTS_V1);
      const submitted = await (await fetch(base + '/api/integration/v1/component-drafts', { method: 'POST', headers, body: JSON.stringify({ version: 1, summary: 'Draft badge', name: 'Draft Badge', svg: SAFE_SVG, width: 120, height: 60 }) })).json();
      expect(submitted.ok).toBe(true);
      expect(submitted.status).toBe('pending');
      const listed = await (await fetch(base + '/api/component-library/drafts', { headers })).json();
      expect(listed.drafts).toHaveLength(1);
      expect(listed.drafts[0].pack.components[0].name).toBe('Draft Badge');
      const saved = await (await fetch(base + '/api/component-library/drafts/' + submitted.draftId + '/save', { method: 'POST', headers, body: JSON.stringify({ scope: 'project' }) })).json();
      expect(saved.ok).toBe(true);
      expect(saved.entry).toMatchObject({ id: 'ai/draft-badge', name: 'Draft Badge', activeVersion: '1.0.0' });
      expect((await (await fetch(base + '/api/component-library/drafts', { headers })).json()).drafts).toHaveLength(0);
      const revised = await (await fetch(base + '/api/integration/v1/component-drafts', { method: 'POST', headers, body: JSON.stringify({ version: 1, summary: 'Revised badge', name: 'Draft Badge', svg: SAFE_SVG.replace('#e8eefc', '#dce8fc'), width: 120, height: 60 }) })).json();
      const revisedSaveResponse = await fetch(base + '/api/component-library/drafts/' + revised.draftId + '/save', { method: 'POST', headers, body: JSON.stringify({ scope: 'project' }) });
      expect(revisedSaveResponse.status).toBe(200);
      const revisedSaved = await revisedSaveResponse.json();
      expect(revisedSaved.entry).toMatchObject({ id: 'ai/draft-badge', activeVersion: '1.0.1' });
      expect(revisedSaved.entry.versions.map((version: { version: string }) => version.version)).toEqual(['1.0.1', '1.0.0']);
      expect(revisedSaved.entry.versions[1].pack.components[0].preview.svg).toContain('#e8eefc');
      expect((await (await fetch(base + '/api/component-library/drafts', { headers })).json()).drafts).toHaveLength(0);
      const second = await (await fetch(base + '/api/integration/v1/component-drafts', { method: 'POST', headers, body: JSON.stringify({ version: 1, name: 'Another', svg: SAFE_SVG }) })).json();
      const discarded = await (await fetch(base + '/api/component-library/drafts/' + second.draftId + '/discard', { method: 'POST', headers })).json();
      expect(discarded.ok).toBe(true);
      expect((await (await fetch(base + '/api/component-library/drafts', { headers })).json()).drafts).toHaveLength(0);
      const invalidResponse = await fetch(base + '/api/integration/v1/component-drafts', { method: 'POST', headers, body: JSON.stringify({ version: 1, name: 'Bad', svg: '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' }) });
      expect(invalidResponse.status).toBe(400);
      expect((await invalidResponse.json()).code).toBe('COMPONENT_DRAFT_INVALID');
    } finally {
      if (previousConfig === undefined) delete process.env.HCANVAS_CONFIG_HOME;
      else process.env.HCANVAS_CONFIG_HOME = previousConfig;
    }
  }, 30_000);
});
