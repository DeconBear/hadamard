import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_ORCHADAMA_SOURCE, OrchadamaStore, OrchadamaStoreError } from '../src/orchadama/store.js';

const tempDirs: string[] = [];
afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })));
});
async function store(): Promise<OrchadamaStore> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orchadama-store-'));
  tempDirs.push(root);
  return new OrchadamaStore(root);
}

describe('orchadama store', () => {
  it('creates one canonical empty source document with revision and independent layout', async () => {
    const target = await store();
    const initial = await target.read();
    expect(initial).toEqual({ schemaVersion: 1, revision: 1, source: DEFAULT_ORCHADAMA_SOURCE, layout: {} });
    const persisted = JSON.parse(await readFile(target.filePath, 'utf8')) as { revision: number };
    expect(persisted.revision).toBe(1);
  });

  it('updates atomically and rejects stale base revisions', async () => {
    const target = await store();
    await target.read();
    const updated = await target.update({ baseRevision: 1, source: 'flow example', layout: { nodes: { a: { x: 10, y: 20 } } } });
    expect(updated.revision).toBe(2);
    expect(updated.source).toBe('flow example');
    await expect(target.update({ baseRevision: 1, source: 'stale', layout: {} }))
      .rejects.toMatchObject({ code: 'REVISION_CONFLICT' });
    expect((await target.read()).source).toBe('flow example');
  });

  it('serializes concurrent updates rather than losing a write', async () => {
    const target = await store();
    await target.read();
    const results = await Promise.allSettled([
      target.update({ baseRevision: 1, source: 'first', layout: {} }),
      target.update({ baseRevision: 1, source: 'second', layout: {} }),
    ]);
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1);
    expect((await target.read()).revision).toBe(2);
  });

  it('fails closed on corrupt data instead of overwriting it', async () => {
    const target = await store();
    await mkdir(path.dirname(target.filePath), { recursive: true });
    await writeFile(target.filePath, '{not-json', 'utf8');
    await expect(target.read()).rejects.toMatchObject({ code: 'CORRUPT_DOCUMENT' });
    expect(await readFile(target.filePath, 'utf8')).toBe('{not-json');
  });

  it('rejects non-JSON layout values', async () => {
    const target = await store();
    await target.read();
    await expect(target.update({ baseRevision: 1, source: '', layout: { value: Number.POSITIVE_INFINITY } }))
      .rejects.toBeInstanceOf(OrchadamaStoreError);
  });
});
