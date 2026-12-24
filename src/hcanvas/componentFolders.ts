import type { HcComponentFolder } from './types.js';

export interface HcOrderedComponentFolder {
  folder: HcComponentFolder;
  depth: number;
}

const FOLDER_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MAX_FOLDER_NAME = 120;

/** Normalize page-stored component folders: valid ids, parent links, acyclic nesting and single-folder membership. */
export function normalizeComponentFolders(input: unknown, validBlockIds?: ReadonlySet<string>): HcComponentFolder[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input)) return [];
  const folders: HcComponentFolder[] = [];
  const seenIds = new Set<string>();
  for (const item of input) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, MAX_FOLDER_NAME) : '';
    if (!id || !name || seenIds.has(id) || !FOLDER_ID_RE.test(id)) continue;
    seenIds.add(id);
    const parentRaw = typeof raw.parentId === 'string' ? raw.parentId.trim() : '';
    const parentId = parentRaw && parentRaw !== id ? parentRaw : null;
    const blockIds: string[] = [];
    const seenBlocks = new Set<string>();
    if (Array.isArray(raw.blockIds)) {
      for (const value of raw.blockIds) {
        if (typeof value !== 'string' || !value || seenBlocks.has(value)) continue;
        if (validBlockIds && !validBlockIds.has(value)) continue;
        seenBlocks.add(value);
        blockIds.push(value);
      }
    }
    folders.push(blockIds.length ? { id, name, parentId, blockIds } : { id, name, parentId });
  }
  const byId = new Map(folders.map(folder => [folder.id, folder]));
  for (const folder of folders) {
    if (folder.parentId && !byId.has(folder.parentId)) folder.parentId = null;
  }
  for (const folder of folders) {
    const chain = new Set<string>([folder.id]);
    let parentId = folder.parentId || null;
    while (parentId) {
      if (chain.has(parentId)) { folder.parentId = null; break; }
      chain.add(parentId);
      parentId = byId.get(parentId)?.parentId || null;
    }
  }
  const assigned = new Set<string>();
  for (const folder of folders) {
    if (!folder.blockIds?.length) continue;
    folder.blockIds = folder.blockIds.filter(blockId => {
      if (assigned.has(blockId)) return false;
      assigned.add(blockId);
      return true;
    });
    if (!folder.blockIds.length) delete folder.blockIds;
  }
  return folders;
}

/** Folder id plus all nested descendant folder ids. */
export function componentFolderDescendantIds(folders: readonly HcComponentFolder[], folderId: string): Set<string> {
  const ids = new Set<string>([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        changed = true;
      }
    }
  }
  return ids;
}

/** Depth-first folder order with nesting depth for indented trees and move menus. */
export function orderedComponentFolders(folders: readonly HcComponentFolder[]): HcOrderedComponentFolder[] {
  const ids = new Set(folders.map(folder => folder.id));
  const children = new Map<string | null, HcComponentFolder[]>();
  for (const folder of folders) {
    const parentId = folder.parentId && ids.has(folder.parentId) ? folder.parentId : null;
    const list = children.get(parentId) || [];
    list.push(folder);
    children.set(parentId, list);
  }
  const ordered: HcOrderedComponentFolder[] = [];
  const visited = new Set<string>();
  const visit = (parentId: string | null, depth: number): void => {
    for (const folder of children.get(parentId) || []) {
      if (visited.has(folder.id)) continue;
      visited.add(folder.id);
      ordered.push({ folder, depth });
      visit(folder.id, depth + 1);
    }
  };
  visit(null, 0);
  return ordered;
}

/** Resolve which folder currently owns each component block id. */
export function componentFolderBlockMap(folders: readonly HcComponentFolder[], validBlockIds?: ReadonlySet<string>): Map<string, string> {
  const membership = new Map<string, string>();
  for (const folder of folders) {
    for (const blockId of folder.blockIds || []) {
      if (membership.has(blockId)) continue;
      if (validBlockIds && !validBlockIds.has(blockId)) continue;
      membership.set(blockId, folder.id);
    }
  }
  return membership;
}
