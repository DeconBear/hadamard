export const HCANVAS_SNAPSHOTS_V1 = 'hcanvas.snapshots.v1';
export const HADAMARD_COMPOSER_DRAFTS_V1 = 'hadamard.composer-drafts.v1';

export type HcanvasReferenceKind = 'document' | 'page' | 'selection';
export type HcanvasSnapshotFormat = 'hcanvas-document-json/1' | 'hcanvas-page-json/1' | 'hcanvas-selection-json/1';

export interface HcanvasSnapshotRequestV1 {
  version: 1;
  kind: HcanvasReferenceKind;
  docId: string;
  pageId?: string;
  selectionId?: string;
  itemIds?: string[];
  selection?: unknown;
  revision?: number;
  cursor?: string;
  maxBytes?: number;
}

export interface HcanvasReferenceV1 {
  schema: 'hcanvas-reference/1';
  kind: HcanvasReferenceKind;
  title: string;
  docId: string;
  docTitle: string;
  revision: number;
  pageId?: string;
  pageTitle?: string;
  selectionId?: string;
  itemIds?: string[];
  capturedAt: string;
  snapshot: {
    format: HcanvasSnapshotFormat;
    content: string;
    totalBytes: number;
    nextCursor: string | null;
  };
}

export function isHcanvasReferenceV1(value: unknown): value is HcanvasReferenceV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const ref = value as Partial<HcanvasReferenceV1>;
  return ref.schema === 'hcanvas-reference/1'
    && (ref.kind === 'document' || ref.kind === 'page' || ref.kind === 'selection')
    && typeof ref.title === 'string' && typeof ref.docId === 'string' && Boolean(ref.docId)
    && typeof ref.docTitle === 'string' && typeof ref.revision === 'number' && Number.isInteger(ref.revision) && ref.revision >= 0
    && typeof ref.capturedAt === 'string' && Boolean(ref.capturedAt)
    && !!ref.snapshot && typeof ref.snapshot === 'object'
    && typeof ref.snapshot.content === 'string'
    && typeof ref.snapshot.totalBytes === 'number' && Number.isSafeInteger(ref.snapshot.totalBytes) && ref.snapshot.totalBytes >= 0
    && (typeof ref.snapshot.nextCursor === 'string' || ref.snapshot.nextCursor === null);
}
