import type { ListMenuAction } from './listContextMenu.js';
import { getLanguage, translatePhrase } from './i18n.js';
import { esc } from './utils.js';
import { documentCliCommand, pageCliCommand, type HcAgentTarget } from '../agent/targetTypes.js';
import type { HcDocument, HcPage } from '../types.js';

export type CopyAgentId = (text: string, message: string) => void;

function copiedMessage(kind: 'document' | 'page', count = 1): string {
  if (getLanguage() === 'zh') return '已复制 ' + count + ' 条' + (kind === 'document' ? '文档' : '页面') + ' CLI 命令';
  return 'Copied ' + count + ' ' + kind + ' CLI command' + (count === 1 ? '' : 's');
}

function copyLabel(kind: 'document' | 'page', count = 1): string {
  const base = translatePhrase(kind === 'document' ? 'Copy document CLI' : 'Copy page CLI');
  return count > 1 ? base + ' (' + count + ')' : base;
}

/** Sidebar actions: one document command, plus one page command per selected page. */
export function pageAgentIdMenuActions(doc: HcDocument, pages: HcPage[], copy: CopyAgentId, workspace?: string): ListMenuAction[] {
  const uniquePages = pages.filter((page, index) => page && pages.findIndex(item => item.id === page.id) === index);
  const actions: ListMenuAction[] = [
    { label: copyLabel('document'), action: () => copy(documentCliCommand(doc.id, { workspace }), copiedMessage('document')) },
  ];
  if (uniquePages.length) {
    actions.push({
      label: copyLabel('page', uniquePages.length),
      action: () => copy(uniquePages.map(page => pageCliCommand(doc.id, page.id, { workspace })).join('\n'), copiedMessage('page', uniquePages.length)),
    });
  }
  return actions;
}

/** Canvas list actions: one document command per selected canvas. */
export function canvasAgentIdMenuActions(docIds: string[], copy: CopyAgentId, workspace?: string): ListMenuAction[] {
  const ids = docIds.filter((id, index) => Boolean(id) && docIds.indexOf(id) === index);
  if (!ids.length) return [];
  return [{
    label: copyLabel('document', ids.length),
    action: () => copy(ids.map(id => documentCliCommand(id, { workspace })).join('\n'), copiedMessage('document', ids.length)),
  }];
}

export function agentIdsMarkup(target: HcAgentTarget): string {
  return '<section class="inspector-section agent-id-section"><details class="agent-target-disclosure"><summary><span>' + esc(translatePhrase('Agent target')) + '</span><small>' + esc(target.document.title + ' / ' + target.page.title) + '</small></summary>' +
    '<div class="agent-target-disclosure-body"><div class="agent-target-meta">' + esc('revision ' + target.revision + (target.stale ? ' · stale' : '')) + '</div>' +
    '<div class="agent-target-actions"><button type="button" class="btn tiny" id="copyAgentDocCliBtn">' + esc(translatePhrase('Copy document CLI')) + '</button><button type="button" class="btn tiny primary" id="copyAgentPageCliBtn">' + esc(translatePhrase('Copy page CLI')) + '</button><button type="button" class="btn tiny" id="openDocNotesBtn" title="' + esc(translatePhrase('Open document notes')) + '">' + esc(translatePhrase('Document notes')) + '</button></div>' +
    '<p class="muted">' + esc(translatePhrase('Paste a command into your agent. It reads this document or page through the local hcanvas CLI.')) + '</p></div></details></section>';
}

export function skillsAgentIdsMarkup(target: HcAgentTarget): string {
  return '<section class="inspector-section agent-id-section skills-agent-id-section"><details class="agent-target-disclosure" open><summary><span>' + esc(translatePhrase('Skills guide')) + '</span><small>' + esc(target.document.title + ' / ' + target.page.title) + '</small></summary>' +
    '<div class="agent-target-disclosure-body"><div class="agent-target-meta">' + esc('revision ' + target.revision + (target.stale ? ' · stale' : '')) + '</div>' +
    '<div class="agent-target-actions"><button type="button" class="btn tiny primary" id="copySkillsGuideCliBtn">' + esc(translatePhrase('Copy Skills CLI')) + '</button></div>' +
    '<p class="muted">' + esc(translatePhrase('Copy this command into an agent to update the Skills guide and its maintenance notes.')) + '</p></div></details></section>';
}

export function bindSkillsAgentIdButton(root: HTMLElement, command: string, copy: CopyAgentId): void {
  root.querySelector<HTMLButtonElement>('#copySkillsGuideCliBtn')?.addEventListener('click', () => copy(command, translatePhrase('Copied Skills CLI')));
}

export function bindAgentIdButtons(root: HTMLElement, target: HcAgentTarget, copy: CopyAgentId, workspace?: string): void {
  root.querySelector<HTMLButtonElement>('#copyAgentDocCliBtn')?.addEventListener('click', () => copy(documentCliCommand(target.document.id, { workspace }), copiedMessage('document')));
  root.querySelector<HTMLButtonElement>('#copyAgentPageCliBtn')?.addEventListener('click', () => copy(pageCliCommand(target.document.id, target.page.id, { workspace }), copiedMessage('page')));
  root.querySelector<HTMLButtonElement>('#openDocNotesBtn')?.addEventListener('click', () => {
    const event = new CustomEvent('hcanvas:open-doc-notes', { detail: { docId: target.document.id, title: target.document.title } });
    window.dispatchEvent(event);
  });
}
