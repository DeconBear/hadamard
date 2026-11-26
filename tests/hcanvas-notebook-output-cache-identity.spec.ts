import { describe, expect, it } from 'vitest';
import { notebookCellKey, parseNotebook } from '../src/hcanvas/notebook/format.js';
import { findNotebookCachedOutputs, notebookEditorDataFromFile, type NotebookOutputCache } from '../src/hcanvas/client/notebookViewer.js';

const F = String.fromCharCode(96).repeat(3);
const source = 'print("one")';
const parsed = parseNotebook(F + 'python hc-cell=cell_one exec\n' + source + '\n' + F + '\n');
const output = { id: 'out_1', kind: 'text', text: 'one' } as const;

describe('Notebook file output cache identity', () => {
  it('reads a legacy ordinal/content entry when an id entry is not available', () => {
    const cache: NotebookOutputCache = { v: 2, cells: { [notebookCellKey(0, source)]: { outputs: [output], count: 1 } } };
    expect(findNotebookCachedOutputs(cache, 0, source, 'cell_one')).toEqual({ outputs: [output], count: 1 });
    expect(notebookEditorDataFromFile(parsed, [], cache).cells[0]).toMatchObject({ id: 'cell_one', outputs: [output], executionCount: 1 });
  });

  it('uses stable identity after a cell moves', () => {
    const cache: NotebookOutputCache = { v: 3, cells: { 'id:cell_one': { outputs: [output], count: 2, source } } };
    expect(findNotebookCachedOutputs(cache, 12, source, 'cell_one')).toEqual({ outputs: [output], count: 2, source });
  });

  it('keeps cached output visible but marks it stale after the source changes', () => {
    const changed = parseNotebook(F + 'python hc-cell=cell_one exec\nprint("two")\n' + F + '\n');
    const cache: NotebookOutputCache = { v: 3, cells: { 'id:cell_one': { outputs: [output], count: 2, source } } };
    expect(notebookEditorDataFromFile(changed, [], cache).cells[0]).toMatchObject({ id: 'cell_one', source: 'print("two")', stale: true, outputs: [output] });
  });

  it('does not reuse another cell output when identity differs', () => {
    const cache: NotebookOutputCache = { v: 3, cells: { 'id:cell_other': { outputs: [output], count: 2, source } } };
    expect(notebookEditorDataFromFile(parsed, [], cache).cells[0]?.outputs).toBeUndefined();
  });
});
