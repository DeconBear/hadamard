import { describe, expect, it } from 'vitest';
import { notebookReferenceTargets } from '../src/hcanvas/client/notebookReferenceActions.js';
import { invertOps } from '../src/hcanvas/client/documentHistory.js';
import { createDocument, applyOpsToDocument } from '../src/hcanvas/store.js';
import type { HcBlock, HcOp } from '../src/hcanvas/types.js';
import { createNotebookCellReference } from '../src/hcanvas/notebook/references.js';

function documentWithTargets() {
  const doc = createDocument('References');
  doc.pages = [
    { id: 'page_html', name: 'HTML', mode: 'html', width: 1280, height: 720, background: '#fff' },
    { id: 'page_canvas', name: 'Canvas', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [] },
    { id: 'page_infinite', name: 'Infinite', mode: 'infinite', width: 4800, height: 3200, background: '#fff', blocks: [] },
    { id: 'page_notebook', name: 'Notebook', mode: 'extension', width: 1280, height: 720, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [] } } },
  ];
  return doc;
}

describe('Notebook reference destination and history', () => {
  it('offers only Canvas and Infinite pages', () => {
    expect(notebookReferenceTargets(documentWithTargets()).map(page => page.id)).toEqual(['page_canvas', 'page_infinite']);
    expect(notebookReferenceTargets(null)).toEqual([]);
  });

  it('persists only the reference and supports add/delete undo', () => {
    const doc = documentWithTargets();
    const reference = createNotebookCellReference({ kind: 'page', docId: doc.id, pageId: 'page_notebook' }, 'cell_one', 'output');
    const block: HcBlock = { id: 'block_ref', type: 'notebook-ref', x: 20, y: 30, w: 640, h: 360, z: 0, data: { notebookReference: reference } };
    const add: HcOp = { op: 'add_block', pageId: 'page_canvas', block };
    const added = applyOpsToDocument(doc, [add]);
    const stored = added.pages.find(page => page.id === 'page_canvas')?.blocks?.[0];
    expect(stored?.data).toEqual({ notebookReference: reference });
    expect(JSON.stringify(stored)).not.toContain('outputs');

    const inverse = invertOps([add], doc);
    expect(inverse).toEqual([{ op: 'delete_block', pageId: 'page_canvas', blockId: 'block_ref' }]);
    expect(applyOpsToDocument(added, inverse!).pages.find(page => page.id === 'page_canvas')?.blocks).toEqual([]);
    const restored = applyOpsToDocument(added, [{ op: 'delete_block', pageId: 'page_canvas', blockId: 'block_ref' }]);
    const restoreInverse = invertOps([{ op: 'delete_block', pageId: 'page_canvas', blockId: 'block_ref' }], added)!;
    expect(applyOpsToDocument(restored, restoreInverse).pages.find(page => page.id === 'page_canvas')?.blocks?.[0]).toEqual(block);
  });

  it('treats view changes as reference metadata edits', () => {
    const reference = createNotebookCellReference({ kind: 'file', rootId: 'root_default', path: 'a.hnb.md' }, 'cell_one', 'cell');
    const changed = { ...reference, view: 'source' as const };
    expect(changed.source).toEqual(reference.source);
    expect(changed.cellId).toBe('cell_one');
  });
});
