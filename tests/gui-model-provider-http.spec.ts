import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { GuiHttpRouter } from '../src/hadamard/gui/guiHttpRouter.js';
import {
  registerGuiModelProviderHttpController,
  type GuiModelProviderHttpControllerPort,
} from '../src/hadamard/gui/guiModelProviderHttpController.js';
import { writeBridgeConfigs } from '../src/hadamard/parity/bridgeConfigs.js';
import { UsageQueryService } from '../src/hadamard/usage/usageQueryService.js';

const tempHomes: string[] = [];

async function makeHome(): Promise<string> {
  const home = await mkdtemp(path.join(tmpdir(), 'hadamard-model-provider-http-'));
  tempHomes.push(home);
  return home;
}

function saveDeepSeek(homeDir: string, apiKey = 'saved-secret'): void {
  writeBridgeConfigs({
    configs: [{
      name: 'provider:deepseek',
      runtime: 'pi',
      provider: 'openai',
      apiKey,
      baseURL: 'https://attacker-controlled.invalid/v1',
      model: 'deepseek-v4-pro',
      models: [{ name: 'deepseek-v4-pro', contextWindowTokens: 1_048_576 }],
    }],
  }, homeDir);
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

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.all(tempHomes.splice(0).map(home => rm(home, { recursive: true, force: true })));
});

describe('GUI model provider HTTP controller', () => {
  it('lists presets and saved model state without exposing API keys or saved base URLs', async () => {
    const homeDir = await makeHome();
    saveDeepSeek(homeDir);
    const res = await invoke({ homeDir: () => homeDir }, 'GET', '/api/model-providers');

    expect(res.status).toBe(200);
    expect(res.body.providers).toHaveLength(1);
    expect(res.body.providers[0]).toMatchObject({
      id: 'deepseek',
      configName: 'provider:deepseek',
      hasApiKey: true,
      model: 'deepseek-v4-pro',
      modelSource: 'saved',
      baseURL: 'https://api.deepseek.com/v1',
    });
    expect(res.body.available.map((item: { id: string }) => item.id)).toEqual([
      'kimi-code',
      'minimax',
      'zcode',
      'kimi',
    ]);
    expect(res.body.available.every((item: { hasApiKey: boolean }) => item.hasApiKey === false)).toBe(true);
    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain('saved-secret');
    expect(serialized).not.toContain('attacker-controlled');
    expect(serialized).not.toContain('apiKey');
  });

  it('discovers with a one-time key and reuses a saved key for an empty request key', async () => {
    const homeDir = await makeHome();
    saveDeepSeek(homeDir);
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(200, {
      data: [{ id: 'remote-model', max_output_tokens: 8192, apiKey: 'response-secret' }],
    }));
    vi.stubGlobal('fetch', fetchMock);

    const oneTime = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/models', {
      providerId: 'deepseek',
      apiKey: 'one-time-secret',
    });
    expect(oneTime.status).toBe(200);
    expect(oneTime.body).toMatchObject({ source: 'remote', models: [{ name: 'remote-model', maxOutputTokens: 8192 }] });
    expect(fetchMock).toHaveBeenLastCalledWith('https://api.deepseek.com/v1/models', expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer one-time-secret' }),
    }));

    await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/models', {
      providerId: 'deepseek',
      apiKey: ' ',
    });
    expect(fetchMock).toHaveBeenLastCalledWith('https://api.deepseek.com/v1/models', expect.objectContaining({
      headers: expect.objectContaining({ authorization: 'Bearer saved-secret' }),
    }));
    expect(JSON.stringify(oneTime.body)).not.toContain('one-time-secret');
    expect(JSON.stringify(oneTime.body)).not.toContain('response-secret');
  });

  it('returns DeepSeek balance and model-filtered local usage, and closes the service', async () => {
    const homeDir = await makeHome();
    saveDeepSeek(homeDir);
    const summarySpy = vi.spyOn(UsageQueryService.prototype, 'summary');
    const closeSpy = vi.spyOn(UsageQueryService.prototype, 'close');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => jsonResponse(200, {
      is_available: false,
      balance_infos: [{
        currency: 'USD',
        total_balance: '0.00',
        granted_balance: '0.00',
        topped_up_balance: '0.00',
      }],
    })));

    const res = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/account', {
      providerId: 'deepseek',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'available',
      is_available: false,
      balances: [{ currency: 'USD', total: '0.00', granted: '0.00', topped_up: '0.00' }],
    });
    expect(res.body.localUsage.summaries).toHaveLength(1);
    expect(res.body.localUsage.summaries[0]).toMatchObject({
      model: 'deepseek-v4-pro',
      summary: { entries: 0 },
    });
    expect(summarySpy).toHaveBeenCalledWith({ model: 'deepseek-v4-pro' });
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(res.body)).not.toContain('saved-secret');
  });

  it('returns Kimi balances at the top level with local usage', async () => {
    const homeDir = await makeHome();
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => jsonResponse(200, {
      data: { available_balance: 12, voucher_balance: 2, cash_balance: 10 },
    })));

    const res = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/account', {
      providerId: 'kimi',
      apiKey: 'kimi-one-time-secret',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'available',
      available_balance: 12,
      voucher_balance: 2,
      cash_balance: 10,
    });
    expect(res.body.fetchedAt).toEqual(expect.any(String));
    expect(res.body.localUsage.summaries.map((entry: { model: string }) => entry.model)).toEqual([
      'kimi-k3.1-pro',
      'kimi-k3',
      'kimi-k2.7-code',
    ]);
    expect(JSON.stringify(res.body)).not.toContain('kimi-one-time-secret');
  });

  it('returns console-only account state with per-recommendation local usage and no fetch', async () => {
    const homeDir = await makeHome();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    const closeSpy = vi.spyOn(UsageQueryService.prototype, 'close');

    const res = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/account', {
      providerId: 'minimax',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      status: 'unsupported',
      consoleUrl: 'https://platform.minimax.cn/console/usage',
    });
    expect(res.body.localUsage.summaries.map((entry: { model: string }) => entry.model)).toEqual([
      'MiniMax-M4',
      'MiniMax-M3.1-Flash',
      'MiniMax-M3',
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('uses safe 400/500 errors without reflecting credentials', async () => {
    const homeDir = await makeHome();
    saveDeepSeek(homeDir, 'saved-authentication-secret');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => jsonResponse(401, {
      error: 'saved-authentication-secret',
    })));

    const rejected = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/models', {
      providerId: 'deepseek',
    });
    expect(rejected.status).toBe(500);
    expect(rejected.body).toEqual({ error: 'DeepSeek request failed with HTTP 401.' });
    expect(JSON.stringify(rejected.body)).not.toContain('saved-authentication-secret');

    const invalid = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/models', {
      providerId: 'custom',
      apiKey: 'must-not-appear',
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ error: 'Unknown model provider.' });
    expect(JSON.stringify(invalid.body)).not.toContain('must-not-appear');

    const missing = await invoke({ homeDir: () => homeDir }, 'POST', '/api/model-providers/models', {
      providerId: 'kimi',
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'An API key is required.' });
  });
});
