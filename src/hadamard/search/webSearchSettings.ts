import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

import type {
  HadamardWebSearchSettings,
  WebSearchProviderConfig,
  WebSearchProviderPublicState,
  WebSearchPublicSettings,
} from '../../types.js';

export type WebSearchProviderId = 'tavily' | 'exa';
export const WEB_SEARCH_PROVIDER_IDS: readonly WebSearchProviderId[] = ['tavily', 'exa'] as const;
export const DEFAULT_WEB_SEARCH_TIMEOUT_MS = 30_000;
export const WEB_SEARCH_PRIORITY = ['provider-native', 'tavily', 'exa', 'duckduckgo'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readProviderEntry(raw: Record<string, unknown> | null | undefined, id: WebSearchProviderId): Record<string, unknown> {
  const source = isRecord(raw) ? raw : {};
  const modern = isRecord(source.webSearch) && isRecord(source.webSearch[id])
    ? source.webSearch[id]
    : undefined;
  if (modern) return modern;
  const legacy = isRecord(source.managedPlugins) && isRecord(source.managedPlugins[id])
    ? source.managedPlugins[id]
    : undefined;
  return legacy ?? {};
}

function normalizeProviderConfig(entry: Record<string, unknown>): WebSearchProviderConfig {
  const apiKey = typeof entry.apiKey === 'string' && entry.apiKey.trim()
    ? entry.apiKey.trim()
    : undefined;
  const timeoutMs = typeof entry.timeoutMs === 'number'
    && Number.isFinite(entry.timeoutMs)
    && entry.timeoutMs > 0
    ? Math.min(180_000, Math.trunc(entry.timeoutMs))
    : DEFAULT_WEB_SEARCH_TIMEOUT_MS;
  return {
    enabled: entry.enabled === true,
    ...(apiKey ? { apiKey } : {}),
    timeoutMs,
  };
}

export function readWebSearchSettings(raw: Record<string, unknown> | null | undefined): HadamardWebSearchSettings {
  return {
    tavily: normalizeProviderConfig(readProviderEntry(raw, 'tavily')),
    exa: normalizeProviderConfig(readProviderEntry(raw, 'exa')),
  };
}

export interface WebSearchProviderPatch {
  enabled?: boolean;
  apiKey?: string;
  clearSecret?: boolean;
  timeoutMs?: number;
}

export function patchWebSearchProviderSetting(
  raw: Record<string, unknown>,
  provider: WebSearchProviderId,
  patch: WebSearchProviderPatch,
): void {
  if (!WEB_SEARCH_PROVIDER_IDS.includes(provider)) {
    throw new Error(`Unknown web search provider: ${String(provider)}`);
  }
  const current = readWebSearchSettings(raw);
  const next: HadamardWebSearchSettings = {
    tavily: { ...current.tavily },
    exa: { ...current.exa },
  };
  const entry = next[provider];
  if (typeof patch.enabled === 'boolean') entry.enabled = patch.enabled;
  if (typeof patch.timeoutMs === 'number' && Number.isFinite(patch.timeoutMs) && patch.timeoutMs > 0) {
    entry.timeoutMs = Math.min(180_000, Math.trunc(patch.timeoutMs));
  }
  if (patch.clearSecret === true) {
    delete entry.apiKey;
  } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    entry.apiKey = patch.apiKey.trim();
  }
  raw.webSearch = {
    tavily: {
      enabled: next.tavily.enabled,
      ...(next.tavily.apiKey ? { apiKey: next.tavily.apiKey } : {}),
      timeoutMs: next.tavily.timeoutMs ?? DEFAULT_WEB_SEARCH_TIMEOUT_MS,
    },
    exa: {
      enabled: next.exa.enabled,
      ...(next.exa.apiKey ? { apiKey: next.exa.apiKey } : {}),
      timeoutMs: next.exa.timeoutMs ?? DEFAULT_WEB_SEARCH_TIMEOUT_MS,
    },
  };
  if (isRecord(raw.managedPlugins)) {
    const legacy = { ...raw.managedPlugins };
    delete legacy.tavily;
    delete legacy.exa;
    if (Object.keys(legacy).length === 0) delete raw.managedPlugins;
    else raw.managedPlugins = legacy;
  }
}

function readCredentialFromConfigFile(provider: WebSearchProviderId): string | undefined {
  try {
    const filePath = path.join(homedir(), provider === 'tavily' ? '.tavily' : '.exa', 'config.json');
    if (!existsSync(filePath)) return undefined;
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as { api_key?: unknown; apiKey?: unknown };
    const key = typeof parsed.api_key === 'string'
      ? parsed.api_key.trim()
      : typeof parsed.apiKey === 'string'
        ? parsed.apiKey.trim()
        : '';
    return key || undefined;
  } catch {
    return undefined;
  }
}

export function webSearchCredentialSource(
  provider: WebSearchProviderId,
  explicit?: string,
): WebSearchProviderPublicState['credentialSource'] {
  if (explicit?.trim()) return 'settings';
  const envKey = provider === 'tavily' ? process.env.TAVILY_API_KEY : process.env.EXA_API_KEY;
  if (envKey?.trim()) return 'environment';
  if (readCredentialFromConfigFile(provider)) return 'configFile';
  return 'none';
}

export function resolveWebSearchCredential(
  provider: WebSearchProviderId,
  explicit?: string,
): string | undefined {
  const explicitKey = explicit?.trim();
  if (explicitKey) return explicitKey;
  const envKey = provider === 'tavily' ? process.env.TAVILY_API_KEY : process.env.EXA_API_KEY;
  if (envKey?.trim()) return envKey.trim();
  return readCredentialFromConfigFile(provider);
}

export function publicWebSearchSettings(raw: Record<string, unknown> | null | undefined): WebSearchPublicSettings {
  const settings = readWebSearchSettings(raw);
  const stateFor = (id: WebSearchProviderId): WebSearchProviderPublicState => {
    const entry = settings[id];
    const source = webSearchCredentialSource(id, entry.apiKey);
    return {
      enabled: entry.enabled,
      apiKeyConfigured: source !== 'none',
      credentialSource: source,
      timeoutMs: entry.timeoutMs ?? DEFAULT_WEB_SEARCH_TIMEOUT_MS,
    };
  };
  return {
    tavily: stateFor('tavily'),
    exa: stateFor('exa'),
    priority: [...WEB_SEARCH_PRIORITY],
  };
}
