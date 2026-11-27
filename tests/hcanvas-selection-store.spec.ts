import { describe, expect, it } from 'vitest';
import { HcSelectionStore } from '../src/hcanvas/client/selectionStore.js';
import { canvasSelectionItems, notebookSelectionItems } from '../src/hcanvas/client/selectionCapture.js';
import type { HcDocument } from '../src/hcanvas/types.js';
import type { HcSelectionInput } from '../src/hcanvas/agent/selectionTypes.js';

function input(id = 'sel_test'): HcSelectionInput {
  return { source: { kind: 'page', docId: 'doc_test', pageId: 'page_test' }, revision: 7, items: [{ id: 'cell_1', type: 'codeCell', view: 'codeAndOutput', label: 'one', source: 'print(1)' }] };
}

function store(now: () => number = () => 1000): HcSelectionStore {
  let sequence = 0;
  return new HcSelectionStore({ capacity: 2, now, ttlMs: 1000, createId: () => 'sel_' + ++sequence });
}

describe('Hcanvas selection snapshots', () => {
  it('captures only selected Notebook cells and restores defensive clones', () => {
    const selections = store();
    const cells = [
      { id: 'md', kind: 'markdown' as const, source: '# title' },
      { id: 'code', kind: 'code' as const, source: 'print(1)', language: 'python', outputs: [{ id: 'output_1', kind: 'stream' as const, name: 'stdout' as const, text: '1' }] },
      { id: 'not-shared', kind: 'code' as const, source: 'secret = true' },
    ];
    const captured = selections.capture({ ...input(), items: notebookSelectionItems(cells.filter(cell => cell.id !== 'not-shared')) });
    cells[0]!.source = 'changed after capture';
    captured.items[0]!.source = 'changed by caller';
    const restored = selections.get(captured.selectionId);
    expect(restored.items.map(item => item.id)).toEqual(['md', 'code']);
    expect(restored.items[0]?.source).toBe('# title');
    expect(restored.items[1]?.outputs).toEqual([{ id: 'output_1', kind: 'stream', name: 'stdout', text: '1' }]);
    expect(restored.revision).toBe(7);
    restored.source.title = 'mutated';
    expect(selections.get(captured.selectionId).source.title).toBeUndefined();
  });

  it('keeps canvas block identity, reference type and source revision', () => {
    const doc = { id: 'doc_1', pages: [{ id: 'page_1', name: 'Canvas', blocks: [
      { id: 'block_1', type: 'text', text: 'shared', x: 0, y: 0, w: 100, h: 50, z: 1 },
      { id: 'block_2', type: 'notebook-ref', data: { notebookReference: { version: 1, source: { kind: 'page', docId: 'doc_2', pageId: 'page_2' }, cellId: 'cell_9', view: 'output' } }, x: 0, y: 0, w: 100, h: 50, z: 2 },
      { id: 'block_3', type: 'text', text: 'not shared', x: 0, y: 0, w: 100, h: 50, z: 3 },
    ] }] } as HcDocument;
    const items = canvasSelectionItems(doc, 'page_1', ['block_2', 'block_1']);
    expect(items.map(item => item.id)).toEqual(['block_1', 'block_2']);
    expect(items[1]?.type).toBe('notebookReference');
    expect(items[1]?.view).toBe('reference');
  });

  it('evicts the least recently used snapshot within a bounded store', () => {
    const selections = store();
    const first = selections.capture(input());
    const second = selections.capture(input());
    expect(selections.get(first.selectionId).selectionId).toBe(first.selectionId);
    selections.capture(input());
    expect(selections.size).toBe(2);
    expect(() => selections.get(second.selectionId)).toThrow('Selection not found');
    expect(selections.get(first.selectionId).selectionId).toBe(first.selectionId);
  });

  it('distinguishes missing, unknown and expired selections', () => {
    let time = 1000;
    const selections = store(() => time);
    expect(() => selections.get()).toThrow('No selection is available');
    expect(() => selections.get('sel_missing')).toThrow('Selection not found');
    const captured = selections.capture(input());
    time = 2000;
    expect(() => selections.get(captured.selectionId)).toThrow('Selection expired');
    expect(selections.size).toBe(0);
  });

  it('rejects empty and unbounded payloads before storing them', () => {
    const selections = store();
    expect(() => selections.capture({ ...input(), items: [] })).toThrow('Select at least one');
    expect(() => selections.capture({ ...input(), items: [{ id: 'large', type: 'markdownCell', view: 'source', label: 'large', source: 'x'.repeat(2 * 1024 * 1024 + 100) }] })).toThrow('2 MiB');
    expect(selections.size).toBe(0);
  });
});
