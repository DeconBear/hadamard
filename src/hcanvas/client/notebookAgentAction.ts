import type { NotebookEditorCell } from '../notebook/types.js';
import type { NotebookEditorOptions } from './notebookEditorTypes.js';
import { notebookContextTarget } from './contextCopy.js';
import { notebookSelectionItems } from './selectionCapture.js';
import { HC_AGENT_DRAFT_EVENT } from './integration.js';
import { genId } from './utils.js';

export function openNotebookAgent(source: NotebookEditorOptions['source'], cells: NotebookEditorCell[], selectedIds: Set<string>, toast: NotebookEditorOptions['toast']): void {
  const selected = cells.filter(cell => selectedIds.has(cell.id));
  if (!source) { toast('Open a Notebook before starting Agent.', 'info'); return; }
  if (!selected.length) { toast('Select at least one Notebook cell for Agent.', 'info'); return; }
  const target = notebookContextTarget({ cells }, source, source.document || null, source.activePage || null, source.windowSessionId || '', selected.map(cell => cell.id));
  const selection = { version: 1 as const, selectionId: genId('sel'), source, revision: source.document?.revision || 0, items: notebookSelectionItems(selected), createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString() };
  document.dispatchEvent(new CustomEvent(HC_AGENT_DRAFT_EVENT, { detail: { selection, target } }));
}
