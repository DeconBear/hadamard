import type { HcBlock, HcDocument, HcPage, HcProposal } from '../types.js';
import { summarizeHcOps } from '../opSummary.js';
import { esc } from './utils.js';
import { translatePhrase } from './i18n.js';

export { summarizeHcOps } from '../opSummary.js';

export interface ProposalDiffSection {
  title: string;
  before: string;
  after: string;
}

const MAX_TEXT = 6000;

function clip(value: string): string {
  const text = String(value ?? '');
  return text.length > MAX_TEXT ? text.slice(0, MAX_TEXT) + '\n…' : text;
}

function blockText(block: HcBlock | undefined): string {
  if (!block) return '';
  const fields = [
    'type: ' + block.type,
    block.name ? 'name: ' + block.name : '',
    block.text ? 'text:\n' + block.text : '',
    block.markdown ? 'markdown:\n' + block.markdown : '',
    block.code ? 'code:\n' + block.code : '',
    block.html ? 'html:\n' + block.html : '',
    block.src ? 'src: ' + block.src : '',
    'position: ' + block.x + ',' + block.y + ' · ' + block.w + '×' + block.h + ' · z=' + block.z,
  ];
  return clip(fields.filter(Boolean).join('\n'));
}

function pageText(page: HcPage | undefined): string {
  if (!page) return '';
  const lines = ['page: ' + page.name + ' [' + page.mode + '] ' + page.width + '×' + page.height];
  if (page.markdown !== undefined) lines.push('markdown:\n' + page.markdown);
  if (page.html) lines.push('html:\n' + page.html);
  if (page.notes) lines.push('notes:\n' + page.notes);
  const cells = (page.extension?.data as { cells?: Array<{ id?: string; kind?: string; source?: string }> } | undefined)?.cells;
  if (Array.isArray(cells)) {
    for (const [index, cell] of cells.entries()) {
      lines.push('cell ' + (index + 1) + ' [' + (cell.kind || '?') + '] ' + (cell.id || '') + ':\n' + (cell.source || ''));
    }
  }
  for (const block of page.blocks || []) lines.push('block ' + block.id + ':\n' + blockText(block));
  return clip(lines.join('\n\n'));
}

function outputsText(page: HcPage | undefined): Map<string, string> {
  const result = new Map<string, string>();
  const cells = (page?.extension?.data as { cells?: Array<{ id?: string; outputs?: unknown[] }> } | undefined)?.cells;
  for (const cell of cells || []) {
    if (!cell.id) continue;
    result.set(cell.id, JSON.stringify(cell.outputs || [], null, 2));
  }
  return result;
}

export function proposalOpSummary(proposal: HcProposal): string[] {
  return summarizeHcOps(proposal.ops);
}

function pageSections(before: HcPage | undefined, after: HcPage | undefined): ProposalDiffSection[] {
  const sections: ProposalDiffSection[] = [];
  if (!after) {
    return [{ title: 'Removed page “' + (before?.name || '') + '”', before: pageText(before), after: '' }];
  }
  if (!before) {
    return [{ title: 'Added page “' + after.name + '”', before: '', after: pageText(after) }];
  }
  if (before.name !== after.name) sections.push({ title: after.name + ' · page name', before: before.name, after: after.name });
  for (const key of ['mode', 'width', 'height', 'background', 'notes'] as const) {
    if (String(before[key] ?? '') !== String(after[key] ?? '')) {
      sections.push({ title: after.name + ' · ' + key, before: String(before[key] ?? ''), after: String(after[key] ?? '') });
    }
  }
  for (const key of ['markdown', 'html'] as const) {
    if (String(before[key] ?? '') !== String(after[key] ?? '')) {
      sections.push({ title: after.name + ' · ' + key, before: before[key] || '', after: after[key] || '' });
    }
  }
  const beforeCells = (before.extension?.data as { cells?: Array<{ id?: string; kind?: string; source?: string }> } | undefined)?.cells;
  const afterCells = (after.extension?.data as { cells?: Array<{ id?: string; kind?: string; source?: string }> } | undefined)?.cells;
  if (beforeCells || afterCells) {
    const beforeMap = new Map((beforeCells || []).map(cell => [cell.id || '', cell]));
    const afterOutputs = outputsText(after);
    for (const [index, cell] of (afterCells || []).entries()) {
      const old = beforeMap.get(cell.id || '');
      const label = 'cell ' + (index + 1) + ' [' + (cell.kind || '?') + ']';
      if (!old) {
        sections.push({ title: after.name + ' · added ' + label, before: '', after: cell.source || '' });
      } else if ((old.source || '') !== (cell.source || '')) {
        sections.push({ title: after.name + ' · ' + label + ' source', before: old.source || '', after: cell.source || '' });
      }
      const beforeOutputs = outputsText(before).get(cell.id || '');
      const nextOutputs = afterOutputs.get(cell.id || '');
      if (beforeOutputs !== undefined && beforeOutputs !== nextOutputs) {
        sections.push({ title: after.name + ' · ' + label + ' output', before: beforeOutputs, after: nextOutputs || '' });
      }
      beforeMap.delete(cell.id || '');
    }
    for (const [id, cell] of beforeMap) {
      sections.push({ title: after.name + ' · removed cell ' + id, before: cell.source || '', after: '' });
    }
  }
  const beforeBlocks = new Map((before.blocks || []).map(block => [block.id, block]));
  for (const block of after.blocks || []) {
    const old = beforeBlocks.get(block.id);
    if (!old) {
      sections.push({ title: after.name + ' · added ' + block.type + ' block ' + block.id, before: '', after: blockText(block) });
    } else {
      const beforeText = blockText(old);
      const afterText = blockText(block);
      if (beforeText !== afterText) sections.push({ title: after.name + ' · ' + block.type + ' block ' + block.id, before: beforeText, after: afterText });
      beforeBlocks.delete(block.id);
    }
  }
  for (const [id, block] of beforeBlocks) {
    sections.push({ title: after.name + ' · removed ' + block.type + ' block ' + id, before: blockText(block), after: '' });
  }
  return sections;
}

export function buildProposalDiff(base: HcDocument, proposed: HcDocument): ProposalDiffSection[] {
  const sections: ProposalDiffSection[] = [];
  const beforePages = new Map(base.pages.map(page => [page.id, page]));
  for (const page of proposed.pages) {
    const before = beforePages.get(page.id);
    sections.push(...pageSections(before, page));
    beforePages.delete(page.id);
  }
  for (const page of beforePages.values()) sections.push(...pageSections(page, undefined));
  return sections;
}

export function renderProposalPreviewHtml(proposal: HcProposal, sections: ProposalDiffSection[], stale: boolean): string {
  const summary = proposalOpSummary(proposal).map(item => '<li>' + esc(item) + '</li>').join('');
  const diff = sections.length
    ? sections.map(section => '<details class="proposal-diff-section" open><summary>' + esc(section.title) + '</summary><div class="proposal-diff"><div><h5>Before</h5><pre>' + esc(clip(section.before) || '(empty)') + '</pre></div><div><h5>After</h5><pre>' + esc(clip(section.after) || '(empty)') + '</pre></div></div></details>').join('')
    : '<p class="proposal-preview-empty">No visible page changes. The proposal may only change metadata.</p>';
  return '<div class="proposal-preview"><div class="proposal-preview-head"><div><strong>' + esc(proposal.intent) + '</strong><small>' + esc(proposal.actor) + ' · base rev ' + proposal.baseRevision + ' · ' + esc(proposal.status) + '</small></div></div>' +
    (stale ? '<p class="proposal-preview-warning">This proposal was based on an older revision. The preview applies its operations to the current document; accepting may conflict.</p>' : '') +
    '<div class="proposal-preview-summary"><h5>Operations</h5><ul>' + summary + '</ul></div>' + diff + '</div>';
}


export function installDecidedProposalCollapses(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.proposal-card[data-proposal-status]').forEach((card, index) => {
    const status = card.dataset.proposalStatus;
    if (status !== 'accepted' && status !== 'rejected') return;
    const content = document.createElement('div');
    content.className = 'proposal-collapsible-content';
    content.id = 'proposal-details-' + index;
    content.hidden = true;
    const details = Array.from(card.querySelectorAll<HTMLElement>(':scope > .proposal-op-summary, :scope > .proposal-raw, :scope > .proposal-feedback-list, :scope > .inspector-note'));
    if (!details.length) return;
    for (const element of details) content.appendChild(element);
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'btn tiny proposal-collapse-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', content.id);
    toggle.textContent = translatePhrase('Show details');
    toggle.addEventListener('click', () => {
      const expanded = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(expanded));
      toggle.textContent = translatePhrase(expanded ? 'Hide details' : 'Show details');
      content.hidden = !expanded;
    });
    card.append(toggle, content);
  });
}
