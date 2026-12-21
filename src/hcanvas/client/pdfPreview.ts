/**
 * Native PDF preview.
 *
 * PDFs are streamed from the workspace and rendered by the browser/Electron PDF
 * viewer (Chromium PDFium) inside an iframe. That gives continuous scrolling,
 * zoom-to-fit, page navigation, text selection, search and printing without a
 * Poppler (pdftoppm/pdftotext) dependency or a page-image approximation.
 */

import { translatePhrase } from './i18n.js';

export interface PdfPreviewOptions {
  rootId: string;
  path: string;
  /** Kept for call-site compatibility with the former page-image preview. */
  request?<T>(path: string, init?: RequestInit): Promise<T>;
  /** URL that streams the raw PDF (application/pdf). */
  fallbackUrl: string;
  toast?(message: string, kind?: 'success' | 'error' | 'info'): void;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Size in the same style the file browser uses for other previews. */
function displayName(path: string): string {
  return path.split('/').pop() || path;
}

export function mountPdfPreview(host: HTMLElement, options: PdfPreviewOptions): void {
  host.innerHTML = '';
  host.classList.add('pdf-native-preview');
  const toolbar = document.createElement('div');
  toolbar.className = 'pdf-native-toolbar';
  toolbar.innerHTML = '<span class="pdf-native-label"><strong>PDF</strong><span class="pdf-native-name"></span></span>' +
    '<span class="pdf-native-actions"><a class="btn tiny" target="_blank" rel="noopener" data-pdf-open>Open in new tab</a><button type="button" class="btn tiny" data-pdf-fit title="Fit the page width" aria-label="Fit the page width">Fit width</button></span>';
  toolbar.querySelector<HTMLElement>('.pdf-native-name')!.textContent = displayName(options.path);
  const open = toolbar.querySelector<HTMLAnchorElement>('[data-pdf-open]')!;
  open.href = options.fallbackUrl;

  const frame = document.createElement('iframe');
  frame.className = 'file-html-frame pdf-native-frame';
  frame.title = displayName(options.path);
  frame.setAttribute('src', options.fallbackUrl + '#zoom=page-width');
  frame.setAttribute('allow', 'fullscreen');

  if (typeof navigator !== 'undefined' && navigator.pdfViewerEnabled === false) {
    // Chromium/Electron without the built-in PDF viewer (plugins disabled):
    // keep the document reachable instead of showing a blank frame.
    const note = document.createElement('div');
    note.className = 'pdf-native-fallback';
    note.innerHTML = '<strong>This build cannot render PDFs inline.</strong><span>Enable the browser PDF viewer, or open the file in a new tab.</span>';
    host.append(toolbar, note);
    return;
  }

  const fit = (): void => {
    // Reloading with the fragment asks the native viewer to fit the page width.
    frame.setAttribute('src', options.fallbackUrl + '#zoom=page-width&t=' + Date.now());
    options.toast?.(translatePhrase('PDF fitted to page width'), 'success');
  };
  toolbar.querySelector('[data-pdf-fit]')?.addEventListener('click', fit);
  host.append(toolbar, frame);
}
