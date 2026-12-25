import { cloneBlocksForPlacement } from './blockClipboard.js';
import { buildComponentPack, normalizeComponentPack, type HcComponentPack, type HcComponentPackComponent, type HcComponentPackFolder, type HcComponentPackParameter } from './componentPack.js';
import type { HcSvgPreset } from './svgPresets.js';
import { hcId, type HcBlock } from './types.js';

export interface HcComponentPackImportOptions {
  position?: { x: number; y: number };
  nextZ?: number;
  createId?: (prefix: string) => string;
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

function componentData(pack: HcComponentPack, component: HcComponentPackComponent): Record<string, unknown> {
  return {
    id: pack.id,
    componentId: component.id,
    version: pack.version,
    values: valuesFor(component.parameters),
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
  const blocks = cloneBlocksForPlacement(source, { offsetX, offsetY, nextZ, createId: options.createId });
  const root = blocks[0]!;
  root.data = { ...(root.data || {}), component: componentData(pack, component) };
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
