import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { HcLibraryStore } from '../src/hcanvas/libraryStore.js';
import { HcStore } from '../src/hcanvas/store.js';
import type { HcBlock, HcPage } from '../src/hcanvas/types.js';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
const block: HcBlock = { id: 'block_1', type: 'text', x: 0, y: 0, w: 100, h: 50, z: 0, text: 'Reusable' };

describe('hcanvas project library', () => {
  it('serializes concurrent writes and reloads components and Agent actions', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-library-'));
    dirs.push(dir);
    const store = new HcLibraryStore(dir);
    await store.init();
    const [first, second] = await Promise.all([
      store.saveComponent({ id: 'component_first', name: 'First', blocks: [block] }),
      store.saveComponent({ id: 'component_second', name: 'Second', blocks: [{ ...block, id: 'block_2' }] }),
    ]);
    await store.saveAgentAction({ id: 'action_summary', name: 'Summarize', prompt: 'Summarize this page' });
    const reloaded = new HcLibraryStore(dir);
    const saved = await reloaded.list();
    expect(saved.components.map(item => item.id).sort()).toEqual([first.id, second.id].sort());
    expect(saved.agentActions[0]?.prompt).toBe('Summarize this page');
    expect(JSON.parse(await readFile(path.join(dir, 'library.json'), 'utf8')).schema).toBe('hadamard-canvas-library/1');
  });

  it('updates by stable id and validates unsafe or empty content', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-library-'));
    dirs.push(dir);
    const store = new HcLibraryStore(dir);
    const original = await store.saveComponent({ id: 'component_shared', name: 'Original', blocks: [block] });
    const updated = await store.saveComponent({ id: 'component_shared', name: 'Updated', blocks: [{ ...block, text: 'New' }] });
    expect(updated.createdAt).toBe(original.createdAt);
    expect((await store.list()).components).toHaveLength(1);
    expect((await store.list()).components[0]?.name).toBe('Updated');
    await expect(store.saveComponent({ name: 'Empty', blocks: [] })).rejects.toThrow(/between 1 and 200/);
    await expect(store.saveAgentAction({ name: 'Empty', prompt: '' })).rejects.toThrow(/prompt/);
    await store.deleteComponent('component_shared');
    await expect(store.deleteComponent('component_shared')).rejects.toThrow(/not found/i);
  });

  it('backs up an unreadable library file instead of silently overwriting it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-library-'));
    dirs.push(dir);
    const corrupted = '{"schema":"hadamard-canvas-library/1","components":[';
    await writeFile(path.join(dir, 'library.json'), corrupted, 'utf8');
    const store = new HcLibraryStore(dir);
    expect((await store.list()).components).toEqual([]);
    const backup = (await readdir(dir)).find(name => name.startsWith('library.json.corrupt-'));
    expect(backup).toBeTruthy();
    expect(await readFile(path.join(dir, backup!), 'utf8')).toBe(corrupted);
    await store.saveComponent({ id: 'component_after', name: 'After corruption', blocks: [block] });
    const saved = await readFile(path.join(dir, 'library.json'), 'utf8');
    expect(saved).toContain('component_after');
  });

  it('preserves Notebook extension data when reusing a page master', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-library-'));
    dirs.push(dir);
    const store = new HcStore(dir);
    await store.init();
    const doc = await store.createDoc({ title: 'Notebook templates' });
    const notebook: HcPage = { id: 'page_notebook', name: 'Analysis Notebook', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'nbcell_keep', kind: 'markdown', source: '# Keep this content' }] } } };
    await store.applyOps(doc.id, { ops: [{ op: 'add_page', page: notebook }] });
    const master = await store.saveMaster({ docId: doc.id, pageId: notebook.id, name: 'Reusable Notebook' });
    const created = await store.addPageFromMaster(doc.id, master.id);
    expect(created.page.id).not.toBe(notebook.id);
    expect(created.page.extension).toEqual(notebook.extension);
  });
});
