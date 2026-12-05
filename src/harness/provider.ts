import { resolveRuntimeConfig } from '../config/resolveRuntimeConfig.js';
import { loadDefaultHadamardSettings } from '../config/loadDefaultHadamardSettings.js';
import { createOpenaiModelApi } from '../provider/openai-model-api.js';
import { createHadamardModelApi } from '../runtime/hadamardModelApi.js';
import { LegacyModelApiProvider, ModelRegistry, createModelRef, type ModelProvider } from '../providers-v2/index.js';

export interface HarnessModelSelection {
  registry: ModelRegistry;
  model: ReturnType<typeof createModelRef>;
  modelLabel: string;
  providerLabel: string;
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
  return {
    registry,
    model: createModelRef('legacy', config.model),
    modelLabel: config.model,
    providerLabel: config.provider,
  };
}

export function createHarnessModelFromProvider(provider: ModelProvider, modelLabel: string): HarnessModelSelection {
  return {
    registry: new ModelRegistry([provider]),
    model: createModelRef(provider.id, modelLabel),
    modelLabel,
    providerLabel: provider.id,
  };
}
