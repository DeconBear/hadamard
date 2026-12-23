import type { UsageSummary } from '../usage/contracts.js';
import { UsageQueryService } from '../usage/usageQueryService.js';
import {
  readBridgeConfigs,
  writeBridgeConfigs,
  type PersistedBridgeConfig,
} from '../parity/bridgeConfigs.js';
import {
  discoverModelProviderModels,
  fetchModelProviderAccountSnapshot,
  ModelProviderError,
} from '../provider/modelProviderDiscovery.js';
import {
  getModelProviderPreset,
  MODEL_PROVIDER_PRESETS,
  type ModelProviderPreset,
} from '../provider/modelProviderPresets.js';
import { json, readJson, type GuiHttpRouter } from './guiHttpRouter.js';
import {
  readConfiguredModelCatalog,
  readPreferredModelFromRaw,
  matchConfiguredModelChoice,
  type PreferredModelRef,
} from '../config/configuredModelCatalog.js';
import { persistHadamardSettingsStore, resolveHadamardSettingsStore } from '../config/hadamardSettingsStore.js';
import { isRecord } from '../runtime/helpers.js';

export interface GuiModelProviderHttpControllerPort {
  homeDir(): string;
  /** Apply a newly saved preferred model to the live GUI runtime and return its state. */
  applyPreferredModel?: (preferred: PreferredModelRef | null) => Promise<unknown> | unknown;
}

export interface GuiModelProviderLocalUsage {
  summaries: Array<{
    model: string;
    summary: UsageSummary;
  }>;
}

function savedConfig(
  port: GuiModelProviderHttpControllerPort,
  preset: ModelProviderPreset,
): PersistedBridgeConfig | undefined {
  return readBridgeConfigs(port.homeDir()).configs.find(config => config.name === preset.configName);
}

function providerFromBody(body: Record<string, unknown>): ModelProviderPreset {
  const value = body.providerId ?? body.id;
  if (typeof value !== 'string') {
    throw new ModelProviderError('A model provider id is required.', 'invalid-request');
  }
  const preset = getModelProviderPreset(value);
  if (!preset) throw new ModelProviderError('Unknown model provider.', 'invalid-request');
  return preset;
}

function requestApiKey(
  body: Record<string, unknown>,
  config: PersistedBridgeConfig | undefined,
): string {
  if (body.apiKey !== undefined && typeof body.apiKey !== 'string') {
    throw new ModelProviderError('API key must be a string.', 'invalid-request');
  }
  const supplied = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  return supplied || config?.apiKey?.trim() || '';
}

async function requestBody(req: Parameters<typeof readJson>[0]): Promise<Record<string, unknown>> {
  try {
    return await readJson(req);
  } catch {
    throw new ModelProviderError('Invalid JSON request body.', 'invalid-request');
  }
}

async function localUsage(
  port: GuiModelProviderHttpControllerPort,
  preset: ModelProviderPreset,
  config: PersistedBridgeConfig | undefined,
): Promise<GuiModelProviderLocalUsage> {
  const service = await UsageQueryService.open(port.homeDir());
  try {
    const models = config?.model ? [config.model] : preset.recommendedModels.map(model => model.name);
    return {
      summaries: models.map(model => ({ model, summary: service.summary({ model }) })),
    };
  } finally {
    service.close();
  }
}

function respondError(res: Parameters<typeof json>[0], error: unknown): void {
  if (error instanceof ModelProviderError) {
    json(res, error.kind === 'invalid-request' ? 400 : 500, { error: error.message });
    return;
  }
  json(res, 500, { error: 'Model provider request failed.' });
}

export function registerGuiModelProviderHttpController(
  router: GuiHttpRouter,
  port: GuiModelProviderHttpControllerPort,
): void {
  router.route('GET', '/api/model-providers', async (_req, res) => {
    try {
      const configs = readBridgeConfigs(port.homeDir()).configs;
      const store = await resolveHadamardSettingsStore({ homeDir: port.homeDir() }).catch(() => null);
      const preferredModel = store ? readPreferredModelFromRaw(store.raw) : null;
      const allProviders = MODEL_PROVIDER_PRESETS.map((preset) => {
        const config = configs.find(candidate => candidate.name === preset.configName);
        return {
          ...preset,
          hasApiKey: Boolean(config?.apiKey?.trim()),
          model: config?.model ?? preset.recommendedModels[0]?.name,
          models: config?.models ?? preset.recommendedModels,
          modelSource: config?.models ? 'saved' : 'preset',
        };
      });
      // The Models page lists only verified, connected providers. The Add provider
      // dialog separately receives the remaining (unconfigured) presets so the
      // list itself can never render an unconfigured provider.
      const providers = allProviders.filter(provider =>
        provider.hasApiKey && Array.isArray(provider.models) && provider.models.length > 0);
      const available = allProviders.filter(provider => !provider.hasApiKey);
      json(res, 200, { providers, available, preferredModel });
    } catch (error) {
      respondError(res, error);
    }
  });

  router.route('POST', '/api/model-providers/preferred', async (req, res) => {
    try {
      const body = await requestBody(req);
      const clear = body.clear === true;
      const store = await resolveHadamardSettingsStore({ homeDir: port.homeDir() });
      const raw = structuredClone(store.raw);
      const bridge = isRecord(raw.bridge) ? { ...raw.bridge } : {};
      let preferred: PreferredModelRef | null = null;
      if (clear) {
        delete bridge.preferredModel;
      } else {
        const catalog = await readConfiguredModelCatalog({ homeDir: port.homeDir() });
        const match = matchConfiguredModelChoice(catalog, {
          config: typeof body.config === 'string' ? body.config : undefined,
          model: typeof body.model === 'string' ? body.model : undefined,
        });
        if (!match.ok) throw new ModelProviderError(match.error, 'invalid-request');
        preferred = { config: match.choice.config, model: match.choice.model };
        bridge.enabled = true;
        bridge.defaultConfig = preferred.config;
        bridge.preferredModel = preferred;
      }
      raw.bridge = bridge;
      await persistHadamardSettingsStore(store.configPath, raw);
      if (preferred) {
        const configs = readBridgeConfigs(port.homeDir()).configs;
        const target = configs.find(config => config.name === preferred.config);
        if (target && target.model !== preferred.model) {
          writeBridgeConfigs({
            configs: configs.map(config =>
              config.name === preferred.config ? { ...config, model: preferred.model } : config),
          }, port.homeDir());
        }
      }
      const state = port.applyPreferredModel ? await port.applyPreferredModel(preferred) : undefined;
      json(res, 200, { preferredModel: preferred, ...(state !== undefined ? { state } : {}) });
    } catch (error) {
      respondError(res, error);
    }
  });

  router.route('POST', '/api/model-providers/models', async (req, res) => {
    try {
      const body = await requestBody(req);
      const preset = providerFromBody(body);
      const config = savedConfig(port, preset);
      const result = await discoverModelProviderModels(
        preset.id,
        requestApiKey(body, config),
      );
      json(res, 200, {
        models: result.models,
        source: result.source,
        ...(result.warning ? { warning: result.warning } : {}),
      });
    } catch (error) {
      respondError(res, error);
    }
  });

  router.route('POST', '/api/model-providers/account', async (req, res) => {
    try {
      const body = await requestBody(req);
      const preset = providerFromBody(body);
      const config = savedConfig(port, preset);
      const account = await fetchModelProviderAccountSnapshot(
        preset.id,
        requestApiKey(body, config),
      );
      const usage = await localUsage(port, preset, config);
      if (account.status === 'unsupported') {
        json(res, 200, { ...account, localUsage: usage });
      } else if ('is_available' in account) {
        json(res, 200, {
          status: account.status,
          fetchedAt: account.fetchedAt,
          is_available: account.is_available,
          balances: [{
            currency: account.currency,
            total: account.total,
            granted: account.granted,
            topped_up: account.topped_up,
          }],
          localUsage: usage,
        });
      } else {
        json(res, 200, {
          status: account.status,
          fetchedAt: account.fetchedAt,
          available_balance: account.available,
          voucher_balance: account.voucher,
          cash_balance: account.cash,
          localUsage: usage,
        });
      }
    } catch (error) {
      respondError(res, error);
    }
  });
}
