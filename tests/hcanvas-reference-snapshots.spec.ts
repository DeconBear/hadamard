import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { HcanvasReferenceSnapshotter, HcanvasSnapshotError } from '../src/hcanvas/referenceSnapshots.js';
import { startHcanvasServer } from '../src/hcanvas/server.js';
import type { HcDocument } from '../src/hcanvas/types.js';
import { HcanvasIntegrationClient } from '../src/integrations/hcanvas/client.js';
import { HCANVAS_SNAPSHOTS_V1 } from '../src/integrations/hcanvas/references.js';

function document(revision = 1, title = 'Snapshot 文档'): HcDocument {
  return {
    id: 'doc_snapshot', title, revision, notes: '说明🙂',
    pages: [{
      id: 'page_one', name: '第一页', mode: 'canvas', blocks: [
        { id: 'block_one', type: 'text', text: '汉🙂'.repeat(100) },
        { id: 'block_two', type: 'text', text: 'second' },
      ],
    }],
    annotations: [],
  } as unknown as HcDocument;
}
class FakeStore {
  current = document();
  readonly revisions = new Map<number, HcDocument>([[1, this.current]]);
  async readDoc() { return this.current; }
  async readRevision(_docId: string, revision: number) {
    const doc = this.revisions.get(revision);
    if (!doc) { const error = new Error('missing revision'); error.name = 'HcNotFoundError'; throw error; }
    return doc;
  }
}
async function expectSnapshotError(promise: Promise<unknown>, code: string, status: number) {
  try { await promise; throw new Error('expected snapshot error'); }
  catch (error) {
    expect(error).toBeInstanceOf(HcanvasSnapshotError);
    expect(error).toMatchObject({ code, status });
  }
}

describe('Hcanvas fixed-revision reference snapshots', () => {
  it('chunks UTF-8 by byte limit without replacement characters and reassembles exactly', async () => {
    const store = new FakeStore();
    const snapshots = new HcanvasReferenceSnapshotter(store);
    const full = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', maxBytes: 65536 });
    const first = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', maxBytes: 17 });
    let cursor = first.snapshot.nextCursor;
    let text = first.snapshot.content;
    let chunks = 1;
    expect(Buffer.byteLength(first.snapshot.content, 'utf8')).toBeLessThanOrEqual(17);
    while (cursor) {
      const next = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', revision: 1, cursor, maxBytes: 17 });
      expect(Buffer.byteLength(next.snapshot.content, 'utf8')).toBeLessThanOrEqual(17);
      expect(next.capturedAt).toBe(first.capturedAt);
      expect(next.snapshot.totalBytes).toBe(first.snapshot.totalBytes);
      text += next.snapshot.content;
      cursor = next.snapshot.nextCursor;
      chunks += 1;
      expect(chunks).toBeLessThan(500);
    }
    expect(text).toBe(full.snapshot.content);
    expect(text).not.toContain('�');
  });

  it('pins continuation to the original revision even after the current document changes', async () => {
    const store = new FakeStore();
    const snapshots = new HcanvasReferenceSnapshotter(store);
    const first = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', maxBytes: 20 });
    store.current = document(2, 'New title');
    store.revisions.set(2, store.current);
    const next = await snapshots.capture({
      version: 1, kind: 'document', docId: 'doc_snapshot', revision: 1, cursor: first.snapshot.nextCursor!, maxBytes: 65536,
    });
    expect(next.revision).toBe(1);
    expect(next.docTitle).toBe('Snapshot 文档');
    expect(next.snapshot.content).not.toContain('New title');
  });

  it('fails explicitly for purged revisions and mismatched cursor locators', async () => {
    const store = new FakeStore();
    const snapshots = new HcanvasReferenceSnapshotter(store);
    const first = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', maxBytes: 20 });
    store.revisions.delete(1);
    await expectSnapshotError(snapshots.capture({
      version: 1, kind: 'document', docId: 'doc_snapshot', revision: 1, cursor: first.snapshot.nextCursor!, maxBytes: 20,
    }), 'snapshot_revision_unavailable', 409);
    await expectSnapshotError(snapshots.capture({
      version: 1, kind: 'document', docId: 'doc_other', revision: 1, cursor: first.snapshot.nextCursor!, maxBytes: 20,
    }), 'snapshot_cursor_invalid', 400);
  });

  it('captures pages and selections and reports missing selection items', async () => {
    const snapshots = new HcanvasReferenceSnapshotter(new FakeStore());
    const page = await snapshots.capture({ version: 1, kind: 'page', docId: 'doc_snapshot', pageId: 'page_one', maxBytes: 65536 });
    expect(page).toMatchObject({ kind: 'page', pageId: 'page_one', pageTitle: '第一页', revision: 1 });
    expect(JSON.parse(page.snapshot.content).page.id).toBe('page_one');
    const selection = await snapshots.capture({
      version: 1, kind: 'selection', docId: 'doc_snapshot', pageId: 'page_one', selectionId: 'sel_one', itemIds: ['block_one'], maxBytes: 65536,
    });
    expect(selection).toMatchObject({ kind: 'selection', selectionId: 'sel_one', itemIds: ['block_one'] });
    expect(JSON.parse(selection.snapshot.content).items[0].id).toBe('block_one');
    await expectSnapshotError(snapshots.capture({
      version: 1, kind: 'selection', docId: 'doc_snapshot', pageId: 'page_one', itemIds: ['missing'], maxBytes: 65536,
    }), 'snapshot_selection_changed', 409);
  });

  it('refreshes to a new current title and revision when no cursor is supplied', async () => {
    const store = new FakeStore();
    store.current = document(2, 'Refreshed title');
    const snapshots = new HcanvasReferenceSnapshotter(store);
    const refreshed = await snapshots.capture({ version: 1, kind: 'document', docId: 'doc_snapshot', maxBytes: 65536 });
    expect(refreshed).toMatchObject({ revision: 2, title: 'Refreshed title', docTitle: 'Refreshed title' });
  });
});

describe('Hcanvas live snapshot peer', () => {
  it('publishes optional capabilities and serves snapshots through the typed client', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-snapshot-live-'));
    const server = await startHcanvasServer({ workspace: path.join(root, 'workspace'), runtimeConfigHome: path.join(root, 'config'), port: 0 });
    try {
      const healthResponse = await fetch(server.url + 'api/integration/v1/health', { headers: { 'x-hcanvas-token': server.token } });
      const health = await healthResponse.json() as { capabilities?: string[] };
      expect(health.capabilities).toContain(HCANVAS_SNAPSHOTS_V1);
      const docs = await server.store.listDocs();
      const docId = docs[0]!.id;
      const client = new HcanvasIntegrationClient({
        schemaVersion: 1, app: 'hcanvas', appVersion: '0.1.33', integrationApi: 1,
        url: server.url, token: server.token, tokenHeader: 'x-hcanvas-token', workspace: path.join(root, 'workspace'),
        pid: process.pid, instanceId: 'test', startedAt: new Date().toISOString(), capabilities: [HCANVAS_SNAPSHOTS_V1],
      });
      expect(client.hasCapability(HCANVAS_SNAPSHOTS_V1)).toBe(true);
      const result = await client.snapshot({ version: 1, kind: 'document', docId, maxBytes: 1024 });
      expect(result.reference).toMatchObject({ schema: 'hcanvas-reference/1', kind: 'document', docId });
      expect(Buffer.byteLength(result.reference.snapshot.content, 'utf8')).toBeLessThanOrEqual(1024);
    } finally {
      await server.close();
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });
});
