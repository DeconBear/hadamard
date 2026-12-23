import { readBridgeConfigs, type PersistedBridgeConfig, type ProviderModelEntry } from '../parity/bridgeConfigs.js';
import { getModelProviderPreset } from '../provider/modelProviderPresets.js';
import { persistHadamardSettingsStore, resolveHadamardSettingsStore } from './hadamardSettingsStore.js';
import { isRecord } from '../runtime/helpers.js';

/**
 * Shared projection of bridge-configured API models (Settings -> Models).
 * Used by the GUI composer projection, the Settings Models preferred-model
 * picker, and the main-agent SelectModel tool so all three surfaces agree on
 * which models are configured and usable.
 */
export interface NormalizedConfiguredModelEntry {
  readonly name: string;
  readonly context1M?: boolean;
  readonly contextWindowTokens?: number;
  readonly maxContextWindowTokens?: number;
  readonly effectiveContextWindowPercent?: number;
  readonly autoCompactTokenLimit?: number;
  readonly modality?: 'text' | 'multimodal';
}

export interface NormalizedConfiguredModelConfig {
  readonly name: string;
  /** User-facing provider preset label when the stored config uses an internal `provider:<id>` name. */
  readonly displayName?: string;
  readonly runtime: 'hadamard';
  readonly execution: 'api';
  readonly provider: string;
  readonly model: string;
  readonly models: readonly NormalizedConfiguredModelEntry[];
}

export interface PreferredModelRef {
  readonly config: string;
  readonly model: string;
}

export interface ConfiguredModelChoice {
  readonly config: string;
  readonly model: string;
  readonly label: string;
  readonly provider: string;
  readonly modality?: 'text' | 'multimodal';
  readonly contextWindowTokens?: number;
  readonly preferred: boolean;
}

export interface ConfiguredModelCatalog {
  readonly configs: readonly NormalizedConfiguredModelConfig[];
  readonly choices: readonly ConfiguredModelChoice[];
  readonly preferred: PreferredModelRef | null;
  readonly defaultConfig: string;
}

export interface ConfiguredModelCatalogOptions {
  homeDir?: string;
  configPath?: string;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeModelEntry(entry: ProviderModelEntry): NormalizedConfiguredModelEntry {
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

export function normalizeConfiguredModelConfig(
  config: PersistedBridgeConfig,
): NormalizedConfiguredModelConfig | null {
  if (config.runtime !== 'hadamard') return null;
  if ((config.execution ?? 'api') !== 'api') return null;
  if (!text(config.apiKey)) return null;
  const name = text(config.name);
  if (!name) return null;

  const models: NormalizedConfiguredModelEntry[] = [];
  const seen = new Set<string>();
  const add = (entry: NormalizedConfiguredModelEntry) => {
    if (!entry.name || seen.has(entry.name)) return;
    seen.add(entry.name);
    models.push(entry);
  };
  const selected = text(config.model);
  if (selected) add({ name: selected });
  for (const entry of config.models ?? []) {
    const entryName = text(entry?.name);
    if (entryName) add(normalizeModelEntry({ ...entry, name: entryName }));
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

export function normalizeConfiguredModelConfigs(
  configs: readonly PersistedBridgeConfig[],
): NormalizedConfiguredModelConfig[] {
  let projected = configs
    .map(normalizeConfiguredModelConfig)
    .filter((config): config is NormalizedConfiguredModelConfig => config !== null);
  // Models-page providers own the simplified picker. Legacy hand-made bridge
  // configs (for example an old `deepseek` alongside `provider:deepseek`)
  // would otherwise leak duplicate entries; keep them only as a fallback for
  // installs that have no Models-page provider yet.
  if (projected.some(config => config.name.startsWith('provider:'))) {
    projected = projected.filter(config => config.name.startsWith('provider:'));
  }
  return projected;
}

export function parsePreferredModelRef(value: unknown): PreferredModelRef | null {
  if (!isRecord(value)) return null;
  const config = text(value.config);
  const model = text(value.model);
  return config && model ? { config, model } : null;
}

export function readPreferredModelFromRaw(raw: Record<string, unknown>): PreferredModelRef | null {
  const bridge = isRecord(raw.bridge) ? raw.bridge : {};
  return parsePreferredModelRef(bridge.preferredModel);
}

export function readDefaultConfigFromRaw(raw: Record<string, unknown>): string {
  const bridge = isRecord(raw.bridge) ? raw.bridge : {};
  return text(bridge.defaultConfig);
}

export function buildConfiguredModelCatalog(
  configs: readonly NormalizedConfiguredModelConfig[],
  preferredValue: unknown,
  defaultConfig = '',
): ConfiguredModelCatalog {
  const requested = parsePreferredModelRef(preferredValue);
  const allChoices: ConfiguredModelChoice[] = [];
  for (const config of configs) {
    for (const model of config.models) {
      const labelBase = config.displayName || config.name;
      allChoices.push({
        config: config.name,
        model: model.name,
        label: `${labelBase} · ${model.name}`,
        provider: config.provider,
        ...(model.modality === 'multimodal' ? { modality: 'multimodal' as const } : {}),
        ...(typeof model.contextWindowTokens === 'number' ? { contextWindowTokens: model.contextWindowTokens } : {}),
        preferred: false,
      });
    }
  }
  const matched = requested
    ? allChoices.find(choice => choice.config === requested.config && choice.model === requested.model)
    : undefined;
  const preferred = matched ? { config: matched.config, model: matched.model } : null;
  const choices = preferred
    ? allChoices.map(choice => ({
        ...choice,
        preferred: choice.config === preferred.config && choice.model === preferred.model,
      }))
    : allChoices;
  return { configs, choices, preferred, defaultConfig };
}

export async function readConfiguredModelCatalog(
  options: ConfiguredModelCatalogOptions = {},
): Promise<ConfiguredModelCatalog> {
  const store = await resolveHadamardSettingsStore({
    configPath: options.configPath,
    homeDir: options.homeDir,
  }).catch(() => null);
  const raw = store?.raw ?? {};
  const bridge = isRecord(raw.bridge) ? raw.bridge : {};
  const configs = normalizeConfiguredModelConfigs(readBridgeConfigs(options.homeDir).configs);
  return buildConfiguredModelCatalog(
    configs,
    bridge.preferredModel,
    text(bridge.defaultConfig),
  );
}

export type ConfiguredModelMatchResult =
  | { readonly ok: true; readonly choice: ConfiguredModelChoice }
  | { readonly ok: false; readonly error: string; readonly candidates: readonly ConfiguredModelChoice[] };

export function matchConfiguredModelChoice(
  catalog: ConfiguredModelCatalog,
  query: { config?: string; model?: string },
): ConfiguredModelMatchResult {
  const requestedModel = text(query.model);
  const requestedConfig = text(query.config);
  if (!requestedModel) {
    return { ok: false, error: 'A model name is required.', candidates: [] };
  }
  const byModel = catalog.choices.filter(choice => choice.model === requestedModel);
  if (requestedConfig) {
    const exact = byModel.find(choice => choice.config === requestedConfig);
    if (exact) return { ok: true, choice: exact };
    const configExists = catalog.choices.some(choice => choice.config === requestedConfig);
    return {
      ok: false,
      error: configExists
        ? `Model "${requestedModel}" is not configured under "${requestedConfig}".`
        : `Provider configuration "${requestedConfig}" is not configured.`,
      candidates: byModel.length > 0 ? byModel : catalog.choices,
    };
  }
  if (byModel.length === 1) return { ok: true, choice: byModel[0]! };
  if (byModel.length > 1) {
    return {
      ok: false,
      error: `Model "${requestedModel}" exists in multiple configurations; pass config to choose one.`,
      candidates: byModel,
    };
  }
  return {
    ok: false,
    error: `Model "${requestedModel}" is not one of the configured models.`,
    candidates: catalog.choices,
  };
}

function formatCapabilities(choice: ConfiguredModelChoice): string {
  const parts: string[] = [];
  if (choice.modality === 'multimodal') parts.push('multimodal');
  if (typeof choice.contextWindowTokens === 'number' && choice.contextWindowTokens > 0) {
    parts.push(`context ${choice.contextWindowTokens.toLocaleString('en-US')}`);
  }
  return parts.length ? ` (${parts.join(', ')})` : '';
}

export function formatConfiguredModelCatalog(catalog: ConfiguredModelCatalog): string {
  if (catalog.choices.length === 0) {
    return 'No configured models are available.';
  }
  const lines = catalog.choices.map(choice =>
    `- ${choice.label} [config: ${choice.config}, model: ${choice.model}]`
    + `${choice.preferred ? ' — Preferred' : ''}${formatCapabilities(choice)}`,
  );
  return [
    'Configured models:',
    ...lines,
    '',
    catalog.preferred
      ? `Preferred model: ${catalog.preferred.config} · ${catalog.preferred.model}. Use it by default unless the task clearly benefits from another configured model.`
      : 'No preferred model is set. Pick the configured model that best fits the task.',
  ].join('\n');
}

/** Remove a stored preferred model when its config or model no longer exists. */
export async function pruneInvalidPreferredModel(
  options: ConfiguredModelCatalogOptions = {},
): Promise<boolean> {
  const store = await resolveHadamardSettingsStore({
    configPath: options.configPath,
    homeDir: options.homeDir,
  }).catch(() => null);
  if (!store) return false;
  const raw = structuredClone(store.raw);
  const bridge = isRecord(raw.bridge) ? { ...raw.bridge } : null;
  if (!bridge) return false;
  const requested = parsePreferredModelRef(bridge.preferredModel);
  if (!requested) {
    if (bridge.preferredModel === undefined) return false;
    delete bridge.preferredModel;
  } else {
    const configs = normalizeConfiguredModelConfigs(readBridgeConfigs(options.homeDir).configs);
    const exists = configs.some(config =>
      config.name === requested.config && config.models.some(model => model.name === requested.model));
    if (exists) return false;
    delete bridge.preferredModel;
  }
  raw.bridge = bridge;
  await persistHadamardSettingsStore(store.configPath, raw);
  return true;
}
