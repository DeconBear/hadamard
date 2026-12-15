import { syncWrapButton, type WrapLanguage } from './wrapPreference.js';

function ensureCodeWrapButtons(root: ParentNode, language: WrapLanguage): void {
  root.querySelectorAll<HTMLElement>('pre').forEach(pre => {
    if (!pre.querySelector(':scope > code')) return;
    pre.classList.toggle('hc-code-wrap', pre.dataset.wrap === 'true');
    if (pre.querySelector(':scope > [data-code-wrap]')) return;
    const doc = pre.ownerDocument;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'hc-code-wrap-toggle hc-wrap-toggle';
    button.dataset.codeWrap = 'true';
    button.contentEditable = 'false';
    syncWrapButton(button, pre.dataset.wrap === 'true', language);
    pre.appendChild(button);
  });
}

export function installCodeBlockWrap(root: HTMLElement, language: WrapLanguage, onChange: (pre: HTMLElement) => void): () => void {
  ensureCodeWrapButtons(root, language);
  const observer = new MutationObserver(() => ensureCodeWrapButtons(root, language));
  observer.observe(root, { childList: true, subtree: true });
  const onClick = (event: MouseEvent): void => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-code-wrap]');
    const pre = button?.closest<HTMLElement>('pre');
    if (!button || !pre || !root.contains(pre)) return;
    event.preventDefault();
    event.stopPropagation();
    const wrapped = pre.dataset.wrap !== 'true';
    pre.dataset.wrap = String(wrapped);
    pre.classList.toggle('hc-code-wrap', wrapped);
    syncWrapButton(button, wrapped, language);
    onChange(pre);
  };
  const onPointerdown = (event: PointerEvent): void => {
    if ((event.target as Element | null)?.closest('[data-code-wrap]')) event.preventDefault();
  };
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onPointerdown, true);
  return () => {
    observer.disconnect();
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerdown', onPointerdown, true);
  };
}
