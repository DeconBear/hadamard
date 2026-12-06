import { getLanguage } from './i18n.js';

export interface TabContextMenuOptions {
  x: number;
  y: number;
  canCloseOthers: boolean;
  onCloseCurrent(): void;
  onCloseAll(): void;
  onCloseOthers(): void;
}

export function openTabContextMenu(options: TabContextMenuOptions): () => void {
  const doc = document;
  const language = getLanguage();
  const labels = language === 'zh'
    ? { current: '关闭当前标签页', all: '关闭所有标签页', others: '关闭其他标签页' }
    : { current: 'Close tab', all: 'Close all tabs', others: 'Close other tabs' };
  const menu = doc.createElement('div');
  menu.className = 'hc-context-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML =
    '<button type="button" role="menuitem" data-tab-action="close-current">' + labels.current + '</button>' +
    '<button type="button" role="menuitem" data-tab-action="close-all">' + labels.all + '</button>' +
    '<button type="button" role="menuitem" data-tab-action="close-others">' + labels.others + '</button>';
  const others = menu.querySelector<HTMLButtonElement>('[data-tab-action="close-others"]')!;
  others.disabled = !options.canCloseOthers;
  doc.body.appendChild(menu);
  menu.style.left = Math.max(8, Math.min(options.x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(options.y, window.innerHeight - menu.offsetHeight - 8)) + 'px';

  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('resize', close);
    menu.remove();
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (!menu.contains(event.target as Node)) close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') { event.preventDefault(); close(); return; }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const buttons = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    if (!buttons.length) return;
    const current = buttons.indexOf(doc.activeElement as HTMLButtonElement);
    const next = event.key === 'ArrowDown' ? (current + 1) % buttons.length : (current - 1 + buttons.length) % buttons.length;
    buttons[next]!.focus();
  };
  menu.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-tab-action]');
    if (!button || button.disabled) return;
    close();
    if (button.dataset.tabAction === 'close-current') options.onCloseCurrent();
    else if (button.dataset.tabAction === 'close-all') options.onCloseAll();
    else options.onCloseOthers();
  });
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('resize', close);
  menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  return close;
}
