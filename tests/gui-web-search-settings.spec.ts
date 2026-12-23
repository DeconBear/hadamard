import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function bootGui(settings: Record<string, unknown> = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-gui-websearch-'));
  tempDirs.push(root);
  const homeDir = path.join(root, 'home');
  const workDir = path.join(root, 'work');
  await mkdir(homeDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const configPath = path.join(homeDir, 'settings.json');
  await writeFile(configPath, JSON.stringify({
    env: {
      HADAMARD_PROVIDER: 'openai',
      HADAMARD_API_KEY: 'test-key',
      HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
      HADAMARD_MODEL: 'model-default',
    },
    ...settings,
  }), 'utf8');
  const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
  const request = async (requestPath: string, init: RequestInit = {}) => {
    const baseUrl = server.url.replace(/\/+$/u, '');
    const urlPath = requestPath.startsWith('/') ? requestPath : `/${requestPath}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: { 'x-hadamard-token': server.token, ...(init.headers ?? {}) },
    });
    return { status: res.status, body: await res.json() as Record<string, unknown> };
  };
  return { server, homeDir, configPath, request };
}

describe('GUI web search settings', () => {
  it('saves Tavily/Exa settings without echoing secrets and clears them on request', async () => {
    const { server, configPath, request } = await bootGui();
    try {
      const initial = await request('/api/state');
      expect(initial.status).toBe(200);
      const initialState = initial.body as {
        settings?: { webSearch?: { tavily?: { enabled: boolean; apiKeyConfigured: boolean; credentialSource: string }; exa?: { enabled: boolean } } };
      };
      expect(initialState.settings?.webSearch?.tavily).toMatchObject({ enabled: false });
      expect(initialState.settings?.webSearch?.exa).toMatchObject({ enabled: false });

      const saved = await request('/api/customize/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'tavily', enabled: true, apiKey: 'tvly-secret-value' }),
      });
      expect(saved.status).toBe(200);
      expect(JSON.stringify(saved.body)).not.toContain('tvly-secret-value');
      expect(saved.body.webSearch).toMatchObject({
        tavily: { enabled: true, apiKeyConfigured: true, credentialSource: 'settings' },
      });
      const raw = JSON.parse(await readFile(configPath, 'utf8')) as {
        webSearch?: { tavily?: { enabled?: boolean; apiKey?: string } };
      };
      expect(raw.webSearch?.tavily).toMatchObject({ enabled: true, apiKey: 'tvly-secret-value' });

      const cleared = await request('/api/customize/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'tavily', enabled: false, clearSecret: true }),
      });
      expect(cleared.status).toBe(200);
      expect(JSON.stringify(cleared.body)).not.toContain('tvly-secret-value');
      expect(cleared.body.webSearch).toMatchObject({
        tavily: { enabled: false },
      });
      const clearedRaw = JSON.parse(await readFile(configPath, 'utf8')) as {
        webSearch?: { tavily?: { apiKey?: string } };
      };
      expect(clearedRaw.webSearch?.tavily?.apiKey).toBeUndefined();

      const invalid = await request('/api/customize/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'unknown', enabled: true }),
      });
      expect(invalid.status).toBeGreaterThanOrEqual(400);
    } finally {
      await server.close();
    }
  });

  it('migrates legacy managedPlugins Tavily/Exa settings on read and save', async () => {
    const { server, configPath, request } = await bootGui({
      managedPlugins: {
        tavily: { enabled: true, apiKey: 'legacy-tavily' },
        exa: { enabled: true, apiKey: 'legacy-exa' },
      },
    });
    try {
      const state = await request('/api/state');
      expect(JSON.stringify(state.body)).not.toContain('legacy-tavily');
      expect((state.body as { settings?: { webSearch?: unknown } }).settings?.webSearch).toMatchObject({
        tavily: { enabled: true, apiKeyConfigured: true, credentialSource: 'settings' },
        exa: { enabled: true, apiKeyConfigured: true, credentialSource: 'settings' },
      });
      const saved = await request('/api/customize/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: 'exa', enabled: false }),
      });
      expect(saved.status).toBe(200);
      const raw = JSON.parse(await readFile(configPath, 'utf8')) as {
        managedPlugins?: unknown;
        webSearch?: { exa?: { enabled?: boolean; apiKey?: string } };
      };
      expect(raw.managedPlugins).toBeUndefined();
      expect(raw.webSearch?.exa).toMatchObject({ enabled: false, apiKey: 'legacy-exa' });
    } finally {
      await server.close();
    }
  });
});
