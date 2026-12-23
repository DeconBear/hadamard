import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  INTEGRATION_API_VERSION,
  readLivePeer,
  readPeerManifest,
  removePeerManifest,
  writePeerManifest,
} from '../src/integrations/peers.js';

let root = '';
let previousHome: string | undefined;
let previousIntegrationHome: string | undefined;
let previousTest: string | undefined;

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hd-peer-'));
  previousHome = process.env.HADAMARD_HOME;
  previousIntegrationHome = process.env.HADAMARD_INTEGRATION_HOME;
  previousTest = process.env.HADAMARD_INTEGRATION_TEST;
  process.env.HADAMARD_HOME = path.join(root, 'home');
  process.env.HADAMARD_INTEGRATION_HOME = path.join(root, 'integration');
  process.env.HADAMARD_INTEGRATION_TEST = '1';
});

afterAll(async () => {
  if (previousHome === undefined) delete process.env.HADAMARD_HOME; else process.env.HADAMARD_HOME = previousHome;
  if (previousIntegrationHome === undefined) delete process.env.HADAMARD_INTEGRATION_HOME; else process.env.HADAMARD_INTEGRATION_HOME = previousIntegrationHome;
  if (previousTest === undefined) delete process.env.HADAMARD_INTEGRATION_TEST; else process.env.HADAMARD_INTEGRATION_TEST = previousTest;
  await rm(root, { recursive: true, force: true }).catch(() => undefined);
});

describe('integration peer manifests', () => {
  it('writes a 0600 peer manifest with the current protocol version', async () => {
    const peer = await writePeerManifest({
      app: 'hcanvas',
      appVersion: '0.1.32',
      url: 'http://127.0.0.1:4319/',
      token: 'a'.repeat(32),
      workspace: 'C:\\work\\canvas',
    });
    expect(peer.integrationApi).toBe(INTEGRATION_API_VERSION);
    const stored = await readPeerManifest('hcanvas');
    expect(stored?.workspace).toBe('C:\\work\\canvas');
    expect(stored?.url).toBe('http://127.0.0.1:4319/');
    expect(stored?.tokenHeader).toBe('x-hcanvas-token');
    await removePeerManifest('hcanvas');
    expect(await readPeerManifest('hcanvas')).toBeNull();
  });

  it('round-trips optional capabilities while preserving unknown feature names', async () => {
    await writePeerManifest({
      app: 'hcanvas', appVersion: '0.1.32', url: 'http://127.0.0.1:4320/',
      token: 'd'.repeat(32), workspace: 'C:\\work\\capabilities',
      capabilities: ['hcanvas.snapshots.v1', 'future.unknown.v9', 'hcanvas.snapshots.v1'],
    });
    const stored = await readPeerManifest('hcanvas');
    expect(stored?.capabilities).toEqual(['hcanvas.snapshots.v1', 'future.unknown.v9']);
    await removePeerManifest('hcanvas');
  });

  it('probes health and rejects a missing process', async () => {
    const server = createServer((request, response) => {
      if (request.url === '/api/integration/v1/health') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: true, app: 'hcanvas', integrationApi: INTEGRATION_API_VERSION }));
        return;
      }
      response.writeHead(404).end();
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    try {
      const peer = await writePeerManifest({
        app: 'hcanvas',
        appVersion: '0.1.32',
        url: 'http://127.0.0.1:' + port + '/',
        token: 'b'.repeat(32),
        workspace: 'C:\\work\\health',
      });
      expect((await readLivePeer('hcanvas'))?.pid).toBe(peer.pid);
      await removePeerManifest('hcanvas');
      await writePeerManifest({
        app: 'hcanvas',
        appVersion: '0.1.32',
        url: 'http://127.0.0.1:' + port + '/',
        token: 'c'.repeat(32),
        workspace: 'C:\\work\\dead',
        pid: 999_999,
      });
      expect(await readLivePeer('hcanvas')).toBeNull();
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});
