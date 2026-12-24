import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { componentFolderBlockMap, componentFolderDescendantIds, normalizeComponentFolders, orderedComponentFolders } from '../src/hcanvas/componentFolders.js';
import { HcStore } from '../src/hcanvas/store.js';
import type { HcOp } from '../src/hcanvas/types.js';

const dirs: string[] = [];
async function makeStore(): Promise<HcStore> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-folders-'));
  dirs.push(dir);
  const store = new HcStore(dir);
  await store.init();
  return store;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

describe('hcanvas component folders', () => {
  it('normalizes nesting, drops cycles and keeps each component in one folder', () => {
    const valid = new Set(['block_a', 'block_b']);
    const folders = normalizeComponentFolders([
      { id: 'folder_root', name: 'Optical', parentId: null, blockIds: ['block_a', 'block_a', 'missing'] },
      { id: 'folder_child', name: 'Labels', parentId: 'folder_root', blockIds: ['block_a', 'block_b'] },
      { id: 'folder_orphan', name: 'Orphan', parentId: 'folder_missing', blockIds: ['missing'] },
      { id: 'folder_loop_a', name: 'Loop A', parentId: 'folder_loop_b' },
      { id: 'folder_loop_b', name: 'Loop B', parentId: 'folder_loop_a' },
      { id: 'bad id!', name: 'Invalid' },
      { id: 'folder_dup', name: 'First' },
      { id: 'folder_dup', name: 'Second' },
      'not-a-folder',
    ], valid)!;
    expect(folders.map(folder => folder.name)).toEqual(['Optical', 'Labels', 'Orphan', 'Loop A', 'Loop B', 'First']);
    expect(folders.find(folder => folder.id === 'folder_root')).toMatchObject({ parentId: null, blockIds: ['block_a'] });
    expect(folders.find(folder => folder.id === 'folder_child')).toMatchObject({ parentId: 'folder_root', blockIds: ['block_b'] });
    expect(folders.find(folder => folder.id === 'folder_orphan')).toMatchObject({ parentId: null });
    expect(folders.find(folder => folder.id === 'folder_orphan')?.blockIds).toBeUndefined();
    expect(folders.find(folder => folder.id === 'folder_loop_a')?.parentId).toBeNull();
    expect(componentFolderDescendantIds(folders, 'folder_root').has('folder_child')).toBe(true);
    expect(orderedComponentFolders(folders).map(({ folder, depth }) => [folder.name, depth])).toEqual([
      ['Optical', 0], ['Labels', 1], ['Orphan', 0], ['Loop A', 0], ['Loop B', 1], ['First', 0],
    ]);
    expect([...componentFolderBlockMap(folders, valid)]).toEqual([['block_a', 'folder_root'], ['block_b', 'folder_child']]);
    expect(normalizeComponentFolders(undefined)).toBeUndefined();
    expect(normalizeComponentFolders({ broken: true })).toEqual([]);
  });

  it('persists folders through update_page and prunes removed component ids after reload', async () => {
    const store = await makeStore();
    const doc = await store.readDoc((await store.listDocs())[0]!.id);
    const page = doc.pages.find(item => item.mode === 'infinite' || item.mode === 'canvas')!;
    const blockId = 'block_folder_label';
    const ops: HcOp[] = [
      {
        op: 'add_block', pageId: page.id,
        block: {
          id: blockId, type: 'svg', name: 'Folder label', x: 20, y: 20, w: 80, h: 60, z: 50,
          data: { title: 'Folder label', background: 'transparent', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60"/></svg>' },
        },
      },
      {
        op: 'update_page', pageId: page.id,
        patch: {
          componentFolders: [
            { id: 'folder_optical', name: 'Optical', parentId: null, blockIds: [blockId, 'missing_block'] },
            { id: 'folder_labels', name: 'Labels', parentId: 'folder_optical' },
            { id: 'folder_loop_a', name: 'Loop A', parentId: 'folder_loop_b' },
            { id: 'folder_loop_b', name: 'Loop B', parentId: 'folder_loop_a' },
          ],
        },
      },
    ];
    const applied = await store.applyOps(doc.id, { baseRevision: doc.revision, ops });
    const savedPage = applied.doc.pages.find(item => item.id === page.id)!;
    expect(savedPage.componentFolders).toEqual([
      { id: 'folder_optical', name: 'Optical', parentId: null, blockIds: [blockId] },
      { id: 'folder_labels', name: 'Labels', parentId: 'folder_optical' },
      { id: 'folder_loop_a', name: 'Loop A', parentId: null },
      { id: 'folder_loop_b', name: 'Loop B', parentId: 'folder_loop_a' },
    ]);

    const restarted = new HcStore(store.root);
    await restarted.init();
    const reopened = await restarted.readDoc(doc.id);
    expect(reopened.pages.find(item => item.id === page.id)?.componentFolders?.[0]?.blockIds).toEqual([blockId]);

    const pruned = await restarted.applyOps(doc.id, {
      baseRevision: reopened.revision,
      ops: [
        { op: 'delete_block', pageId: page.id, blockId },
        { op: 'update_page', pageId: page.id, patch: { name: page.name + ' organized' } },
      ],
    });
    const prunedPage = pruned.doc.pages.find(item => item.id === page.id)!;
    expect(prunedPage.componentFolders?.[0]?.blockIds).toBeUndefined();
    expect(prunedPage.componentFolders?.map(folder => folder.id)).toEqual(['folder_optical', 'folder_labels', 'folder_loop_a', 'folder_loop_b']);
  });
});
