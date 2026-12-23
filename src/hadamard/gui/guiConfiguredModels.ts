import type { PersistedBridgeConfig } from '../parity/bridgeConfigs.js';
import {
  normalizeConfiguredModelConfigs,
  type NormalizedConfiguredModelConfig,
  type NormalizedConfiguredModelEntry,
} from '../config/configuredModelCatalog.js';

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
export type GuiConfiguredModelEntry = NormalizedConfiguredModelEntry;
export type GuiConfiguredModelConfig = NormalizedConfiguredModelConfig;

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

export function buildGuiConfiguredModels(
  env: Readonly<Record<string, unknown>>,
  configs: readonly PersistedBridgeConfig[],
  defaultConfigName = '',
): GuiConfiguredModels {
  const apiKeyConfigured = Boolean(text(env.HADAMARD_API_KEY) || text(env.HADAMARD_AUTH_TOKEN));
  const defaultModel = text(env.HADAMARD_MODEL);
  const defaultProvider = text(env.HADAMARD_PROVIDER) || 'anthropic';
  const projectedConfigs = normalizeConfiguredModelConfigs(configs);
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
