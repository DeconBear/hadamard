import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  discoverModelProviderModels,
  fetchModelProviderAccountSnapshot,
  ModelProviderError,
} from '../src/hadamard/provider/modelProviderDiscovery.js';
import { MODEL_PROVIDER_PRESETS } from '../src/hadamard/provider/modelProviderPresets.js';

const NOW = new Date('2026-12-22T04:00:00.000Z');
const now = () => NOW;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('model provider presets', () => {
  it('defines the five fixed OpenAI-compatible providers and recommendations', () => {
    expect(MODEL_PROVIDER_PRESETS.map(preset => preset.id)).toEqual([
      'deepseek',
      'kimi-code',
      'minimax',
      'zcode',
      'kimi',
    ]);
    expect(Object.fromEntries(MODEL_PROVIDER_PRESETS.map(preset => [preset.id, preset.baseURL]))).toEqual({
      deepseek: 'https://api.deepseek.com/v1',
      'kimi-code': 'https://api.kimi.com/coding/v1',
      minimax: 'https://api.minimaxi.com/v1',
      zcode: 'https://open.bigmodel.cn/api/coding/paas/v4',
      kimi: 'https://api.moonshot.cn/v1',
    });
    for (const preset of MODEL_PROVIDER_PRESETS) {
      expect(preset.configName).toBe(`provider:${preset.id}`);
      expect(preset.protocol).toBe('openai');
      expect(preset.recommendedModels.length).toBeGreaterThan(0);
      expect(preset.consoleUrl).toMatch(/^https:/u);
      expect(preset.account.description).toBeTruthy();
    }
    expect(MODEL_PROVIDER_PRESETS[0]?.recommendedModels.map(model => model.name)).toEqual([
      'deepseek-flash',
      'deepseek-v4-pro',
    ]);
    expect(MODEL_PROVIDER_PRESETS[0]?.recommendedModels[0]?.contextWindowTokens).toBe(1_048_576);
    expect(MODEL_PROVIDER_PRESETS.find(preset => preset.id === 'kimi-code')?.account.kind).toBe('console');
    expect(MODEL_PROVIDER_PRESETS.find(preset => preset.id === 'kimi')?.consoleUrl)
      .toBe('https://platform.kimi.com/console');
  });
});

describe('model discovery', () => {
  it('uses only the preset endpoint and normalizes whitelisted model metadata', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(200, {
      data: [{
        id: 'remote-model',
        name: 'Human-readable model name',
        context_window: 131_072,
        maxContextWindowTokens: 262_144,
        max_output_tokens: 16_384,
        modality: 'text',
        input_modalities: ['text', 'image'],
        apiKey: 'must-not-leak',
        owned_by: 'not-whitelisted',
      }],
    }));
    const result = await discoverModelProviderModels('deepseek', 'request-secret', {
      fetch: fetchMock,
      now,
    });

    expect(result).toEqual({
      source: 'remote',
      fetchedAt: NOW.toISOString(),
      models: [{
        name: 'remote-model',
        contextWindowTokens: 131_072,
        maxContextWindowTokens: 262_144,
        maxOutputTokens: 16_384,
        modality: 'multimodal',
      }],
    });
    expect(fetchMock).toHaveBeenCalledWith('https://api.deepseek.com/v1/models', expect.objectContaining({
      method: 'GET',
      redirect: 'error',
      headers: expect.objectContaining({ authorization: 'Bearer request-secret' }),
    }));
    expect(JSON.stringify(result)).not.toContain('request-secret');
    expect(JSON.stringify(result)).not.toContain('must-not-leak');
    expect(JSON.stringify(result)).not.toContain('not-whitelisted');
  });

  it('also accepts a top-level models array', async () => {
    const result = await discoverModelProviderModels('kimi', 'secret', {
      fetch: vi.fn<typeof fetch>(async () => jsonResponse(200, { models: ['kimi-remote'] })),
      now,
    });
    expect(result.models).toEqual([{ name: 'kimi-remote' }]);
  });

  it.each([404, 405])('returns explicit built-in fallback only for HTTP %s', async (status) => {
    const result = await discoverModelProviderModels('minimax', 'secret', {
      fetch: vi.fn<typeof fetch>(async () => jsonResponse(status, { error: 'secret must not be copied' })),
      now,
    });
    expect(result.source).toBe('fallback');
    expect(result.models.map(model => model.name)).toEqual([
      'MiniMax-M4',
      'MiniMax-M3.1-Flash',
      'MiniMax-M3',
    ]);
    expect(result.warning).toContain(`HTTP ${status}`);
    expect(result.fetchedAt).toBe(NOW.toISOString());
  });

  it.each([401, 403, 500])('throws a safe error instead of falling back for HTTP %s', async (status) => {
    const secret = 'authentication-secret';
    let thrown: unknown;
    try {
      await discoverModelProviderModels('deepseek', secret, {
        fetch: vi.fn<typeof fetch>(async () => jsonResponse(status, { error: secret })),
        now,
      });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(ModelProviderError);
    expect(thrown).toMatchObject({ kind: 'upstream', statusCode: status });
    expect(String(thrown)).toContain(`HTTP ${status}`);
    expect(String(thrown)).not.toContain(secret);
  });

  it('does not leak credentials from network failures and enforces timeout', async () => {
    const secret = 'network-secret';
    await expect(discoverModelProviderModels('kimi', secret, {
      fetch: vi.fn<typeof fetch>(async () => {
        throw new Error(`failed with ${secret}`);
      }),
    })).rejects.toThrow('Kimi Open Platform request failed.');

    const timeoutFetch = vi.fn<typeof fetch>((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error(secret)), { once: true });
    }));
    await expect(discoverModelProviderModels('kimi', secret, {
      fetch: timeoutFetch,
      timeoutMs: 5,
    })).rejects.toThrow('Kimi Open Platform request timed out.');
  });

  it('rejects missing keys and unknown providers before making a request', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(discoverModelProviderModels('deepseek', ' ', { fetch: fetchMock }))
      .rejects.toMatchObject({ kind: 'invalid-request' });
    await expect(discoverModelProviderModels('custom', 'secret', { fetch: fetchMock }))
      .rejects.toThrow('Unknown model provider.');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('account snapshots', () => {
  it('maps only official DeepSeek balance fields', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(200, {
      is_available: true,
      balance_infos: [{
        currency: 'CNY',
        total_balance: '100.00',
        granted_balance: '10.00',
        topped_up_balance: '90.00',
        apiKey: 'response-secret',
      }],
      secret: 'response-secret',
    }));
    const result = await fetchModelProviderAccountSnapshot('deepseek', 'request-secret', {
      fetch: fetchMock,
      now,
    });
    expect(result).toEqual({
      status: 'available',
      fetchedAt: NOW.toISOString(),
      is_available: true,
      currency: 'CNY',
      total: '100.00',
      granted: '10.00',
      topped_up: '90.00',
    });
    expect(fetchMock).toHaveBeenCalledWith('https://api.deepseek.com/user/balance', expect.anything());
    expect(JSON.stringify(result)).not.toContain('response-secret');
  });

  it('maps only official Kimi Open Platform balance fields', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => jsonResponse(200, {
      code: 0,
      data: {
        available_balance: 42.5,
        voucher_balance: 2.5,
        cash_balance: 40,
        token: 'response-secret',
      },
    }));
    const result = await fetchModelProviderAccountSnapshot('kimi', 'request-secret', {
      fetch: fetchMock,
      now,
    });
    expect(result).toEqual({
      status: 'available',
      fetchedAt: NOW.toISOString(),
      available: 42.5,
      voucher: 2.5,
      cash: 40,
    });
    expect(fetchMock).toHaveBeenCalledWith('https://api.moonshot.cn/v1/users/me/balance', expect.anything());
    expect(JSON.stringify(result)).not.toContain('response-secret');
  });

  it.each(['kimi-code', 'minimax', 'zcode'])('returns console-only support for %s without a request', async (id) => {
    const fetchMock = vi.fn<typeof fetch>();
    const result = await fetchModelProviderAccountSnapshot(id, '', { fetch: fetchMock, now });
    expect(result.status).toBe('unsupported');
    expect(result).toMatchObject({ consoleUrl: expect.stringMatching(/^https:/u) });
    expect(JSON.stringify(result)).not.toContain('available_balance');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
