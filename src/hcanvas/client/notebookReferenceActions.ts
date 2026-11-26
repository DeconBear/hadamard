import type { HcDocument, HcPage } from '../types.js';
import type { NotebookCellReference, NotebookReferenceView, NotebookSource } from '../notebook/references.js';
import { esc } from './utils.js';

export type NotebookReferenceTarget = { kind: 'existing'; pageId: string } | { kind: 'new-infinite' };

export function notebookReferenceTargets(doc: HcDocument | null): HcPage[] {
  return (doc?.pages || []).filter(page => page.mode === 'canvas' || page.mode === 'infinite');
}

export interface NotebookReferencePickerDeps {
  doc: HcDocument | null;
  source: NotebookSource;
  cellId: string;
  openModal(html: string): void;
  closeModal(): void;
  submit(reference: NotebookCellReference, target: NotebookReferenceTarget): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export function openNotebookReferencePicker(deps: NotebookReferencePickerDeps): void {
  const pages = notebookReferenceTargets(deps.doc);
  const options = pages.map(page => '<option value="' + esc(page.id) + '">' + esc(page.name) + ' · ' + esc(page.mode) + '</option>').join('');
  const html = '<div class="modal small notebook-reference-picker"><div class="modal-head"><div><strong>Add Notebook cell to canvas</strong><small>' + esc(deps.cellId) + ' · the canvas keeps a live reference, not a copy</small></div><button class="icon-btn" data-close aria-label="Close">×</button></div>' +
    '<div class="modal-body"><div class="field"><span>Show</span><select id="notebookRefView"><option value="cell">Code and output</option><option value="source">Source only</option><option value="output">Output only</option></select></div>' +
    '<div class="field"><span>Destination</span><select id="notebookRefTarget">' + options + '<option value="__new_infinite"' + (pages.length ? '' : ' selected') + '>New Infinite canvas</option></select></div>' +
    '<div class="hint-card">Re-run the Notebook cell to refresh its referenced output. Moving or resizing the canvas block never changes the source.</div></div>' +
    '<div class="modal-foot"><button class="btn" data-close>Cancel</button><button id="notebookRefCreate" class="btn primary">Create reference</button></div></div>';
  deps.openModal(html);
  const view = document.getElementById('notebookRefView') as HTMLSelectElement | null;
  const target = document.getElementById('notebookRefTarget') as HTMLSelectElement | null;
  const create = document.getElementById('notebookRefCreate') as HTMLButtonElement | null;
  if (pages.length && target) target.selectedIndex = 0;
  create?.addEventListener('click', () => {
    if (!view || !target) return;
    const reference: NotebookCellReference = { version: 1, source: deps.source, cellId: deps.cellId, view: view.value as NotebookReferenceView };
    const destination: NotebookReferenceTarget = target.value === '__new_infinite' ? { kind: 'new-infinite' } : { kind: 'existing', pageId: target.value };
    create.disabled = true;
    void deps.submit(reference, destination).then(() => deps.closeModal()).catch(error => {
      create.disabled = false;
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    });
  });
}
