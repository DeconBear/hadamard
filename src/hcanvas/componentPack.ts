import { expandSelectionWithFrameDescendants } from './blockClipboard.js';
import { componentFolderDescendantIds, normalizeComponentFolders, orderedComponentFolders } from './componentFolders.js';
import { applySvgFieldValue, inspectSvgFields, type SvgFieldKind } from './svgFields.js';
import { sanitizeSvgMarkup } from './svgMarkup.js';
import type { HcBlock } from './types.js';

export const HCANVAS_PACK_SCHEMA = 'hadamard-canvas-pack/1';
export const HCANVAS_PACK_MAX_BYTES = 2 * 1024 * 1024;

export type HcComponentPackKind = 'svg' | 'group';
export type HcComponentPackParameterType = SvgFieldKind;

export interface HcComponentPackBinding {
  blockId: string;
  fieldKey: string;
}

export interface HcComponentPackParameter {
  key: string;
  label: string;
  type: HcComponentPackParameterType;
  default: string;
  attr?: string;
  min?: number;
  max?: number;
  step?: number;
  options?: Array<{ value: string; label: string }>;
  bindings: HcComponentPackBinding[];
}

export interface HcComponentPackBounds {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HcComponentPackComponent {
  id: string;
  kind: HcComponentPackKind;
  name: string;
  bounds: HcComponentPackBounds;
  block?: HcBlock;
  root?: HcBlock;
  children?: HcBlock[];
  parameters: HcComponentPackParameter[];
  preview?: { svg: string };
}

export interface HcComponentPackFolder {
  id: string;
  name: string;
  parentId?: string | null;
  componentIds: string[];
}

export interface HcComponentPack {
  schema: typeof HCANVAS_PACK_SCHEMA;
  id: string;
  version: string;
  name: string;
  description: string;
  author: string;
  license: string;
  tags: string[];
  components: HcComponentPackComponent[];
  folders?: HcComponentPackFolder[];
}

export interface HcComponentPackExportMeta {
  id?: string;
  version?: string;
  name?: string;
  description?: string;
  author?: string;
  license?: string;
  tags?: string[];
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function text(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64) || 'component';
}

function packId(value: string): boolean {
  return /^@?[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/u.test(value);
}

function componentId(value: string): boolean {
  return /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/u.test(value);
}

function validVersion(value: string): boolean {
  return /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u.test(value);
}

function validLicense(value: string): boolean {
  return value === 'NONE' || /^LicenseRef-[A-Za-z0-9.-]+$/u.test(value) || /^[A-Za-z][A-Za-z0-9.+-]{1,80}$/u.test(value);
}

function tags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(item => text(item, 40)).filter(Boolean))].slice(0, 12);
}

function blockBounds(block: HcBlock): HcComponentPackBounds {
  return { x: 0, y: 0, w: block.w, h: block.h };
}

function normalizedBlock(block: HcBlock, rootX = 0, rootY = 0): HcBlock {
  return {
    ...clone(block),
    x: block.x - rootX,
    y: block.y - rootY,
  };
}

function sanitizedSvg(svg: string): string {
  const trimmed = svg.trim();
  if (!trimmed.startsWith('<svg')) throw new Error('Each SVG block must contain an <svg> root element.');
  return sanitizeSvgMarkup(trimmed);
}

function scopedPreviewSvg(svg: string, prefix: string): { viewBox: string; body: string } {
  const sanitized = sanitizedSvg(svg);
  const viewBox = /\bviewBox="([^"]+)"/u.exec(sanitized)?.[1] || '0 0 100 100';
  const body = sanitized.replace(/^<svg\b[^>]*>/u, '').replace(/<\/svg>$/u, '');
  const scoped = body
    .replace(/\bid="([^"]+)"/gu, (_match, id: string) => 'id="' + prefix + '-' + id + '"')
    .replace(/url\(#([^)]+)\)/gu, (_match, id: string) => 'url(#' + prefix + '-' + id + ')')
    .replace(/\bhref="#([^"]+)"/gu, (_match, id: string) => 'href="#' + prefix + '-' + id + '"');
  return { viewBox, body: scoped };
}

function componentPreview(blocks: HcBlock[], name: string, bounds: HcComponentPackBounds): { svg: string } {
  const svgBlocks = blocks.filter(block => block.type === 'svg' && typeof block.data?.svg === 'string');
  if (svgBlocks.length === 1 && blocks.length === 1) return { svg: sanitizedSvg(String(svgBlocks[0]!.data!.svg)) };
  const parts = svgBlocks.map((block, index) => {
    const preview = scopedPreviewSvg(String(block.data!.svg), 'component-' + index);
    return '<svg x="' + block.x + '" y="' + block.y + '" width="' + block.w + '" height="' + block.h + '" viewBox="' + preview.viewBox + '">' + preview.body + '</svg>';
  });
  if (!parts.length) {
    const escaped = name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    parts.push('<text x="12" y="28" font-family="Arial, sans-serif" font-size="14" fill="#334155">' + escaped + '</text>');
  }
  return { svg: sanitizeSvgMarkup('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + Math.max(1, bounds.w) + ' ' + Math.max(1, bounds.h) + '">' + parts.join('') + '</svg>') };
}

function parameterKey(base: string, used: Set<string>): string {
  const initial = slug(base);
  let candidate = initial;
  let index = 2;
  while (used.has(candidate)) { candidate = initial + '-' + index; index += 1; }
  used.add(candidate);
  return candidate;
}

function collectParameters(blocks: HcBlock[]): HcComponentPackParameter[] {
  const parameters: HcComponentPackParameter[] = [];
  const used = new Set<string>();
  for (const block of blocks) {
    if (block.type !== 'svg') continue;
    const fields = inspectSvgFields(String(block.data?.svg || ''));
    for (const field of fields) {
      const existing = parameters.find(parameter => parameter.key === field.key);
      if (existing && existing.type === field.kind && existing.attr === field.attr) {
        existing.bindings.push({ blockId: block.id, fieldKey: field.key });
        continue;
      }
      const key = existing ? parameterKey((block.name || 'block') + '-' + field.key, used) : parameterKey(field.key, used);
      parameters.push({
        key,
        label: field.label,
        type: field.kind,
        default: field.value,
        ...(field.attr ? { attr: field.attr } : {}),
        ...(field.min !== undefined ? { min: field.min } : {}),
        ...(field.max !== undefined ? { max: field.max } : {}),
        ...(field.step !== undefined ? { step: field.step } : {}),
        ...(field.options ? { options: field.options } : {}),
        bindings: [{ blockId: block.id, fieldKey: field.key }],
      });
    }
  }
  return parameters;
}

function packComponentFromBlock(root: HcBlock, children: HcBlock[], idHint?: string): HcComponentPackComponent {
  const all = [root, ...children];
  return {
    id: slug(idHint || root.name || root.id),
    kind: 'group',
    name: root.name || 'Component group',
    bounds: blockBounds(root),
    root,
    children,
    parameters: collectParameters(all),
    preview: componentPreview(all, root.name || 'Component group', blockBounds(root)),
  };
}

function atomicPackComponent(block: HcBlock): HcComponentPackComponent {
  return {
    id: slug(block.name || block.id),
    kind: 'svg',
    name: block.name || 'SVG component',
    bounds: blockBounds(block),
    block: { ...normalizedBlock(block, block.x, block.y), frameId: null },
    parameters: collectParameters([block]),
    preview: componentPreview([block], block.name || 'SVG component', blockBounds(block)),
  };
}

function framePackComponent(pageBlocks: HcBlock[], frame: HcBlock): HcComponentPackComponent {
  const expanded = expandSelectionWithFrameDescendants(pageBlocks, [frame]);
  const root = { ...normalizedBlock(expanded[0]!, expanded[0]!.x, expanded[0]!.y), frameId: null };
  const children = expanded.slice(1).map(block => normalizedBlock(block, expanded[0]!.x, expanded[0]!.y));
  return packComponentFromBlock(root, children, root.name);
}

function uniquePackComponent(component: HcComponentPackComponent, used: Set<string>): HcComponentPackComponent {
  const base = component.id;
  let id = base;
  let index = 2;
  while (used.has(id)) { id = base + '-' + index; index += 1; }
  used.add(id);
  return id === component.id ? component : { ...component, id };
}

function packEnvelope(meta: HcComponentPackExportMeta, components: HcComponentPackComponent[], defaultName: string, folders?: HcComponentPackFolder[]): HcComponentPack {
  return {
    schema: HCANVAS_PACK_SCHEMA,
    id: meta.id || 'local/' + slug(meta.name || defaultName),
    version: meta.version || '1.0.0',
    name: meta.name || defaultName,
    description: meta.description || '',
    author: meta.author || '',
    license: meta.license || 'LicenseRef-Proprietary',
    tags: meta.tags || [],
    components,
    ...(folders?.length ? { folders } : {}),
  };
}

export function buildComponentPack(pageBlocks: HcBlock[], selectedBlockIds: string[], meta: HcComponentPackExportMeta = {}): HcComponentPack {
  const ids = selectedBlockIds.length ? selectedBlockIds : pageBlocks.filter(block => block.type === 'svg').map(block => block.id);
  const selected = pageBlocks.filter(block => ids.includes(block.id));
  if (!selected.length) throw new Error('Select at least one SVG block or frame container to export.');
  if (selected.some(block => block.type !== 'svg' && block.shape !== 'frame')) throw new Error('Only SVG blocks and frame containers are supported in the offline component pack.');
  const expanded = expandSelectionWithFrameDescendants(pageBlocks, selected);
  if (expanded.length === 1 && expanded[0]!.type === 'svg') {
    const component = atomicPackComponent(expanded[0]!);
    return normalizeComponentPack(packEnvelope(meta, [component], component.name));
  }
  if (selected.length === 1 && selected[0]!.shape === 'frame') {
    const component = framePackComponent(pageBlocks, selected[0]!);
    return normalizeComponentPack(packEnvelope(meta, [component], component.name));
  }
  const minX = Math.min(...expanded.map(block => block.x)) - 16;
  const minY = Math.min(...expanded.map(block => block.y)) - 16;
  const maxX = Math.max(...expanded.map(block => block.x + block.w)) + 16;
  const maxY = Math.max(...expanded.map(block => block.y + block.h)) + 16;
  const sourceRoot: HcBlock = {
    id: 'component_root', type: 'shape', shape: 'frame', name: meta.name || 'Component group',
    x: minX, y: minY, w: maxX - minX, h: maxY - minY, z: 0,
    style: { fill: 'transparent', frameChrome: 'hidden' },
  };
  const root = normalizedBlock(sourceRoot, minX, minY);
  const included = new Set(expanded.map(block => block.id));
  const children = expanded.map(block => {
    const normalized = normalizedBlock(block, minX, minY);
    return { ...normalized, frameId: block.frameId && included.has(block.frameId) ? block.frameId : 'component_root' };
  });
  const component = packComponentFromBlock(root, children, root.name);
  return normalizeComponentPack(packEnvelope(meta, [component], component.name));
}

function applyPreviewValues(blocks: HcBlock[], component: HcComponentPackComponent, values?: Record<string, string>): HcBlock[] {
  if (!values) return blocks;
  return blocks.map(block => {
    if (block.type !== 'svg') return block;
    let svg = String(block.data?.svg || '');
    if (!svg) return block;
    for (const parameter of component.parameters) {
      if (!(parameter.key in values)) continue;
      for (const binding of parameter.bindings) {
        if (binding.blockId === block.id) svg = applySvgFieldValue(svg, binding.fieldKey, values[parameter.key] ?? '');
      }
    }
    return { ...block, data: { ...(block.data || {}), svg } };
  });
}

/** Render a trial preview for one component with optional parameter overrides; never executes component code. */
export function renderComponentPackPreview(component: HcComponentPackComponent, values?: Record<string, string>): { svg: string } {
  const source = component.kind === 'svg' ? [component.block!] : [component.root!, ...(component.children || [])];
  return componentPreview(applyPreviewValues(source, component, values), component.name, component.bounds);
}

export function buildComponentFolderPack(pageBlocks: HcBlock[], pageFolders: unknown, folderId: string, meta: HcComponentPackExportMeta = {}): HcComponentPack {
  const componentBlocks = pageBlocks.filter(block => block.type === 'svg' || block.shape === 'frame');
  const validIds = new Set(componentBlocks.map(block => block.id));
  const folders = normalizeComponentFolders(pageFolders, validIds) || [];
  const rootFolder = folders.find(folder => folder.id === folderId);
  if (!rootFolder) throw new Error('Component folder not found.');
  const subtree = componentFolderDescendantIds(folders, folderId);
  const ordered = orderedComponentFolders(folders).filter(({ folder }) => subtree.has(folder.id));
  const blockById = new Map(componentBlocks.map(block => [block.id, block]));
  const seen = new Set<string>();
  const candidates: HcBlock[] = [];
  for (const { folder } of ordered) {
    for (const blockId of folder.blockIds || []) {
      if (seen.has(blockId)) continue;
      const block = blockById.get(blockId);
      if (!block) continue;
      seen.add(blockId);
      candidates.push(block);
    }
  }
  const selectedFrames = new Set(candidates.filter(block => block.shape === 'frame').map(block => block.id));
  const insideSelectedFrame = (block: HcBlock): boolean => {
    const visited = new Set<string>([block.id]);
    let parentId = block.frameId || null;
    while (parentId && !visited.has(parentId)) {
      if (selectedFrames.has(parentId)) return true;
      visited.add(parentId);
      parentId = blockById.get(parentId)?.frameId || null;
    }
    return false;
  };
  const roots = candidates.filter(block => !insideSelectedFrame(block));
  if (!roots.length) throw new Error('Component folder has no SVG or frame components to export.');
  const usedIds = new Set<string>();
  const componentByBlock = new Map<string, string>();
  const components = roots.map(root => {
    const component = uniquePackComponent(root.type === 'svg' ? atomicPackComponent(root) : framePackComponent(pageBlocks, root), usedIds);
    componentByBlock.set(root.id, component.id);
    return component;
  });
  const packFolders: HcComponentPackFolder[] = ordered.map(({ folder }) => ({
    id: folder.id,
    name: folder.name,
    parentId: folder.parentId && subtree.has(folder.parentId) ? folder.parentId : null,
    componentIds: (folder.blockIds || []).map(blockId => componentByBlock.get(blockId)).filter((id): id is string => Boolean(id)),
  }));
  return normalizeComponentPack(packEnvelope({ ...meta, name: meta.name || rootFolder.name }, components, rootFolder.name, packFolders));
}

function validateParameter(input: unknown, componentBlocks: Set<string>, used: Set<string>): HcComponentPackParameter {
  if (!input || typeof input !== 'object') throw new Error('Invalid component parameter.');
  const value = input as Record<string, unknown>;
  const key = text(value.key, 100);
  if (!componentId(key) || used.has(key)) throw new Error('Invalid or duplicate parameter key: ' + key);
  used.add(key);
  const type = value.type;
  if (type !== 'text' && type !== 'color' && type !== 'number' && type !== 'select') throw new Error('Invalid parameter type for ' + key);
  const label = text(value.label, 120) || key;
  const defaultValue = typeof value.default === 'string' || typeof value.default === 'number' ? String(value.default) : '';
  const bindings = Array.isArray(value.bindings) ? value.bindings : [];
  if (!bindings.length || bindings.length > 100) throw new Error('Parameter ' + key + ' must declare at least one binding.');
  const normalizedBindings = bindings.map(binding => {
    if (!binding || typeof binding !== 'object') throw new Error('Invalid binding for parameter ' + key);
    const record = binding as Record<string, unknown>;
    const blockId = text(record.blockId, 120);
    const fieldKey = text(record.fieldKey, 120);
    if (!componentBlocks.has(blockId) || !fieldKey) throw new Error('Parameter ' + key + ' references an unknown block or field.');
    return { blockId, fieldKey };
  });
  return {
    key, label, type, default: defaultValue,
    ...(value.attr ? { attr: text(value.attr, 80) } : {}),
    ...(value.min !== undefined && Number.isFinite(Number(value.min)) ? { min: Number(value.min) } : {}),
    ...(value.max !== undefined && Number.isFinite(Number(value.max)) ? { max: Number(value.max) } : {}),
    ...(value.step !== undefined && Number(value.step) > 0 ? { step: Number(value.step) } : {}),
    ...(Array.isArray(value.options) && type === 'select' ? {
      options: value.options.slice(0, 100).map(option => {
        if (!option || typeof option !== 'object') throw new Error('Invalid select option for ' + key);
        const record = option as Record<string, unknown>;
        const optionValue = text(record.value, 120);
        const optionLabel = text(record.label, 120) || optionValue;
        if (!optionValue) throw new Error('Invalid select option value for ' + key);
        return { value: optionValue, label: optionLabel };
      }),
    } : {}),
    bindings: normalizedBindings,
  };
}

function validateBlock(input: unknown, path: string): HcBlock {
  if (!input || typeof input !== 'object') throw new Error(path + ' must be a block object.');
  const block = clone(input) as HcBlock;
  if (typeof block.id !== 'string' || !block.id || typeof block.type !== 'string' || !block.type) throw new Error(path + ' requires a valid id and type.');
  for (const field of ['x', 'y', 'w', 'h', 'z'] as const) {
    if (field !== 'z' && !Number.isFinite(block[field])) throw new Error(path + '.' + field + ' must be finite.');
    if (field === 'z' && block.z !== undefined && !Number.isFinite(block.z)) throw new Error(path + '.z must be finite.');
  }
  if (block.w <= 0 || block.h <= 0) throw new Error(path + ' must have positive dimensions.');
  if (block.type === 'svg') block.data = { ...(block.data || {}), svg: sanitizedSvg(String(block.data?.svg || '')) };
  return block;
}

export function normalizeComponentPack(input: unknown): HcComponentPack {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('A component pack must be a JSON object.');
  const value = input as Record<string, unknown>;
  if (value.schema !== HCANVAS_PACK_SCHEMA) throw new Error('Unsupported component pack schema: ' + String(value.schema));
  if (JSON.stringify(value).length > HCANVAS_PACK_MAX_BYTES) throw new Error('Component pack exceeds the 2 MiB limit.');
  const id = text(value.id, 140);
  const version = text(value.version, 40);
  const name = text(value.name, 160);
  if (!packId(id)) throw new Error('Invalid component pack id; expected scope/name.');
  if (!validVersion(version)) throw new Error('Invalid component pack version; expected semver.');
  if (!name) throw new Error('Component pack name is required.');
  const license = text(value.license, 100);
  if (!validLicense(license)) throw new Error('A valid SPDX license, LicenseRef, or NONE is required.');
  if (!Array.isArray(value.components) || !value.components.length || value.components.length > 100) throw new Error('A component pack must contain 1..100 components.');
  const components = value.components.map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error('Invalid component at index ' + index);
    const item = raw as Record<string, unknown>;
    const idValue = text(item.id, 80) || 'component-' + (index + 1);
    if (!idValue) throw new Error('Invalid component id at index ' + index);
    if (item.kind !== 'svg' && item.kind !== 'group') throw new Error('Invalid component kind for ' + idValue);
    const kind = item.kind as HcComponentPackKind;
    const nameValue = text(item.name, 160) || idValue;
    const bounds = item.bounds as HcComponentPackBounds | undefined;
    if (!bounds || ![bounds.x, bounds.y, bounds.w, bounds.h].every(Number.isFinite) || bounds.w <= 0 || bounds.h <= 0) throw new Error('Invalid bounds for ' + idValue);
    let block: HcBlock | undefined;
    let root: HcBlock | undefined;
    let children: HcBlock[] | undefined;
    const all: HcBlock[] = [];
    if (kind === 'svg') {
      block = { ...validateBlock(item.block, idValue + '.block'), x: 0, y: 0, frameId: null };
      if (block.type !== 'svg') throw new Error('Atomic component ' + idValue + ' must contain an SVG block.');
      all.push(block);
    } else {
      root = validateBlock(item.root, idValue + '.root');
      if (root.type !== 'shape' || root.shape !== 'frame') throw new Error('Group root ' + idValue + ' must be a frame.');
      root.style = { ...(root.style || {}), fill: 'transparent', frameChrome: 'hidden' };
      root.frameId = null;
      const originX = root.x;
      const originY = root.y;
      root.x = 0;
      root.y = 0;
      children = (Array.isArray(item.children) ? item.children : []).map((child, childIndex) => {
        const normalized = validateBlock(child, idValue + '.children[' + childIndex + ']');
        normalized.x -= originX;
        normalized.y -= originY;
        return normalized;
      });
      if (!children.length) throw new Error('Group ' + idValue + ' must contain at least one child block.');
      if (children.some(child => child.frameId === null || child.frameId === undefined)) throw new Error('Group ' + idValue + ' has a child without a frame parent: ' + JSON.stringify(children.filter(child => child.frameId === null || child.frameId === undefined).map(child => ({ id: child.id, frameId: child.frameId }))));
      const ids = new Set([root.id, ...children.map(child => child.id)]);
      for (const child of children) if (child.frameId && !ids.has(child.frameId)) throw new Error('Group ' + idValue + ' references an unknown frame parent.');
      all.push(root, ...children);
    }
    const blockIds = new Set(all.map(itemBlock => itemBlock.id));
    if (blockIds.size !== all.length) throw new Error('Duplicate block IDs in ' + idValue);
    const used = new Set<string>();
    const parameters = (Array.isArray(item.parameters) ? item.parameters : []).map(parameter => validateParameter(parameter, blockIds, used));
    if (parameters.length > 100) throw new Error('Too many parameters in ' + idValue);
    const preview = item.preview && typeof item.preview === 'object' && typeof (item.preview as Record<string, unknown>).svg === 'string'
      ? { svg: sanitizedSvg(String((item.preview as Record<string, unknown>).svg)) }
      : componentPreview(all, nameValue, bounds);
    return { id: idValue, kind, name: nameValue, bounds: { ...bounds, x: 0, y: 0 }, ...(block ? { block } : {}), ...(root ? { root } : {}), ...(children ? { children } : {}), parameters, preview };
  });
  const ids = new Set(components.map(component => component.id));
  if (ids.size !== components.length) throw new Error('Duplicate component IDs in the pack.');
  let folders: HcComponentPackFolder[] | undefined;
  if (value.folders !== undefined) {
    if (!Array.isArray(value.folders)) throw new Error('Component pack folders must be an array.');
    if (value.folders.length > 100) throw new Error('A component pack can contain at most 100 folders.');
    const folderIds = new Set<string>();
    const assigned = new Set<string>();
    folders = value.folders.map((raw, index) => {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Invalid folder at index ' + index);
      const item = raw as Record<string, unknown>;
      const folderId = text(item.id, 80);
      if (!folderId || !/^[A-Za-z0-9_-]{1,80}$/u.test(folderId)) throw new Error('Invalid folder id at index ' + index);
      if (folderIds.has(folderId)) throw new Error('Duplicate component pack folder id: ' + folderId);
      folderIds.add(folderId);
      const folderName = text(item.name, 120);
      if (!folderName) throw new Error('Component pack folder name is required for ' + folderId);
      let parentId: string | null = null;
      if (item.parentId !== undefined && item.parentId !== null) {
        parentId = text(item.parentId, 80);
        if (!parentId) throw new Error('Invalid component pack folder parent for ' + folderId);
      }
      if (!Array.isArray(item.componentIds)) throw new Error('Component pack folder ' + folderId + ' must list componentIds.');
      const folderComponentIds = [...new Set(item.componentIds.map(componentIdValue => {
        if (typeof componentIdValue !== 'string' || !ids.has(componentIdValue)) throw new Error('Component pack folder ' + folderId + ' references an unknown component.');
        return componentIdValue;
      }))];
      for (const componentIdValue of folderComponentIds) {
        if (assigned.has(componentIdValue)) throw new Error('Component ' + componentIdValue + ' belongs to more than one folder.');
        assigned.add(componentIdValue);
      }
      return { id: folderId, name: folderName, parentId, componentIds: folderComponentIds };
    });
    for (const folder of folders) {
      if (folder.parentId && !folderIds.has(folder.parentId)) throw new Error('Component pack folder ' + folder.id + ' references an unknown parent folder.');
    }
    for (const folder of folders) {
      const chain = new Set<string>([folder.id]);
      let parentId = folder.parentId || null;
      while (parentId) {
        if (chain.has(parentId)) throw new Error('Component pack folder hierarchy contains a cycle.');
        chain.add(parentId);
        parentId = folders.find(item => item.id === parentId)?.parentId || null;
      }
    }
  }
  return {
    schema: HCANVAS_PACK_SCHEMA,
    id,
    version,
    name,
    description: text(value.description, 600),
    author: text(value.author, 160),
    license,
    tags: tags(value.tags),
    components,
    ...(folders?.length ? { folders } : {}),
  };
}
