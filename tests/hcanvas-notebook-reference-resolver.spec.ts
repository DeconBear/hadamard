import { describe, expect, it, vi } from 'vitest';
import { createNotebookCellReference, type NotebookCellReference } from '../src/hcanvas/notebook/references.js';
import {
  NotebookReferenceBroker,
  NotebookReferenceError,
  notebookReferenceMatchesChange,
  resolveNotebookCellReference,
  type NotebookReferenceResolverDeps,
} from '../src/hcanvas/client/notebookReferences.js';
import type { HcDocument } from '../src/hcanvas/types.js';

const pageReference = createNotebookCellReference({ kind: 'page', docId: 'doc_alpha', pageId: 'page_notebook' }, 'cell_one', 'output');
const fileReference = createNotebookCellReference({ kind: 'file', rootId: 'root_default', path: 'demo.hnb.md' }, 'cell_one', 'cell');

function documentWithCell(source = 'print("one")'): HcDocument {
  return {
    schema: 'hadamard-canvas/1', id: 'doc_alpha', title: 'Experiment', revision: 7,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', proposals: [], history: [],
    pages: [{
      id: 'page_notebook', name: 'Analysis', mode: 'extension', width: 1280, height: 720, background: '#fff',
      extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'cell_one', kind: 'code', source, language: 'python', outputs: [{ id: 'out_1', kind: 'text', text: 'one' }], executionCount: 3 }] } },
    }],
  };
}

function depsFor(request: unknown): NotebookReferenceResolverDeps {
  return { request: request as NotebookReferenceResolverDeps['request'], getKernels: () => [], readOutputCache: () => ({ v: 3, cells: {} }) };
}

describe('Notebook reference resolver', () => {
  it('resolves source and outputs from the native Notebook document', async () => {
    const result = await resolveNotebookCellReference(pageReference, depsFor(async () => ({ doc: documentWithCell() })));
    expect(result).toMatchObject({ title: 'Experiment / Analysis', sourceRevision: 7 });
    expect(result.cell).toMatchObject({ id: 'cell_one', source: 'print("one")', executionCount: 3, outputs: [{ text: 'one' }] });
  });

  it('resolves a .hnb.md file and uses its stable output cache', async () => {
    const source = '---\ntitle: File experiment\n---\n\n```python hc-cell=cell_one exec\nprint("file")\n```\n';
    const result = await resolveNotebookCellReference(fileReference, {
      ...depsFor(async () => ({ file: { content: source, hash: 'hash_1' } })),
      readOutputCache: () => ({ v: 3, cells: { 'id:cell_one': { outputs: [{ id: 'out_file', kind: 'text', text: 'file' }], count: 4, source: 'print("file")' } } }),
    });
    expect(result).toMatchObject({ title: 'File experiment', sourceHash: 'hash_1' });
    expect(result.cell).toMatchObject({ source: 'print("file")', executionCount: 4, outputs: [{ text: 'file' }] });
  });

  it('distinguishes missing pages and cells', async () => {
    const missingPage = createNotebookCellReference({ kind: 'page', docId: 'doc_alpha', pageId: 'page_missing' }, 'cell_one');
    await expect(resolveNotebookCellReference(missingPage, depsFor(async () => ({ doc: documentWithCell() })))).rejects.toMatchObject({ code: 'source-missing' });
    const missingCell = createNotebookCellReference(pageReference.source, 'cell_missing');
    await expect(resolveNotebookCellReference(missingCell, depsFor(async () => ({ doc: documentWithCell() })))).rejects.toMatchObject({ code: 'cell-missing' });
  });

  it('rejects non-Notebook pages and invalid references', async () => {
    const doc = documentWithCell();
    doc.pages[0]!.extension = { format: 'other', data: {} };
    await expect(resolveNotebookCellReference(pageReference, depsFor(async () => ({ doc })))).rejects.toMatchObject({ code: 'not-notebook' });
    await expect(resolveNotebookCellReference({ version: 1 }, depsFor(vi.fn()))).rejects.toBeInstanceOf(NotebookReferenceError);
  });

  it('maps missing source documents to a diagnostic state', async () => {
    const error = Object.assign(new Error('not found'), { status: 404 });
    await expect(resolveNotebookCellReference(pageReference, depsFor(async () => { throw error; }))).rejects.toMatchObject({ code: 'source-missing' });
  });
});

describe('Notebook reference broker', () => {
  it('deduplicates identical in-flight reads', async () => {
    let release: ((value: { doc: HcDocument }) => void) | undefined;
    const request = vi.fn(() => new Promise<{ doc: HcDocument }>(resolve => { release = resolve; }));
    const broker = new NotebookReferenceBroker(depsFor(request));
    const first = broker.resolve(pageReference);
    const second = broker.resolve(pageReference);
    expect(second).toBe(first);
    expect(request).toHaveBeenCalledTimes(1);
    release!({ doc: documentWithCell() });
    await expect(first).resolves.toMatchObject({ sourceRevision: 7 });
  });

  it('invalidates an in-flight read when the cell changes', async () => {
    const broker = new NotebookReferenceBroker(depsFor(async () => {
      await new Promise(resolve => setTimeout(resolve, 1));
      return { doc: documentWithCell() };
    }));
    const first = broker.resolve(pageReference);
    broker.publish({ source: pageReference.source, cellId: pageReference.cellId });
    const second = broker.resolve(pageReference);
    expect(second).not.toBe(first);
    await Promise.all([first, second]);
  });

  it('resolves a restored source cell instead of retaining a missing result', async () => {
    let doc = documentWithCell();
    const broker = new NotebookReferenceBroker(depsFor(async () => ({ doc })));
    await expect(broker.resolve(pageReference)).resolves.toMatchObject({ cell: { source: 'print("one")' } });
    doc = documentWithCell();
    doc.pages[0]!.extension!.data = { cells: [] };
    broker.publish({ source: pageReference.source, cellId: pageReference.cellId });
    await expect(broker.resolve(pageReference)).rejects.toMatchObject({ code: 'cell-missing' });
    doc = documentWithCell('print("restored")');
    broker.publish({ source: pageReference.source, cellId: pageReference.cellId });
    await expect(broker.resolve(pageReference)).resolves.toMatchObject({ cell: { source: 'print("restored")' } });
  });

  it('notifies only references matching the changed source and cell', () => {
    expect(notebookReferenceMatchesChange(pageReference, { source: { ...pageReference.source }, cellId: 'cell_one' })).toBe(true);
    expect(notebookReferenceMatchesChange(pageReference, { source: pageReference.source, cellId: 'cell_other' })).toBe(false);
    expect(notebookReferenceMatchesChange(fileReference, { source: pageReference.source })).toBe(false);
  });
});
