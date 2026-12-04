import type { HcDocument, HcPage } from './types.js';
import type { NotebookEditorCell, NotebookEditorData } from './notebook/types.js';
import type { NotebookSource } from './notebook/references.js';
import { parseNotebook } from './notebook/format.js';
import { blockContentLink, cellContentLink, documentContentLink, figureContentLink, fileContentLink, pageContentLink, extractContentLinks, parseContentLink } from './contentLinks.js';

export type HcContentKind = 'document' | 'page' | 'block' | 'cell' | 'figure' | 'file';

export interface HcContentEntry {
  id: string;
  kind: HcContentKind;
  title: string;
  subtitle: string;
  text: string;
  target: string;
  links: string[];
  updatedAt: string;
}

export interface HcNotebookFileInput {
  rootId: string;
  rootName: string;
  path: string;
  content: string;
  modified?: number;
}

export interface HcContentSearchResult extends Omit<HcContentEntry, 'text' | 'links'> {
  preview: string;
}

function plainText(value: unknown): string {
  return String(value ?? '').replace(/<[^>]+>/gu, ' ').replace(/&(?:amp|lt|gt|quot|apos);/giu, entity => ({ '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" })[entity.toLowerCase()] || entity).replace(/\s+/gu, ' ').trim();
}

function firstLine(value: string, fallback: string): string {
  return value.split(/\r?\n/u).map(line => line.trim()).find(Boolean)?.replace(/^#+\s*/u, '') || fallback;
}

function entry(input: Omit<HcContentEntry, 'links'>): HcContentEntry {
  return { ...input, links: extractContentLinks(input.text) };
}

function notebookData(page: HcPage): NotebookEditorData {
  if (page.extension?.format !== 'hadamard-notebook') return { cells: [] };
  const data = page.extension.data as Partial<NotebookEditorData> | undefined;
  return { cells: Array.isArray(data?.cells) ? data.cells : [] };
}

function figureEntries(source: NotebookSource, cell: NotebookEditorCell, context: string, updatedAt: string): HcContentEntry[] {
  const result: HcContentEntry[] = [];
  for (const match of cell.source.matchAll(/<figure\b([^>]*)>([\s\S]*?)<\/figure>/giu)) {
    const attributes = match[1] || '';
    const body = match[2] || '';
    const readAttribute = (name: string): string => {
      const attribute = attributes.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"', 'iu'));
      return attribute?.[1] || '';
    };
    const figureId = readAttribute('data-figure-id');
    if (!figureId) continue;
    const caption = plainText(body.match(/<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/iu)?.[1] || '');
    const alt = readAttribute('alt');
    const title = caption || alt || figureId;
    const cellId = readAttribute('data-notebook-cell') || cell.id;
    result.push(entry({
      id: 'figure:' + figureId,
      kind: 'figure',
      title,
      subtitle: context + ' · Figure',
      text: [caption, alt, body].join('\n'),
      target: figureContentLink(source, cellId, figureId),
      updatedAt,
    }));
  }
  return result;
}

function notebookEntries(source: NotebookSource, context: string, updatedAt: string, data: NotebookEditorData): HcContentEntry[] {
  const result: HcContentEntry[] = [];
  for (const cell of data.cells) {
    if (!cell.id) continue;
    const title = cell.kind === 'code' ? (cell.language || cell.kernelId || 'Code') + ' cell' : firstLine(cell.source.replace(/<figure\b[\s\S]*?<\/figure>/giu, ''), 'Markdown cell');
    result.push(entry({
      id: 'cell:' + cell.id,
      kind: 'cell',
      title,
      subtitle: context + ' · ' + (cell.kind === 'code' ? 'Code' : 'Markdown'),
      text: cell.source,
      target: cellContentLink(source, cell.id),
      updatedAt,
    }));
    result.push(...figureEntries(source, cell, context, updatedAt));
  }
  return result;
}

export function buildDocumentEntries(doc: HcDocument): HcContentEntry[] {
  const result: HcContentEntry[] = [entry({ id: 'document:' + doc.id, kind: 'document', title: doc.title, subtitle: doc.pages.length + ' pages', text: doc.title + '\n' + doc.pages.map(page => page.name).join('\n'), target: documentContentLink(doc.id), updatedAt: doc.updatedAt })];
  for (const page of doc.pages) {
    const context = doc.title + ' / ' + page.name;
    result.push(entry({ id: 'page:' + page.id, kind: 'page', title: page.name, subtitle: doc.title + ' · ' + page.mode, text: [page.name, page.notes || '', page.markdown || '', page.html || ''].join('\n'), target: pageContentLink(doc.id, page.id), updatedAt: doc.updatedAt }));
    result.push(...notebookEntries({ kind: 'page', docId: doc.id, pageId: page.id }, context, doc.updatedAt, notebookData(page)));
    for (const block of page.blocks || []) {
      const text = [block.name || '', block.text || '', block.markdown || '', block.code || '', block.html || '', block.alt || ''].join('\n');
      result.push(entry({ id: 'block:' + block.id, kind: 'block', title: block.name || firstLine(plainText(text), block.type + ' block'), subtitle: context + ' · ' + block.type, text, target: blockContentLink(doc.id, page.id, block.id), updatedAt: doc.updatedAt }));
    }
  }
  return result;
}

export function buildNotebookFileEntries(file: HcNotebookFileInput): HcContentEntry[] {
  const parsed = parseNotebook(file.content);
  const title = parsed.frontmatter.values.title || file.path.split('/').pop() || file.path;
  const updatedAt = file.modified ? new Date(file.modified).toISOString() : new Date(0).toISOString();
  const source: NotebookSource = { kind: 'file', rootId: file.rootId, path: file.path };
  const cells = parsed.cells.map((cell, index) => ({ ...cell, id: cell.id || 'nbcell_file_' + index })) as NotebookEditorCell[];
  return [
    entry({ id: 'file:' + file.rootId + ':' + file.path, kind: 'file', title, subtitle: file.rootName + ' · Notebook file', text: file.content, target: fileContentLink(file.rootId, file.path), updatedAt }),
    ...notebookEntries(source, file.rootName + ' / ' + file.path, updatedAt, { cells }),
  ];
}

function snippet(text: string, query: string): string {
  const plain = plainText(text);
  if (!query.trim()) return plain.slice(0, 180);
  const index = plain.toLocaleLowerCase().indexOf(query.trim().toLocaleLowerCase());
  if (index < 0) return plain.slice(0, 180);
  const start = Math.max(0, index - 60);
  return (start ? '…' : '') + plain.slice(start, index + query.trim().length + 110).trim() + (index + query.trim().length + 110 < plain.length ? '…' : '');
}

export function searchContentEntries(entries: HcContentEntry[], query: string, kind: HcContentKind | 'all' = 'all', limit = 100): HcContentSearchResult[] {
  const terms = query.toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  return entries.filter(item => kind === 'all' || item.kind === kind || (kind === 'document' && item.kind === 'file')).map(item => {
    const title = item.title.toLocaleLowerCase();
    const subtitle = item.subtitle.toLocaleLowerCase();
    const text = item.text.toLocaleLowerCase();
    let score = 0;
    for (const term of terms) {
      if (title.includes(term)) score += 100;
      else if (subtitle.includes(term)) score += 60;
      else if (text.includes(term)) score += 25;
      else if (item.target.toLocaleLowerCase().includes(term)) score += 10;
      else return null;
    }
    return { item, score };
  }).filter((value): value is { item: HcContentEntry; score: number } => Boolean(value)).sort((left, right) => right.score - left.score || right.item.updatedAt.localeCompare(left.item.updatedAt)).slice(0, Math.max(1, Math.min(100, limit))).map(({ item }) => ({
    id: item.id, kind: item.kind, title: item.title, subtitle: item.subtitle, target: item.target, updatedAt: item.updatedAt,
    preview: snippet(item.text, query),
  }));
}

export function backlinksForContent(entries: HcContentEntry[], target: string, limit = 100): HcContentSearchResult[] {
  const parsed = parseContentLink(target);
  if (!parsed) return [];
  const canonical = target;
  return entries.filter(item => item.target !== canonical && item.links.includes(canonical)).slice(0, Math.max(1, Math.min(100, limit))).map(item => ({
    id: item.id, kind: item.kind, title: item.title, subtitle: item.subtitle, target: item.target, updatedAt: item.updatedAt,
    preview: snippet(item.text, canonical),
  }));
}
