import { esc } from './utils.js';
import type { HcAgentProviderPreset } from '../agent/providerCatalog.js';
import type { HcAgentModelOption, HcAgentProviderPublicConfig } from '../agent/providerSettings.js';

export interface AgentProvidersResponse {
  ok: boolean;
  presets: readonly HcAgentProviderPreset[];
  current: HcAgentProviderPublicConfig;
}

interface AgentProviderSettingsDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

export function renderAgentProviderSettings(initial: AgentProvidersResponse): string {
  const current = initial.current;
  const options = initial.presets.map(preset => '<option value="' + esc(preset.id) + '"' + (preset.id === current.providerId ? ' selected' : '') + '>' + esc(preset.label) + '</option>').join('') +
    '<option value="custom"' + (current.providerId === 'custom' ? ' selected' : '') + '>Custom OpenAI-compatible</option>';
  return '<section class="settings-section settings-provider-section"><h3>Agent Provider</h3>' +
    '<p class="settings-note">Choose a provider and enter its API key. Hcanvas loads the available model IDs for you; changes apply to new Agent runs.</p>' +
    '<div class="settings-provider-grid">' +
      '<label class="settings-provider-field"><span>Provider</span><select id="settings-provider-id">' + options + '</select></label>' +
      '<label class="settings-provider-field settings-provider-endpoint"><span>Base URL</span><input id="settings-provider-base-url" type="url" value="' + esc(current.baseUrl) + '" placeholder="https://example.com/v1" spellcheck="false"></label>' +
      '<label class="settings-provider-field"><span>API key</span><input id="settings-provider-key" type="password" value="" placeholder="' + (current.hasApiKey ? 'Saved key (leave blank to keep)' : 'Paste API key') + '" autocomplete="new-password" spellcheck="false"></label>' +
      '<label class="settings-provider-field"><span>Model</span><input id="settings-provider-model" list="settings-provider-model-options" value="' + esc(current.model || '') + '" placeholder="Loaded automatically" spellcheck="false"><datalist id="settings-provider-model-options"></datalist></label>' +
    '</div>' +
    '<div class="settings-actions settings-provider-actions">' +
      '<button type="button" class="btn tiny primary" id="settings-provider-save">Save & load models</button>' +
      '<button type="button" class="btn tiny" id="settings-provider-manual">Save manually</button>' +
      '<button type="button" class="btn tiny" id="settings-provider-clear-key"' + (current.hasApiKey ? '' : ' disabled') + '>Remove saved key</button>' +
    '</div><div id="settings-provider-status" class="settings-status" role="status"></div></section>';
}

export function setupAgentProviderSettings(deps: AgentProviderSettingsDeps, initial: AgentProvidersResponse): void {
  const provider = document.getElementById('settings-provider-id') as HTMLSelectElement | null;
  const baseUrl = document.getElementById('settings-provider-base-url') as HTMLInputElement | null;
  const key = document.getElementById('settings-provider-key') as HTMLInputElement | null;
  const model = document.getElementById('settings-provider-model') as HTMLInputElement | null;
  const options = document.getElementById('settings-provider-model-options') as HTMLDataListElement | null;
  const save = document.getElementById('settings-provider-save') as HTMLButtonElement | null;
  const manual = document.getElementById('settings-provider-manual') as HTMLButtonElement | null;
  const clear = document.getElementById('settings-provider-clear-key') as HTMLButtonElement | null;
  const status = document.getElementById('settings-provider-status');
  if (!provider || !baseUrl || !key || !model || !options || !save || !manual || !clear || !status) return;
  let current = initial.current;
  const presetFor = (id: string): HcAgentProviderPreset | undefined => initial.presets.find(item => item.id === id);
  const sameEndpoint = (): boolean => provider.value === current.providerId && baseUrl.value.trim().replace(/\/+$/u, '') === current.baseUrl;
  const updateKeyState = (): void => {
    const saved = sameEndpoint() && current.hasApiKey;
    key.placeholder = saved ? 'Saved key (leave blank to keep)' : 'Paste API key';
    clear.disabled = !saved;
  };
  const renderModels = (models: readonly HcAgentModelOption[]): void => {
    options.innerHTML = models.map(item => '<option value="' + esc(item.id) + '">' + esc(item.label) + '</option>').join('');
  };
  const report = (message: string, kind: 'info' | 'success' | 'error' = 'info'): void => {
    status.textContent = message;
    status.className = 'settings-status ' + kind;
  };
  const busy = (value: boolean): void => {
    save.disabled = value;
    manual.disabled = value;
    clear.disabled = value || !sameEndpoint() || !current.hasApiKey;
  };
  provider.addEventListener('change', () => {
    const sameProvider = provider.value === current.providerId;
    baseUrl.value = sameProvider ? current.baseUrl : presetFor(provider.value)?.baseUrl || '';
    model.value = sameProvider ? current.model || '' : '';
    key.value = '';
    options.innerHTML = '';
    report('');
    updateKeyState();
  });
  baseUrl.addEventListener('input', updateKeyState);
  const persist = async (loadModels: boolean, clearApiKey = false): Promise<void> => {
    if (!loadModels && !clearApiKey && !model.value.trim()) {
      report('Enter a model ID, or use Save & load models.', 'error');
      model.focus();
      return;
    }
    busy(true);
    report(clearApiKey ? 'Removing saved key…' : loadModels ? 'Validating provider and loading models…' : 'Saving Provider configuration…');
    try {
      const result = await deps.request<AgentProvidersResponse & { models?: HcAgentModelOption[] }>('/api/agent/providers', {
        method: 'PUT',
        body: JSON.stringify({
          providerId: provider.value,
          baseUrl: baseUrl.value.trim(),
          model: model.value.trim(),
          loadModels,
          ...(key.value.trim() ? { apiKey: key.value.trim() } : {}),
          ...(clearApiKey ? { clearApiKey: true } : {}),
        }),
      });
      current = result.current;
      provider.value = current.providerId;
      baseUrl.value = current.baseUrl;
      model.value = current.model || '';
      key.value = '';
      if (result.models) renderModels(result.models);
      updateKeyState();
      report(clearApiKey ? 'Saved key removed. The model selection is unchanged.' : loadModels
        ? 'Connected. ' + (result.models?.length || 0) + ' models loaded; new Agent runs use ' + (current.model || 'the selected model') + '.'
        : 'Provider saved. New Agent runs use ' + (current.model || 'the selected model') + '.', 'success');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      report(message + (loadModels ? ' You can enter a model ID and choose Save manually.' : ''), 'error');
    } finally {
      busy(false);
      updateKeyState();
    }
  };
  save.addEventListener('click', () => { void persist(true); });
  manual.addEventListener('click', () => { void persist(false); });
  clear.addEventListener('click', () => { void persist(false, true); });
  updateKeyState();
}
