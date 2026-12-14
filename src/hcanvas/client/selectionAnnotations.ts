export interface SelectionAnnotationOptions {
  root: HTMLElement;
  pageId: string;
  language: 'en' | 'zh';
}

interface SelectionSnapshot {
  text: string;
  hcId?: string;
}

const STYLE_ID = 'hc-selection-annotation-style';

function injectStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '.hc-annotation-selection-button{position:fixed;z-index:2147483646;padding:5px 9px;border:1px solid #d9cfee;border-radius:7px;background:#fffdf9;color:#5b47a0;box-shadow:0 5px 18px rgba(45,34,73,.16);font:600 11px/1.3 Inter,"Segoe UI",sans-serif;cursor:pointer;}',
    '.hc-annotation-selection-button:hover{background:#f0e9fb;border-color:#b9a3df;}',
    '.hc-annotation-composer{position:fixed;z-index:2147483647;box-sizing:border-box;width:min(340px,calc(100vw - 24px));padding:12px;border:1px solid #d8ccea;border-radius:12px;background:#fffdf9;box-shadow:0 18px 45px rgba(37,29,62,.2);font:11px/1.45 Inter,"Segoe UI",sans-serif;color:#2c2735;}',
    '.hc-annotation-composer-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}.hc-annotation-composer-head strong{font-size:12px}.hc-annotation-composer-excerpt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0 0 8px;padding:6px 8px;border-radius:6px;background:#f4f0f9;color:#766d82;font-size:10px;}',
    '.hc-annotation-kind{display:flex;gap:4px;margin-bottom:8px;padding:3px;border-radius:7px;background:#f0ecf5}.hc-annotation-kind button{flex:1;padding:5px 6px;border:0;border-radius:5px;background:transparent;color:#756b82;font:500 10px Inter,sans-serif;cursor:pointer}.hc-annotation-kind button.active{background:#fff;color:#5c45a0;box-shadow:0 1px 4px rgba(42,31,71,.1);}',
    '.hc-annotation-composer textarea{box-sizing:border-box;width:100%;min-height:76px;resize:vertical;padding:8px 9px;border:1px solid #d2c6e4;border-radius:7px;background:#fff;color:#292331;font:11px/1.5 Inter,"Segoe UI",sans-serif;outline:none}.hc-annotation-composer textarea:focus{border-color:#9173cc;box-shadow:0 0 0 3px rgba(109,91,208,.1)}',
    '.hc-annotation-composer-actions{display:flex;justify-content:flex-end;gap:7px;margin-top:9px}.hc-annotation-composer-actions button{padding:5px 10px;border:1px solid #d7cde3;border-radius:6px;background:#fff;color:#6d617b;font:500 10px Inter,sans-serif;cursor:pointer}.hc-annotation-composer-actions button.primary{border-color:#6d5bd0;background:#6d5bd0;color:#fff}.hc-annotation-composer-actions button:disabled{opacity:.45;cursor:default}',
  ].join('\n');
  (doc.head || doc.documentElement).appendChild(style);
}

export function installSelectionAnnotations(doc: Document, options: SelectionAnnotationOptions): () => void {
  injectStyle(doc);
  const root = options.root;
  const zh = options.language === 'zh';
  let button: HTMLButtonElement | null = null;
  let composer: HTMLElement | null = null;
  let current: SelectionSnapshot | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const removeButton = (): void => { button?.remove(); button = null; };
  const closeComposer = (): void => { composer?.remove(); composer = null; current = null; };
  const closeAll = (): void => { removeButton(); closeComposer(); };

  const selectionInfo = (): { snapshot: SelectionSnapshot; rect: DOMRect } | null => {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    const text = String(selection).trim();
    if (!text) return null;
    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer;
    const element = container.nodeType === Node.ELEMENT_NODE ? container as HTMLElement : container.parentElement;
    if (!element || !root.contains(element) || element.closest('.hc-annotation-selection-button, .hc-annotation-composer, .hc-rich-dialog-backdrop, .hc-slash-menu')) return null;
    const anchor = selection.anchorNode;
    const anchorElement = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as HTMLElement : anchor?.parentElement;
    const hcId = anchorElement?.closest<HTMLElement>('[data-hc-id]')?.dataset.hcId || undefined;
    return { snapshot: { text: text.slice(0, 2000), ...(hcId ? { hcId } : {}) }, rect: range.getBoundingClientRect() };
  };

  const openComposer = (snapshot: SelectionSnapshot, rect: DOMRect): void => {
    removeButton();
    closeComposer();
    current = snapshot;
    const panel = doc.createElement('section');
    panel.className = 'hc-annotation-composer';
    panel.contentEditable = 'false';
    panel.setAttribute('aria-label', zh ? '添加注释' : 'Add annotation');
    const head = doc.createElement('div');
    head.className = 'hc-annotation-composer-head';
    const strong = doc.createElement('strong');
    strong.textContent = zh ? '添加注释' : 'Add annotation';
    head.appendChild(strong);
    const excerpt = doc.createElement('div');
    excerpt.className = 'hc-annotation-composer-excerpt';
    excerpt.textContent = '“' + snapshot.text.slice(0, 160) + (snapshot.text.length > 160 ? '…' : '') + '”';
    const kinds = doc.createElement('div');
    kinds.className = 'hc-annotation-kind';
    let kind: 'note' | 'todo' = 'note';
    const noteButton = doc.createElement('button');
    noteButton.type = 'button';
    noteButton.textContent = zh ? '笔记' : 'Note';
    noteButton.dataset.kind = 'note';
    const todoButton = doc.createElement('button');
    todoButton.type = 'button';
    todoButton.textContent = zh ? '待办' : 'Todo';
    todoButton.dataset.kind = 'todo';
    const syncKinds = (): void => {
      noteButton.classList.toggle('active', kind === 'note');
      todoButton.classList.toggle('active', kind === 'todo');
    };
    noteButton.addEventListener('click', () => { kind = 'note'; syncKinds(); });
    todoButton.addEventListener('click', () => { kind = 'todo'; syncKinds(); });
    kinds.append(noteButton, todoButton);
    syncKinds();
    const textarea = doc.createElement('textarea');
    textarea.placeholder = zh ? '输入注释内容，说明这条笔记或待办…' : 'Write a note or action item…';
    textarea.setAttribute('aria-label', zh ? '注释内容' : 'Annotation text');
    const actions = doc.createElement('div');
    actions.className = 'hc-annotation-composer-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.textContent = zh ? '取消' : 'Cancel';
    const save = doc.createElement('button');
    save.type = 'button';
    save.className = 'primary';
    save.textContent = zh ? '添加' : 'Add';
    actions.append(cancel, save);
    panel.append(head, excerpt, kinds, textarea, actions);
    doc.body.appendChild(panel);
    composer = panel;
    const left = Math.max(8, Math.min(rect.left, doc.documentElement.clientWidth - 352));
    const top = Math.max(8, Math.min(rect.bottom + 8, doc.documentElement.clientHeight - 260));
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.addEventListener('pointerdown', event => { event.stopPropagation(); });
    cancel.addEventListener('click', closeComposer);
    save.addEventListener('click', () => {
      const text = textarea.value.trim();
      if (!text || !current) { textarea.focus(); return; }
      save.disabled = true;
      doc.defaultView?.parent.postMessage({
        type: 'hcanvas:annotation-create',
        pageId: options.pageId,
        kind,
        text,
        selectionText: current.text,
        ...(current.hcId ? { hcId: current.hcId } : {}),
      }, '*');
      closeComposer();
    });
    textarea.addEventListener('keydown', event => {
      event.stopPropagation();
      if (event.key === 'Escape') { event.preventDefault(); closeComposer(); }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); save.click(); }
    });
    setTimeout(() => textarea.focus(), 0);
  };

  const show = (): void => {
    if (composer || doc.querySelector('.hc-rich-dialog-backdrop')) { removeButton(); return; }
    const info = selectionInfo();
    if (!info) { removeButton(); return; }
    removeButton();
    const next = doc.createElement('button');
    next.type = 'button';
    next.contentEditable = 'false';
    next.className = 'hc-annotation-selection-button';
    next.textContent = zh ? '＋ 注释' : '+ Annotation';
    next.setAttribute('aria-label', zh ? '为选中文本添加注释' : 'Annotate selected text');
    next.style.left = Math.max(8, Math.min(info.rect.left, doc.documentElement.clientWidth - 110)) + 'px';
    next.style.top = Math.max(8, Math.min(info.rect.bottom + 5, doc.documentElement.clientHeight - 38)) + 'px';
    next.addEventListener('pointerdown', event => { event.preventDefault(); event.stopPropagation(); });
    next.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); openComposer(info.snapshot, info.rect); });
    doc.body.appendChild(next);
    button = next;
  };

  const schedule = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(show, 120);
  };
  const onInput = (event: Event): void => {
    if ((event.target as Element | null)?.closest?.('.hc-annotation-selection-button, .hc-annotation-composer')) {
      event.stopPropagation();
    }
  };
  const onPointerdown = (event: PointerEvent): void => {
    const target = event.target as Node;
    if (composer && !composer.contains(target)) { closeComposer(); removeButton(); }
  };
  const onKeydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && composer) { event.preventDefault(); closeComposer(); }
  };
  doc.addEventListener('input', onInput, true);
  doc.addEventListener('selectionchange', schedule);
  doc.addEventListener('mouseup', schedule);
  doc.addEventListener('keyup', schedule);
  doc.addEventListener('pointerdown', onPointerdown, true);
  doc.addEventListener('keydown', onKeydown, true);
  return () => {
    if (timer) clearTimeout(timer);
    closeAll();
    doc.removeEventListener('input', onInput, true);
    doc.removeEventListener('selectionchange', schedule);
    doc.removeEventListener('mouseup', schedule);
    doc.removeEventListener('keyup', schedule);
    doc.removeEventListener('pointerdown', onPointerdown, true);
    doc.removeEventListener('keydown', onKeydown, true);
  };
}
