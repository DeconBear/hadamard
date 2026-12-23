import { resolveRuntimeConfig } from '../config/resolveRuntimeConfig.js';
import { loadDefaultHadamardSettings } from '../config/loadDefaultHadamardSettings.js';
import { createOpenaiModelApi } from '../provider/openai-model-api.js';
import { createHadamardModelApi } from '../runtime/hadamardModelApi.js';
import { LegacyModelApiProvider, ModelRegistry, createModelRef, type ModelProvider } from '../../providers-v2/index.js';
import type { HarnessModelOption } from './contracts.js';

export interface HarnessModelSelection {
  registry: ModelRegistry;
  model: ReturnType<typeof createModelRef>;
  modelLabel: string;
  providerLabel: string;
  defaultModel: string;
  providerId: string;
  contextWindowTokens: number;
  compactTokenLimit: number;
  models: HarnessModelOption[];
}

/** Resolve the existing Hadamard provider settings into a runtime-v2 model registry. */
export async function createHarnessModel(options: { workDir: string; model?: string }): Promise<HarnessModelSelection> {
  await loadDefaultHadamardSettings().catch(() => undefined);
  const config = await resolveRuntimeConfig({ workDir: options.workDir, ...(options.model ? { model: options.model } : {}) });
  const modelApi = config.provider === 'openai'
    ? createOpenaiModelApi(config)
    : createHadamardModelApi(config);
  const provider = new LegacyModelApiProvider({ modelApi });
  const registry = new ModelRegistry([provider]);
  const models: HarnessModelOption[] = [];
  const add = (model: string | undefined, label: string, tier?: 'min' | 'medium' | 'max', isDefault = false): void => {
    const value = model?.trim();
    if (!value || models.some(item => item.model === value)) return;
    models.push({
      model: value,
      label,
      provider: config.provider,
      ...(tier ? { tier } : {}),
      ...(isDefault ? { isDefault: true } : {}),
    });
  };
  add(config.model, config.model + (config.modelTier ? ' · ' + config.modelTier : ''), config.modelTier, true);
  for (const tier of ['min', 'medium', 'max'] as const) {
    add(config.modelTiers[tier], (config.modelTiers[tier] ?? '').trim() + ' · ' + tier, tier);
  }
  add(config.fallbackModel, config.fallbackModel + ' · fallback');
  const contextWindowTokens = config.compact.contextWindowTokens ?? 200_000;
  return {
    registry,
    model: createModelRef('legacy', config.model),
    modelLabel: config.model,
    providerLabel: config.provider,
    defaultModel: config.model,
    providerId: 'legacy',
    contextWindowTokens,
    compactTokenLimit: config.compact.autoCompactTokenLimit ?? Math.floor(contextWindowTokens * 0.65),
    models,
  };
}

export function createHarnessModelFromProvider(provider: ModelProvider, modelLabel: string, extraModels: readonly string[] = []): HarnessModelSelection {
  const models: HarnessModelOption[] = [];
  for (const candidate of [modelLabel, ...extraModels]) {
    const value = candidate.trim();
    if (!value || models.some(item => item.model === value)) continue;
    models.push({ model: value, label: value, provider: provider.id, ...(value === modelLabel ? { isDefault: true } : {}) });
  }
  const contextWindowTokens = 200_000;
  return {
    registry: new ModelRegistry([provider]),
    model: createModelRef(provider.id, modelLabel),
    modelLabel,
    providerLabel: provider.id,
    defaultModel: modelLabel,
    providerId: provider.id,
    contextWindowTokens,
    compactTokenLimit: Math.floor(contextWindowTokens * 0.65),
    models,
  };
}
