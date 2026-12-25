import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildComponentPack, renderComponentPackPreview } from '../src/hcanvas/componentPack.js';
import { HcComponentLibraryStore, nextComponentLibraryVersion } from '../src/hcanvas/componentLibraryStore.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import type { HcBlock, HcOp } from '../src/hcanvas/types.js';

const dirs: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

function cardBlock(id: string, color: string, text = 'Label'): HcBlock {
  return {
    id, type: 'svg', name: 'Card', x: 0, y: 0, w: 80, h: 60, z: 1,
    data: {
      title: 'Card', background: 'transparent',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect data-field="fill" data-field-label="Fill" data-field-kind="color" data-field-attr="fill" width="80" height="60" fill="' + color + '"/><text data-field="label" data-field-label="Text" data-field-kind="text" x="6" y="34" fill="#111111">' + text + '</text></svg>',
    },
  };
}

function cardPack(version: string, color: string, text = 'Label') {
  const block = cardBlock('block_card', color, text);
  return buildComponentPack([block], [block.id], { id: 'local/card', version, name: 'Card', description: 'Card description' });
}

describe('hcanvas component library store', () => {
  it('keeps version variants, requires explicit activation and preserves rename on export', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-library-'));
    dirs.push(dir);
    const store = new HcComponentLibraryStore(dir);
    await store.init();
    const first = await store.savePack(cardPack('1.0.0', '#ff0000'));
    expect(first).toMatchObject({ created: true, addedVersion: true });
    expect(first.entry).toMatchObject({ id: 'local/card', name: 'Card', activeVersion: '1.0.0' });
    const second = await store.savePack(cardPack('1.1.0', '#00ff00'));
    expect(second).toMatchObject({ created: false, addedVersion: true });
    expect(second.entry.activeVersion).toBe('1.0.0');
    expect(second.entry.versions.map(version => version.version)).toEqual(['1.1.0', '1.0.0']);
    expect(nextComponentLibraryVersion(second.entry)).toBe('1.1.1');
    await expect(store.savePack(cardPack('1.1.0', '#0000ff'))).rejects.toThrow(/already exists with different content/);
    const idempotent = await store.savePack(cardPack('1.0.0', '#ff0000'));
    expect(idempotent.addedVersion).toBe(false);
    const active = await store.setActiveVersion('local/card', '1.1.0');
    expect(active.activeVersion).toBe('1.1.0');
    const renamed = await store.rename('local/card', 'Renamed card');
    expect(renamed.name).toBe('Renamed card');
    const exported = await store.exportPack('local/card');
    expect(exported.name).toBe('Renamed card');
    expect(exported.id).toBe('local/card');
    expect(exported.version).toBe('1.1.0');
    const afterDelete = await store.deleteVersion('local/card', '1.1.0');
    expect(afterDelete?.activeVersion).toBe('1.0.0');
    expect(await store.deleteVersion('local/card', '1.0.0')).toBeNull();
    expect(await store.list()).toEqual([]);
  });

  it('renders parameter trial previews from bindings without mutating the stored pack', () => {
    const pack = cardPack('1.0.0', '#ff0000', 'Default');
    const component = pack.components[0]!;
    expect(component.parameters.map(parameter => parameter.key)).toEqual(['fill', 'label']);
    expect(renderComponentPackPreview(component).svg).toMatch(/#ff0000/i);
    const trial = renderComponentPackPreview(component, { fill: '#00ff00', label: 'Changed' });
    expect(trial.svg).toMatch(/#00ff00/i);
    expect(trial.svg).toContain('Changed');
    expect(trial.svg).not.toContain('Default');
    expect(JSON.stringify(pack)).toContain('#ff0000');
  });
});

describe('hcanvas component library HTTP routes', () => {
  it('saves selections, manages versions and exports renamed packs over HTTP', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-library-http-'));
    dirs.push(root);
    const previousConfig = process.env.HCANVAS_CONFIG_HOME;
    process.env.HCANVAS_CONFIG_HOME = path.join(root, 'config');
    try {
      const workspace = path.join(root, 'workspace');
      const server = await startHcanvasServer({ workspace, port: 0 });
      servers.push(server);
      const base = server.url.replace(/\/$/, '');
      const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
      const state = await (await fetch(base + '/api/state', { headers })).json() as { active: { docId: string } };
      const docId = state.active.docId;
      const doc = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
      const page = doc.pages.find((item: { mode: string }) => item.mode === 'infinite')!;
      const block = cardBlock('block_library_card', '#ff0000');
      const applied = await (await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: doc.revision, actor: 'test', ops: [{ op: 'add_block', pageId: page.id, block }] as HcOp[] }) })).json();
      expect(applied.doc.revision).toBeGreaterThan(doc.revision);

      const saved = await (await fetch(base + '/api/component-library/save', { method: 'POST', headers, body: JSON.stringify({ scope: 'project', docId, pageId: page.id, blockIds: [block.id], name: 'Saved Card' }) })).json();
      expect(saved.ok).toBe(true);
      expect(saved.entry).toMatchObject({ id: 'local/saved-card', name: 'Saved Card', activeVersion: '1.0.0' });
      const savedAgain = await (await fetch(base + '/api/component-library/save', { method: 'POST', headers, body: JSON.stringify({ scope: 'project', docId, pageId: page.id, blockIds: [block.id], name: 'Saved Card' }) })).json();
      expect(savedAgain.addedVersion).toBe(true);
      expect(savedAgain.entry.activeVersion).toBe('1.0.1');

      const listed = await (await fetch(base + '/api/component-library', { headers })).json();
      expect(listed.project).toHaveLength(1);
      expect(listed.user).toEqual([]);
      const installed = await (await fetch(base + '/api/component-library/install', { method: 'POST', headers, body: JSON.stringify({ scope: 'user', pack: cardPack('2.0.0', '#0000ff') }) })).json();
      expect(installed.ok).toBe(true);
      expect(installed.entry.activeVersion).toBe('2.0.0');

      const renamed = await (await fetch(base + '/api/component-library/entry', { method: 'PATCH', headers, body: JSON.stringify({ scope: 'project', id: 'local/saved-card', name: 'Renamed Card', activeVersion: '1.0.0' }) })).json();
      expect(renamed.entry).toMatchObject({ name: 'Renamed Card', activeVersion: '1.0.0' });
      const exported = await (await fetch(base + '/api/component-library/pack?scope=project&id=' + encodeURIComponent('local/saved-card') + '&version=1.0.1', { headers })).json();
      expect(exported.pack.name).toBe('Renamed Card');
      expect(exported.pack.version).toBe('1.0.1');

      const removedVersion = await fetch(base + '/api/component-library/entry?scope=project&id=' + encodeURIComponent('local/saved-card') + '&version=1.0.1', { method: 'DELETE', headers });
      expect(removedVersion.status).toBe(200);
      const badScope = await fetch(base + '/api/component-library/save', { method: 'POST', headers, body: JSON.stringify({ scope: 'other', docId, pageId: page.id, blockIds: [block.id] }) });
      expect(badScope.status).toBe(400);
      const removedAll = await fetch(base + '/api/component-library/entry?scope=project&id=' + encodeURIComponent('local/saved-card'), { method: 'DELETE', headers });
      expect(removedAll.status).toBe(200);
    } finally {
      if (previousConfig === undefined) delete process.env.HCANVAS_CONFIG_HOME;
      else process.env.HCANVAS_CONFIG_HOME = previousConfig;
    }
  }, 30_000);
});
