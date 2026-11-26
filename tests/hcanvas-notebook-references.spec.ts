import { describe, expect, it } from 'vitest';
import { notebookCellCacheKeys, notebookCellKey } from '../src/hcanvas/notebook/format.js';
import {
  createNotebookCellReference,
  notebookReferenceFromData,
  notebookReferenceKey,
  notebookSourceKey,
  parseNotebookCellReference,
  sameNotebookSource,
} from '../src/hcanvas/notebook/references.js';

describe('Notebook cell references', () => {
  it('round-trips a native page reference', () => {
    const reference = createNotebookCellReference({ kind: 'page', docId: 'doc_abc', pageId: 'page_1' }, 'cell_1', 'output');
    expect(parseNotebookCellReference(reference)).toEqual(reference);
    expect(notebookReferenceKey(reference)).toBe('page:doc_abc:page_1:cell:cell_1');
  });

  it('round-trips a workspace file reference without copying cell content', () => {
    const reference = createNotebookCellReference({ kind: 'file', rootId: 'root_default', path: 'analysis/demo.hnb.md' }, 'cell_2', 'cell');
    const stored = { notebookReference: reference };
    expect(notebookReferenceFromData(stored)).toEqual(reference);
    expect(stored).not.toHaveProperty('outputs');
    expect(stored).not.toHaveProperty('sourceText');
  });

  it.each([
    null,
    {},
    { version: 2, source: { kind: 'page', docId: 'doc_a', pageId: 'page_a' }, cellId: 'cell_a', view: 'cell' },
    { version: 1, source: { kind: 'page', docId: '', pageId: 'page_a' }, cellId: 'cell_a', view: 'cell' },
    { version: 1, source: { kind: 'file', rootId: 'root', path: '' }, cellId: 'cell_a', view: 'cell' },
    { version: 1, source: { kind: 'other' }, cellId: 'cell_a', view: 'cell' },
    { version: 1, source: { kind: 'page', docId: 'doc_a', pageId: 'page_a' }, cellId: '', view: 'cell' },
    { version: 1, source: { kind: 'page', docId: 'doc_a', pageId: 'page_a' }, cellId: 'cell_a', view: 'unknown' },
  ])('rejects malformed reference %#', input => {
    expect(parseNotebookCellReference(input)).toBeNull();
  });

  it('compares sources by identity rather than object identity', () => {
    const left = { kind: 'file', rootId: 'root', path: 'a.hnb.md' } as const;
    const right = { kind: 'file', rootId: 'root', path: 'a.hnb.md' } as const;
    expect(sameNotebookSource(left, right)).toBe(true);
    expect(notebookSourceKey(left)).not.toBe(notebookSourceKey({ kind: 'file', rootId: 'root', path: 'b.hnb.md' }));
  });
});

describe('Notebook output cache identity', () => {
  it('prefers a stable cell id and retains the legacy key for migration', () => {
    expect(notebookCellCacheKeys(3, 'print(1)', 'cell_abc')).toEqual(['id:cell_abc', notebookCellKey(3, 'print(1)')]);
  });

  it('keeps legacy files without ids readable', () => {
    expect(notebookCellCacheKeys(2, 'print(1)')).toEqual([notebookCellKey(2, 'print(1)')]);
  });

  it('does not change the id key when code moves or changes', () => {
    expect(notebookCellCacheKeys(0, 'before', 'cell_abc')[0]).toBe(notebookCellCacheKeys(20, 'after', 'cell_abc')[0]);
  });
});
