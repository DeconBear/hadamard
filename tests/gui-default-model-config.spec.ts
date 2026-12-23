import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { writeBridgeConfigs } from '../src/hadamard/parity/bridgeConfigs.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function bootGui(settings: Record<string, unknown> = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-gui-default-model-'));
  tempDirs.push(root);
  const homeDir = path.join(root, 'home');
  const workDir = path.join(root, 'work');
  await mkdir(homeDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const configPath = path.join(homeDir, 'settings.json');
  await writeFile(configPath, JSON.stringify({
    env: {
      HADAMARD_PROVIDER: 'anthropic',
      HADAMARD_API_KEY: 'legacy-key',
      HADAMARD_BASE_URL: 'http://127.0.0.1:1/anthropic',
      HADAMARD_MODEL: 'glm-5.3',
    },
    bridge: { enabled: true },
    ...settings,
  }), 'utf8');
  writeBridgeConfigs({
    configs: [{
      name: 'provider:deepseek',
      runtime: 'hadamard',
      execution: 'api',
      authSource: 'apiKey',
      provider: 'openai',
      apiKey: 'deepseek-key',
      baseURL: 'http://127.0.0.1:1/v1',
      model: 'deepseek-flash',
      models: [{ name: 'deepseek-flash', modality: 'multimodal' }, { name: 'deepseek-v4-pro', modality: 'text' }],
    }],
  }, homeDir);
  const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
  const request = async (requestPath: string, init: RequestInit = {}) => {
    const baseUrl = server.url.replace(/\/+$/u, '');
    const urlPath = requestPath.startsWith('/') ? requestPath : `/${requestPath}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
      ...init,
      headers: { 'x-hadamard-token': server.token, ...(init.headers ?? {}) },
    });
    return { status: res.status, body: await res.json() as Record<string, any> };
  };
  return { server, homeDir, configPath, request };
}

describe('GUI persisted default provider config', () => {
  it('hides the legacy env default once a provider config is saved as default and applies it to new chats', async () => {
    const { server, configPath, request } = await bootGui();
    try {
      const initial = await request('/api/state');
      expect(initial.status).toBe(200);
      expect(initial.body.configuredModels.default?.model).toBe('glm-5.3');
      expect(initial.body.configuredModels.configs.map((config: { name: string }) => config.name))
        .toEqual(['provider:deepseek']);

      const saved = await request('/api/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bridge: { enabled: true, defaultConfig: 'provider:deepseek' } }),
      });
      expect(saved.status).toBe(200);
      expect(saved.body.configuredModels.default).toBeNull();
      expect(saved.body.configuredModels.configs.map((config: { name: string }) => config.name))
        .toEqual(['provider:deepseek']);
      expect(saved.body.bridgeState?.activeConfig?.name).toBe('provider:deepseek');
      const raw = JSON.parse(await readFile(configPath, 'utf8')) as {
        bridge?: { defaultConfig?: string };
      };
      expect(raw.bridge?.defaultConfig).toBe('provider:deepseek');

      const fresh = await request('/api/session/new', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'react' }),
      });
      expect(fresh.status).toBe(200);
      expect(fresh.body.configuredModels.default).toBeNull();
      expect(fresh.body.bridgeState?.activeConfig?.name).toBe('provider:deepseek');
      expect(fresh.body.session?.model).toBe('deepseek-flash');
    } finally {
      await server.close();
    }
  });

  it('applies and restores the preferred model chosen in Settings for current and new chats', async () => {
    const { server, configPath, request } = await bootGui();
    try {
      const saved = await request('/api/model-providers/preferred', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ config: 'provider:deepseek', model: 'deepseek-v4-pro' }),
      });
      expect(saved.status).toBe(200);
      expect(saved.body.preferredModel).toEqual({ config: 'provider:deepseek', model: 'deepseek-v4-pro' });
      expect(saved.body.state.bridgeState?.activeConfig?.model).toBe('deepseek-v4-pro');
      expect(saved.body.state.session?.model).toBe('deepseek-v4-pro');

      const raw = JSON.parse(await readFile(configPath, 'utf8')) as {
        bridge?: { defaultConfig?: string; preferredModel?: { config?: string; model?: string } };
      };
      expect(raw.bridge?.defaultConfig).toBe('provider:deepseek');
      expect(raw.bridge?.preferredModel).toEqual({ config: 'provider:deepseek', model: 'deepseek-v4-pro' });

      const fresh = await request('/api/session/new', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ mode: 'react' }),
      });
      expect(fresh.status).toBe(200);
      expect(fresh.body.bridgeState?.activeConfig?.name).toBe('provider:deepseek');
      expect(fresh.body.bridgeState?.activeConfig?.model).toBe('deepseek-v4-pro');
      expect(fresh.body.session?.model).toBe('deepseek-v4-pro');

      const cleared = await request('/api/model-providers/preferred', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ clear: true }),
      });
      expect(cleared.status).toBe(200);
      expect(cleared.body.preferredModel).toBeNull();
      const afterClear = JSON.parse(await readFile(configPath, 'utf8')) as {
        bridge?: { preferredModel?: unknown };
      };
      expect(afterClear.bridge?.preferredModel).toBeUndefined();
    } finally {
      await server.close();
    }
  });
});
