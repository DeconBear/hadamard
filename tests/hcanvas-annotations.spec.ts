import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HcStore } from '../src/hcanvas/store.js';
import { createHcanvasTools } from '../src/integrations/hcanvas/tools.js';

const dirs: string[] = [];
async function tempStore() {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-annotations-'));
  dirs.push(dir);
  const store = new HcStore(dir);
  await store.init();
  return store;
}
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

describe('Hcanvas annotations', () => {
  it('creates note and todo annotations with selection targets', async () => {
    const store = await tempStore();
    const doc = await store.createDoc({ title: 'Annotations' });
    const page = doc.pages[0]!;
    const note = await store.addAnnotation(doc.id, { text: 'Explain this paragraph', kind: 'note', actor: 'human', pageId: page.id, selectionText: 'paragraph', hcId: 'el_test' });
    const todo = await store.addAnnotation(doc.id, { text: 'Review this paragraph', kind: 'todo', actor: 'hadamard-agent', selectionText: 'paragraph' });
    expect(note.annotation.kind).toBe('note');
    expect(note.annotation.target).toMatchObject({ kind: 'selection', pageId: page.id, text: 'paragraph', hcId: 'el_test' });
    expect(todo.annotation).toMatchObject({ kind: 'todo', actor: 'hadamard-agent', status: 'open' });
    expect(todo.annotation.target).toMatchObject({ kind: 'selection', text: 'paragraph' });
  });

  it('edits annotation text and records editor metadata', async () => {
    const store = await tempStore();
    const doc = await store.createDoc({ title: 'Annotations' });
    const added = await store.addAnnotation(doc.id, { text: 'Original', kind: 'note' });
    const updated = await store.updateAnnotation(doc.id, added.annotation.id, { text: 'Edited by agent', kind: 'todo', actor: 'hadamard-agent' });
    expect(updated.annotation).toMatchObject({ text: 'Edited by agent', kind: 'todo', updatedBy: 'hadamard-agent' });
    expect(updated.annotation.updatedAt).toBeTruthy();
  });

  it('completes and reopens a todo without losing it', async () => {
    const store = await tempStore();
    const doc = await store.createDoc({ title: 'Annotations' });
    const added = await store.addAnnotation(doc.id, { text: 'Finish acceptance', kind: 'todo' });
    const completed = await store.resolveAnnotation(doc.id, added.annotation.id, true, 'hadamard-agent');
    expect(completed.annotation).toMatchObject({ status: 'resolved', resolvedBy: 'hadamard-agent' });
    const reopened = await store.resolveAnnotation(doc.id, added.annotation.id, false, 'human');
    expect(reopened.annotation.status).toBe('open');
    expect(reopened.annotation.resolvedAt).toBeUndefined();
  });

  it('keeps legacy annotations as notes by default', async () => {
    const store = await tempStore();
    const doc = await store.createDoc({ title: 'Annotations' });
    const added = await store.addAnnotation(doc.id, { text: 'Legacy note' });
    expect(added.annotation.kind).toBe('note');
    expect(added.annotation.target).toEqual({ kind: 'document' });
  });

  it('exposes annotation operations to Hadamard agents', () => {
    const tools = createHcanvasTools();
    expect(tools.some(tool => tool.name === 'hcanvas_annotations')).toBe(true);
  });
});
