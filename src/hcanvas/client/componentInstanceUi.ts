import { expandSelectionWithFrameDescendants } from '../blockClipboard.js';
import { applySvgFieldValue } from '../svgFields.js';
import type { HcBlock, HcOp } from '../types.js';
import { esc } from './utils.js';

export interface ComponentParameterDefinition {
  key: string;
  label: string;
  type: 'text' | 'color' | 'number' | 'select';
  default: string;
  attr?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
}

export interface ComponentInstanceMeta {
  id: string;
  componentId: string;
  version: string;
  values: Record<string, string>;
  parameters: ComponentParameterDefinition[];
}

function stringMap(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, String(item ?? '')]));
}

function sanitizeParameters(input: unknown, fallbackValues: Record<string, string>): ComponentParameterDefinition[] {
  const result: ComponentParameterDefinition[] = [];
  if (Array.isArray(input)) {
    for (const item of input) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const raw = item as Record<string, unknown>;
      const key = typeof raw.key === 'string' ? raw.key.trim() : '';
      if (!key || result.some(parameter => parameter.key === key)) continue;
      const type = raw.type === 'color' || raw.type === 'number' || raw.type === 'select' ? raw.type : 'text';
      const options = Array.isArray(raw.options)
        ? raw.options.filter(option => option && typeof option === 'object' && typeof (option as { value?: unknown }).value === 'string').map(option => ({
          value: String((option as { value: string }).value),
          label: typeof (option as { label?: unknown }).label === 'string' ? String((option as { label: string }).label) : String((option as { value: string }).value),
        }))
        : undefined;
      result.push({
        key,
        label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim() : key,
        type,
        default: typeof raw.default === 'string' ? raw.default : String(raw.default ?? ''),
        ...(typeof raw.attr === 'string' ? { attr: raw.attr } : {}),
        ...(typeof raw.min === 'number' && Number.isFinite(raw.min) ? { min: raw.min } : {}),
        ...(typeof raw.max === 'number' && Number.isFinite(raw.max) ? { max: raw.max } : {}),
        ...(typeof raw.step === 'number' && Number.isFinite(raw.step) ? { step: raw.step } : {}),
        ...(options?.length ? { options } : {}),
      });
    }
  }
  if (!result.length) {
    for (const key of Object.keys(fallbackValues)) {
      result.push({ key, label: key, type: 'text', default: fallbackValues[key] || '' });
    }
  }
  return result;
}

export function readComponentInstanceMeta(block: HcBlock): ComponentInstanceMeta | null {
  const raw = block.data?.component;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  const values = stringMap(value.values);
  const parameters = sanitizeParameters(value.parameters, values);
  if (!parameters.length && !Object.keys(values).length) return null;
  for (const parameter of parameters) if (!(parameter.key in values)) values[parameter.key] = parameter.default;
  return {
    id: typeof value.id === 'string' ? value.id : '',
    componentId: typeof value.componentId === 'string' ? value.componentId : '',
    version: typeof value.version === 'string' ? value.version : '',
    values,
    parameters,
  };
}

export function currentComponentValues(block: HcBlock): Record<string, string> {
  return { ...(readComponentInstanceMeta(block)?.values || {}) };
}

export function componentParameterDefaults(block: HcBlock): Record<string, string> {
  const meta = readComponentInstanceMeta(block);
  if (!meta) return {};
  return Object.fromEntries(meta.parameters.map(parameter => [parameter.key, parameter.default]));
}

function parameterInput(parameter: ComponentParameterDefinition, value: string): string {
  const attr = ' data-component-param="' + esc(parameter.key) + '"';
  if (parameter.type === 'select' && parameter.options?.length) {
    const options = parameter.options.map(option => '<option value="' + esc(option.value) + '"' + (option.value === value ? ' selected' : '') + '>' + esc(option.label) + '</option>').join('');
    return '<select' + attr + '>' + options + '</select>';
  }
  if (parameter.type === 'number') {
    const limits = (parameter.min !== undefined ? ' min="' + parameter.min + '"' : '') + (parameter.max !== undefined ? ' max="' + parameter.max + '"' : '') + (parameter.step !== undefined ? ' step="' + parameter.step + '"' : '');
    return '<input type="number"' + attr + limits + ' value="' + esc(value) + '">';
  }
  if (parameter.type === 'color' && /^#[0-9a-fA-F]{6}$/u.test(value)) {
    return '<input type="color"' + attr + ' value="' + esc(value) + '">';
  }
  return '<input type="' + (parameter.type === 'color' ? 'text' : 'text') + '"' + attr + ' value="' + esc(value) + '"' + (parameter.type === 'color' ? ' placeholder="#rrggbb"' : '') + '>';
}

export function componentInstanceInspectorMarkup(block: HcBlock): string {
  const meta = readComponentInstanceMeta(block);
  if (!meta) return '';
  const heading = [meta.id, meta.componentId, meta.version ? 'v' + meta.version : ''].filter(Boolean).join(' · ');
  const fields = meta.parameters.map(parameter =>
    '<label class="field"><span>' + esc(parameter.label) + '</span>' + parameterInput(parameter, meta.values[parameter.key] ?? parameter.default) + '</label>'
  ).join('');
  return '<section class="inspector-section component-instance-section"><div class="inspector-title">Component parameters</div>' +
    (heading ? '<p class="inspector-note">' + esc(heading) + '</p>' : '') + fields +
    '<div class="actions-row"><button type="button" class="btn tiny" id="resetComponentParamsBtn">Reset parameters</button></div>' +
    '<p class="inspector-note">Changes update this component instance and its bound SVG fields.</p></section>';
}

export function bindComponentInstanceInspector(root: HTMLElement, block: HcBlock, deps: {
  apply(values: Record<string, string>, changedKeys: string[]): void;
  reset(): void;
}): void {
  const meta = readComponentInstanceMeta(block);
  if (!meta) return;
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-component-param]').forEach(input => {
    input.addEventListener('change', () => {
      const key = input.dataset.componentParam || '';
      if (!key) return;
      deps.apply({ ...meta.values, [key]: input.value }, [key]);
    });
  });
  root.querySelector<HTMLButtonElement>('#resetComponentParamsBtn')?.addEventListener('click', () => deps.reset());
}

/** Build update_block ops that write values into the instance root and every bound descendant SVG. */
export function buildComponentInstanceOps(pageId: string, pageBlocks: HcBlock[], rootBlock: HcBlock, nextValues: Record<string, string>, changedKeys: string[]): HcOp[] {
  const meta = readComponentInstanceMeta(rootBlock);
  if (!meta) return [];
  const changed = new Set(changedKeys);
  const sourceBlocks = rootBlock.shape === 'frame' ? expandSelectionWithFrameDescendants(pageBlocks, [rootBlock]) : [rootBlock];
  const working = new Map<string, { data: Record<string, unknown>; dirty: boolean }>();
  for (const block of sourceBlocks) working.set(block.id, { data: JSON.parse(JSON.stringify(block.data || {})) as Record<string, unknown>, dirty: false });
  for (const block of sourceBlocks) {
    const entry = working.get(block.id)!;
    if (block.type !== 'svg' || !Array.isArray(entry.data.componentBinding)) continue;
    let svg = String(entry.data.svg || '');
    if (!svg) continue;
    let changedSvg = false;
    for (const binding of entry.data.componentBinding) {
      if (!binding || typeof binding !== 'object' || Array.isArray(binding)) continue;
      const parameterKey = typeof (binding as { parameterKey?: unknown }).parameterKey === 'string' ? String((binding as { parameterKey: string }).parameterKey) : '';
      const fieldKey = typeof (binding as { fieldKey?: unknown }).fieldKey === 'string' ? String((binding as { fieldKey: string }).fieldKey) : '';
      if (!parameterKey || !fieldKey || !changed.has(parameterKey) || !(parameterKey in nextValues)) continue;
      const nextSvg = applySvgFieldValue(svg, fieldKey, String(nextValues[parameterKey] ?? ''));
      if (nextSvg !== svg) { svg = nextSvg; changedSvg = true; }
    }
    if (changedSvg) { entry.data.svg = svg; entry.dirty = true; }
  }
  const rootEntry = working.get(rootBlock.id)!;
  const previousRaw = rootBlock.data?.component && typeof rootBlock.data.component === 'object' && !Array.isArray(rootBlock.data.component)
    ? rootBlock.data.component as Record<string, unknown>
    : {};
  const nextComponentValues = { ...meta.values };
  let valuesChanged = false;
  for (const key of changedKeys) {
    if (!(key in nextValues)) continue;
    if (nextComponentValues[key] !== nextValues[key]) { nextComponentValues[key] = nextValues[key]!; valuesChanged = true; }
  }
  if (valuesChanged) {
    rootEntry.data.component = { ...previousRaw, values: nextComponentValues };
    rootEntry.dirty = true;
  }
  const ops: HcOp[] = [];
  for (const block of sourceBlocks) {
    const entry = working.get(block.id)!;
    if (entry.dirty) ops.push({ op: 'update_block', pageId, blockId: block.id, patch: { data: entry.data } });
  }
  return ops;
}
