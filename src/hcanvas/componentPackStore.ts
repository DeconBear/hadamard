import { cloneBlocksForPlacement } from './blockClipboard.js';
import { buildComponentPack, normalizeComponentPack, type HcComponentPack, type HcComponentPackComponent, type HcComponentPackFolder, type HcComponentPackParameter } from './componentPack.js';
import { applySvgFieldValue } from './svgFields.js';
import type { HcSvgPreset } from './svgPresets.js';
import { hcId, type HcBlock } from './types.js';

export interface HcComponentPackImportOptions {
  position?: { x: number; y: number };
  nextZ?: number;
  createId?: (prefix: string) => string;
  /** Optional trial values keyed by component id then parameter key. */
  values?: Record<string, Record<string, string>>;
}

export interface HcComponentPackInstance {
  blocks: HcBlock[];
  rootBlockIds: string[];
  componentRoots: Record<string, string>;
  folders: HcComponentPackFolder[];
}

function valuesFor(parameters: HcComponentPackParameter[]): Record<string, string> {
  return Object.fromEntries(parameters.map(parameter => [parameter.key, parameter.default]));
}

function parameterDefinition(parameter: HcComponentPackParameter): Record<string, unknown> {
  return {
    key: parameter.key,
    label: parameter.label,
    type: parameter.type,
    default: parameter.default,
    ...(parameter.attr ? { attr: parameter.attr } : {}),
    ...(parameter.min !== undefined ? { min: parameter.min } : {}),
    ...(parameter.max !== undefined ? { max: parameter.max } : {}),
    ...(parameter.step !== undefined ? { step: parameter.step } : {}),
    ...(parameter.options ? { options: parameter.options.map(option => ({ value: option.value, label: option.label })) } : {}),
  };
}

function componentData(pack: HcComponentPack, component: HcComponentPackComponent, values: Record<string, string>): Record<string, unknown> {
  return {
    id: pack.id,
    componentId: component.id,
    version: pack.version,
    values,
    parameters: component.parameters.map(parameterDefinition),
  };
}

function bindingData(component: HcComponentPackComponent, sourceBlockId: string): Array<{ parameterKey: string; fieldKey: string }> {
  const result: Array<{ parameterKey: string; fieldKey: string }> = [];
  for (const parameter of component.parameters) {
    for (const binding of parameter.bindings) {
      if (binding.blockId === sourceBlockId) result.push({ parameterKey: parameter.key, fieldKey: binding.fieldKey });
    }
  }
  return result;
}

function instantiateComponent(pack: HcComponentPack, component: HcComponentPackComponent, options: Required<HcComponentPackImportOptions>, index: number): { blocks: HcBlock[]; rootBlockId: string } {
  const offsetX = options.position.x + index * 24;
  const offsetY = options.position.y + index * 24;
  const nextZ = options.nextZ + index * 1000;
  const source = component.kind === 'svg' ? [component.block!] : [component.root!, ...(component.children || [])];
  const overrideValues = options.values[component.id] || {};
  const values = { ...valuesFor(component.parameters), ...Object.fromEntries(Object.entries(overrideValues).filter(([key, value]) => key in valuesFor(component.parameters) && typeof value === 'string')) };
  const sourceWithValues = source.map(sourceBlock => {
    if (sourceBlock.type !== 'svg') return sourceBlock;
    const current = String(sourceBlock.data?.svg || '');
    if (!current) return sourceBlock;
    let svg = current;
    for (const parameter of component.parameters) {
      const value = values[parameter.key];
      if (value === undefined || value === parameter.default) continue;
      for (const binding of parameter.bindings) {
        if (binding.blockId === sourceBlock.id) svg = applySvgFieldValue(svg, binding.fieldKey, value);
      }
    }
    return svg === current ? sourceBlock : { ...sourceBlock, data: { ...(sourceBlock.data || {}), svg } };
  });
  const blocks = cloneBlocksForPlacement(sourceWithValues, { offsetX, offsetY, nextZ, createId: options.createId });
  const root = blocks[0]!;
  root.data = { ...(root.data || {}), component: componentData(pack, component, values) };
  if (component.kind === 'group') root.frameId = null;
  source.forEach((sourceBlock, blockIndex) => {
    if (sourceBlock.type !== 'svg') return;
    const block = blocks[blockIndex]!;
    const bindings = bindingData(component, sourceBlock.id);
    if (bindings.length) block.data = { ...(block.data || {}), componentBinding: bindings };
  });
  return { blocks, rootBlockId: root.id };
}

export function instantiateComponentPack(input: unknown, options: HcComponentPackImportOptions = {}): HcComponentPackInstance {
  const pack = normalizeComponentPack(input);
  const normalizedOptions: Required<HcComponentPackImportOptions> = {
    position: options.position || { x: 24, y: 24 },
    nextZ: options.nextZ ?? 1,
    createId: options.createId || hcId,
    values: options.values || {},
  };
  const blocks: HcBlock[] = [];
  const rootBlockIds: string[] = [];
  const componentRoots: Record<string, string> = {};
  pack.components.forEach((component, index) => {
    const instance = instantiateComponent(pack, component, normalizedOptions, index);
    blocks.push(...instance.blocks);
    rootBlockIds.push(instance.rootBlockId);
    componentRoots[component.id] = instance.rootBlockId;
  });
  return { blocks, rootBlockIds, componentRoots, folders: pack.folders || [] };
}

/** Convert a legacy SVG preset into the same offline package without changing its stored record. */
export function componentPackFromSvgPreset(preset: HcSvgPreset, scope: 'builtin' | 'project' | 'user' = 'user'): HcComponentPack {
  const block: HcBlock = {
    id: 'block_' + preset.id,
    type: 'svg',
    name: preset.name,
    x: 0,
    y: 0,
    w: preset.width,
    h: preset.height,
    z: 1,
    data: { title: preset.name, background: 'transparent', svg: preset.svg },
  };
  return buildComponentPack([block], [block.id], {
    id: scope + '/' + preset.id,
    version: '1.0.0',
    name: preset.name,
    description: preset.description,
    license: 'LicenseRef-Proprietary',
  });
}
