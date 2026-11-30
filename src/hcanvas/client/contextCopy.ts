import type { HcDocument, HcPage } from '../types.js';
import type { HcSelectionSource } from '../agent/selectionTypes.js';
import { agentTargetJson, withAgentTargetContent, type HcAgentTarget } from '../agent/targetTypes.js';
import { agentTargetForNotebook, agentTargetForPage } from './agentTargetResolver.js';
import { canvasSelectionItems, notebookSelectionItems } from './selectionCapture.js';
import type { NotebookEditorData } from '../notebook/types.js';

export function notebookContextTarget(data: NotebookEditorData, source: HcSelectionSource, doc: HcDocument | null, activePage: HcPage | null, session: string, cellIds: string[]): HcAgentTarget {
  const selected = new Set(cellIds);
  const cells = data.cells.filter(cell => selected.has(cell.id));
  if (!cells.length) throw new Error('Select at least one Notebook cell before copying context.');
  const target = agentTargetForNotebook(source, doc, activePage, session, source.kind === 'page' ? doc?.revision || 0 : 0);
  const items = notebookSelectionItems(cells);
  const first = items[0];
  if (first) target.cell = { id: first.id, type: first.type };
  return withAgentTargetContent(target, 'selection', items);
}

export function canvasContextTarget(doc: HcDocument, page: HcPage, blockIds: string[], session: string): HcAgentTarget {
  const items = canvasSelectionItems(doc, page.id, blockIds);
  if (!items.length) throw new Error('Select at least one canvas block before copying context.');
  const target = agentTargetForPage(doc, page, session);
  const first = items[0];
  if (first) target.block = { id: first.id, type: first.type };
  return withAgentTargetContent(target, 'selection', items);
}

export function pageContextTarget(doc: HcDocument, page: HcPage, session: string): HcAgentTarget {
  const target = agentTargetForPage(doc, page, session);
  if (page.extension?.format === 'hadamard-notebook') {
    const data = page.extension.data as NotebookEditorData;
    return withAgentTargetContent(target, 'page', notebookSelectionItems(data.cells || []));
  }
  return withAgentTargetContent(target, 'page', canvasSelectionItems(doc, page.id, (page.blocks || []).map(block => block.id)));
}

export function showContextCopyMenu(x: number, y: number, target: HcAgentTarget, copy: (text: string) => void): void {
  document.querySelectorAll('.context-copy-menu').forEach(node => node.remove());
  const menu = document.createElement('div');
  menu.className = 'hc-context-menu context-copy-menu';
  menu.setAttribute('role', 'menu');
  const item = target.content?.kind === 'page' ? 'page' : target.content?.kind === 'selection' ? 'selection' : 'target';
  const count = target.content?.items.length || 0;
  menu.innerHTML = '<div class="hc-context-head">' + (item === 'page' ? 'Page context' : count + ' selected item' + (count === 1 ? '' : 's')) + '</div><button type="button" role="menuitem" data-context-copy>Copy context</button>';
  document.body.appendChild(menu);
  menu.style.left = Math.max(8, Math.min(x, window.innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, window.innerHeight - menu.offsetHeight - 8)) + 'px';
  const close = (): void => { menu.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', keydown, true); };
  const outside = (event: PointerEvent): void => { if (!menu.contains(event.target as Node)) close(); };
  const keydown = (event: KeyboardEvent): void => { if (event.key === 'Escape') close(); };
  menu.querySelector('[data-context-copy]')!.addEventListener('click', () => { copy(agentTargetJson(target)); close(); });
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', keydown, true);
}
