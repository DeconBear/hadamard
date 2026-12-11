import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveLlmConfig } from '../src/hcanvas/agent/providerConfig.js';
import { fetchAgentProviderModels, readAgentProviderPublicConfig, saveAgentProvider } from '../src/hcanvas/agent/providerSettings.js';
import { readAgentApiKey } from '../src/hcanvas/agent/credentials.js';
import { HCANVAS_AGENT_PROVIDER_PRESETS } from '../src/hcanvas/agent/providerCatalog.js';

const roots: string[] = [];
const servers: Server[] = [];
let mockUrl = '';
let authorization: string | undefined;
let failModels = false;

beforeEach(async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-provider-'));
  roots.push(root);
  vi.stubEnv('HCANVAS_CONFIG_HOME', path.join(root, 'config'));
  vi.stubEnv('HCANVAS_HOME', path.join(root, 'workspace'));
  vi.stubEnv('HADAMARD_HOME', path.join(root, 'hadamard'));
  for (const key of ['HCANVAS_LLM_BASE_URL', 'HCANVAS_LLM_API_KEY', 'HCANVAS_LLM_MODEL', 'HADAMARD_BASE_URL', 'HADAMARD_API_KEY', 'HADAMARD_MODEL', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL']) vi.stubEnv(key, '');
  authorization = undefined;
  failModels = false;
  const server = createServer((req, res) => {
    authorization = req.headers.authorization;
    if (req.url?.endsWith('/models')) {
      if (failModels) {
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'quota exhausted; apiKey=provider-test-secret; raw provider-test-secret' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }, { id: 'deepseek-chat' }] }));
      return;
    }
    res.writeHead(404).end();
  });
  servers.push(server);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing mock provider address');
  mockUrl = 'http://127.0.0.1:' + address.port + '/v1';
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve()))));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

describe('Hcanvas Agent Provider settings', () => {
  it('includes the requested built-in providers and a recommended model', async () => {
    expect(HCANVAS_AGENT_PROVIDER_PRESETS.map(item => item.id)).toEqual(['deepseek', 'kimi', 'glm', 'minimax', 'qwen', 'mimo', 'step']);
    const result = await saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, apiKey: 'provider-test-secret' });
    expect(authorization).toBe('Bearer provider-test-secret');
    expect(result.models?.map(item => item.id)).toEqual(['deepseek-reasoner', 'deepseek-chat']);
    expect(result.current).toEqual({ providerId: 'deepseek', baseUrl: mockUrl, model: 'deepseek-chat', hasApiKey: true });
    expect(JSON.stringify(result)).not.toContain('provider-test-secret');

    const settings = await readFile(path.join(process.env.HCANVAS_CONFIG_HOME!, 'hcanvas-settings.json'), 'utf8');
    const credentials = await readFile(path.join(process.env.HCANVAS_CONFIG_HOME!, 'agent-credentials.json'), 'utf8');
    expect(settings).toContain('secret:hcanvas-agent-provider:deepseek:');
    expect(settings).not.toContain('provider-test-secret');
    expect(credentials).not.toContain('provider-test-secret');
    expect(credentials).toContain('aes-256-gcm');
    await expect(resolveLlmConfig(process.env.HCANVAS_HOME!)).resolves.toMatchObject({ source: 'hcanvas', provider: 'openai', baseUrl: mockUrl, model: 'deepseek-chat', apiKey: 'provider-test-secret' });
  });

  it('does not reuse a key across providers or endpoints', async () => {
    await saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, apiKey: 'provider-test-secret', loadModels: false, model: 'deepseek-chat' });
    const otherUrl = mockUrl.replace('/v1', '/other/v1');
    const result = await saveAgentProvider({ providerId: 'custom', baseUrl: otherUrl });
    expect(authorization).toBeUndefined();
    expect(result.current).toMatchObject({ providerId: 'custom', baseUrl: otherUrl, model: 'deepseek-reasoner', hasApiKey: false });
    await expect(readAgentApiKey('deepseek', mockUrl)).resolves.toBe('provider-test-secret');
    await expect(readAgentApiKey('custom', otherUrl)).resolves.toBeUndefined();
  });

  it('keeps the previous valid configuration when model loading fails', async () => {
    await saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, apiKey: 'provider-test-secret', loadModels: false, model: 'deepseek-chat' });
    failModels = true;
    await expect(saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, apiKey: 'replacement-secret' })).rejects.toThrow(/429/);
    await expect(readAgentProviderPublicConfig()).resolves.toMatchObject({ model: 'deepseek-chat', hasApiKey: true });
    await expect(readAgentApiKey('deepseek', mockUrl)).resolves.toBe('provider-test-secret');
  });

  it('redacts provider errors and supports an explicit manual fallback', async () => {
    failModels = true;
    const error = await fetchAgentProviderModels({ baseUrl: mockUrl, apiKey: 'provider-test-secret' }).catch(value => value as Error);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('apiKey=[REDACTED]');
    expect((error as Error).message).not.toContain('provider-test-secret');
    const result = await saveAgentProvider({ providerId: 'custom', baseUrl: mockUrl, model: 'local-model', loadModels: false });
    expect(result.current).toMatchObject({ providerId: 'custom', model: 'local-model', hasApiKey: false });
    await expect(resolveLlmConfig(process.env.HCANVAS_HOME!)).resolves.toMatchObject({ model: 'local-model', apiKey: '', baseUrl: mockUrl });
  });

  it('can remove only the current endpoint credential', async () => {
    await saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, apiKey: 'provider-test-secret', loadModels: false, model: 'deepseek-chat' });
    const result = await saveAgentProvider({ providerId: 'deepseek', baseUrl: mockUrl, clearApiKey: true, loadModels: false });
    expect(result.current).toMatchObject({ model: 'deepseek-chat', hasApiKey: false });
    await expect(readAgentApiKey('deepseek', mockUrl)).resolves.toBeUndefined();
  });
});
