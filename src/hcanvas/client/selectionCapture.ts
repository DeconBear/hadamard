import type { HcDocument } from '../types.js';
import type { NotebookEditorCell } from '../notebook/types.js';
import { notebookReferenceFromData } from '../notebook/references.js';
import { HC_SELECTION_EVENT, HcSelectionError, type HcSelectionInput, type HcSelectionItem, type HcSelectionSource } from '../agent/selectionTypes.js';

function label(source: string | undefined, fallback: string): string {
  return source?.split(/\r?\n/u).find(line => line.trim())?.trim().slice(0, 160) || fallback;
}

export function notebookSelectionItems(cells: NotebookEditorCell[]): HcSelectionItem[] {
  return cells.map(cell => ({
    id: cell.id,
    type: cell.kind === 'code' ? 'codeCell' : 'markdownCell',
    view: cell.kind === 'code' ? 'codeAndOutput' : 'source',
    label: label(cell.source, cell.id),
    ...(cell.language ? { language: cell.language } : {}),
    source: cell.source,
    ...(cell.kind === 'code' ? { outputs: cell.outputs || [] } : {}),
  }));
}

export function canvasSelectionItems(doc: HcDocument, pageId: string, blockIds: string[]): HcSelectionItem[] {
  const page = doc.pages.find(item => item.id === pageId);
  const selected = new Set(blockIds);
  return (page?.blocks || []).filter(block => selected.has(block.id)).map(block => {
    const reference = notebookReferenceFromData(block.data);
    return {
      id: block.id,
      type: reference ? 'notebookReference' : 'canvasBlock',
      view: reference ? 'reference' : 'canvas',
      label: block.name || block.text || block.markdown || block.code || block.type + ' · ' + block.id,
      ...(reference?.cellId ? { source: reference.cellId } : {}),
      block: { ...block, data: block.data ? { ...block.data } : undefined },
    };
  });
}

export function canvasSelectionInput(doc: HcDocument, pageId: string, blockIds: string[]): HcSelectionInput {
  const page = doc.pages.find(item => item.id === pageId);
  if (!page) throw new HcSelectionError('selection_not_found', 'The selected canvas page no longer exists: ' + pageId);
  return {
    source: { kind: 'page', docId: doc.id, pageId, title: doc.title + ' / ' + page.name },
    revision: doc.revision,
    items: canvasSelectionItems(doc, pageId, blockIds),
  };
}

export function requestNotebookAgentHandoff(host: HTMLElement, source: HcSelectionSource, cells: NotebookEditorCell[]): void {
  host.dispatchEvent(new CustomEvent<HcSelectionInput>(HC_SELECTION_EVENT, {
    bubbles: true,
    detail: { source, revision: 0, items: notebookSelectionItems(cells) },
  }));
}
