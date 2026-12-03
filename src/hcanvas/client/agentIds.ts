import type { ListMenuAction } from './listContextMenu.js';
import { translatePhrase } from './i18n.js';
import { esc } from './utils.js';
import { agentTargetCli, agentTargetJson, agentTargetLocationCli, type HcAgentTarget } from '../agent/targetTypes.js';
import { pageContextTarget } from './contextCopy.js';
import { agentTargetForPage } from './agentTargetResolver.js';
import type { HcDocument, HcPage } from '../types.js';

export type CopyAgentId = (text: string, message: string) => void;

export function pageAgentIdMenuActions(doc: HcDocument, page: HcPage, session: string, copy: CopyAgentId, workspace?: string): ListMenuAction[] {
  const target = agentTargetForPage(doc, page, session);
  return [
    { label: translatePhrase('Copy context'), action: () => copy(agentTargetLocationCli(pageContextTarget(doc, page, session), { workspace }), 'Copied Agent CLI target') },
    { label: translatePhrase('Copy Agent target'), action: () => copy(agentTargetJson(target), 'Copied Agent target') },
    { label: translatePhrase('Copy page ID'), action: () => copy(target.page.id, 'Copied page ID') },
    { label: translatePhrase('Copy canvas ID'), action: () => copy(target.document.id, 'Copied canvas ID') },
  ];
}

export function canvasAgentIdMenuActions(docId: string, copy: CopyAgentId): ListMenuAction[] {
  return [{ label: translatePhrase('Copy canvas ID'), action: () => copy(docId, 'Copied canvas ID') }];
}

function row(label: string, value: string, buttonId: string): string {
  const copyLabel = translatePhrase('Copy ' + label);
  return '<div class="agent-id-row"><span>' + esc(translatePhrase(label)) + '</span><code title="' + esc(value) + '">' + esc(value) + '</code><button type="button" class="btn tiny" id="' + buttonId + '" title="' + esc(copyLabel) + '" aria-label="' + esc(copyLabel) + '">' + esc(translatePhrase('Copy')) + '</button></div>';
}

export function agentIdsMarkup(target: HcAgentTarget): string {
  const item = target.cell || target.block;
  return '<section class="inspector-section agent-id-section"><details class="agent-target-disclosure"><summary><span>' + esc(translatePhrase('Agent target')) + '</span><small>' + esc(target.document.title + ' / ' + target.page.title) + '</small></summary>' +
    '<div class="agent-target-disclosure-body"><div class="agent-target-meta">' + esc((item ? item.type + ' · ' : '') + 'revision ' + target.revision + (target.stale ? ' · stale' : '')) + '</div>' +
    '<div class="agent-target-actions"><button type="button" class="btn tiny primary" id="copyAgentTargetBtn">Copy target</button><button type="button" class="btn tiny" id="copyAgentCliBtn">Copy CLI command</button></div>' +
    '<details class="agent-target-advanced"><summary>Advanced IDs</summary>' + row('Canvas ID', target.document.id, 'copyCanvasIdBtn') + row('Page ID', target.page.id, 'copyPageIdBtn') +
    (target.windowSessionId ? '<div class="agent-target-raw"><span>Window session</span><code>' + esc(target.windowSessionId) + '</code></div>' : '') +
    (item ? '<div class="agent-target-raw"><span>' + esc(item.type) + '</span><code>' + esc(item.id) + '</code></div>' : '') +
    (target.selection ? '<div class="agent-target-raw"><span>Temporary selection</span><code>' + esc(target.selection.id) + '</code><small>Expires ' + esc(target.selection.expiresAt) + '</small></div>' : '') + '</details>' +
    '<p class="muted">Names for people, IDs for exact targeting. No service token is copied.</p></div></details></section>';
}

export function bindAgentIdButtons(root: HTMLElement, target: HcAgentTarget, copy: CopyAgentId): void {
  root.querySelector<HTMLButtonElement>('#copyAgentTargetBtn')?.addEventListener('click', () => copy(agentTargetJson(target), 'Copied Agent target'));
  root.querySelector<HTMLButtonElement>('#copyAgentCliBtn')?.addEventListener('click', () => copy(agentTargetCli(target, 'tree'), 'Copied Agent CLI command'));
  root.querySelector<HTMLButtonElement>('#copyCanvasIdBtn')?.addEventListener('click', () => copy(target.document.id, 'Copied canvas ID'));
  root.querySelector<HTMLButtonElement>('#copyPageIdBtn')?.addEventListener('click', () => copy(target.page.id, 'Copied page ID'));
}
