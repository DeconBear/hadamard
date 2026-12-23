import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GuiHttpRouter } from '../src/hadamard/gui/guiHttpRouter.js';
import {
  registerGuiModelProviderHttpController,
  type GuiModelProviderHttpControllerPort,
} from '../src/hadamard/gui/guiModelProviderHttpController.js';
import {
  buildConfiguredModelCatalog,
  formatConfiguredModelCatalog,
  matchConfiguredModelChoice,
  normalizeConfiguredModelConfigs,
  pruneInvalidPreferredModel,
  readConfiguredModelCatalog,
  type PreferredModelRef,
} from '../src/hadamard/config/configuredModelCatalog.js';
import { writeBridgeConfigs } from '../src/hadamard/parity/bridgeConfigs.js';

const tempHomes: string[] = [];

async function makeHome(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'hadamard-preferred-model-'));
  tempHomes.push(root);
  const home = path.join(root, '.hadamard');
  await mkdir(home, { recursive: true });
  return home;
}

function request(method: string, body?: unknown): IncomingMessage {
  return {
    method,
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(JSON.stringify(body));
    },
  } as unknown as IncomingMessage;
}

interface MockResponse extends ServerResponse {
  status?: number;
  body?: any;
}

function response(): MockResponse {
  const result = {
    writeHead: vi.fn((status: number) => {
      result.status = status;
      return result;
    }),
    end: vi.fn((body?: string | Buffer) => {
      result.body = typeof body === 'string' ? JSON.parse(body) : body;
      return result;
    }),
  } as unknown as MockResponse;
  return result;
}

async function invoke(
  port: GuiModelProviderHttpControllerPort,
  method: string,
  pathname: string,
  body?: unknown,
): Promise<MockResponse> {
  const router = new GuiHttpRouter();
  registerGuiModelProviderHttpController(router, port);
  const res = response();
  expect(await router.handle(request(method, body), res, new URL(`http://localhost${pathname}`))).toBe(true);
  return res;
}

function seedConfigs(homeDir: string): void {
  writeBridgeConfigs({
    configs: [
      {
        name: 'provider:deepseek',
        runtime: 'hadamard',
        execution: 'api',
        provider: 'openai',
        apiKey: 'synthetic-deepseek-key',
        baseURL: 'https://api.deepseek.com/v1',
        model: 'deepseek-flash',
        models: [
          { name: 'deepseek-flash', modality: 'multimodal', contextWindowTokens: 1_048_576 },
          { name: 'deepseek-v4-pro', modality: 'text', contextWindowTokens: 1_048_576 },
        ],
      },
      {
        name: 'provider:other',
        runtime: 'hadamard',
        execution: 'api',
        provider: 'openai',
        apiKey: 'synthetic-other-key',
        baseURL: 'https://other.example.test/v1',
        model: 'shared-model',
        models: [{ name: 'shared-model' }, { name: 'deepseek-v4-pro' }],
      },
      {
        name: 'legacy-cli',
        runtime: 'codex',
        execution: 'cli',
        provider: 'openai',
        apiKey: 'synthetic-cli-key',
        model: 'cli-model',
      },
    ],
  }, homeDir);
}

async function writeSettings(homeDir: string, settings: Record<string, unknown>): Promise<void> {
  await writeFile(path.join(homeDir, 'settings.json'), JSON.stringify(settings, null, 2), 'utf8');
}

afterEach(async () => {
  await Promise.all(tempHomes.splice(0).map(home => rm(home, { recursive: true, force: true })));
});

describe('configured model catalog and preferred model', () => {
  it('normalizes configured API models, resolves a valid preferred model, and matches duplicates', async () => {
    const homeDir = await makeHome();
    seedConfigs(homeDir);
    await writeSettings(homeDir, {
      bridge: {
        enabled: true,
        defaultConfig: 'provider:deepseek',
        preferredModel: { config: 'provider:deepseek', model: 'deepseek-v4-pro' },
      },
    });

    const catalog = await readConfiguredModelCatalog({ homeDir });
    expect(catalog.configs.map(config => config.name)).toEqual(['provider:deepseek', 'provider:other']);
    expect(catalog.preferred).toEqual({ config: 'provider:deepseek', model: 'deepseek-v4-pro' });
    expect(catalog.choices.find(choice => choice.preferred)).toMatchObject({
      config: 'provider:deepseek',
      model: 'deepseek-v4-pro',
    });

    const prompt = formatConfiguredModelCatalog(catalog);
    expect(prompt).toContain('Preferred model: provider:deepseek · deepseek-v4-pro');
    expect(prompt).toContain('deepseek-flash');
    expect(prompt).not.toContain('synthetic-deepseek-key');
    expect(prompt).not.toContain('api.deepseek.com');

    expect(matchConfiguredModelChoice(catalog, { model: 'shared-model' })).toMatchObject({
      ok: true,
      choice: { config: 'provider:other', model: 'shared-model' },
    });
    const ambiguous = matchConfiguredModelChoice(catalog, { model: 'deepseek-v4-pro' });
    expect(ambiguous.ok).toBe(false);
    if (!ambiguous.ok) expect(ambiguous.error).toContain('multiple configurations');
    expect(matchConfiguredModelChoice(catalog, { config: 'provider:other', model: 'deepseek-v4-pro' })).toMatchObject({
      ok: true,
      choice: { config: 'provider:other', model: 'deepseek-v4-pro' },
    });
    expect(matchConfiguredModelChoice(catalog, { model: 'unknown-model' }).ok).toBe(false);
  });

  it('treats stale preferred models as unset and prunes them from settings', async () => {
    const homeDir = await makeHome();
    seedConfigs(homeDir);
    await writeSettings(homeDir, {
      bridge: {
        enabled: true,
        defaultConfig: 'provider:deepseek',
        preferredModel: { config: 'provider:deepseek', model: 'removed-model' },
      },
    });

    const catalog = await readConfiguredModelCatalog({ homeDir });
    expect(catalog.preferred).toBeNull();
    expect(await pruneInvalidPreferredModel({ homeDir })).toBe(true);
    const saved = JSON.parse(await readFile(path.join(homeDir, 'settings.json'), 'utf8'));
    expect(saved.bridge.preferredModel).toBeUndefined();
    expect(saved.bridge.defaultConfig).toBe('provider:deepseek');
  });

  it('exposes preferredModel and persists or clears it through the Models API', async () => {
    const homeDir = await makeHome();
    seedConfigs(homeDir);
    await writeSettings(homeDir, { bridge: { enabled: true, defaultConfig: 'provider:deepseek' } });
    const applied: Array<PreferredModelRef | null> = [];
    const port: GuiModelProviderHttpControllerPort = {
      homeDir: () => homeDir,
      applyPreferredModel: async (preferred) => {
        applied.push(preferred);
        return { activeModel: preferred };
      },
    };

    const initial = await invoke(port, 'GET', '/api/model-providers');
    expect(initial.status).toBe(200);
    expect(initial.body.preferredModel).toBeNull();
    expect(JSON.stringify(initial.body)).not.toContain('synthetic-deepseek-key');

    const saved = await invoke(port, 'POST', '/api/model-providers/preferred', {
      config: 'provider:deepseek',
      model: 'deepseek-v4-pro',
    });
    expect(saved.status).toBe(200);
    expect(saved.body.preferredModel).toEqual({ config: 'provider:deepseek', model: 'deepseek-v4-pro' });
    expect(saved.body.state).toEqual({ activeModel: { config: 'provider:deepseek', model: 'deepseek-v4-pro' } });
    expect(applied).toEqual([{ config: 'provider:deepseek', model: 'deepseek-v4-pro' }]);
    let settings = JSON.parse(await readFile(path.join(homeDir, 'settings.json'), 'utf8'));
    expect(settings.bridge).toMatchObject({
      enabled: true,
      defaultConfig: 'provider:deepseek',
      preferredModel: { config: 'provider:deepseek', model: 'deepseek-v4-pro' },
    });
    const savedConfigs = JSON.parse(await readFile(path.join(homeDir, 'bridge-configs.json'), 'utf8'));
    expect(savedConfigs.configs.find((item: { name: string }) => item.name === 'provider:deepseek').model)
      .toBe('deepseek-v4-pro');

    const after = await invoke(port, 'GET', '/api/model-providers');
    expect(after.body.preferredModel).toEqual({ config: 'provider:deepseek', model: 'deepseek-v4-pro' });

    const rejected = await invoke(port, 'POST', '/api/model-providers/preferred', {
      config: 'provider:deepseek',
      model: 'not-configured',
    });
    expect(rejected.status).toBe(400);
    expect(JSON.stringify(rejected.body)).toContain('not configured under');

    const cleared = await invoke(port, 'POST', '/api/model-providers/preferred', { clear: true });
    expect(cleared.status).toBe(200);
    expect(cleared.body.preferredModel).toBeNull();
    settings = JSON.parse(await readFile(path.join(homeDir, 'settings.json'), 'utf8'));
    expect(settings.bridge.preferredModel).toBeUndefined();
    expect(applied[applied.length - 1]).toBeNull();
  });

  it('builds a catalog without secrets even when normalized from raw configs', () => {
    const configs = normalizeConfiguredModelConfigs([{
      name: 'provider:demo',
      runtime: 'hadamard',
      execution: 'api',
      provider: 'openai',
      apiKey: 'top-secret',
      baseURL: 'https://secret.example.test/v1',
      model: 'demo-model',
      models: [{ name: 'demo-model' }],
    }]);
    const catalog = buildConfiguredModelCatalog(configs, { config: 'provider:demo', model: 'demo-model' });
    expect(catalog.preferred).toEqual({ config: 'provider:demo', model: 'demo-model' });
    expect(formatConfiguredModelCatalog(catalog)).not.toContain('top-secret');
    expect(formatConfiguredModelCatalog(catalog)).not.toContain('secret.example.test');
  });
});
