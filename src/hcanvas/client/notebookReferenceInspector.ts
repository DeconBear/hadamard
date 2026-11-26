import type { HcBlock } from '../types.js';
import {
  NOTEBOOK_REFERENCE_BLOCK,
  notebookReferenceFromData,
  type NotebookCellReference,
} from '../notebook/references.js';
import { esc } from './utils.js';

export function notebookReferenceInspectorMarkup(block: HcBlock): string {
  if (block.type !== NOTEBOOK_REFERENCE_BLOCK) return '';
  const reference = notebookReferenceFromData(block.data);
  return '<div class="field"><span>Notebook content</span><select id="blockNotebookRefView"><option value="cell"' + (reference?.view === 'cell' ? ' selected' : '') + '>Code and output</option><option value="source"' + (reference?.view === 'source' ? ' selected' : '') + '>Source only</option><option value="output"' + (reference?.view === 'output' ? ' selected' : '') + '>Output only</option></select></div>' +
    '<div class="hint-card">Linked to <code>' + esc(reference?.cellId || 'invalid reference') + '</code>. Edit and run code in the source Notebook; this canvas block stays read-only.</div>';
}

export function notebookReferenceActionMarkup(block: HcBlock): string {
  return block.type === NOTEBOOK_REFERENCE_BLOCK ? '<button id="blockNotebookRefOpen" class="btn tiny primary">Open source cell</button><button id="blockNotebookRefRefresh" class="btn tiny">Refresh</button>' : '';
}

export interface NotebookReferenceInspectorDeps {
  update(patch: Partial<HcBlock>): void;
  openSource(reference: NotebookCellReference): void;
  refresh(reference: NotebookCellReference): void;
}

export function bindNotebookReferenceInspector(root: HTMLElement, block: HcBlock, deps: NotebookReferenceInspectorDeps): void {
  const reference = notebookReferenceFromData(block.data);
  if (!reference) return;
  root.querySelector<HTMLSelectElement>('#blockNotebookRefView')?.addEventListener('change', event => {
    const view = (event.target as HTMLSelectElement).value as NotebookCellReference['view'];
    deps.update({ data: { notebookReference: { ...reference, view } } });
  });
  root.querySelector<HTMLButtonElement>('#blockNotebookRefOpen')?.addEventListener('click', () => deps.openSource(reference));
  root.querySelector<HTMLButtonElement>('#blockNotebookRefRefresh')?.addEventListener('click', () => deps.refresh(reference));
}
