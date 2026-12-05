/** Markdown WYSIWYG shortcuts and slash commands for the editable page body. */

import { renderMathHtml } from '../markdown.js';
import { MarkdownFormulaEditor } from './formulaEditor.js';
import { installMathClipboard } from './mathClipboard.js';
import { createNoteBlock, installNoteInteractions } from './markdownNotes.js';
import { esc } from './utils.js';
import { notebookFigurePosition } from './notebookFigurePosition.js';

interface Command {
  id: string;
  label: string;
  icon: string;
  group: 'Basic' | 'Common';
}

const COMMANDS: Command[] = [
  { id: 'text', label: 'Text', icon: 'T', group: 'Basic' },
  { id: 'h1', label: 'Heading 1', icon: 'H1', group: 'Basic' },
  { id: 'h2', label: 'Heading 2', icon: 'H2', group: 'Basic' },
  { id: 'h3', label: 'Heading 3', icon: 'H3', group: 'Basic' },
  { id: 'ol', label: 'Numbered list', icon: '1.', group: 'Basic' },
  { id: 'ul', label: 'Bullet list', icon: '•', group: 'Basic' },
  { id: 'code', label: 'Code block', icon: '</>', group: 'Basic' },
  { id: 'quote', label: 'Quote', icon: '❝', group: 'Basic' },
  { id: 'divider', label: 'Divider', icon: '—', group: 'Basic' },
  { id: 'link', label: 'Link', icon: '↗', group: 'Basic' },
  { id: 'task', label: 'Task list', icon: '☑', group: 'Common' },
  { id: 'table', label: 'Table', icon: '▦', group: 'Common' },
  { id: 'highlight', label: 'Highlight', icon: '▮', group: 'Common' },
  { id: 'note', label: 'Note block', icon: '▤', group: 'Common' },
  { id: 'formula', label: 'Formula', icon: 'fx', group: 'Common' },
];


const COMMAND_ZH: Record<string, string> = {
  text: '文本', h1: '标题 1', h2: '标题 2', h3: '标题 3', ol: '有序列表', ul: '无序列表',
  code: '代码块', quote: '引用', divider: '分割线', link: '链接', task: '任务列表', table: '表格', highlight: '高亮', note: '笔记块', formula: '公式',
  'figure:svg': 'SVG 示意图', 'figure:html': '交互 HTML',
};

function commandLabel(command: Command, language: 'en' | 'zh'): string {
  return language === 'zh' ? (COMMAND_ZH[command.id] || command.label) : command.label;
}

function groupLabel(group: string, language: 'en' | 'zh'): string {
  if (language !== 'zh') return group;
  return group === 'Basic' ? '基础' : group === 'Common' ? '常用' : group;
}

const STYLE_ID = 'hc-wysiwyg-style';

function injectStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const style = doc.createElement('style');
  style.id = STYLE_ID;
  style.textContent = [
    '.hc-slash-menu{position:fixed;z-index:2147483647;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:2px;width:336px;max-width:calc(100vw - 20px);max-height:420px;overflow-x:hidden;overflow-y:auto;padding:8px;border:1px solid rgba(80,70,55,.14);border-radius:14px;background:#fffdf9;box-shadow:0 18px 48px rgba(31,36,48,.16);font:11px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;color:#252a34;scrollbar-width:thin;scrollbar-color:#d8d0e2 transparent;}',
    '.hc-slash-menu::-webkit-scrollbar{width:5px}.hc-slash-menu::-webkit-scrollbar-thumb{background:#d8d0e2;border-radius:5px}.hc-slash-menu::-webkit-scrollbar-track{background:transparent}',
    '.hc-slash-group{grid-column:1/-1;padding:8px 8px 4px;color:#948a9c;font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;}',
    '.hc-slash-item{display:flex;align-items:center;gap:8px;box-sizing:border-box;min-width:0;min-height:34px;padding:5px 7px;border:0;border-radius:7px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;}',
    '.hc-slash-item:hover,.hc-slash-item.active{background:#f0ebf8;color:#59459a;}',
    '.hc-slash-icon{width:23px;height:23px;flex:0 0 23px;display:grid;place-items:center;border-radius:6px;background:#f4f1f7;color:#766888;font:600 10px/1 ui-monospace,Consolas,monospace;}',
    '.hc-slash-item:hover .hc-slash-icon,.hc-slash-item.active .hc-slash-icon{background:#e5ddf3;color:#5d47a0;}',
    '.hc-slash-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
    '.hc-slash-empty,.hc-slash-hint{grid-column:1/-1;}',
    '.hc-slash-empty{padding:18px 10px;text-align:center;color:#948a9c;font-size:11px;}',
    '.hc-slash-hint{margin:5px -8px -8px;padding:7px 10px;border-top:1px solid #eee8f1;color:#a094aa;font-size:9px;text-align:center;}',
    '.hc-formula-editor{position:fixed;z-index:2147483647;width:360px;max-width:calc(100vw - 24px);padding:10px 12px;border:1px solid rgba(80,70,55,.16);border-radius:10px;background:#fffdf9;box-shadow:0 14px 40px rgba(31,36,48,.16);font:12px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif;color:#252a34;}',
    '.hc-formula-preview{min-height:34px;max-height:120px;padding:8px 2px 9px;font-size:19px;display:flex;align-items:center;overflow:auto;}',
    '.hc-math-inline[data-tex]{cursor:pointer;border-radius:4px;padding:1px 2px;transition:background .12s,box-shadow .12s;}',
    '.hc-math-block[data-tex]{cursor:pointer;border-radius:6px;padding:4px 6px;transition:background .12s,box-shadow .12s;}',
    '.hc-math-inline[data-tex]:hover,.hc-math-block[data-tex]:hover{background:#f3efff;}',
    '.hc-math-inline.hc-math-selected,.hc-math-block.hc-math-selected{background:#e9e3ff;box-shadow:0 0 0 1px rgba(109,91,208,.22);}',
    '.hc-formula-empty{color:#8a8173;font-size:11px;}',
    '.hc-formula-input{box-sizing:border-box;width:100%;height:30px;padding:0 9px;border:1px solid #ded8cc;border-radius:6px;background:#fff;color:#252a34;font:12px/1.4 ui-monospace,Consolas,monospace;outline:none;}',
    '.hc-formula-input:focus{border-color:#6d5bd0;box-shadow:0 0 0 2px rgba(109,91,208,.13);}',
    '.hc-formula-hint{margin-top:6px;color:#8a8173;font-size:9px;}',
  ].join('\n');
  (doc.head || doc.documentElement).appendChild(style);
}

function blockOf(node: Node | null): HTMLElement | null {
  if (!node) return null;
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node as HTMLElement;
  return element?.closest('p,h1,h2,h3,h4,h5,h6,li,blockquote,pre,div,td,th') || null;
}

export interface MarkdownWysiwygOptions {
  root?: HTMLElement;
  editableSelector?: string;
  openFormula?(math: HTMLElement): void;
  runnableKernels?(): Array<{ id: string; label: string }>;
  insertFigure?(kind: 'svg' | 'html', targetCellId?: string, blockIndex?: number): void;
  insertRunnable?(kernelId: string, block: HTMLElement): void;
}

export function attachMarkdownWysiwyg(doc: Document, pageId: string, language: 'en' | 'zh' = 'en', options: MarkdownWysiwygOptions = {}): () => void {
  injectStyle(doc);
  const root = options.root || doc.body;
  let activeEditable: HTMLElement | null = null;
  root.querySelectorAll<HTMLElement>('.hc-math-inline[data-tex], .hc-math-block[data-tex]').forEach(math => {
    math.contentEditable = 'false';
  });
  let menu: HTMLElement | null = null;
  let items: Command[] = [];
  let activeIndex = 0;
  let slashBlock: HTMLElement | null = null;
  let menuQuery = '';

  const textBeforeCaret = (block: HTMLElement): string => {
    const sel = doc.getSelection();
    if (!sel?.rangeCount || !block.contains(sel.anchorNode)) return block.textContent || '';
    const range = sel.getRangeAt(0).cloneRange();
    range.selectNodeContents(block);
    range.setEnd(sel.anchorNode!, sel.anchorOffset);
    return range.toString();
  };

  const placeCaret = (element: HTMLElement): void => {
    const sel = doc.getSelection();
    if (!sel) return;
    const range = doc.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  };

  const emit = (): void => {
    (activeEditable || root).dispatchEvent(new Event('input', { bubbles: true }));
  };
  const formulaEditor = options.openFormula ? null : new MarkdownFormulaEditor(doc, emit);
  const openFormula = (math: HTMLElement): void => {
    if (options.openFormula) options.openFormula(math);
    else formulaEditor?.open(math);
  };

  const closeMenu = (): void => {
    menu?.remove();
    menu = null;
    items = [];
    slashBlock = null;
  };

  const replaceBlock = (block: HTMLElement, replacement: HTMLElement, caretTarget?: HTMLElement): void => {
    block.replaceWith(replacement);
    closeMenu();
    placeCaret(caretTarget || replacement);
    emit();
  };

  const makeList = (ordered: boolean): HTMLElement => {
    const list = doc.createElement(ordered ? 'ol' : 'ul');
    const item = doc.createElement('li');
    item.appendChild(doc.createElement('br'));
    list.appendChild(item);
    return list;
  };

  const removeSlashTrigger = (block: HTMLElement, query: string): void => {
    const selection = doc.getSelection();
    const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (!range || !block.contains(range.startContainer) || range.startContainer.nodeType !== Node.TEXT_NODE) return;
    const text = range.startContainer.textContent || '';
    const start = range.startOffset - query.length - 1;
    if (start >= 0 && text.slice(start, start + 1) === '/') {
      range.setStart(range.startContainer, start);
      range.deleteContents();
      emit();
    }
  };

  const insertFormula = (block: HTMLElement, query: string): void => {
    closeMenu();
    const selection = doc.getSelection();
    let range = selection?.rangeCount ? selection.getRangeAt(0) : null;
    if (!range || !block.contains(range.startContainer)) {
      range = doc.createRange();
      range.selectNodeContents(block);
      range.collapse(false);
    }
    if (range.startContainer.nodeType === Node.TEXT_NODE) {
      const text = range.startContainer.textContent || '';
      const start = range.startOffset - query.length - 1;
      if (start >= 0 && text.slice(start, start + 1) === '/') {
        range.setStart(range.startContainer, start);
        range.deleteContents();
      }
    }
    const math = doc.createElement('span');
    math.className = 'hc-math hc-math-inline';
    math.dataset.tex = 'E = mc^2';
    math.contentEditable = 'false';
    math.innerHTML = renderMathHtml(math.dataset.tex, false);
    const caretSpace = doc.createTextNode('\u200B');
    range.insertNode(caretSpace);
    range.insertNode(math);
    range.setStartAfter(caretSpace);
    range.collapse(true);
    if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    emit();
    openFormula(math);
  };

  function execute(id: string): void {
    const block = slashBlock || blockOf(doc.getSelection()?.anchorNode || null);
    if (!block) return;
    if (id.startsWith('figure:') && options.insertFigure) {
      removeSlashTrigger(block, menuQuery);
      const view = block.closest<HTMLElement>('[data-nb-markdown-view]');
      const position = view ? notebookFigurePosition(view, block) : null;
      options.insertFigure(id.slice('figure:'.length) as 'svg' | 'html', position?.targetCellId || view?.dataset.nbMarkdownView, position?.blockIndex);
      closeMenu();
      return;
    }
    if (id.startsWith('runnable:') && options.insertRunnable) {
      removeSlashTrigger(block, menuQuery);
      options.insertRunnable(id.slice('runnable:'.length), block);
      closeMenu();
      return;
    }
    switch (id) {
      case 'text': { const p = doc.createElement('p'); p.appendChild(doc.createElement('br')); replaceBlock(block, p); return; }
      case 'h1': case 'h2': case 'h3': {
        const heading = doc.createElement(id);
        heading.appendChild(doc.createElement('br'));
        replaceBlock(block, heading);
        return;
      }
      case 'ol': case 'ul': replaceBlock(block, makeList(id === 'ol')); return;
      case 'code': {
        const pre = doc.createElement('pre');
        pre.appendChild(doc.createElement('code')).appendChild(doc.createElement('br'));
        replaceBlock(block, pre, pre.querySelector('code') as HTMLElement);
        return;
      }
      case 'quote': { const quote = doc.createElement('blockquote'); quote.appendChild(doc.createElement('br')); replaceBlock(block, quote); return; }
      case 'divider': {
        const hr = doc.createElement('hr');
        const after = doc.createElement('p');
        after.appendChild(doc.createElement('br'));
        block.replaceWith(hr, after);
        closeMenu();
        placeCaret(after);
        emit();
        return;
      }
      case 'link': {
        const p = doc.createElement('p');
        const link = doc.createElement('a');
        link.href = 'https://example.com';
        link.textContent = 'link text';
        p.appendChild(link);
        replaceBlock(block, p);
        return;
      }
      case 'task': {
        const list = doc.createElement('ul');
        const item = doc.createElement('li');
        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.contentEditable = 'false';
        item.appendChild(checkbox);
        item.appendChild(doc.createTextNode(' Task'));
        list.appendChild(item);
        replaceBlock(block, list, item);
        return;
      }
      case 'table': {
        const table = doc.createElement('table');
        table.innerHTML = '<thead><tr><th>Column</th><th>Column</th></tr></thead><tbody><tr><td>Value</td><td>Value</td></tr></tbody>';
        replaceBlock(block, table);
        return;
      }
      case 'highlight': {
        const p = doc.createElement('p');
        const mark = doc.createElement('mark');
        mark.textContent = 'Highlight';
        p.appendChild(mark);
        replaceBlock(block, p);
        const sel = doc.getSelection();
        if (sel) { const range = doc.createRange(); range.selectNodeContents(mark); sel.removeAllRanges(); sel.addRange(range); }
        return;
      }
      case 'note': {
        const details = createNoteBlock(doc, language);
        block.replaceWith(details);
        closeMenu();
        placeCaret(details.querySelector<HTMLElement>('.hc-note-body') || details);
        emit();
        return;
      }
      case 'formula': insertFormula(block, menuQuery); return;
    }
  }

  function renderMenu(query: string): void {
    if (!menu) return;
    const normalized = query.trim().toLowerCase();
    const availableCommands: Command[] = [...COMMANDS,
      ...(options.insertFigure ? [
        { id: 'figure:svg', label: 'SVG diagram', icon: '◇', group: 'Common' as const },
        { id: 'figure:html', label: 'Interactive HTML', icon: '▣', group: 'Common' as const },
      ] : []),
      ...(options.runnableKernels?.() || []).map(kernel => ({ id: 'runnable:' + kernel.id, label: 'Runnable ' + kernel.label, icon: '▶', group: 'Common' as const })),
    ];
    items = availableCommands.filter(command => !normalized || commandLabel(command, language).toLowerCase().includes(normalized) || command.label.toLowerCase().includes(normalized) || command.id.startsWith(normalized));
    if (!items.length) {
      menu.innerHTML = '<div class="hc-slash-empty">' + (language === 'zh' ? '没有匹配的命令' : 'No matching commands') + '</div>';
      return;
    }
    activeIndex = Math.min(activeIndex, items.length - 1);
    let html = '';
    let lastGroup = '';
    for (let index = 0; index < items.length; index += 1) {
      const command = items[index]!;
      if (command.group !== lastGroup) {
        html += '<div class="hc-slash-group">' + groupLabel(command.group, language) + '</div>';
        lastGroup = command.group;
      }
      const label = commandLabel(command, language);
      html += '<button type="button" class="hc-slash-item' + (index === activeIndex ? ' active' : '') + '" data-command="' + esc(command.id) + '" title="' + esc(label) + '" aria-label="' + esc(label) + '"><span class="hc-slash-icon">' + esc(command.icon) + '</span><span class="hc-slash-label">' + esc(label) + '</span></button>';
    }
    html += '<div class="hc-slash-hint">' + (language === 'zh' ? '方向键选择 · Enter 插入 · Esc 关闭' : 'Arrow keys to navigate · Enter to insert · Esc to close') + '</div>';
    menu.innerHTML = html;
    menu.querySelectorAll<HTMLButtonElement>('[data-command]').forEach(button => {
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => execute(button.dataset.command || ''));
    });
  }

  function showMenu(block: HTMLElement, query: string): void {
    if (!menu) {
      menu = doc.createElement('div');
      menu.className = 'hc-slash-menu';
      menu.contentEditable = 'false';
      menu.addEventListener('pointerdown', event => event.stopPropagation());
      doc.body.appendChild(menu);
      const rect = doc.getSelection()?.rangeCount ? doc.getSelection()!.getRangeAt(0).getBoundingClientRect() : null;
      const height = Math.min(420, doc.documentElement.clientHeight - 20);
      const menuWidth = Math.min(336, doc.documentElement.clientWidth - 20);
      const left = Math.max(10, Math.min(rect?.left || 60, doc.documentElement.clientWidth - menuWidth - 10));
      const top = Math.max(10, Math.min((rect?.bottom || 100) + 6, doc.documentElement.clientHeight - height - 10));
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
    }
    slashBlock = block;
    menuQuery = query;
    activeIndex = 0;
    renderMenu(query);
  }

  function applyShortcut(): boolean {
    const block = blockOf(doc.getSelection()?.anchorNode || null);
    if (!block || block.tagName.toLowerCase() === 'li') return false;
    const text = textBeforeCaret(block);
    const heading = /^(#{1,6})\s$/.exec(text);
    if (heading) {
      const tag = 'h' + heading[1]!.length;
      const replacement = doc.createElement(tag);
      replacement.appendChild(doc.createElement('br'));
      replaceBlock(block, replacement);
      return true;
    }
    if (/^[-*]\s$/.test(text)) { replaceBlock(block, makeList(false)); return true; }
    if (/^1\.\s$/.test(text)) { replaceBlock(block, makeList(true)); return true; }
    if (/^>\s$/.test(text)) { const quote = doc.createElement('blockquote'); quote.appendChild(doc.createElement('br')); replaceBlock(block, quote); return true; }
    if (/^\x60\x60\x60\s?$/.test(text)) {
      const pre = doc.createElement('pre');
      pre.appendChild(doc.createElement('code')).appendChild(doc.createElement('br'));
      replaceBlock(block, pre, pre.querySelector('code') as HTMLElement);
      return true;
    }
    if (/^---$/.test(text)) {
      const hr = doc.createElement('hr');
      const after = doc.createElement('p');
      after.appendChild(doc.createElement('br'));
      block.replaceWith(hr, after);
      placeCaret(after);
      emit();
      return true;
    }
    return false;
  }

  const onInput = (event: Event): void => {
    if ((event as InputEvent).isComposing) return;
    const target = event.target as HTMLElement | null;
    if (!target || !root.contains(target) || target.closest('.hc-slash-menu, .nb-figure-runtime')) return;
    const editable = options.editableSelector ? target.closest<HTMLElement>(options.editableSelector) : root;
    if (!editable) return;
    activeEditable = editable;
    const sel = doc.getSelection();
    if (!sel?.anchorNode) return;
    if (applyShortcut()) { closeMenu(); return; }
    const block = blockOf(sel.anchorNode);
    if (!block) { closeMenu(); return; }
    const before = textBeforeCaret(block);
    const command = /(?:^|\s)\/([^\s]*)$/.exec(before);
    if (command) showMenu(block, command[1] || '');
    else closeMenu();
  };

  const onKeydown = (event: KeyboardEvent): void => {
    if (!menu || event.isComposing || event.keyCode === 229) return;
    const move = (delta: number): void => { activeIndex = (activeIndex + delta + items.length) % Math.max(1, items.length); renderMenu(menuQuery); };
    if (event.key === 'ArrowDown') { event.preventDefault(); move(2); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); move(-2); return; }
    if (event.key === 'ArrowRight') { event.preventDefault(); move(1); return; }
    if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); return; }
    if (event.key === 'Home') { event.preventDefault(); activeIndex = 0; renderMenu(menuQuery); return; }
    if (event.key === 'End') { event.preventDefault(); activeIndex = Math.max(0, items.length - 1); renderMenu(menuQuery); return; }
    if (event.key === 'Enter') { event.preventDefault(); if (items[activeIndex]) execute(items[activeIndex]!.id); return; }
    if (event.key === 'Escape') { event.preventDefault(); closeMenu(); return; }
  };

  const clearMathSelection = (): void => {
    doc.querySelectorAll('.hc-math-selected').forEach(node => node.classList.remove('hc-math-selected'));
  };
  const selectMath = (math: HTMLElement): void => {
    clearMathSelection();
    math.classList.add('hc-math-selected');
    const selection = doc.getSelection();
    if (!selection) return;
    const range = doc.createRange();
    range.selectNode(math);
    selection.removeAllRanges();
    selection.addRange(range);
  };
  const formulaAt = (event: Event): HTMLElement | null => {
    const math = (event.target as Element)?.closest?.('.hc-math[data-tex]') as HTMLElement | null;
    return math && root.contains(math) ? math : null;
  };
  const onClick = (event: MouseEvent): void => {
    const math = formulaAt(event);
    if (!math || options.openFormula) return;
    event.preventDefault();
    event.stopPropagation();
    // Click selects the formula object; double-click opens the LaTeX editor.
    if (!math.classList.contains('hc-math-selected')) selectMath(math);
  };
  const onDoubleClick = (event: MouseEvent): void => {
    const math = formulaAt(event);
    if (!math || options.openFormula) return;
    event.preventDefault();
    event.stopPropagation();
    clearMathSelection();
    openFormula(math);
  };
  const onPointerdown = (event: PointerEvent): void => {
    if (menu && !menu.contains(event.target as Node)) closeMenu();
    if (!(event.target as Element)?.closest?.('.hc-math')) clearMathSelection();
  };
  const onSelectionChange = (): void => {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed) clearMathSelection();
  };
  const disposeClipboard = options.openFormula ? null : installMathClipboard(doc);
  // The notebook installs its own note interactions (it must commit through the
  // notebook cell model); only standalone Markdown surfaces need this copy.
  const disposeNotes = options.openFormula ? null : installNoteInteractions(doc, { onChange: () => emit() });
  doc.addEventListener('input', onInput);
  doc.addEventListener('keydown', onKeydown, true);
  doc.addEventListener('click', onClick);
  doc.addEventListener('dblclick', onDoubleClick);
  doc.addEventListener('pointerdown', onPointerdown, true);
  doc.addEventListener('selectionchange', onSelectionChange);
  parent.postMessage({ type: 'hcanvas:wysiwyg-ready', pageId }, '*');
  return () => {
    closeMenu();
    disposeClipboard?.();
    disposeNotes?.();
    doc.removeEventListener('input', onInput);
    doc.removeEventListener('keydown', onKeydown, true);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('dblclick', onDoubleClick);
    doc.removeEventListener('pointerdown', onPointerdown, true);
    doc.removeEventListener('selectionchange', onSelectionChange);
  };
}
