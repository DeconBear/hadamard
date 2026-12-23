import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { writeBridgeConfigs } from '../src/hadamard/parity/bridgeConfigs.js';

const tempDirs: string[] = [];
const ENV_SECRET = 'sk-env-secret-1234567890abcdef';
const BRIDGE_SECRET = 'sk-bridge-secret-abcdef1234567890';

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('GUI API key redaction', () => {
  it('never returns raw env or provider-config API keys from state, settings or model-provider endpoints', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-key-redaction-'));
    tempDirs.push(root);
    const homeDir = path.join(root, 'home');
    const workDir = path.join(root, 'work');
    await mkdir(homeDir, { recursive: true });
    await mkdir(workDir, { recursive: true });
    const configPath = path.join(homeDir, 'settings.json');
    await writeFile(configPath, JSON.stringify({
      env: {
        HADAMARD_PROVIDER: 'openai',
        HADAMARD_API_KEY: ENV_SECRET,
        HADAMARD_MODEL: 'deepseek-flash',
      },
      bridge: { enabled: true, defaultConfig: 'provider:deepseek' },
    }), 'utf8');
    writeBridgeConfigs({
      configs: [{
        name: 'provider:deepseek',
        runtime: 'hadamard',
        execution: 'api',
        provider: 'openai',
        apiKey: BRIDGE_SECRET,
        baseURL: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
        models: [{ name: 'deepseek-flash' }, { name: 'deepseek-v4-pro' }],
      }],
    }, homeDir);
    const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
    try {
      const headers = { 'x-hadamard-token': server.token, 'content-type': 'application/json' };
      const baseUrl = server.url.replace(/\/+$/u, '');

      const stateRes = await fetch(baseUrl + '/api/state', { headers });
      expect(stateRes.status).toBe(200);
      const state = await stateRes.json();
      const stateText = JSON.stringify(state);
      expect(stateText).not.toContain(ENV_SECRET);
      expect(stateText).not.toContain(BRIDGE_SECRET);
      expect(state.settings.apiKey).toBeUndefined();
      expect(state.settings.apiKeyConfigured).toBe(true);
      expect(state.settings.apiKeyMasked).not.toContain(ENV_SECRET);
      expect(state.bridgeState.activeConfig.apiKey).toBeUndefined();
      expect(state.bridgeState.activeConfig.apiKeyMasked).not.toContain(BRIDGE_SECRET);
      expect(state.bridgeState.configs[0]).toMatchObject({
        name: 'provider:deepseek',
        hasApiKey: true,
      });
      expect(state.bridgeState.configs[0].apiKey).toBeUndefined();
      expect(state.bridgeState.configs[0].apiKeyMasked).not.toContain(BRIDGE_SECRET);

      const providersRes = await fetch(baseUrl + '/api/model-providers', { headers });
      expect(providersRes.status).toBe(200);
      const providersText = JSON.stringify(await providersRes.json());
      expect(providersText).not.toContain(ENV_SECRET);
      expect(providersText).not.toContain(BRIDGE_SECRET);

      const settingsRes = await fetch(baseUrl + '/api/settings', {
        method: 'POST',
        headers,
        body: JSON.stringify({ bridge: { enabled: true } }),
      });
      expect(settingsRes.status).toBe(200);
      const settingsText = JSON.stringify(await settingsRes.json());
      expect(settingsText).not.toContain(ENV_SECRET);
      expect(settingsText).not.toContain(BRIDGE_SECRET);
    } finally {
      await server.close();
    }
  });
});
