import HadamardProviderClient from '../provider/client.js';

import type { ResolvedProviderRetryPolicy } from '../provider/retryPolicy.js';
import type {
  ModelApi,
  ModelRequest,
  ModelStreamHandle,
  ModelWebCapability,
  ResolvedRuntimeConfig,
} from '../../types.js';
import {
  classifyWebProviderHost,
  fetchDeepSeekWeb,
  searchDeepSeekWeb,
  searchWithAnthropicServerTool,
  type ProviderWebContext,
} from '../search/providerWeb.js';

export interface HadamardModelApiWebOptions extends ProviderWebContext {}

export class HadamardModelApi implements ModelApi {
  readonly web?: ModelWebCapability;

  constructor(
    private readonly client: HadamardProviderClient,
    private readonly webOptions: HadamardModelApiWebOptions = {},
  ) {
    const kind = classifyWebProviderHost(webOptions.baseURL ?? 'https://api.anthropic.com');
    if (kind === 'deepseek') {
      this.web = {
        providerLabel: 'DeepSeek Search',
        search: (query, limit, signal) => searchDeepSeekWeb(query, limit, { ...webOptions, signal }),
        fetch: (url, _prompt, signal) => fetchDeepSeekWeb(url, { ...webOptions, signal }),
      };
    } else if (kind === 'anthropic' || kind === 'minimax') {
      this.web = {
        providerLabel: kind === 'minimax' ? 'MiniMax web_search' : 'Anthropic web_search',
        search: (query, limit, signal) => searchWithAnthropicServerTool(query, limit, {
          ...webOptions,
          provider: 'anthropic',
          signal,
        }),
      };
    }
  }

  async createMessage(request: ModelRequest) {
    const { signal, effort, ...body } = request;
    const withNative = this.withNativeServerTools(body);
    return this.client.messages.create(
      {
        ...withCachedSystemPrompt(withNative),
        ...(effort ? { output_config: { effort } } : {}),
      },
      signal || effort
        ? {
            signal,
            ...(effort ? { betas: ['effort-2025-11-24'] } : {}),
          }
        : undefined,
    );
  }

  streamMessage(request: ModelRequest): ModelStreamHandle {
    const { signal, effort, ...body } = request;
    const withNative = this.withNativeServerTools(body);
    return this.client.messages.stream(
      {
        ...withCachedSystemPrompt(withNative),
        ...(effort ? { output_config: { effort } } : {}),
      },
      signal || effort
        ? {
            signal,
            ...(effort ? { betas: ['effort-2025-11-24'] } : {}),
          }
        : undefined,
    );
  }

  private withNativeServerTools(
    body: Omit<ModelRequest, 'signal' | 'effort'>,
  ): Omit<ModelRequest, 'signal' | 'effort'> {
    const baseURL = this.webOptions.baseURL ?? 'https://api.anthropic.com';
    const kind = classifyWebProviderHost(baseURL);
    let serverTool: Record<string, unknown> | undefined;
    if (kind === 'anthropic') {
      serverTool = { type: 'web_search_20250305', name: 'web_search' };
    } else if (kind === 'minimax' && /\/anthropic(\/|$)/iu.test(baseURL)) {
      serverTool = { type: 'web_search_20250305', name: 'web_search' };
    } else if (kind === 'deepseek' && /\/anthropic(\/|$)/iu.test(baseURL)) {
      serverTool = { type: 'deepseek_web_search', name: 'deepseek_web_search' };
    }
    if (!serverTool) return body;
    const existing = Array.isArray(body.tools) ? body.tools : [];
    return {
      ...body,
      tools: [...existing, serverTool as unknown as (typeof existing)[number]],
    };
  }
}

function withCachedSystemPrompt(
  body: Omit<ModelRequest, 'signal' | 'effort'>,
): Omit<ModelRequest, 'signal' | 'effort' | 'system'> & { system?: string | unknown[] } {
  if (!body.system || !requestHasPromptCacheBreakpoint(body)) {
    return body;
  }
  return {
    ...body,
    system: [
      { type: 'text', text: body.system, cache_control: { type: 'ephemeral' } },
    ],
  };
}

function requestHasPromptCacheBreakpoint(
  body: Omit<ModelRequest, 'signal' | 'effort'>,
): boolean {
  return JSON.stringify({ tools: body.tools, messages: body.messages }).includes('cache_control');
}

export function createHadamardModelApi(
  config: ResolvedRuntimeConfig,
  retryPolicyOverride?: ResolvedProviderRetryPolicy,
): ModelApi {
  const client = new HadamardProviderClient({
    apiKey: config.apiKey ?? null,
    authToken: config.authToken ?? null,
    baseURL: config.baseURL ?? null,
    timeout: config.timeoutMs,
    maxRetries: config.maxRetries,
    resolvedRetryPolicy: retryPolicyOverride ?? config.retryPolicy,
  });
  return new HadamardModelApi(client, {
    provider: 'anthropic',
    baseURL: config.baseURL ?? 'https://api.anthropic.com',
    apiKey: config.apiKey,
    authToken: config.authToken,
    model: config.model,
    timeoutMs: config.timeoutMs,
  });
}
