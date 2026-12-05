import type { HcSelectionItem, HcSelectionSource } from './selectionTypes.js';

export interface HcAgentTargetContent {
  kind: 'selection' | 'page';
  items: HcSelectionItem[];
}

export interface HcAgentTarget {
  version: 1;
  document: { id: string; title: string };
  page: { id: string; title: string };
  cell?: { id: string; type: string };
  block?: { id: string; type: string };
  source?: HcSelectionSource;
  revision: number;
  baseRevision?: number;
  stale?: boolean;
  windowSessionId?: string;
  selection?: { id: string; expiresAt: string };
  content?: HcAgentTargetContent;
}

export class HcAgentTargetError extends Error {
  constructor(readonly code: string, message: string, readonly details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'HcAgentTargetError';
  }
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function revision(value: unknown): number {
  if (value === undefined) return 0;
  if (!Number.isInteger(value) || Number(value) < 0) throw new HcAgentTargetError('invalid_target', 'Target revision must be a non-negative integer.');
  return Number(value);
}

function parseSource(value: unknown): HcSelectionSource | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const source = value as Record<string, unknown>;
  if (source.kind === 'page') {
    const docId = text(source.docId);
    const pageId = text(source.pageId);
    if (!docId || !pageId) throw new HcAgentTargetError('invalid_target', 'Target page source requires docId and pageId.');
    return { kind: 'page', docId, pageId, ...(text(source.title) ? { title: text(source.title) } : {}) };
  }
  if (source.kind === 'file') {
    const rootId = text(source.rootId);
    const path = text(source.path);
    if (!rootId || !path) throw new HcAgentTargetError('invalid_target', 'Target file source requires rootId and path.');
    return { kind: 'file', rootId, path, ...(text(source.title) ? { title: text(source.title) } : {}) };
  }
  throw new HcAgentTargetError('invalid_target', 'Target source must be page or file.');
}

function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }

function parseContent(value: unknown): HcAgentTargetContent | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HcAgentTargetError('invalid_target', 'Target content must be an object.');
  const content = value as Record<string, unknown>;
  if (content.kind !== 'selection' && content.kind !== 'page') throw new HcAgentTargetError('invalid_target', 'Target content kind must be selection or page.');
  if (!Array.isArray(content.items) || content.items.length > 200) throw new HcAgentTargetError('invalid_target', 'Target content must contain at most 200 items.');
  const items = content.items.map((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new HcAgentTargetError('invalid_target', 'Target content item ' + index + ' must be an object.');
    const value = item as Record<string, unknown>;
    if (!text(value.id) || !text(value.type) || !text(value.view) || !text(value.label)) throw new HcAgentTargetError('invalid_target', 'Target content items require id, type, view and label.');
    return clone(value) as unknown as HcSelectionItem;
  });
  const result: HcAgentTargetContent = { kind: content.kind, items };
  if (JSON.stringify(result).length > 2 * 1024 * 1024) throw new HcAgentTargetError('invalid_target', 'Target content exceeds the 2 MiB limit. Select fewer or smaller items.');
  return result;
}

export function withAgentTargetContent(target: HcAgentTarget, kind: HcAgentTargetContent['kind'], items: HcSelectionItem[]): HcAgentTarget {
  return { ...target, content: parseContent({ kind, items }) };
}

export function parseAgentTarget(value: unknown): HcAgentTarget {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HcAgentTargetError('invalid_target', 'Agent target must be a JSON object.');
  const input = value as Record<string, unknown>;
  if (input.version !== 1) throw new HcAgentTargetError('invalid_target', 'Agent target version must be 1.');
  const document = input.document as Record<string, unknown> | undefined;
  const page = input.page as Record<string, unknown> | undefined;
  const documentId = text(document?.id);
  const pageId = text(page?.id);
  if (!documentId || !pageId) throw new HcAgentTargetError('invalid_target', 'Agent target requires document.id and page.id.');
  const result: HcAgentTarget = {
    version: 1,
    document: { id: documentId, title: text(document?.title, documentId) },
    page: { id: pageId, title: text(page?.title, pageId) },
    revision: revision(input.revision),
  };
  const source = parseSource(input.source);
  if (source) result.source = source;
  if (input.cell && typeof input.cell === 'object') {
    const cell = input.cell as Record<string, unknown>;
    const id = text(cell.id);
    if (id) result.cell = { id, type: text(cell.type, 'cell') };
  }
  if (input.block && typeof input.block === 'object') {
    const block = input.block as Record<string, unknown>;
    const id = text(block.id);
    if (id) result.block = { id, type: text(block.type, 'block') };
  }
  const windowSessionId = text(input.windowSessionId);
  if (windowSessionId) result.windowSessionId = windowSessionId;
  if (input.baseRevision !== undefined) result.baseRevision = revision(input.baseRevision);
  if (input.stale === true) result.stale = true;
  if (input.selection && typeof input.selection === 'object') {
    const selection = input.selection as Record<string, unknown>;
    const id = text(selection.id);
    const expiresAt = text(selection.expiresAt);
    if (!id || !expiresAt) throw new HcAgentTargetError('invalid_target', 'Target selection requires id and expiresAt.');
    result.selection = { id, expiresAt };
  }
  const content = parseContent(input.content);
  if (content) result.content = content;
  return result;
}

export function agentTargetTitle(target: HcAgentTarget): string {
  const item = target.cell ? ' / ' + target.cell.type + ' · ' + target.cell.id : target.block ? ' / ' + target.block.type + ' · ' + target.block.id : '';
  return target.document.title + ' / ' + target.page.title + item;
}

function quoted(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function locationSource(source: HcSelectionSource): HcSelectionSource {
  const title = source.title ? { title: source.title } : {};
  return source.kind === 'page'
    ? { kind: 'page', docId: source.docId, pageId: source.pageId, ...title }
    : { kind: 'file', rootId: source.rootId, path: source.path, ...title };
}

export function agentTargetLocation(target: HcAgentTarget): HcAgentTarget {
  return {
    version: 1,
    document: { id: target.document.id, title: target.document.title },
    page: { id: target.page.id, title: target.page.title },
    ...(target.cell ? { cell: { id: target.cell.id, type: target.cell.type } } : {}),
    ...(target.block ? { block: { id: target.block.id, type: target.block.type } } : {}),
    ...(target.source ? { source: locationSource(target.source) } : {}),
    revision: target.revision,
    ...(target.windowSessionId ? { windowSessionId: target.windowSessionId } : {}),
  };
}

function locationJson(target: HcAgentTarget): string {
  return JSON.stringify(agentTargetLocation(target)).replace(/[$`%!]/gu, character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));
}

/**
 * The two copyable CLI entry points used by the Inspector and sidebar menus.
 *
 * A document command prints the document outline; a page command prints that
 * page (including Notebook cells or canvas blocks). Both carry --workspace so
 * an agent running in any directory reconnects to the Hcanvas window that owns
 * the item. They deliberately contain no service token or selection JSON.
 */
export function documentCliCommand(docId: string, options: { workspace?: string } = {}): string {
  const route = options.workspace ? ' --workspace ' + quoted(options.workspace) : '';
  return 'hcanvas read ' + quoted(docId) + route + ' --format outline --pretty';
}

export function pageCliCommand(docId: string, pageId: string, options: { workspace?: string } = {}): string {
  const route = options.workspace ? ' --workspace ' + quoted(options.workspace) : '';
  return 'hcanvas read ' + quoted(docId) + route + ' --page ' + quoted(pageId) + ' --format page --pretty';
}

export function agentTargetDocumentCli(target: HcAgentTarget, options: { workspace?: string } = {}): string {
  return documentCliCommand(target.document.id, options);
}

export function agentTargetPageCli(target: HcAgentTarget, options: { workspace?: string } = {}): string {
  return pageCliCommand(target.document.id, target.page.id, options);
}

export function agentTargetLocationCli(target: HcAgentTarget, options: { workspace?: string } = {}): string {
  const route = options.workspace ? ' --workspace ' + quoted(options.workspace) : '';
  return 'hcanvas agent tree' + route + ' --target ' + quoted(locationJson(target)) + ' --activate --pretty';
}

export function agentTargetCli(target: HcAgentTarget, action: 'tree' | 'run'): string {
  const session = target.windowSessionId || 'session_...';
  if (action === 'tree') return 'hcanvas agent tree --session ' + quoted(session) + ' --page ' + quoted(target.page.id) + ' --pretty';
  const selection = target.selection ? ' --selection ' + quoted(target.selection.id) : '';
  return 'hcanvas agent run --file script.js --session ' + quoted(session) + selection + ' --pretty';
}

export function agentTargetJson(target: HcAgentTarget): string {
  return JSON.stringify(target, null, 2);
}
