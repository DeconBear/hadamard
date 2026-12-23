import { describe, expect, it } from 'vitest';

import { buildGuiConfiguredModels } from '../src/hadamard/gui/guiConfiguredModels.js';
import type { PersistedBridgeConfig } from '../src/hadamard/parity/bridgeConfigs.js';

const configs: PersistedBridgeConfig[] = [
  {
    name: 'deepseek',
    runtime: 'hadamard',
    provider: 'anthropic',
    apiKey: 'synthetic-deepseek-key',
    baseURL: 'https://api.deepseek.com/anthropic',
    model: 'deepseek-v4-pro',
    models: [{ name: 'deepseek-v4-pro' }, { name: 'deepseek-v4-flash' }],
  },
  {
    name: 'minimax',
    runtime: 'claude',
    execution: 'api',
    provider: 'anthropic',
    apiKey: 'synthetic-minimax-key',
    model: 'MiniMax-M3',
    models: [{ name: 'MiniMax-M3' }],
  },
  {
    name: 'unconfigured',
    runtime: 'hadamard',
    provider: 'openai',
    model: 'gpt-unconfigured',
    models: [{ name: 'gpt-unconfigured' }],
  },
  {
    name: 'cli-only',
    runtime: 'hadamard',
    execution: 'cli',
    provider: 'openai',
    apiKey: 'synthetic-cli-key',
    model: 'cli-model',
  },
  {
    name: 'provider:minimax',
    runtime: 'hadamard',
    execution: 'api',
    provider: 'anthropic',
    apiKey: 'synthetic-preset-key',
    baseURL: 'https://api.minimaxi.com/anthropic/v1',
    model: 'MiniMax-M4',
    models: [{ name: 'MiniMax-M4' }],
  },
];

describe('configured Hadamard model projection', () => {
  it('includes only keyed Hadamard API configs plus the configured default model', () => {
    const result = buildGuiConfiguredModels({
      HADAMARD_PROVIDER: 'anthropic',
      HADAMARD_API_KEY: 'synthetic-default-key',
      HADAMARD_BASE_URL: 'https://example.invalid/anthropic',
      HADAMARD_MODEL: 'glm-5.3',
    }, configs);

    expect(result.default).toEqual({
      model: 'glm-5.3',
      provider: 'anthropic',
      baseURL: 'https://example.invalid/anthropic',
    });
    expect(result.configs.map(config => config.name)).toEqual(['provider:minimax']);
    expect(result.configs[0]).toMatchObject({ displayName: 'MiniMax' });
    expect(result.configs[0]).toMatchObject({
      runtime: 'hadamard',
      execution: 'api',
      model: 'MiniMax-M4',
    });
    expect(result.configs.map(config => config.name)).not.toContain('deepseek');
    expect(result.configs.map(config => config.name)).not.toContain('minimax');
    expect(result.configs.map(config => config.name)).not.toContain('unconfigured');
    expect(result.configs.map(config => config.name)).not.toContain('cli-only');
  });

  it('hides the legacy env default when the persisted default provider config covers it', () => {
    const result = buildGuiConfiguredModels({
      HADAMARD_PROVIDER: 'anthropic',
      HADAMARD_API_KEY: 'synthetic-default-key',
      HADAMARD_BASE_URL: 'https://open.bigmodel.cn/api/anthropic',
      HADAMARD_MODEL: 'glm-5.3',
    }, configs, 'provider:minimax');

    expect(result.default).toBeNull();
    expect(result.configs.map(config => config.name)).toEqual(['provider:minimax']);
  });

  it('keeps legacy Hadamard API configs only when no Models-page provider exists', () => {
    const result = buildGuiConfiguredModels({}, configs.slice(0, 1));
    expect(result.configs.map(config => config.name)).toEqual(['deepseek']);
    expect(result.configs[0]?.models.map(model => model.name)).toEqual(['deepseek-v4-pro', 'deepseek-v4-flash']);
  });

  it('hides the default model when no default credential is configured', () => {
    expect(buildGuiConfiguredModels({ HADAMARD_MODEL: 'glm-5.3' }, [])).toEqual({
      default: null,
      configs: [],
    });
  });

  it('drops keyed Hadamard configs that have no usable model', () => {
    const result = buildGuiConfiguredModels({}, [{
      name: 'empty',
      runtime: 'hadamard',
      provider: 'openai',
      apiKey: 'synthetic-key',
    }]);
    expect(result.configs).toEqual([]);
  });
});
