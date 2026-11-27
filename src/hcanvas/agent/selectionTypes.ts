import type { HcBlock } from '../types.js';

export type HcSelectionSource =
  | { kind: 'page'; docId: string; pageId: string; title?: string }
  | { kind: 'file'; rootId: string; path: string; title?: string };

export interface HcSelectionItem {
  id: string;
  type: 'codeCell' | 'markdownCell' | 'canvasBlock' | 'notebookReference';
  view: 'source' | 'codeAndOutput' | 'canvas' | 'reference';
  label: string;
  language?: string;
  source?: string;
  outputs?: unknown[];
  block?: HcBlock;
}

export interface HcSelectionContext {
  version: 1;
  selectionId: string;
  source: HcSelectionSource;
  revision: number;
  items: HcSelectionItem[];
  createdAt: string;
  expiresAt: string;
}

export interface HcSelectionInput {
  source: HcSelectionSource;
  revision: number;
  items: HcSelectionItem[];
}

export const HC_SELECTION_EVENT = 'hcanvas:agent-selection';

export type HcSelectionErrorCode = 'selection_empty' | 'selection_missing' | 'selection_not_found' | 'selection_expired' | 'selection_too_large';

export class HcSelectionError extends Error {
  constructor(readonly code: HcSelectionErrorCode, message: string) {
    super(message);
    this.name = 'HcSelectionError';
  }
}
