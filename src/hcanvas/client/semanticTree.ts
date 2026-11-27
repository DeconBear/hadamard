import type { HcDocument } from '../types.js';
import type { NotebookEditorCell, NotebookEditorData } from '../notebook/types.js';
import { notebookReferenceFromData } from '../notebook/references.js';
import {
  findSemanticNodes,
  paginateSemanticNodes,
  type HcSemanticNode,
  type HcSemanticQuery,
  type HcSemanticSnapshot,
  type HcSemanticTreeOptions,
} from '../agent/semanticTypes.js';

export interface HcSemanticTarget {
  node: HcSemanticNode;
  element: HTMLElement | null;
  selector?: string;
}

export interface HcSemanticTreeDeps {
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  root?: ParentNode;
}

interface SnapshotEntry {
  snapshot: HcSemanticSnapshot;
  targets: Map<string, HcSemanticTarget>;
}

interface CollectedTree {
  targets: Map<string, HcSemanticTarget>;
  revision: number;
  docId: string | null;
  pageId: string | null;
}

function snippet(value: string, limit = 800): string {
  return value.length <= limit ? value : value.slice(0, limit) + '…';
}

function titleFromSource(source: string): string {
  return snippet(source.split(/\r?\n/u).find(line => line.trim())?.trim() || 'Untitled', 120);
}

function isVisible(element: HTMLElement | null): boolean {
  if (!element || !element.isConnected || !element.getClientRects().length) return false;
  const style = element.ownerDocument.defaultView?.getComputedStyle(element);
  return style?.display !== 'none' && style?.visibility !== 'hidden';
}

function bounds(element: HTMLElement | null): HcSemanticNode['bounds'] {
  if (!isVisible(element)) return undefined;
  const rect = element!.getBoundingClientRect();
  return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
}

export class HcSemanticTree {
  private sequence = 0;
  private readonly snapshots = new Map<string, SnapshotEntry>();

  constructor(private readonly deps: HcSemanticTreeDeps) {}

  private root(): ParentNode { return this.deps.root || document; }
  private one<T extends HTMLElement>(selector: string): T | null { return this.root().querySelector<T>(selector); }
  private all<T extends HTMLElement>(selector: string): T[] { return Array.from(this.root().querySelectorAll<T>(selector)); }

  private collect(): CollectedTree {
    const doc = this.deps.getDocument();
    const activePageId = this.deps.getActivePageId();
    const targets = new Map<string, HcSemanticTarget>();
    const represented = new Set<HTMLElement>();
    const add = (node: HcSemanticNode, element: HTMLElement | null = null, selector?: string): void => {
      if (targets.has(node.ref)) return;
      targets.set(node.ref, { node, element, ...(selector ? { selector } : {}) });
      if (element) represented.add(element);
    };

    if (doc) {
      add({ ref: 'document:' + doc.id, role: 'document', name: doc.title, visible: true, docId: doc.id, pageId: activePageId || undefined, state: { revision: doc.revision, pages: doc.pages.length } });
      for (const page of doc.pages) {
        const selector = '.page-open[data-page-id="' + CSS.escape(page.id) + '"]';
        const element = this.one<HTMLElement>(selector);
        add({ ref: 'page:' + page.id, role: 'page', name: page.name, visible: true, docId: doc.id, pageId: page.id, state: { mode: page.mode, active: page.id === activePageId, hidden: page.hidden === true } }, element, selector);
      }
      const active = doc.pages.find(page => page.id === activePageId);
      for (const block of active?.blocks || []) {
        const selector = '.block-wrap[data-block-id="' + CSS.escape(block.id) + '"]';
        const element = this.one<HTMLElement>(selector);
        const reference = notebookReferenceFromData(block.data);
        add({
          ref: 'block:' + block.id, role: reference ? 'notebookReference' : 'canvasBlock', name: block.name || block.type + ' · ' + block.id,
          visible: isVisible(element), docId: doc.id, pageId: active?.id, blockId: block.id, cellId: reference?.cellId,
          bounds: bounds(element), state: { type: block.type, selected: element?.classList.contains('selected') || false, locked: block.locked === true, x: block.x, y: block.y, width: block.w, height: block.h },
        }, element, selector);
      }
      if (active?.extension?.format === 'hadamard-notebook') {
        const data = active.extension.data as NotebookEditorData;
        for (const cell of Array.isArray(data.cells) ? data.cells : []) this.addNotebookCell(add, cell, doc.id, active.id);
      }
    }

    if (![...targets.values()].some(target => target.node.cellId && target.node.role.endsWith('Cell'))) {
      for (const section of this.all<HTMLElement>('[data-nb-cell]')) {
        const cellId = section.dataset.nbCell || '';
        if (!cellId || targets.has('cell:' + cellId)) continue;
        const code = section.classList.contains('nb-code');
        const source = code ? section.querySelector('.cm-content')?.textContent || '' : section.querySelector('[data-nb-markdown-view]')?.textContent || '';
        this.addNotebookCell(add, { id: cellId, kind: code ? 'code' : 'markdown', source }, doc?.id, activePageId || undefined);
      }
    }

    for (const [index, element] of this.all<HTMLElement>('[data-nb-runall]').entries()) {
      if (!isVisible(element)) continue;
      add({ ref: 'runAll:' + index, role: 'button', name: 'Run all', visible: true, docId: doc?.id, pageId: activePageId || undefined, bounds: bounds(element), state: { disabled: (element as HTMLButtonElement).disabled } }, element, '[data-nb-runall]');
    }

    let genericIndex = 0;
    for (const element of this.all<HTMLElement>('button,input,select,[role="button"],[contenteditable="true"]')) {
      if (represented.has(element) || !isVisible(element)) continue;
      const id = element.id;
      const ref = id ? 'dom:' + id : 'control:' + genericIndex++;
      const cell = element.closest<HTMLElement>('[data-nb-cell]');
      const block = element.closest<HTMLElement>('.block-wrap');
      const role = element instanceof HTMLSelectElement ? 'combobox' : element instanceof HTMLInputElement || element.isContentEditable ? 'textbox' : 'button';
      const name = element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent?.trim() || id || role;
      const selector = id ? '#' + CSS.escape(id) : undefined;
      add({
        ref, role, name: snippet(name, 160), visible: true, docId: doc?.id, pageId: activePageId || undefined,
        ...(cell?.dataset.nbCell ? { cellId: cell.dataset.nbCell } : {}), ...(block?.dataset.blockId ? { blockId: block.dataset.blockId } : {}),
        bounds: bounds(element), state: { disabled: (element as HTMLButtonElement).disabled === true, expanded: element.getAttribute('aria-expanded') },
        ...(element instanceof HTMLSelectElement ? { text: element.selectedOptions[0]?.textContent || '' } : {}),
      }, element, selector);
    }
    return { targets, revision: doc?.revision || 0, docId: doc?.id || null, pageId: activePageId };
  }

  private addNotebookCell(add: (node: HcSemanticNode, element?: HTMLElement | null, selector?: string) => void, cell: NotebookEditorCell, docId?: string, pageId?: string): void {
    const selector = '[data-nb-cell="' + CSS.escape(cell.id) + '"]';
    const section = this.one<HTMLElement>(selector);
    const statusElement = section?.querySelector<HTMLElement>('[data-nb-cell-status]');
    const status = statusElement?.dataset.tone || statusElement?.textContent?.trim() || (cell.stale ? 'stale' : 'idle');
    const output = section?.querySelector('[data-nb-output]')?.textContent?.trim() || '';
    const code = cell.kind === 'code';
    add({
      ref: 'cell:' + cell.id, role: code ? 'codeCell' : 'markdownCell', name: titleFromSource(cell.source), visible: isVisible(section), docId, pageId, cellId: cell.id,
      text: snippet(cell.source, 1200), bounds: bounds(section),
      state: { status, stale: cell.stale === true, kernelId: cell.kernelId || '', language: cell.language || '', executionCount: cell.executionCount || 0, outputCount: cell.outputs?.length || 0, output: snippet(output, 500) },
    }, section, selector);
    if (code) {
      const editorSelector = '.nb-code[data-nb-cell="' + CSS.escape(cell.id) + '"] .cm-content';
      const editor = this.one<HTMLElement>(editorSelector);
      add({ ref: 'editor:' + cell.id, role: 'textbox', name: 'Code editor · ' + cell.id, visible: isVisible(editor), docId, pageId, cellId: cell.id, text: snippet(cell.source, 1200), bounds: bounds(editor) }, editor, editorSelector);
      for (const [kind, dataAttribute] of [['runCell', 'data-nb-run'], ['addCellToCanvas', 'data-nb-add-canvas']] as const) {
        const controlSelector = '[' + dataAttribute + '="' + CSS.escape(cell.id) + '"]';
        const control = this.one<HTMLElement>(controlSelector);
        add({ ref: kind + ':' + cell.id, role: 'button', name: kind === 'runCell' ? 'Run cell' : 'Add cell to canvas', visible: isVisible(control), docId, pageId, cellId: cell.id, bounds: bounds(control) }, control, controlSelector);
      }
    } else {
      const editorSelector = '[data-nb-markdown-view="' + CSS.escape(cell.id) + '"]';
      const editor = this.one<HTMLElement>(editorSelector);
      add({ ref: 'markdownEditor:' + cell.id, role: 'textbox', name: 'Markdown editor · ' + cell.id, visible: isVisible(editor), docId, pageId, cellId: cell.id, text: snippet(cell.source, 1200), bounds: bounds(editor) }, editor, editorSelector);
    }
  }

  snapshot(options: HcSemanticTreeOptions = {}): HcSemanticSnapshot {
    const collected = this.collect();
    const query: HcSemanticQuery = { role: options.role, name: options.name, cellId: options.cellId, pageId: options.pageId, blockId: options.blockId, visible: options.visible };
    const filtered = findSemanticNodes([...collected.targets.values()].map(target => target.node), query);
    const page = paginateSemanticNodes(filtered, options.limit, options.cursor || '0');
    const snapshot: HcSemanticSnapshot = {
      id: 'hc_snapshot_' + (++this.sequence), createdAt: Date.now(), revision: collected.revision, docId: collected.docId, pageId: collected.pageId,
      nodes: page.nodes, total: filtered.length, nextCursor: page.nextCursor,
    };
    this.snapshots.set(snapshot.id, { snapshot, targets: collected.targets });
    while (this.snapshots.size > 20) this.snapshots.delete(this.snapshots.keys().next().value!);
    return snapshot;
  }

  resolve(ref: string, snapshotId?: string): HcSemanticTarget {
    if (snapshotId) {
      const entry = this.snapshots.get(snapshotId);
      if (!entry) throw new Error('Semantic snapshot is stale or unknown: ' + snapshotId);
      const target = entry.targets.get(ref);
      if (!target) throw new Error('Unknown semantic ref in snapshot: ' + ref);
      return target;
    }
    const target = this.collect().targets.get(ref);
    if (!target) throw new Error('Unknown semantic ref: ' + ref);
    return target;
  }

  currentNode(ref: string): HcSemanticNode {
    return this.resolve(ref).node;
  }
}
