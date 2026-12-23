import type {
  ModelWebFetchResponse,
  ModelWebSearchResponse,
  ModelWebSearchResult,
} from '../../types.js';
import {
  DEFAULT_WEB_SEARCH_TIMEOUT_MS,
  resolveWebSearchCredential,
} from './webSearchSettings.js';

export type NativeWebProviderKind = 'deepseek' | 'minimax' | 'openai' | 'anthropic' | 'unknown';

export interface ProviderWebContext {
  provider?: 'anthropic' | 'openai';
  baseURL?: string;
  apiKey?: string;
  authToken?: string;
  model?: string;
  timeoutMs?: number;
}

export function classifyWebProviderHost(baseURL?: string): NativeWebProviderKind {
  try {
    const host = new URL(baseURL || '').hostname.toLowerCase();
    if (host === 'api.deepseek.com' || host.endsWith('.deepseek.com')) return 'deepseek';
    if (host.includes('minimax')) return 'minimax';
    if (host === 'api.openai.com' || host.endsWith('.openai.com')) return 'openai';
    if (host === 'api.anthropic.com' || host.endsWith('.anthropic.com')) return 'anthropic';
  } catch {
    // Unparseable or absent base URL: no provider-native capability.
  }
  return 'unknown';
}

function bearerToken(context: ProviderWebContext): string {
  return context.apiKey?.trim() || context.authToken?.trim() || '';
}

function requestSignal(signal: AbortSignal | undefined, timeoutMs = DEFAULT_WEB_SEARCH_TIMEOUT_MS): AbortSignal {
  const timeout = AbortSignal.timeout(Math.max(1_000, timeoutMs));
  if (!signal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return signal;
}

function errorResponse(message: string): ModelWebSearchResponse {
  return { results: [], isError: true, error: message };
}

function dedupeResults(results: ModelWebSearchResult[], limit: number): ModelWebSearchResult[] {
  const seen = new Set<string>();
  const out: ModelWebSearchResult[] = [];
  for (const item of results) {
    const url = item.url?.trim();
    const title = (item.title || url || '').trim();
    if (!url || !title || seen.has(url)) continue;
    seen.add(url);
    out.push({
      title,
      url,
      snippet: String(item.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 500),
    });
    if (out.length >= limit) break;
  }
  return out;
}

function deepSeekOrigin(baseURL?: string): string {
  try {
    const parsed = new URL(baseURL || 'https://api.deepseek.com');
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return 'https://api.deepseek.com';
  }
}

export async function searchDeepSeekWeb(
  query: string,
  limit: number,
  context: ProviderWebContext & { signal?: AbortSignal },
): Promise<ModelWebSearchResponse> {
  const apiKey = bearerToken(context);
  if (!apiKey) return errorResponse('DeepSeek API key is not configured.');
  try {
    const response = await fetch(`${deepSeekOrigin(context.baseURL)}/v1/tools/search`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        count: Math.max(1, Math.min(50, limit)),
        need_content: false,
      }),
      signal: requestSignal(context.signal, context.timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return errorResponse(`DeepSeek search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    const data = await response.json() as {
      results?: Array<Record<string, unknown>>;
    };
    const mapped = (Array.isArray(data.results) ? data.results : []).map(item => ({
      title: String(item.title ?? item.url ?? item.link ?? ''),
      url: String(item.url ?? item.link ?? ''),
      snippet: String(item.summary ?? item.snippet ?? item.content ?? item.text ?? ''),
    }));
    const results = dedupeResults(mapped, limit);
    if (results.length === 0) return errorResponse('DeepSeek search returned no results.');
    return { results, providerLabel: 'DeepSeek Search' };
  } catch (error) {
    return errorResponse(`DeepSeek search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function fetchDeepSeekWeb(
  url: string,
  context: ProviderWebContext & { signal?: AbortSignal },
): Promise<ModelWebFetchResponse> {
  const apiKey = bearerToken(context);
  if (!apiKey) return { content: '', isError: true, error: 'DeepSeek API key is not configured.' };
  try {
    const response = await fetch(`${deepSeekOrigin(context.baseURL)}/v1/tools/fetch`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ url }),
      signal: requestSignal(context.signal, context.timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return { url, content: '', isError: true, error: `DeepSeek fetch failed: HTTP ${response.status} ${detail.slice(0, 200)}` };
    }
    const data = await response.json() as Record<string, unknown>;
    const nested = typeof data.data === 'object' && data.data !== null ? data.data as Record<string, unknown> : undefined;
    const content = [data.content, data.markdown, data.text, nested?.content, nested?.markdown]
      .find((value): value is string => typeof value === 'string' && value.trim().length > 0) ?? '';
    if (!content) return { url, content: '', isError: true, error: 'DeepSeek fetch returned no content.' };
    return { url, content, contentLength: content.length };
  } catch (error) {
    return { url, content: '', isError: true, error: `DeepSeek fetch failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

function anthropicMessagesUrl(baseURL: string | undefined, kind: NativeWebProviderKind): string {
  let raw = (baseURL || 'https://api.anthropic.com').replace(/\/+$/u, '');
  if (kind === 'minimax') {
    if (/\/anthropic\/v1\/messages$/iu.test(raw)) return raw;
    if (/\/anthropic$/iu.test(raw)) return `${raw}/v1/messages`;
    try {
      const parsed = new URL(raw);
      return `${parsed.protocol}//${parsed.host}/anthropic/v1/messages`;
    } catch {
      // Fall through to generic normalization.
    }
  }
  if (/\/v1\/messages$/iu.test(raw)) return raw;
  if (/\/v1$/iu.test(raw)) return `${raw}/messages`;
  if (/\/anthropic$/iu.test(raw)) return `${raw}/v1/messages`;
  return `${raw}/v1/messages`;
}

function extractAnthropicWebResults(payload: Record<string, unknown>, limit: number): ModelWebSearchResult[] {
  const results: ModelWebSearchResult[] = [];
  const content = Array.isArray(payload.content) ? payload.content : [];
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    const record = block as Record<string, unknown>;
    if (record.type === 'web_search_tool_result' && Array.isArray(record.content)) {
      for (const hit of record.content) {
        if (!hit || typeof hit !== 'object') continue;
        const item = hit as Record<string, unknown>;
        results.push({
          title: String(item.title ?? item.url ?? ''),
          url: String(item.url ?? ''),
          snippet: String(item.snippet ?? item.text ?? item.content ?? item.page_age ?? ''),
        });
      }
    }
    if (record.type === 'text' && Array.isArray(record.citations)) {
      for (const citation of record.citations) {
        if (!citation || typeof citation !== 'object') continue;
        const item = citation as Record<string, unknown>;
        results.push({
          title: String(item.title ?? item.url ?? ''),
          url: String(item.url ?? ''),
          snippet: String(item.cited_text ?? item.text ?? record.text ?? ''),
        });
      }
    }
  }
  return dedupeResults(results, limit);
}

export async function searchWithAnthropicServerTool(
  query: string,
  limit: number,
  context: ProviderWebContext & { signal?: AbortSignal },
): Promise<ModelWebSearchResponse> {
  const apiKey = bearerToken(context);
  if (!apiKey) return errorResponse('Provider API key is not configured.');
  if (!context.model?.trim()) return errorResponse('Provider model is not configured.');
  const kind = classifyWebProviderHost(context.baseURL);
  const url = anthropicMessagesUrl(context.baseURL, kind);
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    'anthropic-version': '2023-06-01',
    'x-api-key': apiKey,
    authorization: `Bearer ${apiKey}`,
  };
  const tool = { type: 'web_search_20250305', name: 'web_search' };
  const body: Record<string, unknown> = {
    model: context.model.trim(),
    max_tokens: 4096,
    system: 'You are an assistant for performing a web search tool use.',
    messages: [{ role: 'user', content: `Perform a web search for the query: ${query}` }],
    tools: [tool],
  };
  if (kind !== 'minimax') body.tool_choice = { type: 'tool', name: 'web_search' };
  try {
    const signal = requestSignal(context.signal, context.timeoutMs);
    let response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return errorResponse(`Server web search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    let payload = await response.json() as Record<string, unknown>;
    let results = extractAnthropicWebResults(payload, limit);
    if (results.length === 0 && payload.stop_reason === 'pause_turn' && Array.isArray(payload.content)) {
      const followUp = {
        ...body,
        messages: [
          ...(body.messages as Array<Record<string, unknown>>),
          { role: 'assistant', content: payload.content },
        ],
      };
      response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(followUp), signal });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        return errorResponse(`Server web search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
      }
      payload = await response.json() as Record<string, unknown>;
      results = extractAnthropicWebResults(payload, limit);
    }
    if (results.length === 0) return errorResponse('Server web search returned no results.');
    const label = kind === 'minimax' ? 'MiniMax web_search' : kind === 'anthropic' ? 'Anthropic web_search' : 'Provider web_search';
    return { results, providerLabel: label };
  } catch (error) {
    return errorResponse(`Server web search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function openaiResponsesUrl(baseURL?: string): string {
  let raw = (baseURL || 'https://api.openai.com/v1').replace(/\/+$/u, '');
  if (/\/responses$/iu.test(raw)) return raw;
  if (/\/v\d+$/iu.test(raw)) return `${raw}/responses`;
  return `${raw}/v1/responses`;
}

export async function searchWithOpenAIResponses(
  query: string,
  limit: number,
  context: ProviderWebContext & { signal?: AbortSignal },
): Promise<ModelWebSearchResponse> {
  const apiKey = bearerToken(context);
  if (!apiKey) return errorResponse('OpenAI API key is not configured.');
  if (!context.model?.trim()) return errorResponse('OpenAI model is not configured.');
  try {
    const response = await fetch(openaiResponsesUrl(context.baseURL), {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: context.model.trim(),
        input: `Search the web for: ${query}`,
        tools: [{ type: 'web_search' }],
        max_output_tokens: 1200,
      }),
      signal: requestSignal(context.signal, context.timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return errorResponse(`OpenAI web search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    const data = await response.json() as Record<string, unknown>;
    const results: ModelWebSearchResult[] = [];
    const output = Array.isArray(data.output) ? data.output : [];
    for (const item of output) {
      if (!item || typeof item !== 'object') continue;
      const record = item as Record<string, unknown>;
      const parts = Array.isArray(record.content) ? record.content : [];
      for (const part of parts) {
        if (!part || typeof part !== 'object') continue;
        const partRecord = part as Record<string, unknown>;
        const text = typeof partRecord.text === 'string' ? partRecord.text : '';
        const annotations = Array.isArray(partRecord.annotations) ? partRecord.annotations : [];
        for (const annotation of annotations) {
          if (!annotation || typeof annotation !== 'object') continue;
          const ann = annotation as Record<string, unknown>;
          if (typeof ann.url === 'string' && ann.url.trim()) {
            results.push({
              title: String(ann.title ?? ann.url),
              url: ann.url,
              snippet: String(ann.cited_text ?? text),
            });
          }
        }
      }
    }
    const deduped = dedupeResults(results, limit);
    if (deduped.length === 0) return errorResponse('OpenAI web search returned no citations.');
    return { results: deduped, providerLabel: 'OpenAI web_search' };
  } catch (error) {
    return errorResponse(`OpenAI web search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function searchTavilyWeb(
  query: string,
  limit: number,
  options: { apiKey?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ModelWebSearchResponse> {
  const apiKey = resolveWebSearchCredential('tavily', options.apiKey);
  if (!apiKey) return errorResponse('Tavily API key is not configured.');
  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        topic: 'general',
        max_results: Math.max(1, Math.min(20, limit)),
        include_answer: false,
        include_raw_content: false,
      }),
      signal: requestSignal(options.signal, options.timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return errorResponse(`Tavily search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    const data = await response.json() as { results?: Array<Record<string, unknown>> };
    const mapped = (Array.isArray(data.results) ? data.results : []).map(item => ({
      title: String(item.title ?? item.url ?? ''),
      url: String(item.url ?? ''),
      snippet: String(item.content ?? item.snippet ?? ''),
    }));
    const results = dedupeResults(mapped, limit);
    if (results.length === 0) return errorResponse('Tavily search returned no results.');
    return { results, providerLabel: 'Tavily' };
  } catch (error) {
    return errorResponse(`Tavily search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function searchExaWeb(
  query: string,
  limit: number,
  options: { apiKey?: string; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<ModelWebSearchResponse> {
  const apiKey = resolveWebSearchCredential('exa', options.apiKey);
  if (!apiKey) return errorResponse('Exa API key is not configured.');
  try {
    const response = await fetch('https://api.exa.ai/search', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        type: 'auto',
        numResults: Math.max(1, Math.min(25, limit)),
        contents: { highlights: true },
      }),
      signal: requestSignal(options.signal, options.timeoutMs),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      return errorResponse(`Exa search failed: HTTP ${response.status} ${detail.slice(0, 200)}`);
    }
    const data = await response.json() as { results?: Array<Record<string, unknown>> };
    const mapped = (Array.isArray(data.results) ? data.results : []).map(item => {
      const highlights = Array.isArray(item.highlights) ? item.highlights.filter(value => typeof value === 'string') : [];
      return {
        title: String(item.title ?? item.url ?? ''),
        url: String(item.url ?? item.id ?? ''),
        snippet: String(item.summary ?? highlights.join(' | ') ?? item.text ?? ''),
      };
    });
    const results = dedupeResults(mapped, limit);
    if (results.length === 0) return errorResponse('Exa search returned no results.');
    return { results, providerLabel: 'Exa' };
  } catch (error) {
    return errorResponse(`Exa search failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}
