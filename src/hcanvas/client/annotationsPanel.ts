import type { HcAnnotation, HcDocument } from '../types.js';
import { getLanguage } from './i18n.js';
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

function kindOf(annotation: HcAnnotation): 'note' | 'todo' {
  return annotation.kind === 'todo' ? 'todo' : 'note';
}

export function installAnnotationsPanel(options: AnnotationsPanelOptions): AnnotationsPanelHandle {
  let showResolved = false;
  const edits = new Map<string, string>();

  function annotations(): HcAnnotation[] {
    return options.getDoc()?.annotations || [];
  }

  function targetLabel(annotation: HcAnnotation, doc: HcDocument, zh: boolean): string {
    if (annotation.target.kind === 'selection') {
      const page = annotation.target.pageId ? doc.pages.find(item => item.id === annotation.target.pageId) : undefined;
      const prefix = page?.name || annotation.target.pageName || (zh ? '选中文本' : 'Selection');
      return prefix + ' · “' + annotation.target.text.slice(0, 72) + (annotation.target.text.length > 72 ? '…' : '') + '”';
    }
    if (annotation.target.kind === 'page') {
      return doc.pages.find(page => page.id === annotation.target.pageId)?.name || annotation.target.pageName || annotation.target.pageId;
    }
    return zh ? '全文' : 'Whole document';
  }

  function card(annotation: HcAnnotation, doc: HcDocument, zh: boolean): string {
    const kind = kindOf(annotation);
    const value = edits.has(annotation.id) ? edits.get(annotation.id)! : annotation.text;
    const resolved = annotation.status === 'resolved';
    return '<article class="annotation-card kind-' + kind + (resolved ? ' is-resolved' : '') + '" data-annotation-id="' + esc(annotation.id) + '">' +
      '<div class="annotation-card-head"><span class="annotation-kind-badge">' + (kind === 'todo' ? (zh ? '待办' : 'Todo') : (zh ? '笔记' : 'Note')) + '</span><span class="annotation-target">' + esc(targetLabel(annotation, doc, zh)) + '</span></div>' +
      '<textarea class="annotation-edit" rows="3" data-annotation-edit="' + esc(annotation.id) + '" aria-label="' + esc(zh ? '编辑注释' : 'Edit annotation') + '">' + esc(value) + '</textarea>' +
      '<div class="annotation-meta"><span>' + esc(annotation.actor) + ' · ' + esc(new Date(annotation.createdAt).toLocaleString()) + (annotation.updatedAt ? ' · ' + (zh ? '已编辑' : 'edited') : '') + '</span></div>' +
      '<div class="annotation-actions"><button type="button" class="btn tiny" data-annotation-save="' + esc(annotation.id) + '" disabled>' + (zh ? '保存' : 'Save') + '</button>' +
      (kind === 'todo'
        ? resolved
          ? '<button type="button" class="btn tiny" data-annotation-reopen="' + esc(annotation.id) + '">' + (zh ? '重开' : 'Reopen') + '</button>'
          : '<button type="button" class="btn tiny primary" data-annotation-complete="' + esc(annotation.id) + '">' + (zh ? '完成' : 'Complete') + '</button>'
        : '') +
      '<button type="button" class="btn tiny danger" data-annotation-delete="' + esc(annotation.id) + '">' + (zh ? '删除' : 'Delete') + '</button></div></article>';
  }

  function render(): void {
    const doc = options.getDoc();
    const root = options.mount;
    const zh = getLanguage() === 'zh';
    if (!doc) { root.innerHTML = '<p class="empty-state">' + (zh ? '请先打开文档。' : 'Open a document first.') + '</p>'; return; }
    const all = annotations();
    const open = all.filter(item => item.status === 'open');
    const resolved = all.filter(item => item.status === 'resolved');
    const todos = open.filter(item => kindOf(item) === 'todo');
    const notes = open.filter(item => kindOf(item) === 'note');
    const openCards = [
      todos.length ? '<div class="annotation-group-title">' + (zh ? '待办' : 'Todos') + ' · ' + todos.length + '</div><div class="annotation-list">' + todos.map(item => card(item, doc, zh)).join('') + '</div>' : '',
      notes.length ? '<div class="annotation-group-title">' + (zh ? '笔记' : 'Notes') + ' · ' + notes.length + '</div><div class="annotation-list">' + notes.map(item => card(item, doc, zh)).join('') + '</div>' : '',
    ].join('');
    root.innerHTML = '<div class="annotations-head"><div><strong>' + (zh ? '注释' : 'Annotations') + '</strong><small>' + (zh ? '选中文本后添加笔记或待办' : 'Select text to add a note or todo') + '</small></div><span class="annotations-count">' + open.length + (zh ? ' 未解决' : ' open') + '</span></div>' +
      '<p class="annotations-selection-hint">' + (zh ? '在正文或 Notebook 中选中文字，点击“＋ 注释”即可添加。注释可直接编辑，Agent 也可通过 CLI 修改。' : 'Select text in a document or Notebook and choose “+ Annotation”. Edit annotations inline, or let an Agent update them through the CLI.') + '</p>' +
      (open.length ? openCards : '<p class="empty-state">' + (zh ? '还没有未完成的注释。先选中一段文字。' : 'No open annotations. Select some text to get started.') + '</p>') +
      (resolved.length
        ? '<div class="annotations-completed"><button type="button" class="annotations-resolved-toggle" data-annotation-toggle-resolved aria-expanded="' + showResolved + '">' + (showResolved ? '▾' : '▸') + ' ' + (zh ? '已完成' : 'Completed') + ' · ' + resolved.length + '</button>' +
          (showResolved ? '<div class="annotation-list resolved-list">' + resolved.map(item => card(item, doc, zh)).join('') + '</div>' : '') + '</div>'
        : '');
    bind();
  }

  function bind(): void {
    const root = options.mount;
    root.querySelectorAll<HTMLTextAreaElement>('[data-annotation-edit]').forEach(textarea => {
      const id = textarea.dataset.annotationEdit || '';
      const original = options.getDoc()?.annotations?.find(item => item.id === id)?.text || '';
      const save = root.querySelector<HTMLButtonElement>('[data-annotation-save="' + id + '"]');
      textarea.addEventListener('input', () => {
        edits.set(id, textarea.value);
        if (save) save.disabled = !textarea.value.trim() || textarea.value.trim() === original;
      });
    });
    root.querySelector<HTMLButtonElement>('[data-annotation-toggle-resolved]')?.addEventListener('click', () => { showResolved = !showResolved; render(); });
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-save]').forEach(button => button.addEventListener('click', () => { void saveEdit(button.dataset.annotationSave || ''); }));
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-complete]').forEach(button => button.addEventListener('click', () => { void resolve(button.dataset.annotationComplete || '', true); }));
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-reopen]').forEach(button => button.addEventListener('click', () => { void resolve(button.dataset.annotationReopen || '', false); }));
    root.querySelectorAll<HTMLButtonElement>('[data-annotation-delete]').forEach(button => button.addEventListener('click', () => { void remove(button.dataset.annotationDelete || ''); }));
  }

  async function saveEdit(annotationId: string): Promise<void> {
    const doc = options.getDoc();
    const text = edits.get(annotationId)?.trim();
    if (!doc || !text) return;
    try {
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + doc.id + '/annotations/' + encodeURIComponent(annotationId), {
        method: 'PATCH',
        body: JSON.stringify({ text, actor: 'human' }),
      });
      edits.delete(annotationId);
      options.onChange(result.doc);
      options.toast(getLanguage() === 'zh' ? '注释已保存' : 'Annotation saved', 'success');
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
      if (!resolved) showResolved = false;
      render();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  async function remove(annotationId: string): Promise<void> {
    const doc = options.getDoc();
    if (!doc) return;
    if (options.confirm && !(await options.confirm(getLanguage() === 'zh' ? '删除这条注释？' : 'Delete this annotation?'))) return;
    try {
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + doc.id + '/annotations/' + encodeURIComponent(annotationId), { method: 'DELETE' });
      edits.delete(annotationId);
      options.onChange(result.doc);
      options.toast(getLanguage() === 'zh' ? '注释已删除' : 'Annotation deleted', 'success');
      render();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  render();
  return { render, dispose: () => { options.mount.innerHTML = ''; } };
}
