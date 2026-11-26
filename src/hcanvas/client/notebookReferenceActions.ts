import type { HcDocument, HcPage } from '../types.js';
import type { KernelRequest } from './kernelManager.js';
import type { NotebookCellReference, NotebookReferenceView, NotebookSource } from '../notebook/references.js';
import { esc } from './utils.js';

export type NotebookReferenceTarget =
  | { kind: 'existing'; docId: string; pageId: string }
  | { kind: 'new-infinite'; docId: string };

export function notebookReferenceTargets(doc: HcDocument | null): HcPage[] {
  return (doc?.pages || []).filter(page => page.mode === 'canvas' || page.mode === 'infinite');
}

export async function loadNotebookReferenceDocuments(request: KernelRequest): Promise<HcDocument[]> {
  const result = await request<{ docs: Array<{ id: string }> }>('/api/docs');
  return Promise.all(result.docs.map(async summary => (await request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(summary.id))).doc));
}

export interface NotebookReferencePickerDeps {
  documents: HcDocument[];
  currentDocId: string;
  source: NotebookSource;
  cellId: string;
  openModal(html: string): void;
  closeModal(): void;
  submit(reference: NotebookCellReference, target: NotebookReferenceTarget): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

function targetKey(docId: string, pageId?: string): string {
  return (pageId ? 'page:' + docId + ':' + pageId : 'new:' + docId);
}

function parseTarget(value: string): NotebookReferenceTarget {
  const parts = value.split(':');
  if (parts[0] === 'new' && parts[1]) return { kind: 'new-infinite', docId: parts[1] };
  if (parts[0] === 'page' && parts[1] && parts[2]) return { kind: 'existing', docId: parts[1], pageId: parts[2] };
  throw new Error('Choose a valid destination canvas.');
}

export function openNotebookReferencePicker(deps: NotebookReferencePickerDeps): void {
  const documents = [...deps.documents].sort((left, right) => Number(right.id === deps.currentDocId) - Number(left.id === deps.currentDocId));
  const groups = documents.map(doc => {
    const pages = notebookReferenceTargets(doc);
    const options = pages.map(page => '<option value="' + esc(targetKey(doc.id, page.id)) + '">' + esc(page.name) + ' · ' + esc(page.mode) + '</option>').join('');
    return '<optgroup label="' + esc(doc.title) + '">' + options + '<option value="' + esc(targetKey(doc.id)) + '">New Infinite canvas</option></optgroup>';
  }).join('');
  const html = '<div class="modal small notebook-reference-picker"><div class="modal-head"><div><strong>Add Notebook cell to canvas</strong><small>' + esc(deps.cellId) + ' · the canvas keeps a live reference, not a copy</small></div><button class="icon-btn" data-close aria-label="Close">×</button></div>' +
    '<div class="modal-body"><div class="field"><span>Show</span><select id="notebookRefView"><option value="cell">Code and output</option><option value="source">Source only</option><option value="output">Output only</option></select></div>' +
    '<div class="field"><span>Destination · document / page</span><select id="notebookRefTarget">' + groups + '</select></div>' +
    '<div class="hint-card">Choose any Canvas or Infinite page from the document groups. Re-run the source cell to refresh its referenced output; moving the reference never changes the source.</div></div>' +
    '<div class="modal-foot"><button class="btn" data-close>Cancel</button><button id="notebookRefCreate" class="btn primary">Create reference</button></div></div>';
  deps.openModal(html);
  const view = document.getElementById('notebookRefView') as HTMLSelectElement | null;
  const target = document.getElementById('notebookRefTarget') as HTMLSelectElement | null;
  const create = document.getElementById('notebookRefCreate') as HTMLButtonElement | null;
  const current = deps.documents.find(doc => doc.id === deps.currentDocId);
  const preferred = targetKey(deps.currentDocId, notebookReferenceTargets(current || null)[0]?.id);
  if (target && Array.from(target.options).some(option => option.value === preferred)) target.value = preferred;
  create?.addEventListener('click', () => {
    if (!view || !target) return;
    const reference: NotebookCellReference = { version: 1, source: deps.source, cellId: deps.cellId, view: view.value as NotebookReferenceView };
    create.disabled = true;
    void deps.submit(reference, parseTarget(target.value)).then(() => deps.closeModal()).catch(error => {
      create.disabled = false;
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    });
  });
}
