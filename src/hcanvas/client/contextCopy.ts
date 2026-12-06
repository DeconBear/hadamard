import type { HcDocument, HcPage } from '../types.js';
import type { HcSelectionSource } from '../agent/selectionTypes.js';
import { agentTargetLocationCli, documentCliCommand, pageCliCommand, type HcAgentTarget } from '../agent/targetTypes.js';
import { translatePhrase } from './i18n.js';
import { agentTargetForNotebook, agentTargetForPage } from './agentTargetResolver.js';
import type { NotebookEditorData } from '../notebook/types.js';

export function notebookContextTarget(data: NotebookEditorData, source: HcSelectionSource, doc: HcDocument | null, activePage: HcPage | null, session: string, cellIds: string[]): HcAgentTarget {
  const selected = new Set(cellIds);
  const first = data.cells.find(cell => selected.has(cell.id));
  if (!first) throw new Error('Select at least one Notebook cell before copying context.');
  const target = agentTargetForNotebook(source, doc, activePage, session, source.kind === 'page' ? doc?.revision || 0 : 0);
  target.cell = { id: first.id, type: first.kind === 'code' ? 'codeCell' : 'markdownCell' };
  return target;
}

export function pageContextTarget(doc: HcDocument, page: HcPage, session: string): HcAgentTarget {
  return agentTargetForPage(doc, page, session);
}

export function showContextCopyMenu(x: number, y: number, target: HcAgentTarget, copy: (text: string) => void, workspace?: string, onDelete?: () => void): void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  document.querySelectorAll('.context-copy-menu').forEach(node => node.remove());
  const menu = document.createElement('div');
  menu.className = 'hc-context-menu context-copy-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Agent CLI actions');
  const pageBacked = target.source?.kind !== 'file';
  const cellButton = target.cell
    ? '<button type="button" role="menuitem" data-context-cell>' + translatePhrase('Copy cell context CLI') + '</button>'
    : '';
  menu.innerHTML = '<div class="hc-context-head"></div>' + cellButton + (pageBacked
    ? '<button type="button" role="menuitem" data-context-doc>' + translatePhrase('Copy document CLI') + '</button><button type="button" role="menuitem" data-context-page>' + translatePhrase('Copy page CLI') + '</button>'
    : '<button type="button" role="menuitem" data-context-copy>' + translatePhrase('Copy file CLI') + '</button>') +
    (onDelete ? '<div class="hc-context-sep"></div><button type="button" role="menuitem" class="danger" data-context-delete>' + translatePhrase('Delete cell') + '</button>' : '');
  menu.querySelector('.hc-context-head')!.textContent = pageBacked ? 'Agent CLI' : translatePhrase('File notebook CLI');
  document.body.appendChild(menu);
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + 'px';
  const close = (restoreFocus = false): void => {
    menu.remove();
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keydown, true);
    if (restoreFocus && previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
  };
  const outside = (event: PointerEvent): void => { if (!menu.contains(event.target as Node)) close(); };
  const keydown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  };
  menu.querySelector('[data-context-cell]')?.addEventListener('click', () => { copy(agentTargetLocationCli(target, { workspace })); close(true); });
  menu.querySelector('[data-context-doc]')?.addEventListener('click', () => { copy(documentCliCommand(target.document.id, { workspace })); close(true); });
  menu.querySelector('[data-context-page]')?.addEventListener('click', () => { copy(pageCliCommand(target.document.id, target.page.id, { workspace })); close(true); });
  menu.querySelector('[data-context-copy]')?.addEventListener('click', () => { copy(agentTargetLocationCli(target, { workspace })); close(true); });
  menu.querySelector('[data-context-delete]')?.addEventListener('click', () => { close(); onDelete?.(); });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keydown, true);
  menu.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
}
