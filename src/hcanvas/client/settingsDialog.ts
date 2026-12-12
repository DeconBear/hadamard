import { getLanguage, setLanguage } from './i18n.js';
import { esc } from './utils.js';
import { applyHcanvasAppearance } from './appearance.js';
import { normalizeHcanvasAppearance, type HcanvasAppearance } from '../appearance.js';
import type { HadamardIntegrationStatus } from './integration.js';

export interface RuntimeProbe {
  kind: 'python' | 'octave' | 'cpp';
  ok: boolean;
  command: string;
  path?: string;
  version?: string;
  source: 'configured' | 'auto' | 'missing';
  error?: string;
}

export interface RuntimeSettings {
  python?: string;
  octave?: string;
  cpp?: string;
}

export interface SettingsPayload {
  dataRoot?: string;
  language?: 'en' | 'zh';
  appearance?: HcanvasAppearance;
  runtimes?: RuntimeSettings;
  notebook?: { defaultKernel?: string; outputCacheBytes?: number; htmlExportIncludeOutputs?: boolean };
  updates?: { autoCheck?: boolean; autoDownload?: boolean; channel?: 'stable' | 'preview' };
}

const APPEARANCE_OPTIONS: Array<{ id: HcanvasAppearance; name: string; hint: string; background: string; panel: string; accent: string }> = [
  { id: 'warm', name: 'Warm paper', hint: 'Soft ivory and violet', background: '#f7f4ec', panel: '#fbfaf7', accent: '#6d5bd0' },
  { id: 'porcelain', name: 'Porcelain', hint: 'Clean white and blue', background: '#f5f6f8', panel: '#ffffff', accent: '#4f63d7' },
  { id: 'sage', name: 'Sage', hint: 'Muted green and stone', background: '#f1f4ec', panel: '#fcfdf9', accent: '#487a64' },
  { id: 'midnight', name: 'Midnight', hint: 'Dark slate and lavender', background: '#151922', panel: '#202632', accent: '#a99af4' },
];

function appearanceCard(option: typeof APPEARANCE_OPTIONS[number], selected: HcanvasAppearance): string {
  return '<button type="button" class="settings-appearance-card" data-appearance="' + option.id + '" aria-pressed="' + String(option.id === selected) + '">' +
    '<span class="settings-appearance-preview" style="--preview-bg:' + option.background + ';--preview-panel:' + option.panel + ';--preview-accent:' + option.accent + '"><span></span><span></span><i></i></span>' +
    '<span class="settings-appearance-copy"><strong>' + esc(option.name) + '</strong><small>' + esc(option.hint) + '</small></span><span class="settings-appearance-check" aria-hidden="true">✓</span></button>';
}

interface SettingsResponse {
  ok: boolean;
  settings: SettingsPayload;
  configPath: string;
}

interface RuntimeResponse {
  ok: boolean;
  runtimes: RuntimeProbe[];
}

export interface DesktopUpdateState {
  status: 'idle' | 'checking' | 'up-to-date' | 'available' | 'downloading' | 'downloaded' | 'error';
  currentVersion: string;
  channel: 'stable' | 'preview';
  latest?: { version: string; tag: string; name: string; notes: string; url: string; publishedAt: string; prerelease: boolean };
  progress?: number;
  error?: string;
  canInstall: boolean;
  checkedAt?: string;
}

export interface SettingsDialogDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  openModal(html: string): void;
  closeModal(): void;
  desktop(): {
    getDataRoot?(): Promise<{ dataRoot: string; settingsPath: string }>;
    chooseDataRoot?(): Promise<{ dataRoot: string; migrated: boolean; existingData: boolean; restartRequired: boolean } | null>;
    restartApp?(): Promise<boolean>;
    chooseRuntimePath?(kind: 'python' | 'octave' | 'cpp'): Promise<string | null>;
    integrationStatus?(): Promise<HadamardIntegrationStatus>;
    openHadamard?(): Promise<{ ok: boolean; installed: boolean; running: boolean; downloadUrl: string; error?: string }>;
    openExternal?(url: string): Promise<boolean>;
    getUpdateState?(): Promise<DesktopUpdateState>;
    checkForUpdates?(): Promise<DesktopUpdateState>;
    downloadUpdate?(): Promise<DesktopUpdateState>;
    installUpdate?(): Promise<boolean>;
    openUpdateRelease?(url: string): Promise<boolean>;
    onUpdateState?(callback: (state: DesktopUpdateState) => void): () => void;
  } | undefined;
  applyLanguage(language: 'en' | 'zh'): void;
}

function badge(probe: RuntimeProbe): string {
  if (probe.ok) return '<span class="runtime-badge ok">' + esc(probe.version || 'ready') + '</span>';
  return '<span class="runtime-badge missing">' + esc(probe.error || 'not found') + '</span>';
}

function runtimeRow(kind: 'python' | 'octave' | 'cpp', label: string, hint: string, value: string, probe: RuntimeProbe | undefined): string {
  return '<div class="settings-row" data-runtime-row="' + kind + '">' +
    '<div class="settings-label"><strong>' + esc(label) + '</strong><small>' + esc(hint) + '</small>' + badge(probe || { kind, ok: false, command: '', source: 'missing', error: 'not checked' }) + '</div>' +
    '<div class="settings-input-group"><input id="settings-runtime-' + kind + '" data-runtime="' + kind + '" value="' + esc(value) + '" placeholder="Auto-detect from PATH" spellcheck="false">' +
    '<button type="button" class="btn tiny" data-browse-runtime="' + kind + '">Browse…</button>' +
    '<button type="button" class="btn tiny" data-test-runtime="' + kind + '">Test</button></div>' +
    '</div>';
}

export async function openSettingsDialog(deps: SettingsDialogDeps): Promise<void> {
  let settings: SettingsPayload = {};
  let probes: RuntimeProbe[] = [];
  let configPath = '';
  let detected: RuntimeResponse['runtimes'] = [];
  try {
    const [settingsResponse, runtimeResponse] = await Promise.all([
      deps.request<SettingsResponse>('/api/settings'),
      deps.request<RuntimeResponse>('/api/runtimes'),
    ]);
    settings = settingsResponse.settings || {};
    configPath = settingsResponse.configPath || '';
    probes = runtimeResponse.runtimes || [];
    detected = probes;
  } catch (error) {
    deps.toast(error instanceof Error ? error.message : String(error), 'error');
    return;
  }
  const desktopBridge = deps.desktop();
  const integrationStatus = await desktopBridge?.integrationStatus?.().catch(() => null) || null;
  const dataRoot = await desktopBridge?.getDataRoot?.().catch(() => null) || null;
  const runtimeValue = (kind: 'python' | 'octave' | 'cpp'): string => settings.runtimes?.[kind] || '';
  const probeFor = (kind: 'python' | 'octave' | 'cpp'): RuntimeProbe | undefined => probes.find(item => item.kind === kind);
  const language = settings.language || getLanguage();
  const defaultKernel = settings.notebook?.defaultKernel || 'python';
  let selectedAppearance = normalizeHcanvasAppearance(settings.appearance);
  const html = '<div class="modal settings-modal">' +
    '<div class="modal-head"><div><strong>Settings</strong><small>' + esc(configPath) + '</small></div><button class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body settings-body">' +
      '<section class="settings-section"><h3>General</h3>' +
        '<div class="settings-row"><div class="settings-label"><strong>Interface language</strong><small>Applies to the editor and project hub.</small></div><select id="settings-language"><option value="en"' + (language === 'en' ? ' selected' : '') + '>English</option><option value="zh"' + (language === 'zh' ? ' selected' : '') + '>中文</option></select></div>' +
        '<div class="settings-row"><div class="settings-label"><strong>Data location</strong><small>' + esc(dataRoot?.dataRoot || settings.dataRoot || 'Resolved from Hcanvas settings') + '</small></div><button type="button" class="btn tiny" id="settings-change-data-root">Change…</button></div>' +
      '</section>' +
      '<section class="settings-section"><h3>Hadamard integration</h3>' +
        '<p class="settings-note">Hadamard provides the agent, document tools and approval flow. Hcanvas no longer runs a separate built-in agent.</p>' +
        '<div class="settings-row"><div class="settings-label"><strong>Hadamard</strong><small>' + esc(integrationStatus?.running ? 'Connected · ' + (integrationStatus.version || '') + (integrationStatus.workspace ? ' · ' + integrationStatus.workspace : '') : integrationStatus?.installed ? 'Installed but not running' : 'Not installed') + '</small></div>' +
          '<div class="settings-input-group"><button type="button" class="btn tiny primary" id="settings-open-hadamard">' + (integrationStatus?.running ? 'Open Hadamard' : 'Open Hadamard') + '</button><button type="button" class="btn tiny' + (integrationStatus?.installed ? ' hidden' : '') + '" id="settings-download-hadamard">Download</button></div></div>' +
      '</section>' +
      '<section class="settings-section"><h3>Appearance</h3><p class="settings-note">Choose an interface style. Your selection is applied and saved immediately.</p><div class="settings-appearance-grid" role="group" aria-label="Interface style">' + APPEARANCE_OPTIONS.map(option => appearanceCard(option, selectedAppearance)).join('') + '</div></section>' +
      '<section class="settings-section"><h3>Language runtimes</h3><p class="settings-note">Leave empty to detect from PATH. Changes apply to new kernel sessions.</p>' +
        runtimeRow('python', 'Python', 'Interpreter used by the Python kernel.', runtimeValue('python'), probeFor('python')) +
        runtimeRow('octave', 'GNU Octave', 'Executable used by the Octave kernel.', runtimeValue('octave'), probeFor('octave')) +
        runtimeRow('cpp', 'C++ compiler', 'g++ or clang++ used by the C++ kernel.', runtimeValue('cpp'), probeFor('cpp')) +
        '<div class="settings-actions"><button type="button" class="btn tiny" id="settings-detect-all">Auto-detect all</button><span id="settings-runtime-status" class="settings-status"></span></div>' +
      '</section>' +
      '<section class="settings-section"><h3>Notebook</h3>' +
        '<div class="settings-row"><div class="settings-label"><strong>Default kernel</strong><small>Used for new Notebook pages when available.</small></div><select id="settings-default-kernel"><option value="python"' + (defaultKernel === 'python' ? ' selected' : '') + '>Python</option><option value="cpp"' + (defaultKernel === 'cpp' ? ' selected' : '') + '>C++</option><option value="octave"' + (defaultKernel === 'octave' ? ' selected' : '') + '>GNU Octave</option></select></div>' +
        '<div class="settings-row"><div class="settings-label"><strong>Output cache budget</strong><small>Maximum browser storage for .hnb.md execution outputs, in MB.</small></div><input type="number" min="0" max="64" step="1" id="settings-output-cache" class="settings-number" value="' + Math.round((settings.notebook?.outputCacheBytes ?? 4 * 1024 * 1024) / (1024 * 1024)) + '"></div>' +
        '<div class="settings-row"><div class="settings-label"><strong>Include outputs in HTML export</strong><small>Embed executed outputs and inline image assets in standalone HTML.</small></div><input type="checkbox" id="settings-html-export-outputs"' + (settings.notebook?.htmlExportIncludeOutputs !== false ? ' checked' : '') + '></div>' +
        '<div class="settings-actions"><button type="button" class="btn tiny" id="settings-clear-output-cache">Clear output caches</button><span id="settings-cache-stats" class="settings-status"></span></div>' +
      '</section>' +
      '<section class="settings-section"><h3>Updates</h3>' +
        '<div class="settings-row"><div class="settings-label"><strong>Check for updates</strong><small>Check the Hcanvas download page when the desktop app starts.</small></div><input type="checkbox" id="settings-auto-check"' + (settings.updates?.autoCheck !== false ? ' checked' : '') + '></div>' +
        '<div class="settings-row"><div class="settings-label"><strong>Download updates automatically</strong><small>Download in the background; installation still asks first.</small></div><input type="checkbox" id="settings-auto-download"' + (settings.updates?.autoDownload ? ' checked' : '') + '></div>' +
        '<div class="settings-row"><div class="settings-label"><strong>Channel</strong><small>Preview receives pre-release builds when available.</small></div><select id="settings-update-channel"><option value="stable"' + (settings.updates?.channel !== 'preview' ? ' selected' : '') + '>Stable</option><option value="preview"' + (settings.updates?.channel === 'preview' ? ' selected' : '') + '>Preview</option></select></div>' +
        '<div class="settings-update-card"><div id="settings-update-state" class="settings-update-state">Update checks are available in the packaged desktop app.</div><div class="settings-actions"><button type="button" class="btn tiny" id="settings-check-update">Check now</button><button type="button" class="btn tiny hidden" id="settings-download-update">Download</button><button type="button" class="btn tiny hidden" id="settings-install-update">Install and restart</button><button type="button" class="btn tiny hidden" id="settings-open-release">Download page</button></div></div>' +
      '</section>' +
    '</div>' +
    '<div class="modal-foot"><span id="settings-save-status" class="settings-status"></span><button class="btn" data-close>Close</button><button id="settings-save" class="btn primary">Save settings</button></div>' +
  '</div>';
  deps.openModal(html);
  document.getElementById('settings-open-hadamard')?.addEventListener('click', async () => {
    const bridge = deps.desktop();
    if (!bridge?.openHadamard) { deps.toast('Open Hadamard from the desktop app.', 'info'); return; }
    try {
      const result = await bridge.openHadamard();
      if (!result.installed) {
        if (bridge.openExternal) await bridge.openExternal(result.downloadUrl || 'https://github.com/DeconBear/hadamard/releases');
        else window.open(result.downloadUrl || 'https://github.com/DeconBear/hadamard/releases', '_blank', 'noopener');
      } else if (!result.ok) {
        deps.toast(result.error || 'Could not focus Hadamard. Switch to it from the taskbar.', 'error');
      }
    } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  });
  document.getElementById('settings-download-hadamard')?.addEventListener('click', () => {
    const url = 'https://github.com/DeconBear/hadamard/releases';
    if (desktopBridge?.openExternal) void desktopBridge.openExternal(url);
    else window.open(url, '_blank', 'noopener');
  });

  const status = (message: string, kind: 'info' | 'success' | 'error' = 'info'): void => {
    const target = document.getElementById('settings-save-status') || document.getElementById('settings-runtime-status');
    if (target) { target.textContent = message; target.className = 'settings-status ' + kind; }
  };
  const appearanceButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-appearance]'));
  const renderAppearanceSelection = (): void => {
    for (const button of appearanceButtons) button.setAttribute('aria-pressed', String(button.dataset.appearance === selectedAppearance));
  };
  for (const button of appearanceButtons) {
    button.addEventListener('click', async () => {
      const next = normalizeHcanvasAppearance(button.dataset.appearance);
      if (next === selectedAppearance) return;
      const previous = selectedAppearance;
      selectedAppearance = next;
      applyHcanvasAppearance(next);
      renderAppearanceSelection();
      for (const item of appearanceButtons) item.disabled = true;
      try {
        const result = await deps.request<SettingsResponse>('/api/settings', { method: 'PUT', body: JSON.stringify({ appearance: next }) });
        settings = result.settings;
        status(APPEARANCE_OPTIONS.find(option => option.id === next)?.name + ' applied and saved', 'success');
      } catch (error) {
        selectedAppearance = previous;
        applyHcanvasAppearance(previous);
        renderAppearanceSelection();
        status(error instanceof Error ? error.message : String(error), 'error');
      } finally {
        for (const item of appearanceButtons) item.disabled = false;
      }
    });
  }
  const readRuntimeInputs = (): RuntimeSettings => {
    const result: RuntimeSettings = {};
    for (const kind of ['python', 'octave', 'cpp'] as const) {
      const input = document.getElementById('settings-runtime-' + kind) as HTMLInputElement | null;
      const value = input?.value.trim() || '';
      if (value) result[kind] = value;
    }
    return result;
  };
  const applyRuntimeBadge = (probe: RuntimeProbe): void => {
    const row = document.querySelector<HTMLElement>('[data-runtime-row="' + probe.kind + '"]');
    const target = row?.querySelector('.runtime-badge');
    if (!target) return;
    target.className = 'runtime-badge ' + (probe.ok ? 'ok' : 'missing');
    target.textContent = probe.ok ? (probe.version || 'ready') : (probe.error || 'not found');
    target.title = [probe.path, probe.command].filter(Boolean).join(' · ');
  };
  const testRuntime = async (kind: 'python' | 'octave' | 'cpp'): Promise<void> => {
    const input = document.getElementById('settings-runtime-' + kind) as HTMLInputElement | null;
    try {
      status('Testing ' + kind + '…');
      const result = await deps.request<{ ok: boolean; runtime: RuntimeProbe }>('/api/runtimes/test', { method: 'POST', body: JSON.stringify({ kind, path: input?.value.trim() || '' }) });
      applyRuntimeBadge(result.runtime);
      status(result.runtime.ok ? kind + ' is ready' : (result.runtime.error || kind + ' is unavailable'), result.runtime.ok ? 'success' : 'error');
    } catch (error) { status(error instanceof Error ? error.message : String(error), 'error'); }
  };
  document.querySelectorAll<HTMLButtonElement>('[data-test-runtime]').forEach(button => {
    button.addEventListener('click', () => { void testRuntime(button.dataset.testRuntime as 'python' | 'octave' | 'cpp'); });
  });
  document.querySelectorAll<HTMLButtonElement>('[data-browse-runtime]').forEach(button => {
    button.addEventListener('click', async () => {
      const bridge = deps.desktop();
      if (!bridge?.chooseRuntimePath) { deps.toast('Use the manual path field.', 'info'); return; }
      const selected = await bridge.chooseRuntimePath(button.dataset.browseRuntime as 'python' | 'octave' | 'cpp').catch(() => null);
      if (!selected) return;
      const input = document.getElementById('settings-runtime-' + button.dataset.browseRuntime) as HTMLInputElement | null;
      if (input) input.value = selected;
    });
  });
  document.getElementById('settings-detect-all')?.addEventListener('click', async () => {
    try {
      status('Detecting runtimes…');
      const result = await deps.request<RuntimeResponse>('/api/runtimes');
      probes = result.runtimes || [];
      for (const probe of probes) applyRuntimeBadge(probe);
      status('Detection complete', 'success');
    } catch (error) { status(error instanceof Error ? error.message : String(error), 'error'); }
  });
  document.getElementById('settings-change-data-root')?.addEventListener('click', async () => {
    const bridge = deps.desktop();
    if (!bridge?.chooseDataRoot) { deps.toast('Data location can be changed in the desktop app.', 'info'); return; }
    const result = await bridge.chooseDataRoot().catch(() => null);
    if (!result) return;
    const copied = result.migrated ? 'Existing data was copied to the new location. ' : result.existingData ? 'Existing Hcanvas data was found there. ' : '';
    const restart = result.restartRequired ? 'Restart Hadamard Canvas to use the new location for this window.' : '';
    const html = '<div class="modal small"><div class="modal-head"><div><strong>Data location changed</strong><small>Stored in the app profile, outside the install directory.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body"><div class="field"><span>New data location</span><input readonly value="' + esc(result.dataRoot) + '"></div><p class="hint-card">' + esc(copied + restart) + '</p><p class="history-restore-note">The previous location is left untouched as a safety copy.</p></div><div class="modal-foot"><button class="btn" data-close>Later</button><button id="restartForDataRootBtn" class="btn primary">Restart now</button></div></div>';
    deps.openModal(html);
    document.getElementById('restartForDataRootBtn')?.addEventListener('click', () => { void bridge.restartApp?.(); });
    deps.toast('Data location updated.', 'success');
  });
  const updateBridge = deps.desktop();
  const updateElements = {
    state: document.getElementById('settings-update-state') as HTMLElement | null,
    check: document.getElementById('settings-check-update') as HTMLButtonElement | null,
    download: document.getElementById('settings-download-update') as HTMLButtonElement | null,
    install: document.getElementById('settings-install-update') as HTMLButtonElement | null,
    release: document.getElementById('settings-open-release') as HTMLButtonElement | null,
  };
  let latestState: DesktopUpdateState | null = null;
  const renderUpdateState = (next: DesktopUpdateState | null): void => {
    latestState = next;
    if (!updateElements.state) return;
    if (!next) { updateElements.state.textContent = 'Update checks are available in the packaged desktop app.'; return; }
    const latest = next.latest ? ' Hcanvas ' + next.latest.version : '';
    const progress = typeof next.progress === 'number' ? ' · ' + Math.round(next.progress) + '%' : '';
    const text = next.status === 'up-to-date' ? 'Hcanvas ' + next.currentVersion + ' is up to date'
      : next.status === 'available' ? 'Update available:' + latest
      : next.status === 'downloading' ? 'Downloading' + latest + progress
      : next.status === 'downloaded' ? 'Ready to install' + latest
      : next.status === 'checking' ? 'Checking for updates…'
      : next.status === 'error' ? 'Update check failed: ' + (next.error || 'unknown error')
      : 'Current version: Hcanvas ' + next.currentVersion;
    updateElements.state.textContent = text;
    updateElements.download?.classList.toggle('hidden', next.status !== 'available' || !next.canInstall);
    updateElements.install?.classList.toggle('hidden', next.status !== 'downloaded');
    updateElements.release?.classList.toggle('hidden', !next.latest?.url);
  };
  if (updateBridge?.getUpdateState) {
    void updateBridge.getUpdateState().then(renderUpdateState).catch(() => renderUpdateState(null));
    updateBridge.onUpdateState?.(renderUpdateState);
    updateElements.check?.addEventListener('click', async () => {
      if (!updateBridge.checkForUpdates) return;
      if (updateElements.check) updateElements.check.disabled = true;
      try { renderUpdateState(await updateBridge.checkForUpdates()); }
      catch (error) { status(error instanceof Error ? error.message : String(error), 'error'); }
      finally { if (updateElements.check) updateElements.check.disabled = false; }
    });
    updateElements.download?.addEventListener('click', async () => {
      if (!updateBridge.downloadUpdate) return;
      try { renderUpdateState(await updateBridge.downloadUpdate()); } catch (error) { status(error instanceof Error ? error.message : String(error), 'error'); }
    });
    updateElements.install?.addEventListener('click', async () => {
      if (!updateBridge.installUpdate) return;
      const installed = await updateBridge.installUpdate().catch(() => false);
      if (!installed) status('Install is not ready yet.', 'info');
    });
    updateElements.release?.addEventListener('click', () => {
      const url = latestState?.latest?.url;
      if (url) void updateBridge.openUpdateRelease?.(url);
    });
  } else {
    updateElements.check?.classList.add('hidden');
    renderUpdateState(null);
  }
  const renderCacheStats = (): void => {
    const target = document.getElementById('settings-cache-stats');
    if (!target) return;
    try {
      let bytes = 0; let files = 0;
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith('hcanvas.notebook.outputs.')) continue;
        files += 1; bytes += (localStorage.getItem(key) || '').length;
      }
      target.textContent = files ? files + ' notebook output set' + (files === 1 ? '' : 's') + ' · ' + (bytes / (1024 * 1024)).toFixed(1) + ' MB' : 'No cached Notebook outputs';
    } catch { target.textContent = 'Output cache stats unavailable'; }
  };
  renderCacheStats();
  document.getElementById('settings-clear-output-cache')?.addEventListener('click', () => {
    let removed = 0;
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith('hcanvas.notebook.outputs.')) continue;
        localStorage.removeItem(key);
        removed += 1;
      }
    } catch { /* storage may be unavailable */ }
    renderCacheStats();
    status('Cleared ' + removed + ' cached Notebook output set' + (removed === 1 ? '' : 's'), 'success');
  });
  document.getElementById('settings-save')?.addEventListener('click', async () => {
    const button = document.getElementById('settings-save') as HTMLButtonElement;
    button.disabled = true;
    try {
      const languageValue = (document.getElementById('settings-language') as HTMLSelectElement).value === 'zh' ? 'zh' : 'en';
      const payload: SettingsPayload = {
        language: languageValue,
        appearance: selectedAppearance,
        runtimes: readRuntimeInputs(),
        notebook: { defaultKernel: (document.getElementById('settings-default-kernel') as HTMLSelectElement).value, outputCacheBytes: Math.max(0, Math.min(64, Number((document.getElementById('settings-output-cache') as HTMLInputElement).value) || 0)) * 1024 * 1024, htmlExportIncludeOutputs: (document.getElementById('settings-html-export-outputs') as HTMLInputElement).checked },
        updates: {
          autoCheck: (document.getElementById('settings-auto-check') as HTMLInputElement).checked,
          autoDownload: (document.getElementById('settings-auto-download') as HTMLInputElement).checked,
          channel: (document.getElementById('settings-update-channel') as HTMLSelectElement).value === 'preview' ? 'preview' : 'stable',
        },
      };
      await deps.request('/api/settings', { method: 'PUT', body: JSON.stringify(payload) });
      if (languageValue !== getLanguage()) {
        setLanguage(languageValue);
        deps.applyLanguage(languageValue);
      }
      deps.toast('Settings saved', 'success');
      status('Saved. New kernel sessions use the selected paths.', 'success');
    } catch (error) {
      status(error instanceof Error ? error.message : String(error), 'error');
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    } finally { button.disabled = false; }
  });
}
