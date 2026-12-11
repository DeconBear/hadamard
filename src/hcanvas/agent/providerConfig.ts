import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveConfiguredAgentProvider } from './providerSettings.js';

export interface HcanvasLlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  provider: 'openai' | 'anthropic';
  source: 'hcanvas' | 'hadamard' | 'openai';
}

async function readWorkspaceConfig(workspace: string): Promise<Partial<HcanvasLlmConfig>> {
  const file = path.join(workspace, 'agent.json');
  if (!existsSync(file)) return {};
  try { return JSON.parse(await readFile(file, 'utf8')) as Partial<HcanvasLlmConfig>; }
  catch { return {}; }
}

async function readHadamardSettings(): Promise<Record<string, string>> {
  const home = process.env.HADAMARD_HOME || path.join(os.homedir(), '.hadamard');
  const file = path.join(home, 'settings.json');
  if (!existsSync(file)) return {};
  try {
    const parsed = JSON.parse(await readFile(file, 'utf8')) as { env?: Record<string, string | undefined> };
    return Object.fromEntries(Object.entries(parsed.env || {}).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch { return {}; }
}

export async function resolveLlmConfig(workspace: string): Promise<HcanvasLlmConfig | null> {
  const fileConfig = await readWorkspaceConfig(workspace) as Partial<HcanvasLlmConfig> & { provider?: string };
  const hcanvasBase = process.env.HCANVAS_LLM_BASE_URL || fileConfig.baseUrl || '';
  const hcanvasKey = process.env.HCANVAS_LLM_API_KEY || fileConfig.apiKey || '';
  const hcanvasModel = process.env.HCANVAS_LLM_MODEL || fileConfig.model || '';
  if (hcanvasBase && hcanvasModel) {
    return {
      baseUrl: hcanvasBase.replace(/\/$/, ''), apiKey: hcanvasKey, model: hcanvasModel,
      provider: (process.env.HCANVAS_LLM_PROVIDER || fileConfig.provider) === 'anthropic' ? 'anthropic' : 'openai', source: 'hcanvas',
    };
  }
  const configured = await resolveConfiguredAgentProvider();
  if (configured) return { ...configured, source: 'hcanvas' };
  const settings = await readHadamardSettings();
  const baseUrl = process.env.HADAMARD_BASE_URL || settings.HADAMARD_BASE_URL || process.env.ANTHROPIC_BASE_URL || settings.ANTHROPIC_BASE_URL || '';
  const apiKey = process.env.HADAMARD_API_KEY || settings.HADAMARD_API_KEY || process.env.ANTHROPIC_API_KEY || settings.ANTHROPIC_API_KEY || '';
  const model = process.env.HADAMARD_MODEL || settings.HADAMARD_MODEL || process.env.ANTHROPIC_MODEL || settings.ACTOVIQ_DEFAULT_MAX_MODEL || '';
  if (baseUrl && model) {
    const providerHint = process.env.HADAMARD_PROVIDER || settings.ACTOVIQ_PROVIDER || '';
    const provider = providerHint.toLowerCase() === 'openai' || providerHint.toLowerCase() === 'openai-compatible' ? 'openai'
      : providerHint.toLowerCase() === 'anthropic' || baseUrl.includes('/anthropic') ? 'anthropic' : 'openai';
    return { baseUrl: baseUrl.replace(/\/$/, ''), apiKey, model, provider, source: 'hadamard' };
  }
  const base = process.env.OPENAI_BASE_URL || '';
  const key = process.env.OPENAI_API_KEY || '';
  const openaiModel = process.env.OPENAI_MODEL || '';
  if (base && openaiModel) return { baseUrl: base.replace(/\/$/, ''), apiKey: key, model: openaiModel, provider: 'openai', source: 'openai' };
  return null;
}
