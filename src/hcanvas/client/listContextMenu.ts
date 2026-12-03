export interface ListMenuAction {
  label: string;
  action(): void;
  danger?: boolean;
  disabled?: boolean;
}

let activeMenu: HTMLElement | null = null;
let returnFocus: HTMLElement | null = null;

function closeMenu(restoreFocus = false): void {
  activeMenu?.remove();
  activeMenu = null;
  if (restoreFocus && returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  returnFocus = null;
}

export function showListContextMenu(event: MouseEvent, actions: ListMenuAction[]): void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  closeMenu();
  if (!actions.length) return;
  returnFocus = previousFocus;
  const menu = document.createElement('div');
  menu.className = 'page-context-menu list-context-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'List actions');
  menu.innerHTML = actions.map((action, index) => '<button type="button" role="menuitem" data-menu-index="' + index + '"' + (action.disabled ? ' disabled' : '') + (action.danger ? ' class="danger"' : '') + '>' + action.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</button>').join('');
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 10)) + 'px';
  menu.style.top = Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 10)) + 'px';
  activeMenu = menu;
  const close = (restore = false): void => {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keydown, true);
    window.removeEventListener('scroll', closeOnScroll, true);
    closeMenu(restore);
  };
  const outside = (down: PointerEvent): void => { if (!menu.contains(down.target as Node)) close(); };
  const closeOnScroll = (): void => close();
  const keydown = (key: KeyboardEvent): void => {
    if (key.key === 'Escape') {
      key.preventDefault();
      key.stopPropagation();
      close(true);
      return;
    }
    const items = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    let next = -1;
    if (key.key === 'ArrowDown') next = (current + 1 + items.length) % items.length;
    else if (key.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    else if (key.key === 'Home') next = 0;
    else if (key.key === 'End') next = items.length - 1;
    if (next < 0 || !items[next]) return;
    key.preventDefault();
    key.stopPropagation();
    items[next].focus();
  };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keydown, true);
  window.addEventListener('scroll', closeOnScroll, true);
  menu.querySelectorAll<HTMLButtonElement>('[data-menu-index]').forEach(button => {
    button.addEventListener('click', () => {
      const action = actions[Number(button.dataset.menuIndex)];
      if (!action || action.disabled) return;
      close(true);
      action.action();
    });
  });
  menu.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
}
