import type { HcanvasSettings } from '../dataRoot.js';
import { readHcanvasSettings, updateHcanvasSettings } from '../dataRoot.js';
import { hcanvasAgentProviderPreset, HCANVAS_AGENT_PROVIDER_PRESETS } from './providerCatalog.js';
import { hasAgentApiKey, hcanvasAgentSecretRef, readAgentApiKey, saveAgentApiKey, clearAgentApiKey } from './credentials.js';
import { redactAuditText } from '../audit/sanitize.js';

export interface HcAgentProviderPublicConfig {
  providerId: string;
  baseUrl: string;
  model?: string;
  hasApiKey: boolean;
}
export interface HcAgentProviderSaveInput {
  providerId: string;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  clearApiKey?: boolean;
  loadModels?: boolean;
}
export interface HcAgentModelOption { id: string; label: string }

function url(value: unknown, fallback = ''): string {
  return (typeof value === 'string' && value.trim() ? value.trim() : fallback).replace(/\/+$/u, '');
}
function model(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 200) : undefined;
}
function providerId(value: unknown): string {
  return value === 'custom' || hcanvasAgentProviderPreset(value) ? String(value) : 'deepseek';
}
function baseUrl(input: { providerId: string; baseUrl?: string }): string {
  const value = url(input.baseUrl, hcanvasAgentProviderPreset(input.providerId)?.baseUrl || '');
  if (!/^https?:\/\//iu.test(value)) throw new Error('Provider base URL must start with http:// or https://.');
  return value;
}
function publicConfig(configured: HcanvasSettings['agentProvider'], hasApiKey: boolean): HcAgentProviderPublicConfig {
  const id = providerId(configured?.providerId);
  return {
    providerId: id,
    baseUrl: baseUrl({ providerId: id, baseUrl: configured?.baseUrl }),
    ...(model(configured?.model) ? { model: model(configured?.model) } : {}),
    hasApiKey,
  };
}

export async function readAgentProviderPublicConfig(): Promise<HcAgentProviderPublicConfig> {
  const configured = (await readHcanvasSettings()).agentProvider;
  const id = providerId(configured?.providerId);
  const endpoint = baseUrl({ providerId: id, baseUrl: configured?.baseUrl });
  return publicConfig(configured, await hasAgentApiKey(id, endpoint));
}
export async function resolveConfiguredAgentProvider(): Promise<{ baseUrl: string; apiKey: string; model: string; provider: 'openai' } | null> {
  const configured = (await readHcanvasSettings()).agentProvider;
  const id = providerId(configured?.providerId);
  const endpoint = baseUrl({ providerId: id, baseUrl: configured?.baseUrl });
  const selected = model(configured?.model);
  if (!selected) return null;
  return { baseUrl: endpoint, apiKey: await readAgentApiKey(id, endpoint) || '', model: selected, provider: 'openai' };
}
export async function fetchAgentProviderModels(input: { baseUrl: string; apiKey?: string }): Promise<HcAgentModelOption[]> {
  const endpoint = baseUrl({ providerId: 'custom', baseUrl: input.baseUrl });
  let response: Response;
  try {
    response = await fetch(endpoint + '/models', {
      headers: { accept: 'application/json', ...(input.apiKey ? { authorization: 'Bearer ' + input.apiKey } : {}) },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new Error('Model list request failed: ' + redactAuditText(error instanceof Error ? error.message : error, 300));
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const withoutKey = input.apiKey ? body.split(input.apiKey).join('[REDACTED]') : body;
    throw new Error('Model list request failed (' + response.status + '): ' + redactAuditText(withoutKey, 500));
  }
  const payload = await response.json() as { data?: Array<{ id?: unknown; name?: unknown; model?: unknown }>; models?: Array<{ id?: unknown; name?: unknown; model?: unknown }> };
  const rows = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.models) ? payload.models : [];
  const models = rows.flatMap(row => {
    const id = row.id ?? row.name ?? row.model;
    return typeof id === 'string' && id.trim() ? [{ id: id.trim(), label: id.trim() }] : [];
  });
  const unique = [...new Map(models.map(item => [item.id, item])).values()];
  if (!unique.length) throw new Error('The provider returned no usable model IDs.');
  return unique;
}
export function recommendedAgentModel(models: readonly HcAgentModelOption[], provider: string): string {
  const preset = hcanvasAgentProviderPreset(provider);
  return preset?.recommendedModels.find(id => models.some(item => item.id === id)) || models[0]!.id;
}
export async function saveAgentProvider(input: HcAgentProviderSaveInput): Promise<{ current: HcAgentProviderPublicConfig; models?: HcAgentModelOption[] }> {
  const previous = (await readHcanvasSettings()).agentProvider;
  const id = providerId(input.providerId);
  const endpoint = baseUrl({ providerId: id, baseUrl: input.baseUrl });
  const previousId = providerId(previous?.providerId);
  const previousEndpoint = baseUrl({ providerId: previousId, baseUrl: previous?.baseUrl });
  const sameEndpoint = id === previousId && endpoint === previousEndpoint;
  const apiKey = input.clearApiKey ? undefined : input.apiKey?.trim() || await readAgentApiKey(id, endpoint);
  let models: HcAgentModelOption[] | undefined;
  if (input.loadModels !== false) models = await fetchAgentProviderModels({ baseUrl: endpoint, ...(apiKey ? { apiKey } : {}) });
  if (input.clearApiKey) await clearAgentApiKey(id, endpoint);
  else if (input.apiKey?.trim()) await saveAgentApiKey(id, endpoint, input.apiKey);
  const selected = model(input.model) || (models ? recommendedAgentModel(models, id) : sameEndpoint ? model(previous?.model) : undefined);
  const secretRef = hcanvasAgentSecretRef(id, endpoint);
  await updateHcanvasSettings({ agentProvider: { providerId: id, baseUrl: endpoint, model: selected || '', secretRef } });
  return { current: publicConfig({ providerId: id, baseUrl: endpoint, ...(selected ? { model: selected } : {}), secretRef }, Boolean(input.clearApiKey ? false : apiKey)), ...(models ? { models } : {}) };
}
export function agentProviderPresets(): typeof HCANVAS_AGENT_PROVIDER_PRESETS { return HCANVAS_AGENT_PROVIDER_PRESETS; }
