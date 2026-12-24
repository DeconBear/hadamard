import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildComponentFolderPack, normalizeComponentPack } from '../src/hcanvas/componentPack.js';
import { instantiateComponentPack } from '../src/hcanvas/componentPackStore.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import type { HcBlock, HcOp } from '../src/hcanvas/types.js';

const roots: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function svgBlock(id: string, name: string, x: number, y: number, frameId: string | null = null): HcBlock {
  return {
    id, type: 'svg', name, x, y, w: 80, h: 40, z: 10, frameId,
    data: {
      title: name,
      background: 'transparent',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 40"><text data-field="label" data-field-kind="text" x="4" y="24" fill="#111111">' + name + '</text></svg>',
    },
  };
}

function frameBlock(id: string, name: string, x: number, y: number): HcBlock {
  return { id, type: 'shape', shape: 'frame', name, x, y, w: 300, h: 240, z: 0, frameId: null, style: { fill: 'transparent', frameChrome: 'hidden' } };
}

function fixture(): { blocks: HcBlock[]; folders: Array<{ id: string; name: string; parentId: string | null; blockIds: string[] }> } {
  return {
    blocks: [
      frameBlock('frame_a', 'Panel A', 100, 100),
      svgBlock('svg_in_frame', 'Child label', 130, 130, 'frame_a'),
      svgBlock('svg_b', 'Label B', 500, 100),
      svgBlock('svg_c', 'Label B', 500, 200),
    ],
    folders: [
      { id: 'folder_root', name: 'Optical', parentId: null, blockIds: ['frame_a', 'svg_b'] },
      { id: 'folder_child', name: 'Labels', parentId: 'folder_root', blockIds: ['svg_in_frame', 'svg_c'] },
      { id: 'folder_other', name: 'Other', parentId: null, blockIds: [] },
    ],
  };
}

describe('hcanvas component folder pack', () => {
  it('builds one pack with independent components and preserves nested folder metadata', () => {
    const { blocks, folders } = fixture();
    const pack = buildComponentFolderPack(blocks, folders, 'folder_root', { name: 'Optical bundle' });
    expect(pack.id).toBe('local/optical-bundle');
    expect(pack.name).toBe('Optical bundle');
    expect(pack.components.map(component => [component.kind, component.name])).toEqual([
      ['group', 'Panel A'], ['svg', 'Label B'], ['svg', 'Label B'],
    ]);
    expect(pack.components.map(component => component.id)).toEqual(['panel-a', 'label-b', 'label-b-2']);
    expect(pack.folders).toEqual([
      { id: 'folder_root', name: 'Optical', parentId: null, componentIds: ['panel-a', 'label-b'] },
      { id: 'folder_child', name: 'Labels', parentId: 'folder_root', componentIds: ['label-b-2'] },
    ]);
    expect(normalizeComponentPack(pack).folders).toEqual(pack.folders);
    expect(() => buildComponentFolderPack(blocks, folders, 'folder_other')).toThrow(/no SVG or frame components/);
    expect(() => buildComponentFolderPack(blocks, folders, 'folder_missing')).toThrow(/not found/);

    let sequence = 0;
    const instance = instantiateComponentPack(pack, { position: { x: 10, y: 20 }, nextZ: 5, createId: prefix => prefix + '_' + ++sequence });
    expect(instance.rootBlockIds).toHaveLength(3);
    expect(instance.rootBlockIds).toEqual(Object.values(instance.componentRoots));
    expect(instance.folders).toEqual(pack.folders);
    expect(() => normalizeComponentPack({ ...pack, folders: [{ id: 'folder_root', name: 'Optical', parentId: null, componentIds: ['missing'] }] })).toThrow(/unknown component/);
    expect(() => normalizeComponentPack({
      ...pack,
      components: [{ ...pack.components[0]!, id: 'only' }],
      folders: [
        { id: 'folder_a', name: 'A', parentId: 'folder_b', componentIds: [] },
        { id: 'folder_b', name: 'B', parentId: 'folder_a', componentIds: [] },
      ],
    })).toThrow(/cycle/);
  });

  it('exports a folder over HTTP and restores its folder hierarchy on import', async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-folder-pack-'));
    roots.push(workspace);
    const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
    servers.push(server);
    const base = server.url.replace(/\/$/, '');
    const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
    const state = await (await fetch(base + '/api/state', { headers })).json() as { active: { docId: string } };
    const docId = state.active.docId;
    const current = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
    const page = current.pages.find((item: { mode: string }) => item.mode === 'infinite')!;
    const { blocks, folders } = fixture();
    const ops: HcOp[] = [
      ...blocks.map(block => ({ op: 'add_block', pageId: page.id, block } as HcOp)),
      { op: 'update_page', pageId: page.id, patch: { componentFolders: folders } },
    ];
    const applied = await (await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: current.revision, actor: 'test', ops }) })).json();
    const exported = await (await fetch(base + '/api/component-pack/export', { method: 'POST', headers, body: JSON.stringify({ docId, pageId: page.id, folderId: 'folder_root' }) })).json();
    expect(exported.ok).toBe(true);
    expect(exported.filename).toContain('.hcanvas-pack');
    expect(exported.pack.components).toHaveLength(3);
    expect(exported.pack.folders).toHaveLength(2);
    const validated = await fetch(base + '/api/component-pack/validate', { method: 'POST', headers, body: JSON.stringify({ pack: exported.pack }) });
    expect(validated.status).toBe(200);

    const imported = await (await fetch(base + '/api/component-pack/import', { method: 'POST', headers, body: JSON.stringify({ docId, pageId: page.id, baseRevision: applied.doc.revision, pack: exported.pack, position: { x: 600, y: 400 } }) })).json();
    expect(imported.ok).toBe(true);
    expect(imported.rootBlockIds).toHaveLength(3);
    const importedPage = imported.doc.pages.find((item: { id: string }) => item.id === page.id);
    expect(importedPage.componentFolders).toHaveLength(5);
    expect(importedPage.componentFolders.find((folder: { id: string }) => folder.id === 'folder_other')).toMatchObject({ name: 'Other', parentId: null });
    const importedFolders = importedPage.componentFolders.filter((folder: { id: string }) => !['folder_root', 'folder_child', 'folder_other'].includes(folder.id));
    expect(importedFolders).toHaveLength(2);
    const importedRoot = importedFolders.find((folder: { name: string }) => folder.name === 'Optical');
    const importedChild = importedFolders.find((folder: { name: string }) => folder.name === 'Labels');
    expect(new Set(importedRoot.blockIds)).toEqual(new Set(imported.rootBlockIds.slice(0, 2)));
    expect(importedChild.parentId).toBe(importedRoot.id);
    expect(importedChild.blockIds).toEqual([imported.rootBlockIds[2]]);
    expect(importedPage.componentFolders.find((folder: { id: string }) => folder.id === 'folder_root')).toMatchObject({ blockIds: ['frame_a', 'svg_b'] });
  }, 30_000);
});
