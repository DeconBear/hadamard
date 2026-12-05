import { renderMathHtml } from '../markdown.js';
import { latexToComputation, latexToSymbolicComputation, type ComputationLanguage } from '../notebook/latexCompute.js';
import { installMathClipboard } from './mathClipboard.js';
import type { NotebookVariables } from '../notebook/variables.js';
import { esc } from './utils.js';

interface RichEditingOptions {
  root: HTMLElement;
  getVariables(): NotebookVariables;
  getKernelLanguage(): ComputationLanguage;
  insertCalculation(source: string, markdownId: string): void;
  openVariable(name: string): void;
  commit(view: HTMLElement): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

let activePopover: (() => void) | null = null;

export function prepareNotebookMarkdown(view: HTMLElement): void {
  view.querySelectorAll<HTMLElement>('.hc-math').forEach(math => {
    math.contentEditable = 'false';
    math.tabIndex = 0;
    math.setAttribute('role', 'button');
    math.title = 'Click to select · double-click to edit LaTeX';
  });
  view.querySelectorAll<HTMLImageElement>('img').forEach(image => {
    image.contentEditable = 'false';
    image.tabIndex = 0;
    image.loading = 'lazy';
    image.decoding = 'async';
    image.title = 'Click to edit image';
  });
}

function positionPopover(popover: HTMLElement, target: HTMLElement): void {
  const rect = target.getBoundingClientRect();
  const width = Math.min(440, window.innerWidth - 24);
  popover.style.width = width + 'px';
  popover.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left)) + 'px';
  popover.style.top = Math.max(12, Math.min(window.innerHeight - 310, rect.bottom + 8)) + 'px';
}

function openFormulaPopover(target: HTMLElement, view: HTMLElement, options: RichEditingOptions): void {
  activePopover?.();
  const original = target.getAttribute('data-tex') || '';
  const popover = document.createElement('div');
  popover.className = 'nb-inline-popover nb-formula-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Edit formula');
  popover.innerHTML = '<div class="nb-popover-title"><strong>Formula</strong><small>LaTeX · live preview</small></div>' +
    '<textarea aria-label="LaTeX formula" spellcheck="false" rows="2"></textarea>' +
    '<div class="nb-formula-live" aria-live="polite"></div>' +
    '<div class="nb-formula-symbols"></div>' +
    '<div class="nb-formula-message" aria-live="polite"></div>' +
    '<div class="nb-popover-actions"><button type="button" data-formula-symbolic>Symbolic</button><button type="button" data-formula-calculate>Calculate</button><span></span><button type="button" data-formula-cancel>Cancel</button><button type="button" class="primary" data-formula-save>Done</button></div>';
  document.body.appendChild(popover);
  positionPopover(popover, target);
  if (options.getKernelLanguage() !== 'python') popover.querySelector('[data-formula-symbolic]')?.remove();
  const input = popover.querySelector('textarea')!;
  const preview = popover.querySelector<HTMLElement>('.nb-formula-live')!;
  const message = popover.querySelector<HTMLElement>('.nb-formula-message')!;
  const symbols = popover.querySelector<HTMLElement>('.nb-formula-symbols')!;
  input.value = original;
  let cleaned = false;
  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('pointerdown', outside, true);
    popover.remove();
    if (activePopover === cleanup) activePopover = null;
  };
  const paint = (): void => {
    const value = input.value.trim();
    preview.innerHTML = value ? renderMathHtml(value, target.classList.contains('hc-math-block')) : '<span>Enter a LaTeX expression</span>';
    message.textContent = '';
    try {
      const result = latexToComputation(value, options.getKernelLanguage(), options.getVariables());
      symbols.innerHTML = result.symbols.length ? 'Variables: ' + result.symbols.map(name => '<button type="button" data-nb-formula-symbol="' + esc(name) + '">' + esc(name) + '</button>').join('') : '';
    } catch { symbols.innerHTML = ''; }
  };
  const save = (restoreFocus = true): void => {
    const value = input.value.trim();
    if (value !== original) {
      target.setAttribute('data-tex', value);
      target.innerHTML = renderMathHtml(value, target.classList.contains('hc-math-block'));
      options.commit(view);
    }
    cleanup();
    // Focusing the whole contenteditable scrolls its box into view; because a
    // Markdown cell can be taller than the viewport, that jumped to the top of
    // the document. Committing while preserving scroll keeps the reader place.
    if (restoreFocus) view.focus({ preventScroll: true });
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cleanup(); view.focus({ preventScroll: true }); }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(); }
  };
  const outside = (event: PointerEvent): void => {
    // Clicking blank space commits the formula but must not steal focus back
    // into the document: the pointer interaction continues where the user clicked.
    if (!popover.contains(event.target as Node)) save(false);
  };
  input.addEventListener('input', paint);
  symbols.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-nb-formula-symbol]');
    if (button?.dataset.nbFormulaSymbol) options.openVariable(button.dataset.nbFormulaSymbol);
  });
  popover.querySelector('[data-formula-cancel]')?.addEventListener('click', () => { cleanup(); view.focus({ preventScroll: true }); });
  popover.querySelector('[data-formula-save]')?.addEventListener('click', () => save());
  popover.querySelector('[data-formula-calculate]')?.addEventListener('click', () => {
    try {
      const result = latexToComputation(input.value, options.getKernelLanguage(), options.getVariables());
      if (input.value.trim() !== original) save();
      else cleanup();
      options.insertCalculation(result.code, view.dataset.nbMarkdownView || '');
      options.toast('Calculation code inserted. Initialize shared variables if needed, then run the cell.', 'success');
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  popover.querySelector('[data-formula-symbolic]')?.addEventListener('click', () => {
    try {
      const result = latexToSymbolicComputation(input.value, options.getVariables());
      if (input.value.trim() !== original) save();
      else cleanup();
      options.insertCalculation(result.code, view.dataset.nbMarkdownView || '');
      options.toast('SymPy code inserted. Review and run it; SymPy is required only for this cell.', 'success');
    } catch (error) {
      message.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('pointerdown', outside, true);
  activePopover = cleanup;
  paint();
  input.focus();
  input.setSelectionRange(input.value.length, input.value.length);
}

function imageSource(value: string, fallback: string): string {
  const source = value.trim();
  return /^(?:https?:\/\/|\/api\/|\.\.?\/|data:image\/(?:png|jpeg|gif|webp|svg\+xml);|blob:)/iu.test(source) ? source : fallback;
}

function openImagePopover(target: HTMLImageElement, view: HTMLElement, options: RichEditingOptions): void {
  activePopover?.();
  const popover = document.createElement('div');
  popover.className = 'nb-inline-popover nb-image-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Edit image');
  popover.innerHTML = '<div class="nb-popover-title"><strong>Image</strong><small>Alt text improves accessibility</small></div>' +
    '<label>Image URL<input data-image-src type="text" spellcheck="false"></label>' +
    '<label>Alt text<input data-image-alt type="text" placeholder="Describe this image"></label>' +
    '<label>Width (px)<input data-image-width type="number" min="40" max="2400" step="10" placeholder="Automatic"></label>' +
    '<div class="nb-popover-actions"><button type="button" data-image-preview>Preview</button><span></span><button type="button" data-image-cancel>Cancel</button><button type="button" class="primary" data-image-save>Done</button></div>';
  document.body.appendChild(popover);
  positionPopover(popover, target);
  const src = popover.querySelector<HTMLInputElement>('[data-image-src]')!;
  const alt = popover.querySelector<HTMLInputElement>('[data-image-alt]')!;
  const width = popover.querySelector<HTMLInputElement>('[data-image-width]')!;
  src.value = target.getAttribute('src') || '';
  alt.value = target.getAttribute('alt') || '';
  width.value = target.getAttribute('width') || '';
  const cleanup = (): void => {
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('pointerdown', outside, true);
    popover.remove();
    if (activePopover === cleanup) activePopover = null;
  };
  const save = (): void => {
    const nextSource = imageSource(src.value, target.getAttribute('src') || '');
    target.setAttribute('src', nextSource);
    target.setAttribute('alt', alt.value.trim());
    const pixels = Number(width.value);
    if (width.value && Number.isFinite(pixels)) target.setAttribute('width', String(Math.max(40, Math.min(2400, pixels))));
    else target.removeAttribute('width');
    options.commit(view);
    cleanup();
    view.focus({ preventScroll: true });
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cleanup(); view.focus({ preventScroll: true }); }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); save(); }
  };
  const outside = (event: PointerEvent): void => { if (!popover.contains(event.target as Node)) save(); };
  popover.querySelector('[data-image-cancel]')?.addEventListener('click', cleanup);
  popover.querySelector('[data-image-save]')?.addEventListener('click', save);
  popover.querySelector('[data-image-preview]')?.addEventListener('click', () => openImagePreview(imageSource(src.value, target.src), alt.value));
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('pointerdown', outside, true);
  activePopover = cleanup;
  alt.focus();
}

export function openImagePreview(source: string, alt = 'Image output'): void {
  activePopover?.();
  const overlay = document.createElement('div');
  overlay.className = 'nb-image-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', 'Image preview');
  overlay.innerHTML = '<button type="button" aria-label="Close image preview">×</button><img alt="' + esc(alt) + '"><small>' + esc(alt) + '</small>';
  const image = overlay.querySelector('img')!;
  image.src = source;
  const cleanup = (): void => {
    document.removeEventListener('keydown', keydown, true);
    overlay.remove();
    if (activePopover === cleanup) activePopover = null;
  };
  const keydown = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); cleanup(); } };
  overlay.querySelector('button')?.addEventListener('click', cleanup);
  overlay.addEventListener('click', event => { if (event.target === overlay) cleanup(); });
  document.addEventListener('keydown', keydown, true);
  document.body.appendChild(overlay);
  activePopover = cleanup;
  overlay.querySelector('button')?.focus();
}

export function installNotebookRichEditing(options: RichEditingOptions): () => void {
  const doc = options.root.ownerDocument;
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
  const activate = (event: Event, openEditor = false): void => {
    const target = event.target as Element | null;
    const image = target?.closest<HTMLImageElement>('.exec-out-image');
    if (image) { event.preventDefault(); openImagePreview(image.currentSrc || image.src, image.alt); return; }
    const view = target?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (!view || !options.root.contains(view) || target?.closest('.nb-figure')) return;
    const math = target?.closest<HTMLElement>('.hc-math');
    if (math) {
      event.preventDefault();
      // A single click selects the formula (like an object in a word processor)
      // so it can be copied and the caret can move around it; double-click, Enter
      // or the explicit notebook event opens the LaTeX editor.
      if (openEditor) { clearMathSelection(); openFormulaPopover(math, view, options); return; }
      if (math.classList.contains('hc-math-selected')) return;
      selectMath(math);
      return;
    }
    const markdownImage = target?.closest<HTMLImageElement>('img');
    if (markdownImage) { event.preventDefault(); openImagePopover(markdownImage, view, options); }
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Enter' || !(event.target as Element | null)?.matches('.hc-math, .nb-markdown-body img, .exec-out-image')) return;
    activate(event, true);
  };
  const pointerdown = (event: PointerEvent): void => {
    if (!(event.target as Element | null)?.closest('.hc-math')) clearMathSelection();
  };
  const selectionchange = (): void => {
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed) clearMathSelection();
  };
  const disposeClipboard = installMathClipboard(doc);
  const onClick = (event: Event): void => activate(event, false);
  const onDoubleClick = (event: Event): void => activate(event, true);
  const onFormulaOpen = (event: Event): void => activate(event, true);
  options.root.addEventListener('click', onClick);
  options.root.addEventListener('dblclick', onDoubleClick);
  options.root.addEventListener('hcanvas:notebook-formula-open', onFormulaOpen);
  options.root.addEventListener('keydown', keydown);
  options.root.addEventListener('pointerdown', pointerdown, true);
  doc.addEventListener('selectionchange', selectionchange);
  return () => {
    activePopover?.();
    disposeClipboard();
    doc.removeEventListener('selectionchange', selectionchange);
    options.root.removeEventListener('pointerdown', pointerdown, true);
    options.root.removeEventListener('keydown', keydown);
    options.root.removeEventListener('click', onClick);
    options.root.removeEventListener('dblclick', onDoubleClick);
    options.root.removeEventListener('hcanvas:notebook-formula-open', onFormulaOpen);
  };
}
