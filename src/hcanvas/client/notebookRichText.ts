import { renderMathHtml } from '../markdown.js';
import { latexToComputation, latexToSymbolicComputation, type ComputationLanguage } from '../notebook/latexCompute.js';
import { installMathClipboard } from './mathClipboard.js';
import type { NotebookVariables } from '../notebook/variables.js';
import { translatePhrase } from './i18n.js';
import { esc } from './utils.js';

interface RichEditingOptions {
  root: HTMLElement;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  getVariables(): NotebookVariables;
  getKernelLanguage(): ComputationLanguage;
  insertCalculation(source: string, markdownId: string): void;
  openVariable(name: string): void;
  commit(view: HTMLElement): void;
  onOutputResize?(cellId: string, outputId: string, width: number): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

let activePopover: (() => void) | null = null;

const MARKDOWN_SHORTCUTS: Array<{ pattern: RegExp; tag: 'strong' | 'em'; delimiter: number }> = [
  { pattern: /(?<!\\)\*\*(?=\S)(.+?)(?<=\S)\*\*/gu, tag: 'strong', delimiter: 2 },
  { pattern: /(?<!\\)(?<!\*)\*(?!\*)(?=\S)(.+?)(?<=\S)\*(?!\*)/gu, tag: 'em', delimiter: 1 },
];

function markdownShortcutTarget(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  return !parent.closest('code, pre, textarea, input, script, style, .hc-math, .nb-figure, .hc-note-summary');
}

/** Turn typed Markdown emphasis into the same DOM the rich editor uses for Ctrl+B/I. */
export function normalizeNotebookMarkdownShorthand(view: HTMLElement): void {
  const doc = view.ownerDocument;
  for (const { pattern, tag, delimiter } of MARKDOWN_SHORTCUTS) {
    const walker = doc.createTreeWalker(view, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.data && markdownShortcutTarget(node)) nodes.push(node);
    }
    for (const node of nodes) {
      let current: Text | null = node;
      while (current) {
        const match = pattern.exec(current.data);
        pattern.lastIndex = 0;
        if (!match || match.index === undefined) break;
        const full = match[0];
        const after = current.splitText(match.index);
        const tail = after.splitText(full.length);
        const element = doc.createElement(tag);
        element.textContent = full.slice(delimiter, full.length - delimiter);
        after.replaceWith(element);
        current = tail;
      }
    }
  }
}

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


type MediaElement = HTMLImageElement | HTMLVideoElement;

function mediaFrom(target: EventTarget | null, root: HTMLElement): MediaElement | null {
  const element = target instanceof Element ? target.closest('img, video') as MediaElement | null : null;
  if (!element || !root.contains(element)) return null;
  if (element.closest('.nb-figure, .notebook-ref-output')) return null;
  return element.matches('.exec-out-image, .exec-out-video') || element.closest('[data-nb-markdown-view]') ? element : null;
}

function mediaMime(media: MediaElement): string {
  return media.dataset.mediaMime || media.dataset.outputMime || '';
}

async function resolveSvg(media: MediaElement): Promise<boolean> {
  const known = mediaMime(media);
  if (known) return known === 'image/svg+xml';
  const src = media.currentSrc || media.src || '';
  if (/^data:image\/svg\+xml/iu.test(src) || /\.svg(?:[?#]|$)/iu.test(src)) {
    media.dataset.mediaMime = 'image/svg+xml';
    return true;
  }
  try {
    const url = new URL(src, location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith('/api/assets/')) return false;
    const response = await fetch(url.href, { credentials: 'same-origin' });
    const type = (response.headers.get('content-type') || '').split(';')[0]?.trim() || '';
    void response.body?.cancel().catch(() => undefined);
    media.dataset.mediaMime = type || 'application/octet-stream';
    return type === 'image/svg+xml';
  } catch {
    /* treat unknown media as non-SVG */
  }
  return false;
}

async function readSvgSource(media: MediaElement): Promise<string> {
  const src = media.currentSrc || media.src || '';
  if (src.startsWith('data:')) {
    const comma = src.indexOf(',');
    if (comma < 0) throw new Error('This SVG has no readable source.');
    const meta = src.slice(0, comma);
    const payload = src.slice(comma + 1);
    if (/;base64/iu.test(meta)) {
      const binary = atob(payload);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(payload);
  }
  const response = await fetch(src, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('Could not read this SVG source (' + response.status + ').');
  return response.text();
}

function textToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return btoa(binary);
}

function positionMediaPanel(panel: HTMLElement, media: MediaElement): void {
  const rect = media.getBoundingClientRect();
  const width = Math.min(560, window.innerWidth - 24);
  panel.style.width = width + 'px';
  const height = panel.offsetHeight;
  panel.style.left = Math.max(12, Math.min(window.innerWidth - width - 12, rect.left)) + 'px';
  const below = rect.bottom + 8;
  panel.style.top = Math.max(12, below + height <= window.innerHeight - 12 ? below : rect.top - height - 8) + 'px';
}

function openSvgSourcePanel(media: MediaElement, options: RichEditingOptions): void {
  activePopover?.();
  const view = media.closest<HTMLElement>('[data-nb-markdown-view]');
  const outputId = media.dataset.outputId || '';
  const readOnly = Boolean(outputId);
  const panel = document.createElement('div');
  panel.className = 'nb-media-source-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'SVG source');
  panel.innerHTML = '<div class="nb-media-source-head"><strong>' + esc(translatePhrase('Source')) + '</strong><small>' + esc(translatePhrase(readOnly ? 'Generated output · read-only source' : 'SVG source · save to replace this image')) + '</small></div>' +
    '<textarea spellcheck="false" aria-label="SVG source" readonly></textarea>' +
    '<div class="nb-media-source-actions"><span></span><button type="button" data-media-source-cancel>' + esc(translatePhrase('Cancel')) + '</button>' + (view && !readOnly ? '<button type="button" class="primary" data-media-source-save>' + esc(translatePhrase('Save preview')) + '</button>' : '') + '</div>';
  document.body.appendChild(panel);
  positionMediaPanel(panel, media);
  const textarea = panel.querySelector('textarea')!;
  const cleanup = (): void => {
    document.removeEventListener('keydown', keydown, true);
    document.removeEventListener('pointerdown', outside, true);
    panel.remove();
    if (activePopover === cleanup) activePopover = null;
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cleanup(); }
  };
  const outside = (event: PointerEvent): void => { if (!panel.contains(event.target as Node)) cleanup(); };
  document.addEventListener('keydown', keydown, true);
  document.addEventListener('pointerdown', outside, true);
  activePopover = cleanup;
  textarea.focus();
  void readSvgSource(media).then(source => {
    if (!panel.isConnected) return;
    textarea.value = source;
    textarea.readOnly = readOnly;
    positionMediaPanel(panel, media);
  }).catch(error => {
    if (!panel.isConnected) return;
    textarea.value = String(error instanceof Error ? error.message : error);
    textarea.readOnly = true;
  });
  panel.querySelector('[data-media-source-cancel]')?.addEventListener('click', cleanup);
  panel.querySelector('[data-media-source-save]')?.addEventListener('click', () => {
    if (!view) return;
    const saveButton = panel.querySelector<HTMLButtonElement>('[data-media-source-save]')!;
    saveButton.disabled = true;
    void options.request<{ asset?: { url?: string } }>('/api/assets', {
      method: 'POST',
      body: JSON.stringify({ name: 'notebook-image.svg', mime: 'image/svg+xml', data: textToBase64(textarea.value) }),
    }).then(result => {
      const url = result.asset?.url;
      if (!url) throw new Error('The SVG asset was not saved.');
      media.src = url;
      media.dataset.mediaMime = 'image/svg+xml';
      options.commit(view);
      cleanup();
    }).catch(error => {
      saveButton.disabled = false;
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    });
  });
}

function installMediaChrome(options: RichEditingOptions): { dispose(): void; suppressed(): boolean } {
  const doc = options.root.ownerDocument;
  const chrome = doc.createElement('div');
  chrome.className = 'nb-media-chrome hidden';
  const sourceButton = doc.createElement('button');
  sourceButton.type = 'button';
  sourceButton.className = 'nb-media-source-btn';
  sourceButton.textContent = translatePhrase('Source');
  sourceButton.title = 'Show SVG source';
  const resizeHandle = doc.createElement('span');
  resizeHandle.className = 'nb-media-resize';
  resizeHandle.title = 'Drag to resize';
  chrome.append(sourceButton, resizeHandle);
  doc.body.appendChild(chrome);
  let active: MediaElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let resizing = false;
  let suppressClick = false;
  let finalWidth = 0;

  const position = (): void => {
    if (!active || !active.isConnected) { hide(); return; }
    const rect = active.getBoundingClientRect();
    if (rect.width < 24 || rect.height < 16 || rect.bottom < 0 || rect.top > window.innerHeight) { hide(); return; }
    chrome.style.left = rect.left + 'px';
    chrome.style.top = rect.top + 'px';
    chrome.style.width = rect.width + 'px';
    chrome.style.height = rect.height + 'px';
  };
  const hide = (): void => {
    if (resizing) return;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = undefined; }
    active = null;
    chrome.classList.add('hidden');
    sourceButton.classList.add('hidden');
  };
  const scheduleHide = (): void => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 240);
  };
  const show = (media: MediaElement): void => {
    if (resizing) return;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = undefined; }
    active = media;
    chrome.classList.remove('hidden');
    sourceButton.classList.add('hidden');
    position();
    void resolveSvg(media).then(svg => {
      if (active !== media) return;
      sourceButton.classList.toggle('hidden', !svg);
      position();
    });
  };
  const isChromeTarget = (target: EventTarget | null): boolean => target instanceof Node && chrome.contains(target);
  const onPointerMove = (event: PointerEvent): void => {
    if (isChromeTarget(event.target)) return;
    const media = mediaFrom(event.target, options.root);
    if (media) show(media);
    else scheduleHide();
  };
  const onPointerLeave = (): void => scheduleHide();
  const onScroll = (): void => position();
  const onResize = (): void => position();
  options.root.addEventListener('pointermove', onPointerMove, true);
  options.root.addEventListener('pointerleave', onPointerLeave, true);
  doc.addEventListener('scroll', onScroll, true);
  window.addEventListener('resize', onResize);
  chrome.addEventListener('pointerenter', () => { if (hideTimer) { clearTimeout(hideTimer); hideTimer = undefined; } });
  chrome.addEventListener('pointerleave', scheduleHide);
  sourceButton.addEventListener('pointerdown', event => event.stopPropagation());
  sourceButton.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    if (active) openSvgSourcePanel(active, options);
  });
  resizeHandle.addEventListener('pointerdown', event => {
    if (!active) return;
    event.preventDefault();
    event.stopPropagation();
    const media = active;
    const startX = event.clientX;
    const startWidth = media.getBoundingClientRect().width;
    resizing = true;
    finalWidth = Math.round(startWidth);
    chrome.classList.add('resizing');
    doc.body.classList.add('nb-media-resizing');
    const move = (moveEvent: PointerEvent): void => {
      finalWidth = Math.max(80, Math.min(2400, Math.round(startWidth + moveEvent.clientX - startX)));
      media.setAttribute('width', String(finalWidth));
      media.removeAttribute('height');
      media.style.width = finalWidth + 'px';
      media.style.height = 'auto';
      position();
    };
    const up = (): void => {
      doc.removeEventListener('pointermove', move, true);
      doc.removeEventListener('pointerup', up, true);
      resizing = false;
      chrome.classList.remove('resizing');
      doc.body.classList.remove('nb-media-resizing');
      media.style.removeProperty('width');
      media.style.removeProperty('height');
      const view = media.closest<HTMLElement>('[data-nb-markdown-view]');
      if (view) options.commit(view);
      else if (media.dataset.outputId) {
        const cell = media.closest<HTMLElement>('[data-nb-cell]')?.dataset.nbCell || '';
        if (cell) options.onOutputResize?.(cell, media.dataset.outputId, finalWidth);
      }
      position();
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 300);
    };
    doc.addEventListener('pointermove', move, true);
    doc.addEventListener('pointerup', up, true);
  });
  return {
    dispose: () => {
      if (hideTimer) clearTimeout(hideTimer);
      options.root.removeEventListener('pointermove', onPointerMove, true);
      options.root.removeEventListener('pointerleave', onPointerLeave, true);
      doc.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      chrome.remove();
    },
    suppressed: () => suppressClick,
  };
}

export function installNotebookRichEditing(options: RichEditingOptions): () => void {
  const doc = options.root.ownerDocument;
  const mediaChrome = installMediaChrome(options);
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
    if (mediaChrome.suppressed()) { event.preventDefault(); return; }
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
    if (markdownImage) {
      event.preventDefault();
      void resolveSvg(markdownImage).then(svg => {
        if (!markdownImage.isConnected) return;
        if (svg) openSvgSourcePanel(markdownImage, options);
        else openImagePopover(markdownImage, view, options);
      });
    }
  };
  const keydown = (event: KeyboardEvent): void => {
    if (event.isComposing || event.defaultPrevented) return;
    const view = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-markdown-view]');
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (view && modifier && !event.altKey && !event.shiftKey && (key === 'b' || key === 'i')) {
      const selection = doc.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      const range = selection.getRangeAt(0);
      if (!view.contains(range.commonAncestorContainer)) return;
      let blocked = false;
      for (const node of Array.from(view.querySelectorAll('img, .hc-math, .nb-figure, input, .hc-note-summary'))) {
        if (range.intersectsNode(node)) { blocked = true; break; }
      }
      if (blocked) return;
      event.preventDefault();
      doc.execCommand('styleWithCSS', false, 'false');
      doc.execCommand(key === 'b' ? 'bold' : 'italic', false);
      view.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: key === 'b' ? 'formatBold' : 'formatItalic' }));
      return;
    }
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
    mediaChrome.dispose();
    disposeClipboard();
    doc.removeEventListener('selectionchange', selectionchange);
    options.root.removeEventListener('pointerdown', pointerdown, true);
    options.root.removeEventListener('keydown', keydown);
    options.root.removeEventListener('click', onClick);
    options.root.removeEventListener('dblclick', onDoubleClick);
    options.root.removeEventListener('hcanvas:notebook-formula-open', onFormulaOpen);
  };
}
