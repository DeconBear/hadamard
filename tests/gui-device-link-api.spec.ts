import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { HadamardRelayServer } from '../src/hadamard/relay/index.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function request<T>(
  server: Awaited<ReturnType<typeof startHadamardGuiServer>>,
  requestPath: string,
  init: RequestInit = {},
): Promise<{ status: number; body: T }> {
  const response = await fetch(`${server.url}${requestPath}`, {
    ...init,
    headers: {
      'x-hadamard-token': server.token,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  return { status: response.status, body: await response.json() as T };
}

describe('GUI Device Link API', () => {
  it('exposes identity, listener diagnostics, and one-time pairing without contacting the model', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-gui-device-link-'));
    tempDirs.push(root);
    const homeDir = path.join(root, 'home');
    const workDir = path.join(root, 'workspace');
    await mkdir(homeDir, { recursive: true });
    await mkdir(workDir, { recursive: true });
    const configPath = path.join(homeDir, 'settings.json');
    await writeFile(configPath, JSON.stringify({
      env: {
        HADAMARD_PROVIDER: 'openai',
        HADAMARD_API_KEY: 'test-only-key',
        HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
        HADAMARD_MODEL: 'test-model',
      },
    }), 'utf8');

    const server = await startHadamardGuiServer({
      homeDir,
      workDir,
      configPath,
      host: '127.0.0.1',
      port: 0,
    });
    try {
      const initial = await request<{
        available: boolean;
        identity: { deviceId: string; certificateFingerprint: string };
        diagnostics: { state: string };
      }>(server, 'api/devices');
      expect(initial.status).toBe(200);
      expect(initial.body.available).toBe(true);
      expect(initial.body.identity.deviceId).toMatch(/^device-[a-f0-9]{32}$/u);
      expect(initial.body.identity.certificateFingerprint).toMatch(/^[a-f0-9]{64}$/u);
      expect(initial.body.diagnostics.state).toBe('stopped');

      const started = await request<{ diagnostics: { state: string; url: string } }>(
        server,
        'api/devices/start',
        { method: 'POST', body: JSON.stringify({ host: '127.0.0.1', port: 0, advertise: false }) },
      );
      expect(started.status).toBe(200);
      expect(started.body.diagnostics.state).toBe('listening');
      expect(started.body.diagnostics.url).toMatch(/^wss:\/\/127\.0\.0\.1:/u);

      const pairing = await request<{
        offer: { confirmationCode: string; offeredScopes: string[] };
        uri: string;
        qrDataUrl: string;
      }>(server, 'api/devices/pairing', {
        method: 'POST',
        body: JSON.stringify({ scopes: ['session:browse'] }),
      });
      expect(pairing.status).toBe(200);
      expect(pairing.body.offer.confirmationCode).toMatch(/^\d{6}$/u);
      expect(pairing.body.offer.offeredScopes).toEqual(['session:browse']);
      expect(pairing.body.uri).toMatch(/^hadamard:\/\/pair\?/u);
      expect(pairing.body.qrDataUrl).toMatch(/^data:image\/png;base64,/u);

      const invalidScopes = await request<{ error: string }>(server, 'api/devices/pairing', {
        method: 'POST',
        body: JSON.stringify({ scopes: ['admin'] }),
      });
      expect(invalidScopes.status).toBe(400);
      expect(invalidScopes.body.error).toContain('Unknown Device Link scope');

      const stopped = await request<{ diagnostics: { state: string } }>(server, 'api/devices/stop', { method: 'POST' });
      expect(stopped.status).toBe(200);
      expect(stopped.body.diagnostics.state).toBe('stopped');
    } finally {
      await server.close();
    }
  }, 30_000);

  it('verifies and stores relay server settings without exposing the secret, and creates LAN pairing', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-gui-device-relay-'));
    tempDirs.push(root);
    const homeDir = path.join(root, 'home');
    const workDir = path.join(root, 'workspace');
    await mkdir(homeDir, { recursive: true });
    await mkdir(workDir, { recursive: true });
    const configPath = path.join(homeDir, 'settings.json');
    await writeFile(configPath, JSON.stringify({
      env: {
        HADAMARD_PROVIDER: 'openai',
        HADAMARD_API_KEY: 'test-only-key',
        HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
        HADAMARD_MODEL: 'test-model',
      },
    }), 'utf8');
    const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
    const secret = 'relay-secret-that-is-long-enough-for-hmac';
    const relay = new HadamardRelayServer({ authSecret: secret });
    try {
      const initial = await request<{ configured: boolean; keyConfigured: boolean; setupPrompt: string }>(server, 'api/devices/relay');
      expect(initial.status).toBe(200);
      expect(initial.body).toMatchObject({ configured: false, keyConfigured: false });
      expect(initial.body.setupPrompt).toContain('hadamard-relay');

      const address = await relay.start();
      const saved = await request<Record<string, unknown>>(server, 'api/devices/relay', {
        method: 'POST',
        body: JSON.stringify({ url: address.url, key: secret }),
      });
      expect(saved.status).toBe(200);
      expect(saved.body).toMatchObject({ configured: true, url: address.url, keyConfigured: true, verified: true });
      expect(JSON.stringify(saved.body)).not.toContain(secret);

      const reused = await request<Record<string, unknown>>(server, 'api/devices/relay', {
        method: 'POST',
        body: JSON.stringify({ url: address.url, key: '' }),
      });
      expect(reused.status).toBe(200);
      expect(reused.body).toMatchObject({ configured: true, verified: true });

      const invalid = await request<{ error: string }>(server, 'api/devices/relay', {
        method: 'POST',
        body: JSON.stringify({ url: address.url, key: 'too-short' }),
      });
      expect(invalid.status).toBe(400);
      expect(invalid.body.error).toContain('32 bytes');

      const interfaces = Object.values(os.networkInterfaces()).flatMap(entries => entries ?? []);
      const hasPrivateLan = interfaces.some(entry =>
        entry.family === 'IPv4' && !entry.internal
        && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/u.test(entry.address));
      if (hasPrivateLan) {
        const lan = await request<{ pairing: { qrDataUrl: string; offer: { confirmationCode: string; address: string } } }>(
          server,
          'api/devices/lan',
          { method: 'POST', body: JSON.stringify({}) },
        );
        expect(lan.status).toBe(200);
        expect(lan.body.pairing.qrDataUrl).toMatch(/^data:image\/png;base64,/u);
        expect(lan.body.pairing.offer.confirmationCode).toMatch(/^\d{6}$/u);
        expect(lan.body.pairing.offer.address).toBeTruthy();
      }
    } finally {
      await relay.stop();
      await server.close();
    }
  }, 30_000);
});
