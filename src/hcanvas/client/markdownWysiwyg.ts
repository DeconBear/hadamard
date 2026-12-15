/** Markdown WYSIWYG shortcuts and slash commands for the editable page body. */

import { renderMathHtml } from '../markdown.js';
import { MarkdownFormulaEditor } from './formulaEditor.js';
import { installMathClipboard } from './mathClipboard.js';
import { createNoteBlock, installNoteInteractions } from './markdownNotes.js';
import { esc } from './utils.js';
import { notebookFigurePosition } from './notebookFigurePosition.js';
import {
  NOTEBOOK_BLOCK_COMMANDS, NOTEBOOK_FIGURE_COMMANDS, notebookCommandLabel, notebookCommandMatches,
  notebookGroupLabel, runnableNotebookCommands, type NotebookCommand,
} from './notebookCommands.js';
import { broadcastSyncBlockUpdate, createRichBlock, handleRichBlockClick, handleRichBlockContextMenu, handleTemplateClick, installTaskCheckboxes, installTemplateToolbars, placeRichBlock, RICH_BLOCK_COMMAND_IDS } from './notebookRichBlocks.js';
import { installSelectionAnnotations } from './selectionAnnotations.js';
import { installEnhancedTables } from './enhancedTable.js';
import { installCodeBlockWrap } from './codeBlockWrap.js';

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
    'li[data-checked="true"]{opacity:.62;text-decoration:line-through;text-decoration-color:#a8a29a;}',
    '.hc-image-block{margin:14px 0}.hc-image-block img{display:block;max-width:100%;height:auto;border-radius:10px}.hc-image-block figcaption{margin-top:6px;color:#8a8276;font:11px/1.5 Inter,sans-serif;outline:none;}',
    '.hc-video-block{margin:14px 0}.hc-video-block video{display:block;width:100%;max-height:480px;border-radius:10px;background:#111}.hc-video-block figcaption{margin-top:6px;color:#8a8276;font:11px/1.5 Inter,sans-serif;outline:none;}',
    '.hc-rich-upload-row{display:flex;align-items:center;gap:8px}.hc-rich-upload-row button{padding:6px 10px;border:1px solid #cfc4e4;border-radius:6px;background:#f7f3fc;color:#654ea6;font:500 10px Inter,sans-serif;cursor:pointer}.hc-rich-upload-row button:disabled{opacity:.5}.hc-rich-asset-status{color:#8a8276;font-size:10px;min-height:14px}.hc-rich-asset-status[data-uploaded="true"]{color:#28704a}.hc-rich-asset-status[data-uploaded="false"]{color:#b94a48}',
    '.hc-columns{display:flex;gap:14px;margin:14px 0;align-items:stretch}.hc-column{flex:1;min-width:0;padding:10px 12px;border:1px solid #e5def0;border-radius:9px;background:#fcfaff;outline:none}.hc-column:focus-within{border-color:#a995dd;box-shadow:0 0 0 2px rgba(109,91,208,.08)}',
    'a.hc-button{display:inline-block;padding:8px 16px;margin:4px 0;border-radius:7px;background:#6d5bd0;color:#fff!important;font:600 12px/1.4 Inter,sans-serif;text-decoration:none!important;box-shadow:0 2px 6px rgba(77,55,160,.16)}a.hc-button:hover{background:#5d49bd;}',
    '.hc-table-block{margin:14px 0;border:1px solid #e0d9e8;border-radius:10px;background:#fff;overflow:hidden}.hc-table-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px;border-bottom:1px solid #ece5f1;background:#faf8fc;flex-wrap:wrap}.hc-table-toolbar input{width:130px;min-width:90px;padding:5px 7px;border:1px solid #d8cfe2;border-radius:5px;background:#fff;color:#40374d;font:10px Inter,sans-serif;outline:none}.hc-table-actions{display:flex;gap:4px;flex-wrap:wrap}.hc-table-actions button{padding:4px 6px;border:1px solid #ddd3e7;border-radius:5px;background:#fff;color:#665a75;font:500 9px Inter,sans-serif;cursor:pointer}.hc-table-actions button:hover{background:#f0e9f8}.hc-enhanced-table{width:100%;border-collapse:collapse;table-layout:auto}.hc-enhanced-table th,.hc-enhanced-table td{position:relative;min-width:72px;padding:8px 9px;border-right:1px solid #eee7f1;border-bottom:1px solid #eee7f1;text-align:left;vertical-align:top;font-size:11px;line-height:1.45;outline:none}.hc-enhanced-table th{background:#f5f1f8;color:#5a4d68;font-weight:650}.hc-enhanced-table td:focus,.hc-enhanced-table th:focus{background:#f6f0ff;box-shadow:inset 0 0 0 1px #9d82cf}.hc-table-sort{position:absolute;right:4px;top:4px;padding:0 3px;border:0;background:transparent;color:#998da5;font:10px Inter,sans-serif;cursor:pointer}.hc-enhanced-table tr[hidden]{display:none}',
    '.hc-template{position:relative;margin:14px 0;padding:14px 18px;border:1px solid #ded5f0;border-radius:10px;background:#faf8ff}.hc-template h2{color:#4d3b91}.hc-template h3{margin-bottom:4px;color:#6a579f;font-size:13px;}.hc-template-toolbar{display:flex;justify-content:flex-end;margin:-4px -4px 8px 0}.hc-template-toolbar button{padding:3px 7px;border:1px solid #d5c8e8;border-radius:5px;background:#fff;color:#6b559b;font:500 9px Inter,sans-serif;cursor:pointer}.hc-template-toolbar button:hover{background:#eee6fa}',
    '.hc-rich-notice{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:8px;background:#2f2940;color:#fff;box-shadow:0 8px 28px rgba(24,20,35,.22);font:500 11px Inter,sans-serif;pointer-events:none;}',
    'a.hc-subdoc{display:flex;align-items:center;gap:9px;margin:12px 0;padding:11px 13px;border:1px solid #dfd6f1;border-radius:9px;background:#f9f7ff;color:#4a3d9e!important;font:550 13px/1.4 Inter,sans-serif;text-decoration:none!important;cursor:pointer}.hc-subdoc-icon{font-size:18px;}',
    '.hc-file{display:flex;align-items:center;gap:10px;margin:12px 0;padding:11px 13px;border:1px solid #dce3ec;border-radius:9px;background:#f7faff}.hc-file a{color:#315b9c;font:550 12px/1.4 Inter,sans-serif;text-decoration:none;overflow-wrap:anywhere}.hc-file a:hover{text-decoration:underline;}',
    '.hc-sync-block{margin:14px 0;border:1px solid #b9d5ec;border-radius:10px;background:#f2f9ff;overflow:hidden}.hc-sync-label{padding:6px 12px;border-bottom:1px solid #d4e6f5;color:#2b6cb0;background:#e7f3fd;font:600 10px/1.4 Inter,sans-serif;letter-spacing:.04em}.hc-sync-body{padding:4px 12px;outline:none;min-height:36px;}',
    'pre{position:relative}pre.hc-code-wrap{white-space:pre-wrap;overflow-x:hidden}pre.hc-code-wrap code{white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word}.hc-code-wrap-toggle{position:absolute;right:6px;top:6px;z-index:2;display:grid;place-items:center;width:22px;height:20px;padding:0;border:1px solid rgba(150,150,160,.25);border-radius:4px;background:rgba(250,250,252,.88);color:#777183;font:13px/1 ui-monospace,monospace;cursor:pointer}.hc-code-wrap-toggle.is-active{border-color:#a78bd4;color:#6d4db1;background:#f2eafa}',
    '.hc-rich-dialog-backdrop{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:20px;background:rgba(24,22,35,.24);backdrop-filter:blur(2px)}.hc-rich-dialog{display:grid;grid-template-columns:1fr;gap:12px;width:min(440px,calc(100vw - 32px));padding:18px;border:1px solid #ded7eb;border-radius:14px;background:#fffdf9;box-shadow:0 22px 60px rgba(31,27,48,.22);font:12px/1.45 Inter,"Segoe UI",sans-serif;color:#292438}.hc-rich-dialog label{font-weight:600}.hc-rich-dialog input{box-sizing:border-box;width:100%;height:36px;padding:0 10px;border:1px solid #cfc4e4;border-radius:7px;background:#fff;color:#272231;font:12px Inter,sans-serif;outline:none}.hc-rich-dialog input:focus{border-color:#8064c8;box-shadow:0 0 0 3px rgba(109,91,208,.12)}.hc-rich-dialog-actions{display:flex;justify-content:flex-end;gap:8px}.hc-rich-dialog-actions button{min-width:64px;height:30px;padding:0 12px;border:1px solid #d5cde1;border-radius:6px;background:#fff;color:#554b68;font:500 11px Inter,sans-serif;cursor:pointer}.hc-rich-dialog-actions button.primary{border-color:#6d5bd0;background:#6d5bd0;color:#fff}.hc-rich-dialog-actions button:hover{filter:brightness(.97)}',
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
  insertFigure?(kind: 'svg' | 'html' | 'canvas', targetCellId?: string, blockIndex?: number): void;
  insertRunnable?(kernelId: string, block: HTMLElement): void;
}

export function attachMarkdownWysiwyg(doc: Document, pageId: string, language: 'en' | 'zh' = 'en', options: MarkdownWysiwygOptions = {}): () => void {
  injectStyle(doc);
  const root = options.root || doc.body;
  installTaskCheckboxes(root);
  installTemplateToolbars(root, language);
  let activeEditable: HTMLElement | null = null;
  const disposeEnhancedTables = installEnhancedTables(root, language, wrapper => {
    const editable = options.editableSelector ? wrapper.closest<HTMLElement>(options.editableSelector) : null;
    if (editable) activeEditable = editable;
    emit();
  });
  const disposeCodeBlockWrap = installCodeBlockWrap(root, language, pre => {
    const editable = options.editableSelector ? pre.closest<HTMLElement>(options.editableSelector) : null;
    if (editable) activeEditable = editable;
    emit();
  });
  root.querySelectorAll<HTMLElement>('.hc-math-inline[data-tex], .hc-math-block[data-tex]').forEach(math => {
    math.contentEditable = 'false';
  });
  let menu: HTMLElement | null = null;
  let items: NotebookCommand[] = [];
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
    const standalone = !block.textContent?.trim() && !block.querySelector('img, table, pre, hr, input, .hc-math, .hc-note');
    const display = standalone;
    const math = doc.createElement(display ? 'div' : 'span');
    math.className = 'hc-math ' + (display ? 'hc-math-block' : 'hc-math-inline');
    if (display) math.dataset.display = 'true';
    math.dataset.tex = 'E = mc^2';
    math.contentEditable = 'false';
    math.innerHTML = renderMathHtml(math.dataset.tex, display);
    if (display) {
      const after = doc.createElement('p');
      after.appendChild(doc.createElement('br'));
      block.replaceWith(math, after);
      const caret = doc.createRange();
      caret.selectNodeContents(after);
      caret.collapse(false);
      if (selection) { selection.removeAllRanges(); selection.addRange(caret); }
    } else {
      const caretSpace = doc.createTextNode('\u200B');
      range.insertNode(caretSpace);
      range.insertNode(math);
      range.setStartAfter(caretSpace);
      range.collapse(true);
      if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    }
    emit();
    openFormula(math);
  };

  async function execute(id: string): Promise<void> {
    const block = slashBlock || blockOf(doc.getSelection()?.anchorNode || null);
    if (!block) return;
    if (id.startsWith('figure:') && options.insertFigure) {
      removeSlashTrigger(block, menuQuery);
      const view = block.closest<HTMLElement>('[data-nb-markdown-view]');
      const position = view ? notebookFigurePosition(view, block) : null;
      options.insertFigure(id.slice('figure:'.length) as 'svg' | 'html' | 'canvas', position?.targetCellId || view?.dataset.nbMarkdownView, position?.blockIndex);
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
      case 'task': {
        const list = doc.createElement('ul');
        const item = doc.createElement('li');
        const checkbox = doc.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.contentEditable = 'false';
        item.dataset.checked = 'false';
        item.append(checkbox, doc.createTextNode(language === 'zh' ? ' 待办任务' : ' Task'));
        list.appendChild(item);
        replaceBlock(block, list, item);
        return;
      }
      case 'highlight': {
        const p = doc.createElement('p');
        const mark = doc.createElement('mark');
        mark.textContent = language === 'zh' ? '高亮文本' : 'Highlight';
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
      default: {
        if (!RICH_BLOCK_COMMAND_IDS.has(id)) return;
        const result = await createRichBlock(doc, id, language);
        if (!result) { closeMenu(); return; }
        closeMenu();
        if (block.isConnected) {
          placeRichBlock(block, result);
        } else {
          // Prompt input can cause the Markdown surface to flush and rerender.
          // If the original target disappeared, append to the current document
          // instead of inserting into a detached node and losing the new block.
          const activeViewId = activeEditable?.dataset.nbMarkdownView || '';
          const liveEditable = activeEditable?.isConnected
            ? activeEditable
            : activeViewId
              ? root.querySelector<HTMLElement>('[data-nb-markdown-view="' + CSS.escape(activeViewId) + '"]')
              : null;
          if (liveEditable) activeEditable = liveEditable;
          const article = liveEditable?.matches('.hc-markdown-page')
            ? liveEditable
            : liveEditable?.querySelector('.hc-markdown-page') || (!liveEditable ? root.querySelector('.hc-markdown-page') : null);
          const destination = article || liveEditable || root;
          destination.appendChild(result.element);
          if (result.after) result.element.after(result.after);
        }
        placeCaret(result.caret || result.after || result.element);
        emit();
        return;
      }
    }
  }

  function renderMenu(query: string): void {
    if (!menu) return;
    const normalized = query.trim().toLowerCase();
    const availableCommands: NotebookCommand[] = [
      ...NOTEBOOK_BLOCK_COMMANDS,
      ...(options.insertFigure ? NOTEBOOK_FIGURE_COMMANDS : []),
      ...(options.runnableKernels ? runnableNotebookCommands(options.runnableKernels()) : []),
    ];
    items = availableCommands.filter(command => notebookCommandMatches(command, normalized));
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
        html += '<div class="hc-slash-group">' + notebookGroupLabel(command.group, language) + '</div>';
        lastGroup = command.group;
      }
      const label = notebookCommandLabel(command, language);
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
    const syncBlock = target.closest<HTMLElement>('.hc-sync-block');
    if (syncBlock) broadcastSyncBlockUpdate(syncBlock, pageId);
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
    if (handleTemplateClick(event, language)) return;
    if (handleRichBlockClick(event, pageId)) return;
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
  const onChange = (event: Event): void => {
    const checkbox = (event.target as Element | null)?.closest?.('input[type="checkbox"]') as HTMLInputElement | null;
    if (!checkbox) return;
    const item = checkbox.closest('li');
    if (!item) return;
    item.dataset.checked = String(checkbox.checked);
    emit();
  };
  const onRichContextMenu = (event: MouseEvent): void => {
    handleRichBlockContextMenu(event, language, emit);
  };
  const onSelectionChange = (): void => {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed) clearMathSelection();
  };
  const disposeClipboard = options.openFormula ? null : installMathClipboard(doc);
  // The notebook installs its own note interactions (it must commit through the
  // notebook cell model); only standalone Markdown surfaces need this copy.
  const disposeNotes = options.openFormula ? null : installNoteInteractions(doc, { onChange: () => emit() });
  const disposeSelectionAnnotations = installSelectionAnnotations(doc, { root, pageId, language });
  doc.addEventListener('input', onInput);
  doc.addEventListener('change', onChange);
  doc.addEventListener('contextmenu', onRichContextMenu);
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
    disposeSelectionAnnotations();
    disposeEnhancedTables();
    disposeCodeBlockWrap();
    doc.removeEventListener('input', onInput);
    doc.removeEventListener('change', onChange);
    doc.removeEventListener('contextmenu', onRichContextMenu);
    doc.removeEventListener('keydown', onKeydown, true);
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('dblclick', onDoubleClick);
    doc.removeEventListener('pointerdown', onPointerdown, true);
    doc.removeEventListener('selectionchange', onSelectionChange);
  };
}
