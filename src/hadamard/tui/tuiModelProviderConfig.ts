import type { PersistedBridgeConfig } from '../parity/bridgeConfigs.js';
import {
  discoverModelProviderModels,
  fetchModelProviderAccountSnapshot,
  ModelProviderError,
} from '../provider/modelProviderDiscovery.js';
import type { ModelProviderPreset } from '../provider/modelProviderPresets.js';

export interface TuiDirectModelProviderUi {
  readExisting(configName: string): PersistedBridgeConfig | undefined;
  promptText(options: {
    title: string;
    label: string;
    secret?: boolean;
    description?: string;
    initial?: string;
  }): Promise<string | undefined>;
  selectItem(options: {
    title: string;
    subtitle?: string;
    searchable?: boolean;
    items: Array<{ id: string; label: string; description?: string }>;
  }): Promise<string | undefined>;
  withSpinner<T>(label: string, run: () => Promise<T>): Promise<T>;
  appendStatic(lines: string[]): void;
  info(message: string): string[];
  error(message: string): string[];
  saveConfig(config: PersistedBridgeConfig): void | Promise<void>;
}

export function directModelProviderError(error: unknown): string {
  // Discovery errors have fixed credential-free messages. Never echo unknown
  // errors because they can contain request headers or other secrets.
  return error instanceof ModelProviderError ? error.message : 'Model provider request failed.';
}

export async function configureDirectModelProvider(
  preset: ModelProviderPreset,
  ui: TuiDirectModelProviderUi,
): Promise<void> {
  const existing = ui.readExisting(preset.configName);
  const enteredKey = await ui.promptText({
    title: `${preset.label} API key`,
    label: 'API key',
    secret: true,
    description: existing?.apiKey
      ? 'Hidden input · leave empty to keep the saved key'
      : 'Hidden input · required for the Hadamard main loop',
  });
  if (enteredKey === undefined) return;
  const apiKey = enteredKey.trim() || existing?.apiKey?.trim() || '';
  if (!apiKey) {
    ui.appendStatic([...ui.error(`${preset.label} requires an API key; config was not saved.`), '']);
    return;
  }

  let discovered: Awaited<ReturnType<typeof discoverModelProviderModels>>;
  try {
    discovered = await ui.withSpinner(
      `discovering ${preset.label} models`,
      () => discoverModelProviderModels(preset.id, apiKey),
    );
  } catch (error) {
    ui.appendStatic([
      ...ui.error(`Cannot save ${preset.label}: ${directModelProviderError(error)}`),
      '',
    ]);
    return;
  }
  if (discovered.source === 'fallback') {
    ui.appendStatic([
      ...ui.error(`Cannot save ${preset.label}: no live model catalog was returned; config was not saved. ${discovered.warning ?? ''}`.trim()),
      '',
    ]);
    return;
  }
  if (discovered.models.length === 0) {
    ui.appendStatic([
      ...ui.error(`Cannot save ${preset.label}: model discovery returned no usable models.`),
      '',
    ]);
    return;
  }

  const customModelId = '__custom_model';
  let model = await ui.selectItem({
    title: `${preset.label} model`,
    subtitle: `Live model catalog · ${discovered.models.length} available`,
    items: [
      ...discovered.models.map(item => ({
        id: item.name,
        label: item.name,
        description: item.modality ?? 'text',
      })),
      { id: customModelId, label: 'Enter a custom model ID…', description: 'use a model not returned by discovery' },
    ],
  });
  if (!model) return;
  if (model === customModelId) {
    model = (await ui.promptText({
      title: `${preset.label} custom model`,
      label: 'Model ID',
      initial: existing?.model ?? preset.recommendedModels[0]?.name,
    }))?.trim();
    if (!model) return;
  }

  const config: PersistedBridgeConfig = {
    name: preset.configName,
    provider: preset.protocol,
    runtime: 'hadamard',
    execution: 'api',
    authSource: 'apiKey',
    apiKey,
    baseURL: preset.baseURL,
    model,
    models: discovered.models,
  };
  await ui.saveConfig(config);

  ui.appendStatic([
    ...ui.info(`Saved ${preset.label} · ${config.name} · ${model} · ${preset.baseURL}`),
    ...ui.info(`Models: live discovery · ${discovered.models.length} available.`),
    ...ui.info('Hadamard main loop config saved; activate it from /model or /bridge.'),
    '',
  ]);

  // Account refresh is best-effort and happens only after the config is safe
  // on disk. A balance failure must never roll back or hide that saved state.
  try {
    const account = await ui.withSpinner(
      `reading ${preset.label} account summary`,
      () => fetchModelProviderAccountSnapshot(preset.id, apiKey),
    );
    if (account.status === 'unsupported') {
      ui.appendStatic([
        ...ui.info(`Account: unsupported API · console: ${account.consoleUrl}`),
        ...ui.info('Local usage remains available through /usage.'),
        '',
      ]);
    } else if ('is_available' in account) {
      ui.appendStatic([
        ...ui.info(`DeepSeek balance: ${account.total} ${account.currency} total · ${account.granted} granted · ${account.topped_up} topped up${account.is_available ? '' : ' · currently unavailable'}.`),
        '',
      ]);
    } else {
      ui.appendStatic([
        ...ui.info(`Kimi balance: ${account.available} available · ${account.voucher} voucher · ${account.cash} cash.`),
        '',
      ]);
    }
  } catch (error) {
    ui.appendStatic([
      ...ui.error(`Configuration saved; account query failed: ${directModelProviderError(error)}`),
      '',
    ]);
  }
}
