import type { PersistedBridgeConfig, ProviderModelEntry } from '../parity/bridgeConfigs.js';
import { getModelProviderPreset } from '../provider/modelProviderPresets.js';

/**
 * Canonical model choices for the simplified Hadamard GUI.
 *
 * Only entries that Hadamard itself can actually use are exposed:
 * - the configured default Hadamard provider (settings env with a key + model);
 * - direct API configurations owned by the Hadamard runtime, with a saved key
 *   and at least one model.
 *
 * Legacy external runtimes (Claude/Codex/ACP/CLI), unconfigured presets and
 * empty configs are intentionally excluded so the Models UI and composer
 * picker cannot show dead or foreign configurations.
 */
export interface GuiConfiguredModelEntry {
  readonly name: string;
  readonly context1M?: boolean;
  readonly contextWindowTokens?: number;
  readonly maxContextWindowTokens?: number;
  readonly effectiveContextWindowPercent?: number;
  readonly autoCompactTokenLimit?: number;
  readonly modality?: 'text' | 'multimodal';
}

export interface GuiConfiguredModelConfig {
  readonly name: string;
  /** User-facing provider preset label when the stored config uses an internal `provider:<id>` name. */
  readonly displayName?: string;
  readonly runtime: 'hadamard';
  readonly execution: 'api';
  readonly provider: string;
  readonly model: string;
  readonly models: readonly GuiConfiguredModelEntry[];
}

export interface GuiConfiguredDefaultModel {
  readonly model: string;
  readonly provider: string;
  readonly baseURL: string;
}

export interface GuiConfiguredModels {
  readonly default: GuiConfiguredDefaultModel | null;
  readonly configs: readonly GuiConfiguredModelConfig[];
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function modelEntry(entry: ProviderModelEntry): GuiConfiguredModelEntry {
  return {
    name: entry.name,
    ...(entry.context1M === true ? { context1M: true } : {}),
    ...(typeof entry.contextWindowTokens === 'number' ? { contextWindowTokens: entry.contextWindowTokens } : {}),
    ...(typeof entry.maxContextWindowTokens === 'number' ? { maxContextWindowTokens: entry.maxContextWindowTokens } : {}),
    ...(typeof entry.effectiveContextWindowPercent === 'number'
      ? { effectiveContextWindowPercent: entry.effectiveContextWindowPercent }
      : {}),
    ...(typeof entry.autoCompactTokenLimit === 'number'
      ? { autoCompactTokenLimit: entry.autoCompactTokenLimit }
      : {}),
    ...(entry.modality === 'multimodal' ? { modality: 'multimodal' as const } : {}),
  };
}

function configuredModelConfig(config: PersistedBridgeConfig): GuiConfiguredModelConfig | null {
  if (config.runtime !== 'hadamard') return null;
  if ((config.execution ?? 'api') !== 'api') return null;
  if (!text(config.apiKey)) return null;
  const name = text(config.name);
  if (!name) return null;

  const models: GuiConfiguredModelEntry[] = [];
  const seen = new Set<string>();
  const add = (entry: GuiConfiguredModelEntry) => {
    if (!entry.name || seen.has(entry.name)) return;
    seen.add(entry.name);
    models.push(entry);
  };
  const selected = text(config.model);
  if (selected) add({ name: selected });
  for (const entry of config.models ?? []) {
    const entryName = text(entry?.name);
    if (entryName) add(modelEntry({ ...entry, name: entryName }));
  }
  const defaultModel = selected || models[0]?.name || '';
  if (!defaultModel || models.length === 0) return null;
  const presetId = name.startsWith('provider:') ? name.slice('provider:'.length) : '';
  const presetLabel = presetId ? getModelProviderPreset(presetId)?.label : undefined;
  return {
    name,
    ...(presetLabel ? { displayName: presetLabel } : {}),
    runtime: 'hadamard',
    execution: 'api',
    provider: text(config.provider) || 'openai',
    model: defaultModel,
    models,
  };
}

export function buildGuiConfiguredModels(
  env: Readonly<Record<string, unknown>>,
  configs: readonly PersistedBridgeConfig[],
  defaultConfigName = '',
): GuiConfiguredModels {
  const apiKeyConfigured = Boolean(text(env.HADAMARD_API_KEY) || text(env.HADAMARD_AUTH_TOKEN));
  const defaultModel = text(env.HADAMARD_MODEL);
  const defaultProvider = text(env.HADAMARD_PROVIDER) || 'anthropic';
  let projectedConfigs = configs
    .map(configuredModelConfig)
    .filter((config): config is GuiConfiguredModelConfig => config !== null);
  // Models-page providers own the simplified picker. Legacy hand-made bridge
  // configs (for example an old `deepseek` alongside `provider:deepseek`)
  // would otherwise leak duplicate entries into the composer; keep them only
  // as a fallback for installs that have no Models-page provider yet.
  if (projectedConfigs.some(config => config.name.startsWith('provider:'))) {
    projectedConfigs = projectedConfigs.filter(config => config.name.startsWith('provider:'));
  }
  const defaultCoveredByConfig = Boolean(text(defaultConfigName))
    && projectedConfigs.some(config => config.name === text(defaultConfigName));
  return {
    default: !defaultCoveredByConfig && apiKeyConfigured && defaultModel
      ? {
          model: defaultModel,
          provider: defaultProvider,
          baseURL: text(env.HADAMARD_BASE_URL),
        }
      : null,
    configs: projectedConfigs,
  };
}
