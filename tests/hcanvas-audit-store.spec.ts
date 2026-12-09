import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { nodeSqliteDriverFactory } from '../src/storage-v2/sqliteDriver.js';
import { HcanvasAuditStore } from '../src/hcanvas/audit/store.js';

const temps: string[] = [];
const stores: HcanvasAuditStore[] = [];
afterEach(async () => {
  for (const store of stores.splice(0)) { try { store.close(); } catch { /* already closed */ } }
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});
async function temp(): Promise<string> { const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-audit-store-')); temps.push(dir); return dir; }
async function open(filePath: string): Promise<HcanvasAuditStore> { const store = await HcanvasAuditStore.open({ workspace: path.dirname(filePath), filePath }); stores.push(store); return store; }
function input(requestId: string) {
  return { requestId, source: 'cli' as const, actor: 'test', action: 'document.apply', target: { docId: 'doc_test', pageId: 'page_test' }, safeArgs: { dryRun: false }, baseRevision: 3 };
}

describe('HcanvasAuditStore', () => {
  it('persists lifecycle events, filters, pagination and stable export', async () => {
    const dir = await temp();
    const store = await open(path.join(dir, 'runtime.sqlite'));
    const first = store.start(input('req_first'));
    store.enrich(first.operationId, { safeArgs: { ops: [{ op: 'update_page' }] }, baseRevision: 3 });
    store.settle(first.operationId, 'succeeded', { resultRevision: 4 });
    const second = store.start({ ...input('req_second'), source: 'gui', action: 'document.read' });
    store.settle(second.operationId, 'failed', { errorCode: 'revision_conflict', errorMessage: 'token=do-not-persist' });
    expect(store.get(first.operationId)).toMatchObject({ status: 'succeeded', resultRevision: 4, source: 'cli' });
    expect(store.listEvents(first.operationId).map(event => event.type)).toEqual(['operation.started', 'operation.succeeded']);
    expect(store.list({ source: 'gui' }).map(operation => operation.operationId)).toEqual([second.operationId]);
    expect(store.list({ docId: 'doc_test', limit: 1 })).toHaveLength(1);
    expect(store.export()).toHaveLength(2);
    const raw = await readFile(path.join(dir, 'runtime.sqlite'), 'utf8').catch(() => '');
    expect(raw).not.toContain('do-not-persist');
    expect(store.get(second.operationId)?.errorMessage).not.toContain('do-not-persist');
  });

  it('marks interrupted operations for reconciliation without replaying them', async () => {
    const dir = await temp();
    const file = path.join(dir, 'runtime.sqlite');
    const first = await open(file);
    const operation = first.start(input('req_crash'));
    first.close();
    const reopened = await open(file);
    expect(reopened.get(operation.operationId)).toMatchObject({ status: 'needs_reconciliation', errorCode: 'process_interrupted' });
    expect(reopened.listEvents(operation.operationId).at(-1)?.type).toBe('operation.needs_reconciliation');
  });

  it('fails closed on a newer database version', async () => {
    const dir = await temp();
    const file = path.join(dir, 'runtime.sqlite');
    const store = await open(file);
    store.close();
    const driver = await nodeSqliteDriverFactory.open(file);
    driver.exec('PRAGMA user_version = 2');
    driver.close();
    await expect(HcanvasAuditStore.open({ workspace: dir, filePath: file })).rejects.toThrow('newer than supported');
  });
});
