import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { HcJobManager, type HcJob } from '../src/hcanvas/jobs.js';
import { HcStore } from '../src/hcanvas/store.js';

const directories: string[] = [];
const managers: HcJobManager[] = [];
const servers: Server[] = [];

async function fixture(): Promise<{ store: HcStore; manager: HcJobManager; docId: string; pageId: string; workspace: string }> {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-jobs-'));
  directories.push(workspace);
  const store = new HcStore(workspace);
  await store.init();
  const doc = await store.createDoc({
    title: 'Automation',
    preset: { id: 'markdown', title: 'Updates', width: 794, height: 1123, background: '#ffffff', mode: 'html', markdown: '# Updates\n\nExisting introduction.' },
  });
  const manager = new HcJobManager({ store, workspace });
  managers.push(manager);
  return { store, manager, docId: doc.id, pageId: doc.pages[0]!.id, workspace };
}

async function httpFixture(handler: (response: ServerResponse) => void): Promise<{ url: string; hits: () => number }> {
  let hits = 0;
  const server = createServer((_request, response) => { hits += 1; handler(response); });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return { url: 'http://127.0.0.1:' + address.port + '/source', hits: () => hits };
}

function text(response: ServerResponse, body: string, status = 200): void {
  response.writeHead(status, { 'content-type': 'text/html; charset=utf-8' });
  response.end(body);
}

function input(url: string, target: { docId: string; pageId: string }, extra: Partial<HcJob> = {}): Partial<HcJob> & { url: string; target: HcJob['target'] } {
  return {
    url,
    target: { ...target, mode: 'append' },
    name: 'Website update',
    allowPrivate: true,
    ...extra,
  };
}

async function makeDue(workspace: string, id: string): Promise<void> {
  const file = path.join(workspace, 'jobs.json');
  const saved = JSON.parse(await readFile(file, 'utf8')) as { jobs: HcJob[] };
  const job = saved.jobs.find(item => item.id === id)!;
  job.nextRunAt = new Date(Date.now() - 60_000).toISOString();
  await writeFile(file, JSON.stringify(saved), 'utf8');
}

afterEach(async () => {
  vi.useRealTimers();
  for (const manager of managers.splice(0)) manager.stop();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => {
    server.closeAllConnections();
    server.close(() => resolve());
  })));
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })));
});

describe('Hcanvas scheduled HTTP jobs', () => {
  it('appends clean text, deduplicates unchanged content, and appends changed output', async () => {
    const { store, manager, docId, pageId } = await fixture();
    let body = '<html><style>.hidden { display:none }</style><body><h1>Hello &amp; welcome</h1><script>bad()</script></body></html>';
    const server = await httpFixture(response => text(response, body));
    const target = { docId, pageId };
    const job = await manager.create(input(server.url, target));

    const first = await manager.runNow(job.id);
    expect(first).toMatchObject({ status: 'success', changed: true, revision: 1 });
    let doc = await store.readDoc(docId);
    expect(doc.pages[0]!.markdown).toContain('Existing introduction.');
    expect(doc.pages[0]!.markdown).toContain('Source: ' + server.url);
    expect(doc.pages[0]!.markdown).toContain('Hello &amp; welcome');
    expect(doc.pages[0]!.markdown).not.toContain('bad()');
    expect(doc.pages[0]!.markdown).not.toContain('display:none');

    const unchanged = await manager.runNow(job.id);
    expect(unchanged).toMatchObject({ status: 'success', changed: false });
    expect(unchanged.revision).toBeUndefined();
    expect((await store.readDoc(docId)).revision).toBe(1);

    body = '<p>Changed &quot;value&quot;</p>';
    const changed = await manager.runNow(job.id);
    expect(changed).toMatchObject({ status: 'success', changed: true, revision: 2 });
    doc = await store.readDoc(docId);
    expect(doc.pages[0]!.markdown).toContain('Hello &amp; welcome');
    expect(doc.pages[0]!.markdown).toContain('Changed "value"');
    expect(doc.pages[0]!.markdown?.match(/## Website update/gu)).toHaveLength(2);
    expect(manager.list()[0]).toMatchObject({ runCount: 3, lastStatus: 'success' });
    expect(manager.history(job.id)).toHaveLength(3);
    expect(server.hits()).toBe(3);
  });

  it('updates deterministic replace markers without duplicating surrounding content', async () => {
    const { store, manager, docId, pageId } = await fixture();
    let value = 'first value';
    const server = await httpFixture(response => text(response, '<p>' + value + '</p>'));
    const job = await manager.create(input(server.url, { docId, pageId }, { target: { docId, pageId, mode: 'replace' } }));

    await manager.runNow(job.id);
    value = 'second value';
    await manager.runNow(job.id);
    const markdown = (await store.readDoc(docId)).pages[0]!.markdown!;
    const start = '<!-- hcanvas:job:' + job.id + ':start -->';
    const end = '<!-- hcanvas:job:' + job.id + ':end -->';
    expect(markdown.split(start)).toHaveLength(2);
    expect(markdown.split(end)).toHaveLength(2);
    expect(markdown).toContain('Existing introduction.');
    expect(markdown).toContain('second value');
    expect(markdown).not.toContain('first value');
    expect((await store.readDoc(docId)).revision).toBe(2);
  });

  it('extracts a dot/bracket JSON path and supports pretty JSON without a path', async () => {
    const { store, manager, docId, pageId } = await fixture();
    const payload = { data: { items: [{ title: 'Selected title', hidden: 'not rendered' }] }, other: true };
    const server = await httpFixture(response => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(payload));
    });
    const selected = await manager.create(input(server.url, { docId, pageId }, { format: 'json', jsonPath: 'data.items[0].title' }));
    const run = await manager.runNow(selected.id);
    expect(run.status).toBe('success');
    let markdown = (await store.readDoc(docId)).pages[0]!.markdown!;
    expect(markdown).toContain('Selected title');
    expect(markdown).not.toContain('not rendered');

    const pretty = await manager.create(input(server.url, { docId, pageId }, { name: 'Full JSON', format: 'json' }));
    await manager.runNow(pretty.id);
    markdown = (await store.readDoc(docId)).pages[0]!.markdown!;
    expect(markdown).toContain('"data": {');
    expect(markdown).toContain('"other": true');
  });

  it('escapes external HTML so fetched content remains plain text', async () => {
    const { store, manager, docId, pageId } = await fixture();
    const payload = { data: { title: '<img src=x onerror=alert(1)> & <b>Announcement</b>' } };
    const server = await httpFixture(response => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(payload));
    });
    const job = await manager.create(input(server.url, { docId, pageId }, { format: 'json', jsonPath: 'data.title' }));
    await manager.runNow(job.id);
    const markdown = (await store.readDoc(docId)).pages[0]!.markdown!;
    expect(markdown).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(markdown).toContain('&lt;b&gt;Announcement&lt;/b&gt;');
    expect(markdown).not.toContain('<img src=x');
    expect(markdown).not.toContain('<b>Announcement</b>');
  });

  it('validates unsafe URLs, intervals, and JSON paths at creation', async () => {
    const { manager, docId, pageId } = await fixture();
    await expect(manager.create(input('file:///tmp/data', { docId, pageId }))).rejects.toThrow(/http or https/i);
    await expect(manager.create(input('http://localhost:3000', { docId, pageId }, { allowPrivate: false }))).rejects.toThrow(/allowPrivate/i);
    await expect(manager.create(input('https://example.com', { docId, pageId }, { intervalSeconds: 4 }))).rejects.toThrow(/at least 5/i);
    await expect(manager.create(input('https://example.com', { docId, pageId }, { format: 'json', jsonPath: 'items[nope]' }))).rejects.toThrow(/JSON path/i);
    expect(manager.list()).toEqual([]);
  });

  it('keeps disabled jobs off the scheduler while allowing explicit manual runs', async () => {
    const { store, manager, docId, pageId, workspace } = await fixture();
    const server = await httpFixture(response => text(response, 'scheduled text'));
    const job = await manager.create(input(server.url, { docId, pageId }, { enabled: false, intervalSeconds: 5 }));
    await makeDue(workspace, job.id);
    const scheduler = new HcJobManager({ store, workspace });
    managers.push(scheduler);
    await scheduler.start();
    await new Promise(resolve => setTimeout(resolve, 1150));
    expect(server.hits()).toBe(0);
    expect(scheduler.list()[0]!.enabled).toBe(false);

    const manual = await scheduler.runNow(job.id);
    expect(manual.status).toBe('success');
    expect(server.hits()).toBe(1);
    const enabled = await scheduler.setEnabled(job.id, true);
    expect(enabled.enabled).toBe(true);
    expect(Date.parse(enabled.nextRunAt)).toBeGreaterThan(Date.now());
    expect((await scheduler.setEnabled(job.id, false)).enabled).toBe(false);
  });

  it('reloads jobs and bounded history in a new manager instance', async () => {
    const { store, manager, docId, pageId, workspace } = await fixture();
    const server = await httpFixture(response => text(response, 'persistent output'));
    const job = await manager.create(input(server.url, { docId, pageId }));
    await manager.runNow(job.id);
    manager.stop();

    const reopened = new HcJobManager({ store, workspace });
    managers.push(reopened);
    await reopened.start();
    expect(reopened.list()).toHaveLength(1);
    expect(reopened.list()[0]).toMatchObject({ id: job.id, runCount: 1, lastStatus: 'success', lastHash: expect.any(String) });
    expect(reopened.history(job.id)).toHaveLength(1);
    const second = await reopened.runNow(job.id);
    expect(second.changed).toBe(false);
    expect(reopened.history(job.id)).toHaveLength(2);
    expect(JSON.parse(await readFile(path.join(workspace, 'job-history.json'), 'utf8')).runs).toHaveLength(2);
  });

  it('captures HTTP errors in history and recovers on a later run', async () => {
    const { store, manager, docId, pageId } = await fixture();
    let failing = true;
    const server = await httpFixture(response => text(response, failing ? 'unavailable' : 'recovered', failing ? 503 : 200));
    const job = await manager.create(input(server.url, { docId, pageId }));
    const failed = await manager.runNow(job.id);
    expect(failed).toMatchObject({ status: 'error', changed: false });
    expect(failed.message).toContain('503');
    expect(manager.list()[0]).toMatchObject({ runCount: 1, lastStatus: 'error' });
    expect(manager.history(job.id)[0]).toMatchObject({ status: 'error', message: expect.stringContaining('503') });
    expect((await store.readDoc(docId)).revision).toBe(0);

    failing = false;
    expect(await manager.runNow(job.id)).toMatchObject({ status: 'success', changed: true, revision: 1 });
    expect(manager.list()[0]).toMatchObject({ runCount: 2, lastStatus: 'success' });
  });

  it('runs a missed schedule once rather than replaying every missed interval', async () => {
    const { store, manager, docId, pageId, workspace } = await fixture();
    const server = await httpFixture(response => text(response, 'due output'));
    const job = await manager.create(input(server.url, { docId, pageId }, { intervalSeconds: 5 }));
    await makeDue(workspace, job.id);
    const scheduler = new HcJobManager({ store, workspace });
    managers.push(scheduler);
    await scheduler.start();
    await vi.waitFor(() => expect(server.hits()).toBe(1), { timeout: 4000 });
    await new Promise(resolve => setTimeout(resolve, 1150));
    expect(server.hits()).toBe(1);
    expect(scheduler.list()[0]).toMatchObject({ runCount: 1, lastStatus: 'success' });
  });
});
