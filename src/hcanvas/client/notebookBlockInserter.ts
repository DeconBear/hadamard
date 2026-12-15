import type { KernelDescriptor } from './kernelManager.js';
import { renderMathHtml } from '../markdown.js';
import { getLanguage } from './i18n.js';
import { NOTEBOOK_BLOCK_COMMANDS, NOTEBOOK_FIGURE_COMMANDS, notebookCommandLabel, notebookGroupLabel, runnableNotebookCommands } from './notebookCommands.js';
import { createNoteBlock } from './markdownNotes.js';
import { esc } from './utils.js';
import { broadcastSyncBlockUpdate, createRichBlock, handleRichBlockClick, handleRichBlockContextMenu, handleTemplateClick, installTaskCheckboxes, installTemplateToolbars, placeRichBlock, RICH_BLOCK_COMMAND_IDS } from './notebookRichBlocks.js';

export interface NotebookBlockInserterOptions {
  kernels: KernelDescriptor[];
  insertFigure?(kind: 'svg' | 'html' | 'canvas', targetCellId?: string, blockIndex?: number): void;
  insertCode(markdownId: string, blockIndex: number, renderedCount: number, kernel: KernelDescriptor): void;
}

interface InsertionTarget {
  view: HTMLElement;
  block: HTMLElement;
  index: number;
  codeIndex: number;
  renderedCount: number;
}

export function installNotebookBlockInserter(root: HTMLElement, options: NotebookBlockInserterOptions): () => void {
  const controller = new AbortController();
  const signal = controller.signal;
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'nb-block-insert-plus hidden';
  plus.textContent = '+';
  plus.title = 'Insert content or runnable code';
  plus.setAttribute('aria-label', 'Insert content or runnable code');
  const menu = document.createElement('div');
  menu.className = 'nb-block-insert-menu hidden';
  menu.setAttribute('role', 'menu');
  document.body.append(plus, menu);
  let target: InsertionTarget | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  installTaskCheckboxes(root);
  installTemplateToolbars(root, getLanguage());
  root.addEventListener('contextmenu', event => {
    handleRichBlockContextMenu(event, getLanguage(), () => {
      const view = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-markdown-view]');
      view?.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }, { signal });
  root.addEventListener('click', event => {
    if (handleTemplateClick(event, getLanguage())) return;
    const view = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (view) handleRichBlockClick(event, view.dataset.nbMarkdownView || '');
  }, { signal });

  const hide = (): void => {
    plus.classList.add('hidden');
    menu.classList.add('hidden');
  };
  const scheduleHide = (): void => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { if (menu.classList.contains('hidden')) hide(); }, 140);
  };
  const directBlock = (view: HTMLElement, node: Element | null): HTMLElement | null => {
    let current = node as HTMLElement | null;
    while (current && current.parentElement !== view) current = current.parentElement;
    return current;
  };
  const empty = (block: HTMLElement): boolean => block.hasAttribute('data-nb-generated-placeholder') || (!block.textContent?.trim() && !block.querySelector('img,table,pre,hr,input,.hc-math'));
  const show = (view: HTMLElement, block: HTMLElement): void => {
    const children = Array.from(view.children);
    const index = children.indexOf(block);
    if (index < 0) return;
    if (hideTimer) clearTimeout(hideTimer);
    const codeIndex = children.slice(0, index).filter(child => child instanceof HTMLElement && !empty(child)).length;
    const renderedCount = children.filter(child => child instanceof HTMLElement && !empty(child)).length;
    target = { view, block, index, codeIndex, renderedCount };
    const viewRect = view.getBoundingClientRect();
    const rect = block.getBoundingClientRect();
    plus.style.left = Math.max(8, viewRect.left - 28) + 'px';
    plus.style.top = Math.max(8, rect.top + 2) + 'px';
    plus.classList.remove('hidden');
  };

  root.addEventListener('pointermove', event => {
    const view = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (!view || !root.contains(view)) { if (!plus.matches(':hover') && menu.classList.contains('hidden')) scheduleHide(); return; }
    const block = directBlock(view, event.target as Element | null);
    if (block && empty(block)) show(view, block);
    else if (!plus.matches(':hover') && menu.classList.contains('hidden')) scheduleHide();
  }, { signal });
  root.addEventListener('focusin', event => {
    const view = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (!view) return;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const block = directBlock(view, element || view);
    if (block && empty(block)) show(view, block);
  }, { signal });
  root.addEventListener('input', event => {
    if (menu.classList.contains('hidden')) hide();
    const syncBlock = (event.target as Element | null)?.closest<HTMLElement>('.hc-sync-block');
    const view = syncBlock?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (syncBlock) broadcastSyncBlockUpdate(syncBlock, view?.dataset.nbMarkdownView || '');
  }, { signal });
  root.addEventListener('change', event => {
    const checkbox = (event.target as Element | null)?.closest?.('input[type="checkbox"]') as HTMLInputElement | null;
    if (!checkbox) return;
    const item = checkbox.closest('li');
    if (item) item.dataset.checked = String(checkbox.checked);
    const view = checkbox.closest<HTMLElement>('[data-nb-markdown-view]');
    view?.dispatchEvent(new Event('input', { bubbles: true }));
  }, { signal });
  plus.addEventListener('pointerenter', () => { if (hideTimer) clearTimeout(hideTimer); });
  plus.addEventListener('pointerleave', scheduleHide);
  plus.addEventListener('click', () => {
    if (!target) return;
    const rect = plus.getBoundingClientRect();
    const language = getLanguage();
    const runnable = runnableNotebookCommands(options.kernels.map(kernel => ({ id: kernel.id, label: kernel.label || kernel.language || kernel.id })));
    let html = '';
    for (const group of ['Basic', 'Figures', 'Runnable'] as const) {
      const commands = group === 'Basic' ? NOTEBOOK_BLOCK_COMMANDS : group === 'Figures' ? NOTEBOOK_FIGURE_COMMANDS : runnable;
      if (!commands.length) continue;
      html += '<div class="nb-block-insert-group">' + esc(notebookGroupLabel(group, language)) + '</div>';
      for (const command of commands) {
        const label = notebookCommandLabel(command, language);
        const data = group === 'Figures'
          ? 'data-insert-figure="' + esc(command.id.slice('figure:'.length)) + '"'
          : group === 'Runnable'
            ? 'data-insert-kernel="' + esc(command.id.slice('runnable:'.length)) + '"'
            : 'data-insert-block="' + esc(command.id) + '"';
        html += '<button type="button" ' + data + '><span class="nb-block-insert-icon">' + esc(command.icon) + '</span><span class="nb-block-insert-label">' + esc(label) + '</span></button>';
      }
    }
    menu.innerHTML = html;
    menu.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 344)) + 'px';
    menu.style.top = Math.max(8, Math.min(window.innerHeight - 430, rect.bottom + 5)) + 'px';
    menu.classList.remove('hidden');
  });

  const placeCaret = (element: HTMLElement): void => {
    element.focus();
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  };
  const insertMarkdown = async (id: string): Promise<void> => {
    if (!target) return;
    const { view, block } = target;
    if (id === 'note') {
      const details = createNoteBlock(document, getLanguage());
      block.replaceWith(details);
      view.focus({ preventScroll: true });
      view.dispatchEvent(new Event('input', { bubbles: true }));
      placeCaret(details.querySelector<HTMLElement>('.hc-note-body') || details);
      hide();
      return;
    }
    if (id === 'formula') {
      const math = document.createElement('div');
      math.className = 'hc-math hc-math-block';
      math.dataset.display = 'true';
      math.dataset.tex = 'E = mc^2';
      math.contentEditable = 'false';
      math.innerHTML = renderMathHtml(math.dataset.tex, true);
      const after = document.createElement('p');
      after.appendChild(document.createElement('br'));
      block.replaceWith(math, after);
      view.dispatchEvent(new Event('input', { bubbles: true }));
      math.dispatchEvent(new CustomEvent('hcanvas:notebook-formula-open', { bubbles: true }));
      placeCaret(after);
      hide();
      return;
    }
    if (id === 'divider') {
      const hr = document.createElement('hr');
      const after = document.createElement('p');
      after.appendChild(document.createElement('br'));
      block.replaceWith(hr, after);
      view.dispatchEvent(new Event('input', { bubbles: true }));
      placeCaret(after);
      hide();
      return;
    }
    if (id === 'highlight') {
      const paragraph = document.createElement('p');
      const mark = document.createElement('mark');
      mark.textContent = 'Highlight';
      paragraph.appendChild(mark);
      block.replaceWith(paragraph);
      view.dispatchEvent(new Event('input', { bubbles: true }));
      const selection = window.getSelection();
      if (selection) {
        const range = document.createRange();
        range.selectNodeContents(mark);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      hide();
      return;
    }
    if (RICH_BLOCK_COMMAND_IDS.has(id)) {
      const result = await createRichBlock(document, id, getLanguage());
      if (result) {
        // Dialog input can flush the current cell and rebuild its DOM while the
        // prompt is open. Re-resolve the live view/block before inserting.
        const viewId = view.dataset.nbMarkdownView || '';
        const liveView = view.isConnected ? view : root.querySelector<HTMLElement>('[data-nb-markdown-view="' + CSS.escape(viewId) + '"]');
        if (liveView) {
          const liveBlock = block.isConnected ? block : liveView.children[Math.min(target.index, Math.max(0, liveView.children.length - 1))] as HTMLElement | undefined;
          if (liveBlock) placeRichBlock(liveBlock, result);
          else liveView.appendChild(result.element);
          if (result.after && !result.after.isConnected) result.element.after(result.after);
          liveView.dispatchEvent(new Event('input', { bubbles: true }));
          placeCaret(result.caret || result.after || result.element);
        }
      }
      hide();
      return;
    }
    let replacement: HTMLElement;
    if (id === 'h1' || id === 'h2' || id === 'h3') replacement = document.createElement(id);
    else if (id === 'ul' || id === 'ol') replacement = document.createElement(id);
    else if (id === 'quote') replacement = document.createElement('blockquote');
    else if (id === 'code') replacement = document.createElement('pre');
    else if (id === 'table') replacement = document.createElement('table');
    else replacement = document.createElement(id === 'task' ? 'ul' : 'p');
    if (id === 'ul' || id === 'ol') {
      const item = document.createElement('li'); item.appendChild(document.createElement('br')); replacement.appendChild(item);
    } else if (id === 'task') {
      const item = document.createElement('li'); const checkbox = document.createElement('input'); checkbox.type = 'checkbox'; checkbox.contentEditable = 'false';
      item.append(checkbox, document.createTextNode(' Task')); replacement.appendChild(item);
    } else if (id === 'code') replacement.appendChild(document.createElement('code')).appendChild(document.createElement('br'));
    else if (id === 'table') replacement.innerHTML = '<thead><tr><th>Column</th><th>Column</th></tr></thead><tbody><tr><td>Value</td><td>Value</td></tr></tbody>';
    else replacement.appendChild(document.createElement('br'));
    block.replaceWith(replacement);
    view.dispatchEvent(new Event('input', { bubbles: true }));
    placeCaret(replacement.querySelector<HTMLElement>('td,li,code') || replacement);
    hide();
  };
  menu.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!button || !target) return;
    if (button.dataset.insertBlock) insertMarkdown(button.dataset.insertBlock);
    else if (button.dataset.insertFigure) {
      options.insertFigure?.(button.dataset.insertFigure as 'svg' | 'html' | 'canvas', target.view.dataset.nbMarkdownView || '', target.codeIndex);
      hide();
    } else if (button.dataset.insertKernel) {
      const kernel = options.kernels.find(item => item.id === button.dataset.insertKernel);
      if (kernel) options.insertCode(target.view.dataset.nbMarkdownView || '', target.codeIndex, target.renderedCount, kernel);
      hide();
    }
  });
  root.addEventListener('hcanvas:notebook-insert-code', event => {
    const detail = (event as CustomEvent<{ kernelId?: string; block?: HTMLElement }>).detail;
    const block = detail?.block;
    const view = block?.closest<HTMLElement>('[data-nb-markdown-view]');
    const kernel = options.kernels.find(item => item.id === detail?.kernelId);
    if (!block || !view || !kernel || !root.contains(block)) return;
    const children = Array.from(view.children);
    let direct = block;
    while (direct.parentElement !== view && direct.parentElement) direct = direct.parentElement;
    const index = children.indexOf(direct);
    if (index < 0) return;
    const codeIndex = children.slice(0, index).filter(child => child instanceof HTMLElement && !empty(child)).length;
    const renderedCount = children.filter(child => child instanceof HTMLElement && !empty(child)).length;
    options.insertCode(view.dataset.nbMarkdownView || '', codeIndex, renderedCount, kernel);
    hide();
  }, { signal });
  document.addEventListener('pointerdown', event => {
    if (!plus.contains(event.target as Node) && !menu.contains(event.target as Node)) hide();
  }, { signal });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); }, { signal });
  return () => { controller.abort(); plus.remove(); menu.remove(); };
}
