export interface HcAgentProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  recommendedModels: string[];
}
export const HCANVAS_AGENT_PROVIDER_PRESETS: readonly HcAgentProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', recommendedModels: ['deepseek-chat', 'deepseek-reasoner'] },
  { id: 'kimi', label: 'Kimi / Moonshot', baseUrl: 'https://api.moonshot.cn/v1', recommendedModels: ['kimi-k2.5', 'kimi-k2', 'moonshot-v1-128k'] },
  { id: 'glm', label: 'GLM / Zhipu', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', recommendedModels: ['glm-4.5', 'glm-4-plus', 'glm-4-air'] },
  { id: 'minimax', label: 'MiniMax', baseUrl: 'https://api.minimaxi.com/v1', recommendedModels: ['MiniMax-M2.5', 'MiniMax-M2.1', 'MiniMax-Text-01'] },
  { id: 'qwen', label: 'Qwen / DashScope', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', recommendedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo'] },
  { id: 'mimo', label: 'Xiaomi MiMo', baseUrl: 'https://api.xiaomimimo.com/v1', recommendedModels: ['mimo-v2-flash', 'mimo-v2-pro'] },
  { id: 'step', label: 'StepFun', baseUrl: 'https://api.stepfun.com/v1', recommendedModels: ['step-3', 'step-2.5', 'step-2'] },
] as const;

export function hcanvasAgentProviderPreset(id: unknown): HcAgentProviderPreset | undefined {
  return HCANVAS_AGENT_PROVIDER_PRESETS.find(preset => preset.id === id);
}
export function hcanvasAgentProviderLabel(id: unknown): string {
  return id === 'custom' ? 'Custom OpenAI-compatible' : hcanvasAgentProviderPreset(id)?.label || 'Unknown provider';
}
