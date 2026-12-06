import type { HcAnnotation, HcDocument } from '../types.js';
import { esc } from './utils.js';

export interface AnnotationsPanelOptions {
  mount: HTMLElement;
  request<T>(path: string, init?: RequestInit): Promise<T>;
  getDoc(): HcDocument | null;
  getActivePageId(): string | null;
  onChange(doc: HcDocument): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm?(message: string): Promise<boolean>;
}

export interface AnnotationsPanelHandle {
  render(): void;
  dispose(): void;
}

export function installAnnotationsPanel(options: AnnotationsPanelOptions): AnnotationsPanelHandle {
  let draft = '';
  let targetPageId = '';
  let showResolved = false;

  function annotations(): HcAnnotation[] {
    return options.getDoc()?.annotations || [];
  }

  function render(): void {
    const doc = options.getDoc();
    const root = options.mount;
    if (!doc) { root.innerHTML = '<p class="empty-state">No document open.</p>'; return; }
    if (targetPageId && !doc.pages.some(page => page.id === targetPageId)) targetPageId = '';
    const all = annotations();
    const open = all.filter(item => item.status === 'open');
    const resolved = all.filter(item => item.status === 'resolved');
    const pageOptions = ['<option value="">Whole document</option>', ...doc.pages.map(page => '<option value="' + esc(page.id) + '"' + (page.id === targetPageId ? ' selected' : '') + '>' + esc(page.name) + '</option>')].join('');
    const cards = (items: HcAnnotation[]): string => items.map(annotation => {
      const target = annotation.target.kind === 'page'
        ? doc.pages.find(page => page.id === annotation.target.pageId)?.name || annotation.target.pageName || annotation.target.pageId
        : 'Whole document';
      return '<article class="annotation-card' + (annotation.status === 'resolved' ? ' is-resolved' : '') + '" data-annotation-id="' + esc(annotation.id) + '">' +
        '<div class="annotation-target">' + esc(target) + '</div>' +
        '<p class="annotation-text">' + esc(annotation.text) + '</p>' +
        '<div class="annotation-meta"><span>' + esc(annotation.actor) + ' · ' + esc(new Date(annotation.createdAt).toLocaleString()) + '</span><span class="annotation-actions">' +
        (annotation.status === 'open'
          ? '<button type="button" class="btn tiny" data-annotation-resolve="' + esc(annotation.id) + '">Resolve</button>'
          : '<button type="button" class="btn tiny" data-annotation-reopen="' + esc(annotation.id) + '">Reopen</button>') +
        '<button type="button" class="btn tiny danger" data-annotation-delete="' + esc(annotation.id) + '" title="Delete annotation">Delete</button></span></div></article>';
    }).join('');
    root.innerHTML = '<div class="annotations-head"><div><strong>Annotations</strong><small>Notes for the Agent across this document</small></div><span class="annotations-count">' + open.length + ' open</span></div>' +
      '<div class="annotation-compose"><textarea rows="3" data-annotation-text placeholder="Ask the Agent to change something in this document…">' + esc(draft) + '</textarea><div class="annotation-compose-foot"><select data-annotation-target aria-label="Annotation target">' + pageOptions + '</select><button type="button" class="btn tiny primary" data-annotation-add>Add annotation</button></div></div>' +
      (open.length ? '<div class="annotation-list">' + cards(open) + '</div>' : '<p class="empty-state">No open annotations. Add one above or select a page as the target.</p>') +
      (resolved.length ? '<button type="button" class="annotations-resolved-toggle" data-annotation-toggle-resolved>' + (showResolved ? 'Hide' : 'Show') + ' ' + resolved.length + ' resolved</button>' + (showResolved ? '<div class="annotation-list resolved-list">' + cards(resolved) + '</div>' : '') : '');
    bind();
  }

  function bind(): void {
    const root = options.mount;
    const textarea = root.querySelector<HTMLTextAreaElement>('[data-annotation-text]');
    const target = root.querySelector<HTMLSelectElement>('[data-annotation-target]');
    textarea?.addEventListener('input', () => { draft = textarea.value; });
    target?.addEventListener('change', () => { targetPageId = target.value; });
    root.querySelector<HTMLButtonElement>('[data-annotation-add]')?.addEventListener('click', () => { void add(); });
    root.querySelector<HTMLButtonElement>('[data-annotation-toggle-resolved]')?.addEventListener('click', () => { showResolved = !showResolved; render(); });
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-resolve]').forEach(button => button.addEventListener('click', () => { void resolve(button.dataset.annotationResolve || '', true); }));
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-reopen]').forEach(button => button.addEventListener('click', () => { void resolve(button.dataset.annotationReopen || '', false); }));
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-delete]').forEach(button => button.addEventListener('click', () => { void remove(button.dataset.annotationDelete || ''); }));
  }

  async function add(): Promise<void> {
    const doc = options.getDoc();
    const text = draft.trim();
    if (!doc) return;
    if (!text) { options.toast('Write an annotation first', 'info'); return; }
    try {
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + doc.id + '/annotations', {
        method: 'POST',
        body: JSON.stringify({ text, actor: 'human', ...(targetPageId ? { pageId: targetPageId } : {}) }),
      });
      draft = '';
      options.onChange(result.doc);
      options.toast('Annotation added for the Agent', 'success');
      render();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  async function resolve(annotationId: string, resolved: boolean): Promise<void> {
    const doc = options.getDoc();
    if (!doc) return;
    try {
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + doc.id + '/annotations/' + encodeURIComponent(annotationId) + '/resolve', {
        method: 'POST',
        body: JSON.stringify({ resolved, actor: 'human' }),
      });
      options.onChange(result.doc);
      render();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  async function remove(annotationId: string): Promise<void> {
    const doc = options.getDoc();
    if (!doc) return;
    if (options.confirm && !(await options.confirm('Delete this annotation?'))) return;
    try {
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + doc.id + '/annotations/' + encodeURIComponent(annotationId), { method: 'DELETE' });
      options.onChange(result.doc);
      options.toast('Annotation deleted', 'success');
      render();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  render();
  return { render, dispose: () => { options.mount.innerHTML = ''; } };
}
