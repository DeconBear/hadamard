import { HcSelectionError, type HcSelectionContext, type HcSelectionInput } from '../agent/selectionTypes.js';

export const HC_SELECTION_DEFAULT_CAPACITY = 32;
export const HC_SELECTION_DEFAULT_TTL_MS = 30 * 60 * 1000;
export const HC_SELECTION_MAX_ITEMS = 200;
export const HC_SELECTION_MAX_BYTES = 2 * 1024 * 1024;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export interface HcSelectionStoreOptions {
  capacity?: number;
  ttlMs?: number;
  now?: () => number;
  createId?: () => string;
}

export class HcSelectionStore {
  private readonly entries = new Map<string, HcSelectionContext>();
  private readonly capacity: number;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly createId: () => string;
  private latestId = '';

  constructor(options: HcSelectionStoreOptions = {}) {
    this.capacity = Math.max(1, Math.floor(options.capacity || HC_SELECTION_DEFAULT_CAPACITY));
    this.ttlMs = Math.max(1, Math.floor(options.ttlMs || HC_SELECTION_DEFAULT_TTL_MS));
    this.now = options.now || Date.now;
    this.createId = options.createId || (() => 'sel_' + crypto.randomUUID());
  }

  capture(input: HcSelectionInput): HcSelectionContext {
    if (!input.items.length) throw new HcSelectionError('selection_empty', 'Select at least one Notebook cell or canvas block before sending to Agent.');
    if (input.items.length > HC_SELECTION_MAX_ITEMS) throw new HcSelectionError('selection_too_large', 'A selection can contain at most ' + HC_SELECTION_MAX_ITEMS + ' items.');
    if (!Number.isInteger(input.revision) || input.revision < 0) throw new HcSelectionError('selection_empty', 'Selection revision must be a non-negative integer.');
    const timestamp = this.now();
    const context: HcSelectionContext = {
      version: 1,
      selectionId: this.createId(),
      source: clone(input.source),
      revision: input.revision,
      items: clone(input.items),
      createdAt: new Date(timestamp).toISOString(),
      expiresAt: new Date(timestamp + this.ttlMs).toISOString(),
    };
    if (JSON.stringify(context).length > HC_SELECTION_MAX_BYTES) throw new HcSelectionError('selection_too_large', 'The selection exceeds the 2 MiB snapshot limit. Select fewer or smaller items.');
    this.entries.set(context.selectionId, context);
    this.latestId = context.selectionId;
    while (this.entries.size > this.capacity) this.entries.delete(this.entries.keys().next().value!);
    return clone(context);
  }

  get(selectionId?: string): HcSelectionContext {
    const id = selectionId || this.latestId;
    if (!id) throw new HcSelectionError('selection_missing', 'No selection is available. Select content and use Send to Agent first.');
    const context = this.entries.get(id);
    if (!context) throw new HcSelectionError('selection_not_found', 'Selection not found in this window: ' + id + '. Create it again with Send to Agent.');
    if (this.now() >= Date.parse(context.expiresAt)) {
      this.entries.delete(id);
      if (this.latestId === id) this.latestId = '';
      throw new HcSelectionError('selection_expired', 'Selection expired: ' + id + '. Create a fresh selection with Send to Agent.');
    }
    this.entries.delete(id);
    this.entries.set(id, context);
    return clone(context);
  }

  get size(): number { return this.entries.size; }
}
