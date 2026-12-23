import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { startOrchadamaServer, type RunningOrchadamaServer } from '../src/orchadama/server.js';

const VALID_SOURCE = 'orchadama 1\nentry start\nnode start input\nnode done output\nedge e start -> done\n';
const tempDirs: string[] = [];
const servers: RunningOrchadamaServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })));
});
async function start(): Promise<RunningOrchadamaServer> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'orchadama-server-'));
  tempDirs.push(root);
  const staticDir = path.join(root, 'static', 'assets');
  await mkdir(staticDir, { recursive: true });
  await writeFile(path.join(root, 'static', 'index.html'), '<html><script src="/boot.js"></script></html>', 'utf8');
  await writeFile(path.join(staticDir, 'app.js'), 'void 0;', 'utf8');
  await writeFile(path.join(staticDir, 'app.css'), 'body{}', 'utf8');
  const server = await startOrchadamaServer({ dataRoot: root, staticDir: path.join(root, 'static'), port: 0, token: 'test-token' });
  servers.push(server);
  return server;
}
async function request(server: RunningOrchadamaServer, pathname: string, init: RequestInit = {}) {
  const response = await fetch(new URL(pathname, server.url), {
    ...init,
    headers: { 'x-orchadama-token': server.token, ...(init.body ? { 'content-type': 'application/json' } : {}), ...(init.headers ?? {}) },
  });
  return { status: response.status, body: await response.json() as Record<string, unknown> };
}

describe('orchadama server', () => {
  it('reports honest shell capabilities and protects document APIs', async () => {
    const server = await start();
    const health = await request(server, '/api/health');
    expect(health.status).toBe(200);
    expect(health.body).toMatchObject({ app: 'orchadama', features: { canvas: true, testRun: true } });
    const denied = await request(server, '/api/document', { headers: { 'x-orchadama-token': 'wrong' } });
    expect(denied.status).toBe(401);
    const document = await request(server, '/api/document');
    expect(document.status).toBe(200);
    expect(document.body).toMatchObject({ document: { revision: 1, layout: {} } });
  });

  it('saves source with CAS and returns revision conflicts', async () => {
    const server = await start();
    const saved = await request(server, '/api/document', {
      method: 'PUT', body: JSON.stringify({ baseRevision: 1, source: VALID_SOURCE, layout: { nodes: { start: { position: { x: 1, y: 2 } } } } }),
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ document: { revision: 2, source: VALID_SOURCE } });
    const stale = await request(server, '/api/document', {
      method: 'PUT', body: JSON.stringify({ baseRevision: 1, source: VALID_SOURCE, layout: {} }),
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'REVISION_CONFLICT' });
  });

  it('rejects invalid DSL without advancing the revision', async () => {
    const server = await start();
    const invalid = await request(server, '/api/document', {
      method: 'PUT', body: JSON.stringify({ baseRevision: 1, source: 'not valid DSL', layout: {} }),
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'DSL_INVALID' });
    const current = await request(server, '/api/document');
    expect(current.body).toMatchObject({ document: { revision: 1 } });
  });

  it('imports declarative legacy content without retaining credentials', async () => {
    const server = await start();
    const imported = await request(server, '/api/import', {
      method: 'POST',
      body: JSON.stringify({
        baseRevision: 1, fileName: 'legacy.json',
        content: JSON.stringify({
          nodes: [{ id: 'task', kind: 'task' }, { id: 'work', apiKey: 'DO_NOT_LEAK' }, { id: 'exit', kind: 'return' }],
          edges: [{ from: 'task', to: 'work' }, { from: 'work', to: 'exit' }],
        }),
      }),
    });
    expect(imported.status).toBe(200);
    expect(imported.body).toMatchObject({ document: { revision: 2 } });
    expect(JSON.stringify(imported.body)).not.toContain('DO_NOT_LEAK');
    const rejected = await request(server, '/api/import', {
      method: 'POST', body: JSON.stringify({ baseRevision: 2, fileName: 'workflow.js', content: 'process.exit(1)' }),
    });
    expect(rejected.status).toBe(400);
    expect(rejected.body).toMatchObject({ code: 'UNSUPPORTED_SCRIPT' });
  });

  it('enforces body limits and Origin checks before accepting mutations', async () => {
    const server = await start();
    const evilOrigin = await request(server, '/api/health', { headers: { Origin: 'https://evil.example' } });
    expect(evilOrigin.status).toBe(403);
    const oversized = await request(server, '/api/document', {
      method: 'PUT', body: JSON.stringify({ baseRevision: 1, source: 'x'.repeat(1024 * 1024), layout: {} }),
    });
    expect(oversized.status).toBe(400);
    expect(oversized.body).toMatchObject({ code: 'INVALID_DOCUMENT' });
  });

  it('serves only the fixed shell assets and never places the token in HTML or URLs', async () => {
    const server = await start();
    expect(server.url).not.toContain(server.token);
    const html = await (await fetch(server.url)).text();
    expect(html).toContain('/boot.js');
    expect(html).not.toContain(server.token);
    const boot = await (await fetch(new URL('/boot.js', server.url))).text();
    expect(boot).toContain(server.token);
    const traversal = await fetch(new URL('/assets/%2e%2e/package.json', server.url));
    expect(traversal.status).toBe(404);
  });
});
