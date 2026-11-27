import { describe, expect, it } from 'vitest';
import { findSemanticNodes, paginateSemanticNodes, type HcSemanticNode } from '../src/hcanvas/agent/semanticTypes.js';

function nodes(count: number): HcSemanticNode[] {
  return Array.from({ length: count }, (_, index) => ({
    ref: 'cell_' + index,
    role: index % 2 ? 'button' : 'codeCell',
    name: 'Cell ' + index,
    visible: index % 3 !== 0,
    cellId: 'cell_' + index,
  }));
}

describe('Hcanvas semantic tree model', () => {
  it('filters by stable identity, role, name and visibility', () => {
    const values = nodes(8);
    expect(findSemanticNodes(values, { cellId: 'cell_3' })[0]?.role).toBe('button');
    expect(findSemanticNodes(values, { role: 'codeCell' })).toHaveLength(4);
    expect(findSemanticNodes(values, { name: 'cell 2' })[0]?.ref).toBe('cell_2');
    expect(findSemanticNodes(values, { visible: true })).toHaveLength(5);
  });

  it('paginates with bounded deterministic cursors', () => {
    const values = nodes(12);
    const first = paginateSemanticNodes(values, 5);
    expect(first.nodes.map(node => node.ref)).toEqual(['cell_0', 'cell_1', 'cell_2', 'cell_3', 'cell_4']);
    expect(first.nextCursor).toBe('5');
    const second = paginateSemanticNodes(values, 5, first.nextCursor!);
    expect(second.nodes[0]?.ref).toBe('cell_5');
    const last = paginateSemanticNodes(values, 5, second.nextCursor!);
    expect(last.nodes).toHaveLength(2);
    expect(last.nextCursor).toBeNull();
  });

  it('caps oversized limits and rejects invalid cursors', () => {
    expect(paginateSemanticNodes(nodes(600), 5000).nodes).toHaveLength(500);
    expect(() => paginateSemanticNodes(nodes(2), 10, '-1')).toThrow('Invalid semantic-tree cursor');
    expect(() => paginateSemanticNodes(nodes(2), 10, 'abc')).toThrow('Invalid semantic-tree cursor');
  });
});
