import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ModelApi, ToolExecutionContext } from '../src/types.js';
import { createHadamardWebTools } from '../src/hadamard/tools/hadamardWebTools.js';
import {
  fetchDeepSeekWeb,
  searchDeepSeekWeb,
  searchWithAnthropicServerTool,
  searchWithOpenAIResponses,
} from '../src/hadamard/search/providerWeb.js';
import {
  patchWebSearchProviderSetting,
  publicWebSearchSettings,
  readWebSearchSettings,
  resolveWebSearchCredential,
} from '../src/hadamard/search/webSearchSettings.js';
import { OpenaiModelApi } from '../src/hadamard/provider/openai-model-api.js';
import { HadamardModelApi } from '../src/hadamard/runtime/hadamardModelApi.js';

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.TAVILY_API_KEY;
  delete process.env.EXA_API_KEY;
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function toolContext(web?: ModelApi['web']): ToolExecutionContext {
  return {
    runId: 'run-1',
    cwd: process.cwd(),
    metadata: {},
    prompt: 'search',
    iteration: 1,
    modelApi: web ? ({ web } as unknown as ModelApi) : undefined,
  } as unknown as ToolExecutionContext;
}

describe('web search settings', () => {
  it('reads legacy managed plugin settings and patches them into webSearch with secret clearing', () => {
    const raw: Record<string, unknown> = {
      managedPlugins: { tavily: { enabled: true, apiKey: 'old-key' } },
    };
    expect(readWebSearchSettings(raw).tavily).toMatchObject({ enabled: true, apiKey: 'old-key' });
    const publicState = publicWebSearchSettings(raw);
    expect(publicState.tavily).toMatchObject({ enabled: true, apiKeyConfigured: true, credentialSource: 'settings' });
    expect(JSON.stringify(publicState)).not.toContain('old-key');

    patchWebSearchProviderSetting(raw, 'tavily', { enabled: true, apiKey: 'new-key' });
    expect(raw.managedPlugins).toBeUndefined();
    expect((raw.webSearch as { tavily: unknown }).tavily).toMatchObject({ enabled: true, apiKey: 'new-key' });
    patchWebSearchProviderSetting(raw, 'tavily', { clearSecret: true });
    expect((raw.webSearch as { tavily: { apiKey?: string } }).tavily.apiKey).toBeUndefined();
  });

  it('prefers explicit credentials, then environment variables', () => {
    expect(resolveWebSearchCredential('tavily', 'explicit')).toBe('explicit');
    process.env.EXA_API_KEY = 'env-exa';
    expect(resolveWebSearchCredential('exa', undefined)).toBe('env-exa');
    process.env.TAVILY_API_KEY = 'env-tavily';
    expect(resolveWebSearchCredential('tavily', undefined)).toBe('env-tavily');
    expect(resolveWebSearchCredential('tavily', 'explicit-over-env')).toBe('explicit-over-env');
  });
});

describe('provider native web search', () => {
  it('calls DeepSeek Search and Fetch APIs with the provider key', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/v1/tools/search')) {
        return jsonResponse({ results: [{ title: 'DeepSeek result', url: 'https://ds.example', summary: 'summary text' }] });
      }
      return jsonResponse({ content: '# Page content' });
    });
    vi.stubGlobal('fetch', fetchMock);
    const search = await searchDeepSeekWeb('deepseek v5', 3, {
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'ds-key',
    });
    expect(search.isError).toBeFalsy();
    expect(search.results[0]).toEqual({
      title: 'DeepSeek result',
      url: 'https://ds.example',
      snippet: 'summary text',
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/tools/search');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer ds-key');
    expect(JSON.parse(String(init.body))).toMatchObject({ query: 'deepseek v5', count: 3 });

    const fetched = await fetchDeepSeekWeb('https://ds.example/page', {
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'ds-key',
    });
    expect(fetched.isError).toBeFalsy();
    expect(fetched.content).toBe('# Page content');
  });

  it('uses Anthropic/MiniMax server web_search tool and handles pause_turn continuation', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const body = JSON.parse(String((fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit])[1].body)) as {
        messages: unknown[];
      };
      if (body.messages.length === 1) {
        return jsonResponse({
          stop_reason: 'pause_turn',
          content: [{ type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'q' } }],
        });
      }
      return jsonResponse({
        stop_reason: 'end_turn',
        content: [
          {
            type: 'web_search_tool_result',
            content: [{ title: 'MiniMax result', url: 'https://mm.example', snippet: 'mm snippet' }],
          },
        ],
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const minimax = await searchWithAnthropicServerTool('latest news', 2, {
      baseURL: 'https://api.minimaxi.com/v1',
      apiKey: 'mm-key',
      model: 'MiniMax-M4',
    });
    expect(minimax.isError).toBeFalsy();
    expect(minimax.results[0]?.url).toBe('https://mm.example');
    const firstUrl = String((fetchMock.mock.calls[0] as unknown as [string])[0]);
    expect(firstUrl).toBe('https://api.minimaxi.com/anthropic/v1/messages');
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as {
      tools?: Array<{ type?: string; name?: string }>;
      tool_choice?: unknown;
    };
    expect(firstBody.tools).toEqual([{ type: 'web_search_20250305', name: 'web_search' }]);
    expect(firstBody.tool_choice).toBeUndefined();
  });

  it('parses OpenAI Responses web_search citations', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({
      output: [
        {
          type: 'message',
          content: [{
            type: 'output_text',
            text: 'Answer text',
            annotations: [{ type: 'url_citation', url: 'https://openai.example', title: 'OpenAI result' }],
          }],
        },
      ],
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await searchWithOpenAIResponses('query', 2, {
      baseURL: 'https://api.openai.com/v1',
      apiKey: 'oa-key',
      model: 'gpt-test',
    });
    expect(result.isError).toBeFalsy();
    expect(result.results[0]).toMatchObject({ title: 'OpenAI result', url: 'https://openai.example' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(JSON.parse(String(init.body)).tools).toEqual([{ type: 'web_search' }]);
  });
});

describe('WebSearch backend priority', () => {
  it('prefers provider-native search over fallbacks and DuckDuckGo', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const nativeSearch = vi.fn(async () => ({
      results: [{ title: 'native', url: 'https://native.example', snippet: 'native snippet' }],
      providerLabel: 'fake',
    }));
    const tools = createHadamardWebTools({
      webSearch: { fallbacks: { tavily: { enabled: true, apiKey: 'tavily-key', timeoutMs: 1_000 }, exa: { enabled: true, apiKey: 'exa-key', timeoutMs: 1_000 } } },
    });
    const searchTool = tools.find(entry => entry.name === 'WebSearch')!;
    const result = await searchTool.execute({ query: 'native query', limit: 2 }, toolContext({
      providerLabel: 'fake',
      search: nativeSearch,
    }));
    expect((result as { results: Array<{ url: string }> }).results[0]?.url).toBe('https://native.example');
    expect(nativeSearch).toHaveBeenCalledWith('native query', 2, undefined);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('falls back from native to Tavily, then Exa', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).includes('api.tavily.com')) {
        return jsonResponse({}, 500);
      }
      if (String(url).includes('api.exa.ai')) {
        return jsonResponse({ results: [{ title: 'Exa hit', url: 'https://exa.example', highlights: ['exa snippet'] }] });
      }
      throw new Error('unexpected URL ' + String(url));
    });
    vi.stubGlobal('fetch', fetchMock);
    const tools = createHadamardWebTools({
      webSearch: { fallbacks: { tavily: { enabled: true, apiKey: 'tavily-key', timeoutMs: 1_000 }, exa: { enabled: true, apiKey: 'exa-key', timeoutMs: 1_000 } } },
    });
    const searchTool = tools.find(entry => entry.name === 'WebSearch')!;
    const result = await searchTool.execute({ query: 'fallback query', limit: 2 }, toolContext({
      providerLabel: 'failing',
      search: async () => ({ results: [], isError: true, error: 'provider failed' }),
    }));
    expect((result as { results: Array<{ title: string; url: string }> }).results[0]).toMatchObject({
      title: 'Exa hit',
      url: 'https://exa.example',
    });
    expect(fetchMock.mock.calls.map(call => String(call[0]))).toEqual([
      'https://api.tavily.com/search',
      'https://api.exa.ai/search',
    ]);
  });

  it('WebFetch prefers provider-native fetch content when available', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const tools = createHadamardWebTools();
    const fetchTool = tools.find(entry => entry.name === 'WebFetch')!;
    const result = await fetchTool.execute({ url: 'https://example.com' }, toolContext({
      providerLabel: 'fake',
      search: async () => ({ results: [] }),
      fetch: async () => ({ url: 'https://example.com', content: 'Native markdown', contentLength: 14 }),
    }));
    expect((result as { content: string }).content).toBe('Native markdown');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('model adapter server search injection', () => {
  it('injects DeepSeek web search server tool into Chat Completions for deepseek-flash', async () => {
    let captured: Record<string, unknown> | undefined;
    const client = {
      chat: {
        completions: {
          create: async (body: Record<string, unknown>) => {
            captured = body;
            return {
              id: 'chatcmpl',
              object: 'chat.completion',
              created: 1,
              model: String(body.model),
              choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
            };
          },
          stream: () => { throw new Error('unused'); },
        },
      },
    } as unknown as ConstructorParameters<typeof OpenaiModelApi>[0];
    const api = new OpenaiModelApi(client, {
      provider: 'openai',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'ds-key',
      model: 'deepseek-flash',
    });
    await api.createMessage({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 32,
      tools: [],
    });
    expect((captured?.tools as Array<Record<string, unknown>>).some(tool => tool.type === 'deepseek_web_search')).toBe(true);
    expect(api.web?.providerLabel).toBe('DeepSeek Search');
  });

  it('omits strict on function tools when DeepSeek server web search is injected', async () => {
    let captured: Record<string, unknown> | undefined;
    const client = {
      chat: {
        completions: {
          create: async (body: Record<string, unknown>) => {
            captured = body;
            return {
              id: 'chatcmpl',
              object: 'chat.completion',
              created: 1,
              model: String(body.model),
              choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
            };
          },
          stream: () => { throw new Error('unused'); },
        },
      },
    } as unknown as ConstructorParameters<typeof OpenaiModelApi>[0];
    const api = new OpenaiModelApi(client, {
      provider: 'openai',
      baseURL: 'https://api.deepseek.com/v1',
      apiKey: 'ds-key',
      model: 'deepseek-flash',
    });
    await api.createMessage({
      model: 'deepseek-flash',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 32,
      tools: [{ name: 'Read', description: 'Read files', input_schema: { type: 'object', properties: {} }, strict: true }],
    });
    const tools = captured?.tools as Array<Record<string, any>>;
    expect(tools.some(tool => tool.type === 'deepseek_web_search')).toBe(true);
    const read = tools.find(tool => tool.function?.name === 'Read');
    expect(read?.function?.strict).toBeUndefined();
  });

  it('injects Anthropic tools web_search only for official Anthropic base URLs', async () => {
    const makeClient = (captured: { body?: Record<string, unknown> }) => ({
      messages: {
        create: async (body: Record<string, unknown>) => {
          captured.body = body;
          return {
            id: 'msg', type: 'message', role: 'assistant', model: 'claude-test',
            content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', stop_sequence: null,
            usage: { input_tokens: 1, output_tokens: 1 },
          };
        },
        stream: () => { throw new Error('unused'); },
      },
    }) as unknown as ConstructorParameters<typeof HadamardModelApi>[0];
    const official: { body?: Record<string, unknown> } = {};
    const api = new HadamardModelApi(makeClient(official), {
      provider: 'anthropic',
      baseURL: 'https://api.anthropic.com',
      apiKey: 'anth-key',
      model: 'claude-test',
    });
    await api.createMessage({
      model: 'claude-test',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 32,
      tools: [],
    });
    expect((official.body?.tools as Array<Record<string, unknown>>).some(tool => tool.type === 'web_search_20250305')).toBe(true);

    const gateway: { body?: Record<string, unknown> } = {};
    const customApi = new HadamardModelApi(makeClient(gateway), {
      provider: 'anthropic',
      baseURL: 'https://gateway.example.com/v1',
      apiKey: 'gw-key',
      model: 'custom-model',
    });
    await customApi.createMessage({
      model: 'custom-model',
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 32,
      tools: [],
    });
    expect(gateway.body?.tools).toEqual([]);
  });
});
