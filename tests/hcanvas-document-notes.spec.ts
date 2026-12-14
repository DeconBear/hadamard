import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HcStore } from '../src/hcanvas/store.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('hcanvas document notes', () => {
  it('stores and retrieves document notes', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hc-notes-'));
    dirs.push(dir);
    const store = new HcStore(dir);
    await store.init();
    const doc = await store.createDoc({ title: 'Test doc' });
    expect(doc.notes).toBeUndefined();

    const updated = await store.updateNotes(doc.id, '# Test notes\n\nThis is a test document.');
    expect(updated.notes).toBe('# Test notes\n\nThis is a test document.');

    const read = await store.readDoc(doc.id);
    expect(read.notes).toBe('# Test notes\n\nThis is a test document.');
  });

  it('updates notes via applyOps', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hc-notes-'));
    dirs.push(dir);
    const store = new HcStore(dir);
    await store.init();
    const doc = await store.createDoc({ title: 'Test doc' });

    const result = await store.applyOps(doc.id, {
      baseRevision: doc.revision,
      ops: [{ op: 'update_doc_notes', notes: '# Updated notes\n\nFrom ops.' }],
      actor: 'test',
    });
    expect(result.doc.notes).toBe('# Updated notes\n\nFrom ops.');
    expect(result.doc.revision).toBe(doc.revision + 1);
  });

  it('handles empty notes', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hc-notes-'));
    dirs.push(dir);
    const store = new HcStore(dir);
    await store.init();
    const doc = await store.createDoc({ title: 'Test doc' });

    const updated = await store.updateNotes(doc.id, '');
    expect(updated.notes).toBe('');
  });
});
