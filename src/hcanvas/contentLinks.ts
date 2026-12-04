import type { NotebookSource } from './notebook/references.js';

export type HcContentTarget =
  | { kind: 'document'; docId: string }
  | { kind: 'page'; docId: string; pageId: string }
  | { kind: 'block'; docId: string; pageId: string; blockId: string }
  | { kind: 'cell'; source: NotebookSource; cellId: string }
  | { kind: 'figure'; source: NotebookSource; cellId: string; figureId: string }
  | { kind: 'file'; rootId: string; path: string };

function safeId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/u.test(value);
}

function safeFilePath(value: string): boolean {
  return Boolean(value && value.length <= 500 && !value.includes('\0') && !value.includes('\\') && !value.startsWith('/') && !value.split('/').includes('..'));
}

function encodeSegment(value: string): string {
  return encodeURIComponent(value);
}

export function documentContentLink(docId: string): string {
  return 'hc://doc/' + encodeSegment(docId);
}

export function pageContentLink(docId: string, pageId: string): string {
  return 'hc://page/' + encodeSegment(docId) + '/' + encodeSegment(pageId);
}

export function blockContentLink(docId: string, pageId: string, blockId: string): string {
  return 'hc://block/' + encodeSegment(docId) + '/' + encodeSegment(pageId) + '/' + encodeSegment(blockId);
}

export function fileContentLink(rootId: string, filePath: string): string {
  return 'hc://file/' + encodeSegment(rootId) + '/' + encodeSegment(filePath);
}

export function cellContentLink(source: NotebookSource, cellId: string): string {
  if (source.kind === 'page') return 'hc://cell/' + encodeSegment(source.docId) + '/' + encodeSegment(source.pageId) + '/' + encodeSegment(cellId);
  return fileContentLink(source.rootId, source.path) + '?cell=' + encodeSegment(cellId);
}

export function figureContentLink(source: NotebookSource, cellId: string, figureId: string): string {
  if (source.kind === 'page') return 'hc://figure/' + encodeSegment(source.docId) + '/' + encodeSegment(source.pageId) + '/' + encodeSegment(figureId) + '?cell=' + encodeSegment(cellId);
  return fileContentLink(source.rootId, source.path) + '?figure=' + encodeSegment(figureId) + '&cell=' + encodeSegment(cellId);
}

function segments(url: URL): string[] {
  const parts = url.pathname.split('/').filter(Boolean);
  try { return parts.map(part => decodeURIComponent(part)); } catch { return []; }
}

export function parseContentLink(value: unknown): HcContentTarget | null {
  if (typeof value !== 'string' || value.length > 2000) return null;
  let url: URL;
  try { url = new URL(value.replace(/&amp;/giu, '&')); } catch { return null; }
  if (url.protocol !== 'hc:') return null;
  const parts = segments(url);
  if (!parts.every(Boolean)) return null;
  if (url.hostname === 'doc' && parts.length === 1 && safeId(parts[0])) return { kind: 'document', docId: parts[0] };
  if (url.hostname === 'page' && parts.length === 2 && safeId(parts[0]) && safeId(parts[1])) return { kind: 'page', docId: parts[0]!, pageId: parts[1]! };
  if (url.hostname === 'block' && parts.length === 3 && safeId(parts[0]) && safeId(parts[1]) && safeId(parts[2])) return { kind: 'block', docId: parts[0]!, pageId: parts[1]!, blockId: parts[2]! };
  if ((url.hostname === 'cell' || url.hostname === 'figure') && parts.length === 3 && safeId(parts[0]) && safeId(parts[1]) && safeId(parts[2])) {
    const source: NotebookSource = { kind: 'page', docId: parts[0]!, pageId: parts[1]! };
    if (url.hostname === 'cell') return { kind: 'cell', source, cellId: parts[2]! };
    const cellId = url.searchParams.get('cell') || '';
    return safeId(cellId) ? { kind: 'figure', source, cellId, figureId: parts[2]! } : null;
  }
  if (url.hostname === 'file' && parts.length === 2 && safeId(parts[0]) && safeFilePath(parts[1]!)) {
    const rootId = parts[0]!;
    const filePath = parts[1]!;
    const cellId = url.searchParams.get('cell') || '';
    const figureId = url.searchParams.get('figure') || '';
    if (figureId) {
      if (!safeId(figureId) || !safeId(cellId) || !filePath.toLowerCase().endsWith('.hnb.md')) return null;
      return { kind: 'figure', source: { kind: 'file', rootId, path: filePath }, cellId, figureId };
    }
    if (cellId) {
      if (!safeId(cellId) || !filePath.toLowerCase().endsWith('.hnb.md')) return null;
      return { kind: 'cell', source: { kind: 'file', rootId, path: filePath }, cellId };
    }
    return { kind: 'file', rootId, path: filePath };
  }
  return null;
}

export function contentTargetLink(target: HcContentTarget): string {
  if (target.kind === 'document') return documentContentLink(target.docId);
  if (target.kind === 'page') return pageContentLink(target.docId, target.pageId);
  if (target.kind === 'block') return blockContentLink(target.docId, target.pageId, target.blockId);
  if (target.kind === 'cell') return cellContentLink(target.source, target.cellId);
  if (target.kind === 'figure') return figureContentLink(target.source, target.cellId, target.figureId);
  return fileContentLink(target.rootId, target.path);
}

export function extractContentLinks(text: string): string[] {
  const links = new Set<string>();
  for (const match of text.matchAll(/hc:\/\/[^\s<>"')\]]+/giu)) {
    const raw = match[0].replace(/[.,;!?]+$/u, '');
    const target = parseContentLink(raw);
    if (target) links.add(contentTargetLink(target));
  }
  return [...links];
}
