import type { HcBlock } from '../types.js';
import { BUILTIN_SVG_PRESETS, findBuiltinSvgPreset, type HcSvgPreset, type HcSvgPresetRecord } from '../svgPresets.js';
import { sanitizeSvgMarkup } from '../svgMarkup.js';

type RequestFn = <T = Record<string, unknown>>(pathname: string, init?: RequestInit) => Promise<T>;

interface CustomPresetCache {
  project: HcSvgPresetRecord[];
  user: HcSvgPresetRecord[];
}

let cache: CustomPresetCache = { project: [], user: [] };
let loaded = false;
let loading: Promise<boolean> | null = null;

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function normalizeRecord(item: unknown): HcSvgPresetRecord | null {
  if (!item || typeof item !== 'object') return null;
  const box = item as Record<string, unknown>;
  if (typeof box.id !== 'string' || typeof box.name !== 'string' || typeof box.svg !== 'string') return null;
  const width = Number(box.width);
  const height = Number(box.height);
  return {
    id: box.id,
    name: box.name,
    description: typeof box.description === 'string' ? box.description : '',
    width: Number.isFinite(width) && width > 0 ? width : 160,
    height: Number.isFinite(height) && height > 0 ? height : 100,
    svg: box.svg,
    createdAt: typeof box.createdAt === 'string' ? box.createdAt : '',
    updatedAt: typeof box.updatedAt === 'string' ? box.updatedAt : '',
  };
}

export async function refreshSvgPresets(request: RequestFn): Promise<void> {
  const payload = await request<{ project?: unknown[]; user?: unknown[] }>('/api/svg-presets');
  cache = {
    project: (Array.isArray(payload.project) ? payload.project : []).map(normalizeRecord).filter((item): item is HcSvgPresetRecord => Boolean(item)),
    user: (Array.isArray(payload.user) ? payload.user : []).map(normalizeRecord).filter((item): item is HcSvgPresetRecord => Boolean(item)),
  };
  loaded = true;
}

export function ensureSvgPresetsLoaded(request: RequestFn): Promise<boolean> {
  if (loaded) return Promise.resolve(false);
  if (!loading) {
    loading = refreshSvgPresets(request).then(() => true).catch(() => { loaded = true; return false; }).finally(() => { loading = null; });
  }
  return loading;
}

function presetPreviewMarkup(svg: string): string {
  try {
    return '<span class="svg-preset-thumb">' + sanitizeSvgMarkup(svg) + '</span>';
  } catch {
    return '<span class="svg-preset-thumb svg-preset-thumb-empty">?</span>';
  }
}

function customPresetItemMarkup(scope: 'project' | 'user', preset: HcSvgPresetRecord): string {
  const token = scope + ':' + preset.id;
  return '<div class="svg-preset-item">' +
    '<button type="button" class="svg-preset-btn" data-svg-preset-source="' + scope + '" data-svg-preset-id="' + escapeHtml(preset.id) + '" title="' + escapeHtml(preset.description || preset.name) + '">' +
    presetPreviewMarkup(preset.svg) + '<span class="svg-preset-name">' + escapeHtml(preset.name) + '</span></button>' +
    '<span class="svg-preset-item-actions"><button type="button" class="svg-preset-mini" data-svg-preset-export="' + escapeHtml(token) + '" title="Export component pack" aria-label="Export component pack">⇩</button>' +
    '<button type="button" class="svg-preset-mini" data-svg-preset-rename="' + escapeHtml(token) + '" title="Rename preset" aria-label="Rename preset">✎</button>' +
    '<button type="button" class="svg-preset-mini danger" data-svg-preset-delete="' + escapeHtml(token) + '" title="Delete preset" aria-label="Delete preset">×</button></span></div>';
}

export function svgPresetGalleryMarkup(): string {
  const builtins = BUILTIN_SVG_PRESETS.map(preset =>
    '<div class="svg-preset-item"><button type="button" class="svg-preset-btn" data-svg-preset-source="builtin" data-svg-preset-id="' + escapeHtml(preset.id) + '" title="' + escapeHtml(preset.description) + '">' +
    presetPreviewMarkup(preset.svg) + '<span class="svg-preset-name">' + escapeHtml(preset.name) + '</span></button>' +
    '<span class="svg-preset-item-actions"><button type="button" class="svg-preset-mini" data-svg-preset-export="builtin:' + escapeHtml(preset.id) + '" title="Export component pack" aria-label="Export component pack">⇩</button></span></div>').join('');
  let custom = '';
  for (const scope of ['project', 'user'] as const) {
    const items = cache[scope];
    if (!items.length) continue;
    custom += '<div class="svg-preset-group-label">' + (scope === 'project' ? 'Project presets' : 'User presets') + '</div>' +
      '<div class="svg-preset-grid">' + items.map(item => customPresetItemMarkup(scope, item)).join('') + '</div>';
  }
  const emptyNote = loaded && !cache.project.length && !cache.user.length
    ? '<p class="svg-preset-empty">No custom presets yet. Select an SVG block to save it from the Inspector.</p>'
    : !loaded ? '<p class="svg-preset-empty">Loading custom presets…</p>' : '';
  return '<section class="inspector-section svg-preset-section"><div class="inspector-title">SVG components</div>' +
    '<div class="svg-preset-group-label">Built-in</div><div class="svg-preset-grid">' + builtins + '</div>' + custom + emptyNote +
    '<p class="inspector-note">Click a component to insert an SVG block; save any selected SVG block as a project or user preset.</p></section>';
}

export interface SvgPresetGalleryDeps {
  request: RequestFn;
  onInsert(preset: HcSvgPreset): void;
  onChanged(): void;
  onExport?(preset: HcSvgPreset, scope: 'builtin' | 'project' | 'user'): void | Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm?(message: string): boolean | Promise<boolean>;
}

function findCustomPreset(scope: 'project' | 'user', id: string): HcSvgPresetRecord | undefined {
  return cache[scope].find(item => item.id === id);
}

export function bindSvgPresetGallery(root: HTMLElement, deps: SvgPresetGalleryDeps): void {
  root.querySelectorAll<HTMLButtonElement>('[data-svg-preset-source][data-svg-preset-id]').forEach(button => {
    button.addEventListener('click', () => {
      const source = button.dataset.svgPresetSource;
      const id = button.dataset.svgPresetId || '';
      const preset = source === 'builtin' ? findBuiltinSvgPreset(id) : source === 'project' ? findCustomPreset('project', id) : source === 'user' ? findCustomPreset('user', id) : undefined;
      if (!preset) { deps.toast('Preset not found.', 'error'); return; }
      deps.onInsert({ id: preset.id, name: preset.name, description: preset.description || '', width: preset.width, height: preset.height, svg: preset.svg });
    });
  });
  const handleRename = async (token: string): Promise<void> => {
    const [scope, id] = token.split(':') as ['project' | 'user', string];
    const preset = findCustomPreset(scope, id);
    if (!preset) return;
    const next = window.prompt('Rename SVG preset', preset.name);
    if (next === null) return;
    const name = next.trim();
    if (!name || name === preset.name) return;
    try {
      await deps.request('/api/svg-presets', {
        method: 'POST',
        body: JSON.stringify({ scope, id: preset.id, name, description: preset.description, width: preset.width, height: preset.height, svg: preset.svg }),
      });
      await refreshSvgPresets(deps.request);
      deps.toast('Renamed preset to "' + name + '"', 'success');
      deps.onChanged();
    } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };
  const handleExport = async (token: string): Promise<void> => {
    if (!deps.onExport) return;
    const [scope, id] = token.split(':') as ['builtin' | 'project' | 'user', string];
    const preset = scope === 'builtin' ? findBuiltinSvgPreset(id) : findCustomPreset(scope, id);
    if (!preset) return;
    try { await deps.onExport(preset, scope); }
    catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };
  const handleDelete = async (token: string): Promise<void> => {
    const [scope, id] = token.split(':') as ['project' | 'user', string];
    const preset = findCustomPreset(scope, id);
    if (!preset) return;
    const ok = deps.confirm ? await deps.confirm('Delete preset "' + preset.name + '"?') : window.confirm('Delete preset "' + preset.name + '"?');
    if (!ok) return;
    try {
      await deps.request('/api/svg-presets/' + scope + '/' + encodeURIComponent(preset.id), { method: 'DELETE' });
      await refreshSvgPresets(deps.request);
      deps.toast('Deleted preset "' + preset.name + '"', 'success');
      deps.onChanged();
    } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };
  root.querySelectorAll<HTMLButtonElement>('[data-svg-preset-export]').forEach(button => {
    button.addEventListener('click', () => { void handleExport(button.dataset.svgPresetExport || ''); });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-svg-preset-rename]').forEach(button => {
    button.addEventListener('click', () => { void handleRename(button.dataset.svgPresetRename || ''); });
  });
  root.querySelectorAll<HTMLButtonElement>('[data-svg-preset-delete]').forEach(button => {
    button.addEventListener('click', () => { void handleDelete(button.dataset.svgPresetDelete || ''); });
  });
}

export function svgPresetSaveMarkup(block: HcBlock): string {
  if (block.type !== 'svg') return '';
  const name = String(block.name || block.data?.title || 'SVG preset');
  return '<section class="inspector-section svg-preset-save-section"><div class="inspector-title">Presets</div>' +
    '<div class="field"><span>Preset name</span><input id="svgPresetSaveName" value="' + escapeHtml(name) + '" placeholder="Preset name"></div>' +
    '<div class="actions-row"><button type="button" class="btn tiny" data-svg-preset-save="project">Save to project</button>' +
    '<button type="button" class="btn tiny" data-svg-preset-save="user">Save to user</button></div></section>';
}

export interface SvgPresetSaveDeps {
  request: RequestFn;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  onChanged?(): void;
}

export function bindSvgPresetSave(root: HTMLElement, block: HcBlock, deps: SvgPresetSaveDeps): void {
  const input = root.querySelector<HTMLInputElement>('#svgPresetSaveName');
  if (!input) return;
  root.querySelectorAll<HTMLButtonElement>('[data-svg-preset-save]').forEach(button => {
    button.addEventListener('click', async () => {
      const scope = button.dataset.svgPresetSave === 'user' ? 'user' : 'project';
      const name = input.value.trim();
      if (!name) { deps.toast('Preset name is required.', 'error'); return; }
      button.disabled = true;
      try {
        await deps.request('/api/svg-presets', {
          method: 'POST',
          body: JSON.stringify({
            scope, name,
            description: String(block.data?.title || ''),
            width: Math.max(8, Math.round(block.w)),
            height: Math.max(8, Math.round(block.h)),
            svg: String(block.data?.svg || ''),
          }),
        });
        await refreshSvgPresets(deps.request);
        deps.onChanged?.();
        deps.toast('Saved "' + name + '" to ' + scope + ' presets', 'success');
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      finally { button.disabled = false; }
    });
  });
}
