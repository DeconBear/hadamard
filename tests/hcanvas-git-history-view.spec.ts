import { describe, expect, it } from 'vitest';
import type { HcGitLogCommit } from '../src/hcanvas/git/types.js';
import {
  advanceGitGraph,
  gitCommitInspectorHtml,
  gitCommitRowHtml,
  gitGraphColumns,
  gitHistoryGraphSvg,
} from '../src/hcanvas/client/gitHistoryView.js';

function commit(sha: string, parents: string[], overrides: Partial<HcGitLogCommit> = {}): HcGitLogCommit {
  return {
    sha, shortSha: sha.slice(0, 7), parents,
    author: 'Hcanvas Verification', email: 'verify@example.test',
    date: '2026-12-21T00:00:00.000Z', subject: 'Subject ' + sha, message: 'Subject ' + sha,
    refs: { head: false, branches: [], remoteBranches: [], tags: [] },
    ...overrides,
  };
}

// The verify-hcanvas seed topology: E(top) -> G(merge) -> M -> R -> I,
// with T branching from R and merged at G.
const seededTopology: HcGitLogCommit[] = [
  commit('eeeeeee1', ['ggggggg2'], { subject: 'Try a pending experiment' }),
  commit('ggggggg2', ['mmmmmmm3', 'ttttttt4'], { subject: 'Merge verification timeline into main', refs: { head: true, branches: ['main'], remoteBranches: [], tags: ['verify-v1'] } }),
  commit('mmmmmmm3', ['rrrrrrr5'], { subject: 'Add verification metrics' }),
  commit('ttttttt4', ['rrrrrrr5'], { subject: 'Draft the verification timeline', refs: { head: false, branches: ['feature/verify-timeline'], remoteBranches: [], tags: [] } }),
  commit('rrrrrrr5', ['iiiiiii6'], { subject: 'Add verification roadmap' }),
  commit('iiiiiii6', [], { subject: 'Initial Hcanvas verification workspace' }),
];

describe('Git history graph layout', () => {
  it('connects the top branch tip to its merge and keeps lanes across the whole seed topology', () => {
    const { rows, lanes } = advanceGitGraph(seededTopology);
    expect(rows).toHaveLength(6);
    expect(rows.map(row => row.hasTop)).toEqual([false, true, true, true, true, true]);
    expect(rows.map(row => row.lane)).toEqual([0, 0, 0, 1, 0, 0]);
    expect(rows[1]!.parentLanes).toEqual([0, 1]);
    expect(rows[0]!.parentLanes).toEqual([0]);
    expect(rows[3]!.parentLanes).toEqual([0]);
    expect(rows[4]!.parentLanes).toEqual([0]);
    expect(lanes).toEqual([]);
    expect(gitGraphColumns(rows)).toBe(2);

    const overlay = gitHistoryGraphSvg(rows, 2, [20, 60, 100, 140, 180, 220], 250, 1);
    expect(overlay).toContain('git-commit-graph');
    expect(overlay).toContain('git-history-graph');
    expect((overlay.match(/class="git-graph-node"/g) || []).length).toBe(6);
    expect((overlay.match(/git-graph-head-ring/g) || []).length).toBe(1);
    expect(overlay).toContain('cy="60"');
    // Regression: the old per-row renderer skipped the outgoing edge when
    // i === row.lane, disconnecting the first row's tip dot from its parent.
    // The overlay must draw that top-to-merge lane continuously.
    expect(overlay).toContain('M 8 20V40');
    expect(overlay).toContain('M 8 40V60');
    expect(overlay).toContain('M 8 60V80');
    expect((overlay.match(/<path /g) || []).length).toBeGreaterThanOrEqual(7);
  });

  it('continues the same lanes across paginated load-more calls', () => {
    const one = advanceGitGraph(seededTopology);
    const firstPage = advanceGitGraph(seededTopology.slice(0, 3));
    const secondPage = advanceGitGraph(seededTopology.slice(3), firstPage.lanes);
    expect(firstPage.rows).toEqual(one.rows.slice(0, 3));
    expect(secondPage.rows).toEqual(one.rows.slice(3));
    expect(secondPage.lanes).toEqual(one.lanes);
  });

  it('bends additional parents into a free lane and joins an existing lane without duplicating it', () => {
    const commits = [
      commit('a1111111', ['b2222222', 'c3333333']),
      commit('b2222222', ['d4444444']),
      commit('c3333333', ['d4444444']),
      commit('d4444444', []),
    ];
    const { rows } = advanceGitGraph(commits);
    expect(rows[0]!.lane).toBe(0);
    expect(rows[0]!.parentLanes).toEqual([0, 1]);
    expect(rows[1]!.lane).toBe(0);
    expect(rows[2]!.lane).toBe(1);
    expect(rows[2]!.parentLanes).toEqual([0]);
    expect(rows[3]!.lane).toBe(0);
    expect(gitGraphColumns(rows)).toBe(2);
    // The branch row bends into the shared parent lane rather than making lane 2.
    const overlay = gitHistoryGraphSvg(rows, 2, [20, 60, 100, 140], 170, -1);
    expect(overlay).toContain('stroke="#7c6bd6"');
    expect(overlay).toContain('stroke="#2f9488"');
  });

  it('renders selected state and inspector actions for the selected commit', () => {
    const { rows } = advanceGitGraph(seededTopology);
    const selected = gitCommitRowHtml(seededTopology[1]!, rows[1]!, true);
    expect(selected).toContain('git-commit-row selected');
    expect(selected).toContain('data-git-selected="true"');
    expect(selected).toContain('aria-pressed="true"');
    expect(selected).toContain('git-ref-head');
    expect(selected).toContain('git-commit-meta-sep');
    const unselected = gitCommitRowHtml(seededTopology[0]!, rows[0]!, false);
    expect(unselected).not.toContain('git-commit-row selected');
    expect(unselected).toContain('data-git-sha="eeeeeee1"');
    const inspector = gitCommitInspectorHtml(seededTopology[1]!);
    expect(inspector).toContain('id="gitCommitInspectorSubject"');
    expect(inspector).toContain('Merge verification timeline into main');
    expect(inspector).toContain('id="gitCommitViewBtn"');
    expect(inspector).toContain('id="gitCommitCompareBtn"');
    expect(inspector).toContain('id="gitCommitCopyShaBtn"');
    expect(inspector).toContain('Parent');
  });
});
