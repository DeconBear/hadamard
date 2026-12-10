import type { HcDocument, HcOp, HcPage } from '../types.js';
import type { NotebookEditorData } from '../notebook/types.js';
import type { HcAgentTask } from './contracts.js';
import type { HcContentEntry } from '../contentIndex.js';

export function scopeDocId(task: HcAgentTask): string | null {
  if (task.scope.kind === 'document') return task.scope.docId;
  if (task.scope.kind === 'page' || task.scope.kind === 'selection') return task.scope.target.document.id;
  return null;
}
export function scopePageId(task: HcAgentTask): string | null {
  return task.scope.kind === 'page' || task.scope.kind === 'selection' ? task.scope.target.page.id : null;
}
export function requestedDoc(task: HcAgentTask, input: Record<string, unknown>): string {
  const scoped = scopeDocId(task);
  const requested = typeof input.docId === 'string' && input.docId ? input.docId : scoped;
  if (!requested) throw new Error('docId is required for a workspace-scoped operation');
  if (scoped && requested !== scoped) throw new Error('This document is outside the current Agent scope: ' + requested);
  return requested;
}
export function requestedPage(task: HcAgentTask, input: Record<string, unknown>): string | undefined {
  const scoped = scopePageId(task);
  const requested = typeof input.pageId === 'string' && input.pageId ? input.pageId : scoped || undefined;
  if (scoped && requested && requested !== scoped) throw new Error('This page is outside the current Agent scope: ' + requested);
  return requested;
}
function projectNotebook(page: HcPage, cellIds: Set<string>): void {
  if (page.extension?.format !== 'hadamard-notebook') return;
  const data = page.extension.data as NotebookEditorData;
  page.extension = { ...page.extension, data: { ...data, cells: data.cells.filter(cell => cellIds.has(cell.id)) } };
}
export function projectDocumentForScope(task: HcAgentTask, document: HcDocument): HcDocument {
  const pageId = scopePageId(task);
  if (!pageId) return document;
  const projected = structuredClone(document);
  projected.pages = projected.pages.filter(page => page.id === pageId);
  if (!projected.pages.length) throw new Error('The scoped page no longer exists: ' + pageId);
  if (task.scope.kind === 'selection') {
    const items = task.scope.selection.items;
    const blockIds = new Set(items.filter(item => item.type === 'canvasBlock').map(item => item.id));
    const cellIds = new Set(items.filter(item => item.type === 'codeCell' || item.type === 'markdownCell').map(item => item.id));
    for (const page of projected.pages) {
      if (page.blocks) page.blocks = page.blocks.filter(block => blockIds.has(block.id));
      projectNotebook(page, cellIds);
    }
  }
  return projected;
}
export function filterEntriesForScope(task: HcAgentTask, entries: HcContentEntry[]): HcContentEntry[] {
  const docId = scopeDocId(task);
  const pageId = scopePageId(task);
  const selectionIds = task.scope.kind === 'selection' ? new Set(task.scope.selection.items.map(item => item.id)) : null;
  return entries.filter(entry => {
    if (docId && !entry.target.includes(docId)) return false;
    if (pageId && !entry.target.includes(pageId)) return false;
    if (selectionIds && ![...selectionIds].some(id => entry.target.includes(id))) return false;
    return true;
  });
}
export function assertWriteOpsInScope(task: HcAgentTask, ops: readonly HcOp[]): void {
  const pageId = scopePageId(task);
  for (const op of ops) {
    if (pageId && (!('pageId' in op) || op.pageId !== pageId)) throw new Error('A write targets content outside the scoped page.');
    if (task.scope.kind !== 'selection') continue;
    const selected = new Set(task.scope.selection.items.map(item => item.id));
    if (op.op === 'add_block') throw new Error('Use the containing page scope to add a new block; the selection scope is limited to existing items.');
    if ('blockId' in op && op.blockId && selected.has(op.blockId)) continue;
    throw new Error('A write targets content outside the current selection.');
  }
}
