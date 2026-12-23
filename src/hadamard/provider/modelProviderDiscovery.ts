import {
  getModelProviderPreset,
  type ModelProviderAccountCapability,
  type ModelProviderModel,
  type ModelProviderPreset,
} from './modelProviderPresets.js';

const DEFAULT_TIMEOUT_MS = 10_000;

export type ModelProviderErrorKind = 'invalid-request' | 'upstream';

/** Errors created here contain only fixed, credential-free messages. */
export class ModelProviderError extends Error {
  constructor(
    message: string,
    readonly kind: ModelProviderErrorKind = 'upstream',
    readonly statusCode?: number,
  ) {
    super(message);
    this.name = 'ModelProviderError';
  }
}

export interface ModelProviderRequestOptions {
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  now?: () => Date;
}

export interface ModelProviderDiscoveryResult {
  source: 'remote' | 'fallback';
  fetchedAt: string;
  models: ModelProviderModel[];
  warning?: string;
}

export type ModelProviderBalanceAmount = string | number;

export interface DeepSeekAccountSnapshot {
  status: 'available';
  fetchedAt: string;
  is_available: boolean;
  currency: string;
  total: ModelProviderBalanceAmount;
  granted: ModelProviderBalanceAmount;
  topped_up: ModelProviderBalanceAmount;
}

export interface KimiAccountSnapshot {
  status: 'available';
  fetchedAt: string;
  available: ModelProviderBalanceAmount;
  voucher: ModelProviderBalanceAmount;
  cash: ModelProviderBalanceAmount;
}

export interface UnsupportedAccountSnapshot {
  status: 'unsupported';
  consoleUrl: string;
  message: string;
}

export type ModelProviderAccountSnapshot =
  | DeepSeekAccountSnapshot
  | KimiAccountSnapshot
  | UnsupportedAccountSnapshot;

interface UpstreamJson {
  status: number;
  payload?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function presetFor(providerId: string): ModelProviderPreset {
  const preset = getModelProviderPreset(providerId);
  if (!preset) throw new ModelProviderError('Unknown model provider.', 'invalid-request');
  return preset;
}

function requireApiKey(apiKey: string): string {
  const normalized = apiKey.trim();
  if (!normalized) throw new ModelProviderError('An API key is required.', 'invalid-request');
  return normalized;
}

function timestamp(options: ModelProviderRequestOptions): string {
  return (options.now?.() ?? new Date()).toISOString();
}

async function requestJson(
  preset: ModelProviderPreset,
  path: '/models' | '/user/balance' | '/users/me/balance',
  apiKey: string,
  options: ModelProviderRequestOptions,
): Promise<UpstreamJson> {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new ModelProviderError(`${preset.label} request failed: fetch is unavailable.`);
  }
  const abort = new AbortController();
  let timedOut = false;
  const timeoutMs = Number.isFinite(options.timeoutMs) && (options.timeoutMs ?? 0) > 0
    ? options.timeoutMs!
    : DEFAULT_TIMEOUT_MS;
  const timer = setTimeout(() => {
    timedOut = true;
    abort.abort();
  }, timeoutMs);
  try {
    const endpoint = preset.id === 'deepseek' && path === '/user/balance'
      ? new URL(path, preset.baseURL).href
      : `${preset.baseURL}${path}`;
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${apiKey}`,
      },
      redirect: 'error',
      signal: abort.signal,
    });
    if (response.status === 404 || response.status === 405) {
      return { status: response.status };
    }
    if (!response.ok) {
      throw new ModelProviderError(
        `${preset.label} request failed with HTTP ${response.status}.`,
        'upstream',
        response.status,
      );
    }
    return { status: response.status, payload: await response.json() as unknown };
  } catch (error) {
    if (error instanceof ModelProviderError) throw error;
    throw new ModelProviderError(timedOut
      ? `${preset.label} request timed out.`
      : `${preset.label} request failed.`);
  } finally {
    clearTimeout(timer);
  }
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}

function numberField(
  item: Record<string, unknown>,
  camelName: string,
  snakeName: string,
): number | undefined {
  return positiveNumber(item[camelName]) ?? positiveNumber(item[snakeName]);
}

function normalizeModel(value: unknown): ModelProviderModel | undefined {
  if (typeof value === 'string') {
    const name = value.trim();
    return name ? { name } : undefined;
  }
  if (!isRecord(value)) return undefined;
  const rawName = typeof value.id === 'string' ? value.id : value.name;
  if (typeof rawName !== 'string' || !rawName.trim()) return undefined;
  const model: ModelProviderModel = { name: rawName.trim() };
  if (typeof value.context1M === 'boolean') model.context1M = value.context1M;
  const contextWindowTokens = numberField(value, 'contextWindowTokens', 'context_window_tokens')
    ?? positiveNumber(value.context_window);
  const maxContextWindowTokens = numberField(value, 'maxContextWindowTokens', 'max_context_window_tokens');
  const maxOutputTokens = numberField(value, 'maxOutputTokens', 'max_output_tokens');
  const effectiveContextWindowPercent = numberField(
    value,
    'effectiveContextWindowPercent',
    'effective_context_window_percent',
  );
  const autoCompactTokenLimit = numberField(value, 'autoCompactTokenLimit', 'auto_compact_token_limit');
  if (contextWindowTokens !== undefined) model.contextWindowTokens = contextWindowTokens;
  if (maxContextWindowTokens !== undefined) model.maxContextWindowTokens = maxContextWindowTokens;
  if (maxOutputTokens !== undefined) model.maxOutputTokens = maxOutputTokens;
  if (effectiveContextWindowPercent !== undefined) {
    model.effectiveContextWindowPercent = effectiveContextWindowPercent;
  }
  if (autoCompactTokenLimit !== undefined) model.autoCompactTokenLimit = autoCompactTokenLimit;
  if (value.modality === 'text' || value.modality === 'multimodal') {
    model.modality = value.modality;
  }
  if (Array.isArray(value.input_modalities) && value.input_modalities.includes('image')) {
    model.modality = 'multimodal';
  }
  return model;
}

function normalizeModels(payload: unknown): ModelProviderModel[] {
  if (!isRecord(payload)) throw new ModelProviderError('Model provider returned an invalid model list.');
  const entries = Array.isArray(payload.data)
    ? payload.data
    : Array.isArray(payload.models)
      ? payload.models
      : undefined;
  if (!entries) throw new ModelProviderError('Model provider returned an invalid model list.');
  return entries.flatMap((entry) => {
    const model = normalizeModel(entry);
    return model ? [model] : [];
  });
}

function fallbackModels(preset: ModelProviderPreset): ModelProviderModel[] {
  return preset.recommendedModels.map(model => ({ ...model }));
}

export async function discoverModelProviderModels(
  providerId: string,
  apiKey: string,
  options: ModelProviderRequestOptions = {},
): Promise<ModelProviderDiscoveryResult> {
  const preset = presetFor(providerId);
  const key = requireApiKey(apiKey);
  const result = await requestJson(preset, '/models', key, options);
  if (result.status === 404 || result.status === 405) {
    return {
      source: 'fallback',
      fetchedAt: timestamp(options),
      models: fallbackModels(preset),
      warning: `${preset.label} model discovery is unavailable (HTTP ${result.status}); using built-in recommendations.`,
    };
  }
  return {
    source: 'remote',
    fetchedAt: timestamp(options),
    models: normalizeModels(result.payload),
  };
}

function balanceAmount(value: unknown): ModelProviderBalanceAmount {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^-?\d+(?:\.\d+)?$/u.test(value.trim())) return value;
  throw new ModelProviderError('Model provider returned an invalid account snapshot.');
}

function unsupportedSnapshot(
  account: ModelProviderAccountCapability,
  consoleUrl: string,
): UnsupportedAccountSnapshot {
  return {
    status: 'unsupported',
    consoleUrl,
    message: `${account.description} No balance value is inferred or fabricated.`,
  };
}

async function deepSeekAccountSnapshot(
  preset: ModelProviderPreset,
  apiKey: string,
  options: ModelProviderRequestOptions,
): Promise<DeepSeekAccountSnapshot> {
  const result = await requestJson(preset, '/user/balance', apiKey, options);
  const payload = result.payload;
  if (!isRecord(payload) || typeof payload.is_available !== 'boolean' || !Array.isArray(payload.balance_infos)) {
    throw new ModelProviderError('DeepSeek returned an invalid account snapshot.');
  }
  const balance = payload.balance_infos.find(isRecord);
  if (!balance || typeof balance.currency !== 'string' || !balance.currency) {
    throw new ModelProviderError('DeepSeek returned an invalid account snapshot.');
  }
  return {
    status: 'available',
    fetchedAt: timestamp(options),
    is_available: payload.is_available,
    currency: balance.currency,
    total: balanceAmount(balance.total_balance),
    granted: balanceAmount(balance.granted_balance),
    topped_up: balanceAmount(balance.topped_up_balance),
  };
}

async function kimiAccountSnapshot(
  preset: ModelProviderPreset,
  apiKey: string,
  options: ModelProviderRequestOptions,
): Promise<KimiAccountSnapshot> {
  const result = await requestJson(preset, '/users/me/balance', apiKey, options);
  const payload = result.payload;
  if (!isRecord(payload) || !isRecord(payload.data)) {
    throw new ModelProviderError('Kimi returned an invalid account snapshot.');
  }
  return {
    status: 'available',
    fetchedAt: timestamp(options),
    available: balanceAmount(payload.data.available_balance),
    voucher: balanceAmount(payload.data.voucher_balance),
    cash: balanceAmount(payload.data.cash_balance),
  };
}

export async function fetchModelProviderAccountSnapshot(
  providerId: string,
  apiKey: string,
  options: ModelProviderRequestOptions = {},
): Promise<ModelProviderAccountSnapshot> {
  const preset = presetFor(providerId);
  if (preset.account.kind === 'console') {
    return unsupportedSnapshot(preset.account, preset.consoleUrl);
  }
  const key = requireApiKey(apiKey);
  if (preset.id === 'deepseek') return deepSeekAccountSnapshot(preset, key, options);
  if (preset.id === 'kimi') return kimiAccountSnapshot(preset, key, options);
  return unsupportedSnapshot(preset.account, preset.consoleUrl);
}
