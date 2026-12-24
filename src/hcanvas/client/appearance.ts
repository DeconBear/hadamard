import { normalizeHcanvasAppearance, type HcanvasAppearance } from '../appearance.js';

const APPEARANCE_VARIABLES = [
  '--bg', '--panel', '--surface', '--surface-2', '--border', '--border-strong', '--ink', '--ink-2', '--muted',
  '--accent', '--accent-2', '--accent-soft', '--accent-hover', '--green', '--red', '--shadow-lg', '--shadow-md',
  '--canvas-bg', '--canvas-dot', '--notebook-bg', '--notebook-panel', '--notebook-text', '--notebook-muted',
  '--notebook-border', '--notebook-code-bg', '--notebook-code-text', '--notebook-head-bg', '--notebook-head-text',
] as const;

let appearanceObserver: MutationObserver | null = null;

function syncIframe(iframe: HTMLIFrameElement, appearance: HcanvasAppearance): void {
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    const root = doc.documentElement;
    root.dataset.hcanvasTheme = appearance;
    root.style.colorScheme = appearance === 'midnight' ? 'dark' : 'light';
    const computed = getComputedStyle(document.documentElement);
    for (const name of APPEARANCE_VARIABLES) root.style.setProperty(name, computed.getPropertyValue(name));
    doc.dispatchEvent(new CustomEvent('hcanvas:appearance-changed', { detail: { appearance } }));
  } catch { /* Cross-origin/sandboxed documents intentionally remain isolated. */ }
}

function bindIframe(iframe: HTMLIFrameElement): void {
  if (iframe.dataset.hcanvasThemeBound === 'true') { syncIframe(iframe, normalizeHcanvasAppearance(document.documentElement.dataset.hcanvasTheme)); return; }
  iframe.dataset.hcanvasThemeBound = 'true';
  iframe.addEventListener('load', () => syncIframe(iframe, normalizeHcanvasAppearance(document.documentElement.dataset.hcanvasTheme)));
  syncIframe(iframe, normalizeHcanvasAppearance(document.documentElement.dataset.hcanvasTheme));
}

function ensureAppearanceObserver(): void {
  if (appearanceObserver || typeof MutationObserver === 'undefined') return;
  appearanceObserver = new MutationObserver(records => {
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const element = node as HTMLElement;
        if (element instanceof HTMLIFrameElement) bindIframe(element);
        element.querySelectorAll?.('iframe').forEach(bindIframe);
      }
    }
  });
  appearanceObserver.observe(document.body || document.documentElement, { childList: true, subtree: true });
  document.querySelectorAll('iframe').forEach(bindIframe);
}

export function applyHcanvasAppearance(value: unknown): HcanvasAppearance {
  const appearance = normalizeHcanvasAppearance(value);
  ensureAppearanceObserver();
  document.documentElement.dataset.hcanvasTheme = appearance;
  document.documentElement.style.colorScheme = appearance === 'midnight' ? 'dark' : 'light';
  document.dispatchEvent(new CustomEvent('hcanvas:appearance-changed', { detail: { appearance } }));
  document.querySelectorAll('iframe').forEach(bindIframe);
  return appearance;
}
