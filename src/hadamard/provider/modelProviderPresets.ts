export type ModelProviderId = 'deepseek' | 'kimi-code' | 'minimax' | 'zcode' | 'kimi';

export type ModelProviderModality = 'text' | 'multimodal';

export interface ModelProviderModel {
  name: string;
  context1M?: boolean;
  contextWindowTokens?: number;
  maxContextWindowTokens?: number;
  maxOutputTokens?: number;
  effectiveContextWindowPercent?: number;
  autoCompactTokenLimit?: number;
  modality?: ModelProviderModality;
}

export interface ModelProviderAccountCapability {
  kind: 'api' | 'console';
  description: string;
}

export interface ModelProviderPreset {
  id: ModelProviderId;
  label: string;
  configName: `provider:${ModelProviderId}`;
  protocol: 'openai';
  baseURL: string;
  recommendedModels: readonly ModelProviderModel[];
  consoleUrl: string;
  account: ModelProviderAccountCapability;
}

export const MODEL_PROVIDER_PRESETS: readonly ModelProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    configName: 'provider:deepseek',
    protocol: 'openai',
    baseURL: 'https://api.deepseek.com/v1',
    recommendedModels: [
      {
        name: 'deepseek-flash',
        context1M: true,
        contextWindowTokens: 1_048_576,
        maxContextWindowTokens: 1_048_576,
        modality: 'text',
      },
      {
        name: 'deepseek-v4-pro',
        context1M: true,
        contextWindowTokens: 1_048_576,
        maxContextWindowTokens: 1_048_576,
        modality: 'text',
      },
    ],
    consoleUrl: 'https://platform.deepseek.com/usage',
    account: {
      kind: 'api',
      description: 'Reads the official DeepSeek balance endpoint; no payment actions are available.',
    },
  },
  {
    id: 'kimi-code',
    label: 'Kimi Code',
    configName: 'provider:kimi-code',
    protocol: 'openai',
    baseURL: 'https://api.kimi.com/coding/v1',
    recommendedModels: [
      { name: 'k3.1-pro', modality: 'text' },
      { name: 'k3.1-pro-highspeed', modality: 'text' },
      { name: 'k3', modality: 'text' },
      { name: 'k3-256k', modality: 'text' },
      { name: 'kimi-for-coding', modality: 'text' },
      { name: 'kimi-for-coding-highspeed', modality: 'text' },
    ],
    consoleUrl: 'https://www.kimi.com/code/console',
    account: {
      kind: 'console',
      description: 'Kimi Code account details are available only in its console. Kimi Open Platform balances do not apply.',
    },
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    configName: 'provider:minimax',
    protocol: 'openai',
    baseURL: 'https://api.minimaxi.com/v1',
    recommendedModels: [
      { name: 'MiniMax-M4', modality: 'text' },
      { name: 'MiniMax-M3.1-Flash', modality: 'text' },
      { name: 'MiniMax-M3', modality: 'text' },
    ],
    consoleUrl: 'https://platform.minimax.cn/console/usage',
    account: {
      kind: 'console',
      description: 'Usage and account details are available only in the MiniMax console.',
    },
  },
  {
    id: 'zcode',
    label: 'Z Code',
    configName: 'provider:zcode',
    protocol: 'openai',
    baseURL: 'https://open.bigmodel.cn/api/coding/paas/v4',
    recommendedModels: [
      { name: 'glm-5.4', modality: 'text' },
      { name: 'glm-5.3-Flash', modality: 'text' },
    ],
    consoleUrl: 'https://open.bigmodel.cn/console',
    account: {
      kind: 'console',
      description: 'Z Code account details are available only in the Zhipu console and documentation; no balance API is assumed.',
    },
  },
  {
    id: 'kimi',
    label: 'Kimi Open Platform',
    configName: 'provider:kimi',
    protocol: 'openai',
    baseURL: 'https://api.moonshot.cn/v1',
    recommendedModels: [
      { name: 'kimi-k3.1-pro', modality: 'text' },
      { name: 'kimi-k3', modality: 'text' },
      { name: 'kimi-k2.7-code', modality: 'text' },
    ],
    consoleUrl: 'https://platform.kimi.com/console',
    account: {
      kind: 'api',
      description: 'Reads the official Kimi Open Platform balance endpoint for this account only.',
    },
  },
];

export function getModelProviderPreset(id: string): ModelProviderPreset | undefined {
  return MODEL_PROVIDER_PRESETS.find(preset => preset.id === id);
}
