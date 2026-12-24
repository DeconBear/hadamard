import { esc } from './utils.js';
import { translatePhrase } from './i18n.js';

export interface ModalHostDeps {
  /** True while the source/autosave modal owns close semantics. */
  isSourceModalOpen(): boolean;
}

export interface ModalHostController {
  openModal(html: string): void;
  closeModal(): void;
  confirmDialog(message: string): Promise<boolean>;
  promptDialog(title: string, defaultValue?: string, inputLabel?: string): Promise<string | null>;
}

const FOCUSABLE = 'button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

export function dialogFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(element => element.getClientRects().length > 0 && element.getAttribute('aria-hidden') !== 'true');
}

export function setDialogBackgroundInert(inert: boolean): void {
  for (const id of ['app', 'projectHub']) {
    const element = document.getElementById(id);
    if (element) element.toggleAttribute('inert', inert);
  }
}

export function trapDialogFocus(event: KeyboardEvent, root: HTMLElement): boolean {
  if (event.key !== 'Tab') return false;
  const focusable = dialogFocusable(root);
  const dialog = root.matches('.modal') ? root : root.querySelector<HTMLElement>('.modal');
  if (!focusable.length) {
    event.preventDefault();
    dialog?.focus();
    return true;
  }
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  const active = document.activeElement as HTMLElement | null;
  if (event.shiftKey && (active === first || !root.contains(active))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (active === last || !root.contains(active))) {
    event.preventDefault();
    first.focus();
  } else return false;
  return true;
}

/** Generic app modal host (extracted from main.ts). */
export function createModalHost(deps: ModalHostDeps): ModalHostController {
  let dialogSequence = 0;
  let returnFocus: HTMLElement | null = null;
  let closeHook: (() => void) | null = null;

  function closeModal(): void {
    const hook = closeHook;
    closeHook = null;
    if (deps.isSourceModalOpen()) {
      const custom = (window as unknown as { __hcCloseModal?: () => void }).__hcCloseModal;
      if (custom) { custom(); return; }
    }
    const root = document.getElementById('modalRoot');
    if (root) root.textContent = '';
    document.body.classList.remove('modal-open');
    setDialogBackgroundInert(false);
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    returnFocus = null;
    hook?.();
  }

  function openModal(html: string): void {
    closeModal();
    const root = document.getElementById('modalRoot');
    if (!root) return;
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = html;
    const modal = backdrop.querySelector<HTMLElement>('.modal');
    if (!modal) return;
    modal.setAttribute('role', modal.getAttribute('role') || 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.tabIndex = -1;
    const title = modal.querySelector<HTMLElement>('.modal-head strong');
    if (title) {
      title.id = title.id || 'hcanvas-dialog-title-' + ++dialogSequence;
      modal.setAttribute('aria-labelledby', title.id);
    }
    backdrop.querySelectorAll<HTMLElement>('[data-close]').forEach(button => {
      if (!button.getAttribute('aria-label')) button.setAttribute('aria-label', 'Close dialog');
    });
    backdrop.addEventListener('click', event => { if (event.target === backdrop) closeModal(); });
    backdrop.addEventListener('keydown', event => { trapDialogFocus(event, backdrop); });
    root.appendChild(backdrop);
    document.body.classList.add('modal-open');
    setDialogBackgroundInert(true);
    backdrop.querySelectorAll<HTMLElement>('[data-close]').forEach(button => button.addEventListener('click', () => closeModal()));
    const preferred = backdrop.querySelector<HTMLElement>('[data-autofocus]');
    const field = backdrop.querySelector<HTMLElement>('.modal-body input:not(:disabled):not([type="hidden"]), .modal-body select:not(:disabled), .modal-body textarea:not(:disabled)');
    (preferred || field || dialogFocusable(backdrop)[0] || modal).focus();
  }

  function confirmDialog(message: string): Promise<boolean> {
    return new Promise(resolve => {
      const html = '<div class="modal small"><div class="modal-head"><div><strong>Confirm</strong><small>' + esc(translatePhrase(message)) + '</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-foot"><button class="btn" id="confirmCancel" data-autofocus>Cancel</button><button class="btn primary" id="confirmOk">Confirm</button></div></div>';
      openModal(html);
      let settled = false;
      const finish = (value: boolean): void => { if (settled) return; settled = true; closeModal(); resolve(value); };
      document.getElementById('confirmCancel')?.addEventListener('click', () => finish(false));
      document.getElementById('confirmOk')?.addEventListener('click', () => finish(true));
      document.querySelectorAll<HTMLElement>('[data-close]').forEach(button => button.addEventListener('click', () => finish(false)));
    });
  }

  function promptDialog(title: string, defaultValue = '', inputLabel = 'Name'): Promise<string | null> {
    return new Promise(resolve => {
      const html = '<div class="modal small"><div class="modal-head"><div><strong>' + esc(translatePhrase(title)) + '</strong></div><button class="icon-btn" data-close aria-label="Close dialog">×</button></div><div class="modal-body"><div class="field"><span>' + esc(translatePhrase(inputLabel)) + '</span><input id="promptDialogInput" autocomplete="off" spellcheck="false"></div></div><div class="modal-foot"><button type="button" class="btn" id="promptCancel">Cancel</button><button type="button" class="btn primary" id="promptOk">OK</button></div></div>';
      openModal(html);
      const input = document.getElementById('promptDialogInput') as HTMLInputElement | null;
      if (!input) { resolve(null); return; }
      input.value = defaultValue;
      let settled = false;
      const finish = (value: string | null): void => {
        if (settled) return;
        settled = true;
        closeModal();
        resolve(value);
      };
      closeHook = () => { if (settled) return; settled = true; resolve(null); };
      document.getElementById('promptCancel')?.addEventListener('click', () => finish(null));
      document.getElementById('promptOk')?.addEventListener('click', () => finish(input.value));
      document.querySelectorAll<HTMLElement>('.modal [data-close]').forEach(button => button.addEventListener('click', () => finish(null)));
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); finish(input.value); }
        else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(null); }
      });
      input.focus();
      input.select();
    });
  }

  return { openModal, closeModal, confirmDialog, promptDialog };
}
