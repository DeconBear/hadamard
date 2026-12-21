// Git history graph layout and commit row/inspector HTML.
// The graph is computed one row at a time from the commit list supplied by
// /api/git/log. Lanes are commit SHA slots; a null slot is a free hole that a
// later parent can occupy. Rows record enough edge information to draw the
// graph correctly (including branches whose lane changes commit at a row).
import type { HcGitLogCommit } from '../git/types.js';
import { gitDate, gitDateTime, gitRefBadgesHtml, gitShortSha, gitT } from './gitFormat.js';
import { uiIcon } from './uiIcons.js';
import { esc } from './utils.js';

export interface GitGraphRow {
  lane: number;
  /** True when the commit was already a pending lane from a previous row. */
  hasTop: boolean;
  incoming: Array<string | null>;
  outgoing: Array<string | null>;
  parentLanes: number[];
}

export interface GitGraphAdvance {
  rows: GitGraphRow[];
  lanes: Array<string | null>;
}

const GRAPH_COLORS = ['#7c6bd6', '#2f9488', '#c18a2c', '#c35d7c', '#3d7fbf', '#9669cf', '#2a9fa4', '#7f9a3c'];
const GRAPH_HEIGHT = 38;
const GRAPH_STEP = 12;

/** Two-letter avatar label for the commit author; tooltip keeps full identity. */
export function gitAuthorInitials(author: string): string {
  const words = author.trim().split(/\s+/u).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0]!.slice(0, 2).toUpperCase();
  return (words[0]![0]! + words[words.length - 1]![0]!).toUpperCase();
}

function gitAuthorAvatarHtml(commit: HcGitLogCommit): string {
  return '<span class="git-commit-avatar" aria-hidden="true" title="' + esc(commit.author + ' <' + commit.email + '>') + '">' + esc(gitAuthorInitials(commit.author)) + '</span>';
}

function trimLanes(lanes: Array<string | null>): Array<string | null> {
  let end = lanes.length;
  while (end > 0 && !lanes[end - 1]) end -= 1;
  return lanes.slice(0, end);
}

/**
 * Advance the commit-graph lanes by one page of commits.
 * For each row: incoming = lanes before this commit; outgoing = lanes after it.
 * A parent already present in a lane bends toward that lane; otherwise the
 * first parent stays in this commit's lane and extra parents take free lanes.
 */
export function advanceGitGraph(commits: readonly HcGitLogCommit[], previousLanes: readonly (string | null)[] = []): GitGraphAdvance {
  let lanes = previousLanes.slice();
  const rows: GitGraphRow[] = [];
  for (const commit of commits) {
    let lane = lanes.indexOf(commit.sha);
    const hasTop = lane >= 0;
    if (!hasTop) { lane = lanes.length; lanes.push(commit.sha); }
    const incoming = lanes.slice();
    const outgoing = lanes.slice();
    outgoing[lane] = null;
    const parentLanes: number[] = [];
    for (let index = 0; index < commit.parents.length; index += 1) {
      const parent = commit.parents[index]!;
      let target = outgoing.indexOf(parent);
      if (target < 0) {
        if (index === 0 && outgoing[lane] === null) {
          outgoing[lane] = parent;
          target = lane;
        } else {
          const free = outgoing.indexOf(null);
          if (free >= 0) { outgoing[free] = parent; target = free; }
          else { outgoing.push(parent); target = outgoing.length - 1; }
        }
      }
      if (!parentLanes.includes(target)) parentLanes.push(target);
    }
    rows.push({ lane, hasTop, incoming, outgoing, parentLanes });
    lanes = trimLanes(outgoing);
  }
  return { rows, lanes };
}

/** Number of graph columns needed for a whole page (clamped for the narrow sidebar). */
export function gitGraphColumns(rows: readonly GitGraphRow[], maxColumns = 10): number {
  let columns = 1;
  for (const row of rows) {
    columns = Math.max(columns, row.lane + 1, row.incoming.length, row.outgoing.length);
    for (const target of row.parentLanes) columns = Math.max(columns, target + 1);
  }
  return Math.max(1, Math.min(maxColumns, columns));
}

function laneColor(index: number): string {
  return GRAPH_COLORS[index % GRAPH_COLORS.length]!;
}

/**
 * Draw the whole history graph as one absolutely-positioned SVG overlay.
 * centers[i] is the measured vertical center of row i in the list; the overlay
 * fills the list's height so lanes stay continuous across row padding/gaps.
 */
export function gitHistoryGraphSvg(rows: readonly GitGraphRow[], columns: number, centers: readonly number[], height: number, headIndex = -1): string {
  if (!rows.length || centers.length !== rows.length) return '';
  const width = Math.max(1, columns) * GRAPH_STEP + 12;
  const safeHeight = Math.max(1, Math.round(height));
  const x = (index: number): number => 8 + index * GRAPH_STEP;
  const boundary = (index: number): { top: number; bottom: number } => ({
    top: index === 0 ? 0 : Math.round((centers[index - 1]! + centers[index]!) / 2),
    bottom: index === rows.length - 1 ? safeHeight : Math.round((centers[index]! + centers[index + 1]!) / 2),
  });
  const paths: string[] = [];
  const nodes: string[] = [];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    const center = centers[index]!;
    const { top, bottom } = boundary(index);
    const lane = Math.min(row.lane, columns - 1);
    for (let laneIndex = 0; laneIndex < columns; laneIndex += 1) {
      if (laneIndex === row.lane) continue;
      if (row.incoming[laneIndex] && row.outgoing[laneIndex] === row.incoming[laneIndex]) {
        paths.push('<path d="M ' + x(laneIndex) + ' ' + top + 'V' + bottom + '" stroke="' + laneColor(laneIndex) + '"/>');
      }
    }
    if (row.hasTop) paths.push('<path d="M ' + x(lane) + ' ' + top + 'V' + center + '" stroke="' + laneColor(lane) + '"/>');
    for (const target of row.parentLanes) {
      if (target === row.lane) {
        paths.push('<path d="M ' + x(lane) + ' ' + center + 'V' + bottom + '" stroke="' + laneColor(lane) + '"/>');
      } else {
        const tx = x(Math.min(target, columns - 1));
        const bend = Math.max(5, Math.round((bottom - center) * 0.55));
        paths.push('<path d="M ' + x(lane) + ' ' + center + 'C ' + x(lane) + ' ' + (center + bend) + ', ' + tx + ' ' + (bottom - bend) + ', ' + tx + ' ' + bottom + '" stroke="' + laneColor(target) + '"/>');
      }
    }
    const isHead = index === headIndex;
    nodes.push('<circle class="git-graph-node-halo" cx="' + x(lane) + '" cy="' + center + '" r="5.4" fill="#fff"/>');
    nodes.push('<circle class="git-graph-node" cx="' + x(lane) + '" cy="' + center + '" r="3.5" fill="' + laneColor(lane) + '"/>');
    if (isHead) nodes.push('<circle class="git-graph-head-ring" cx="' + x(lane) + '" cy="' + center + '" r="7.2" fill="none" stroke="' + laneColor(lane) + '" stroke-width="1.2" opacity=".42"/>');
  }
  return '<svg class="git-commit-graph git-history-graph" width="' + width + '" height="' + safeHeight + '" viewBox="0 0 ' + width + ' ' + safeHeight + '" aria-hidden="true">' +
    '<g fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths.join('') + '</g>' + nodes.join('') + '</svg>';
}

/** A compact history row: the graph overlay sits in the CSS-reserved left gutter. */
export function gitCommitRowHtml(commit: HcGitLogCommit, row: GitGraphRow, selected: boolean): string {
  const refs = gitRefBadgesHtml(commit);
  const shortSha = commit.shortSha || gitShortSha(commit.sha);
  const head = Boolean(commit.refs?.head);
  return '<div class="git-commit-row' + (selected ? ' selected' : '') + (head ? ' git-commit-row-head' : '') + '" role="button" tabindex="0" aria-pressed="' + (selected ? 'true' : 'false') + '"' + (selected ? ' data-git-selected="true"' : '') + ' data-git-sha="' + esc(commit.sha) + '" data-git-lane="' + row.lane + '" title="' + esc(commit.message) + '">' +
    '<div class="git-commit-copy">' +
      '<div class="git-commit-subjectline">' + (refs ? '<span class="git-commit-refs">' + refs + '</span>' : '') + '<span class="git-commit-subject-text">' + esc(commit.subject) + '</span></div>' +
      '<div class="git-commit-meta">' +
        '<code>' + esc(shortSha) + '</code>' +
        '<span class="git-commit-meta-sep" aria-hidden="true">·</span>' +
        gitAuthorAvatarHtml(commit) +
        '<span class="git-commit-author">' + esc(commit.author) + '</span>' +
        '<span class="git-commit-meta-sep" aria-hidden="true">·</span>' +
        '<span class="git-commit-date" title="' + esc(gitDateTime(commit.date)) + '">' + esc(gitDate(commit.date)) + '</span>' +
      '</div>' +
    '</div>' +
    '<span class="git-commit-chevron" aria-hidden="true">›</span>' +
  '</div>';
}

/** Details + primary actions for the selected commit, rendered above the history list. */
export function gitCommitInspectorHtml(commit: HcGitLogCommit): string {
  const refs = gitRefBadgesHtml(commit);
  const shortSha = commit.shortSha || gitShortSha(commit.sha);
  const body = commit.message.trim() !== commit.subject.trim() ? commit.message.trim() : '';
  const parents = commit.parents.length
    ? '<span class="git-commit-inspector-parents">' + esc(gitT('Parent', '父提交')) + ' ' + commit.parents.map(parent => '<code title="' + esc(parent) + '">' + esc(gitShortSha(parent)) + '</code>').join(' ') + '</span>'
    : '';
  return '<div class="git-commit-inspector-inner" data-git-inspector-sha="' + esc(commit.sha) + '">' +
    '<div class="git-commit-inspector-head">' +
      '<span class="git-commit-inspector-kicker">' + esc(gitT('Selected commit', '已选提交')) + '</span>' +
      (refs ? '<span class="git-commit-inspector-refs">' + refs + '</span>' : '') +
    '</div>' +
    '<div class="git-commit-inspector-subject" id="gitCommitInspectorSubject">' + esc(commit.subject) + '</div>' +
    (body ? '<p class="git-commit-inspector-message">' + esc(body) + '</p>' : '') +
    '<div class="git-commit-inspector-meta">' +
      '<code class="git-commit-inspector-sha">' + esc(shortSha) + '</code>' +
      '<span class="git-commit-inspector-author">' + esc(commit.author) + '</span>' +
      '<span class="git-commit-inspector-date" title="' + esc(gitDateTime(commit.date)) + '">' + esc(gitDate(commit.date)) + '</span>' +
      parents +
    '</div>' +
    '<div class="git-commit-inspector-actions">' +
      '<button type="button" id="gitCommitViewBtn" class="btn tiny primary">' + uiIcon('eye') + '<span>' + esc(gitT('View changes', '查看改动')) + '</span></button>' +
      '<button type="button" id="gitCommitCompareBtn" class="btn tiny">' + uiIcon('compare') + '<span>' + esc(gitT('Compare to worktree', '与工作区比较')) + '</span></button>' +
      '<button type="button" id="gitCommitCopyShaBtn" class="git-ghostbtn">' + uiIcon('copy') + '<span>' + esc(gitT('Copy SHA', '复制 SHA')) + '</span></button>' +
    '</div>' +
  '</div>';
}
