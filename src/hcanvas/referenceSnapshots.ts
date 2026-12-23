import type { HcDocument, HcPage } from './types.js';
import type { HcanvasReferenceKind, HcanvasReferenceV1, HcanvasSnapshotFormat, HcanvasSnapshotRequestV1 } from '../integrations/hcanvas/references.js';

export const DEFAULT_SNAPSHOT_CHUNK_BYTES = 32 * 1024;
export const MAX_SNAPSHOT_CHUNK_BYTES = 64 * 1024;

export interface HcanvasReferenceSnapshotStore {
  readDoc(docId: string): Promise<HcDocument>;
  readRevision(docId: string, revision: number): Promise<HcDocument>;
}

export class HcanvasSnapshotError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
    this.name = 'HcanvasSnapshotError';
  }
}

interface CursorV1 {
  v: 1;
  kind: HcanvasReferenceKind;
  docId: string;
  pageId?: string;
  selectionId?: string;
  itemIds?: string[];
  revision: number;
  offset: number;
  capturedAt: string;
}

function requireId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 256) throw new HcanvasSnapshotError(400, 'snapshot_locator_invalid', `${field} must be a non-empty bounded string.`);
  return value.trim();
}
function normalizeRequest(input: HcanvasSnapshotRequestV1): HcanvasSnapshotRequestV1 {
  if (!input || input.version !== 1 || !['document', 'page', 'selection'].includes(input.kind)) throw new HcanvasSnapshotError(400, 'snapshot_request_invalid', 'A version 1 document/page/selection request is required.');
  const docId = requireId(input.docId, 'docId');
  const pageId = input.pageId === undefined ? undefined : requireId(input.pageId, 'pageId');
  if (input.kind !== 'document' && !pageId) throw new HcanvasSnapshotError(400, 'snapshot_locator_invalid', 'pageId is required for page and selection snapshots.');
  const selectionId = input.selectionId === undefined ? undefined : requireId(input.selectionId, 'selectionId');
  const itemIds = input.itemIds?.map(item => requireId(item, 'itemIds')).slice(0, 200);
  if (input.kind === 'selection' && !input.selection && !itemIds?.length) throw new HcanvasSnapshotError(400, 'snapshot_locator_invalid', 'A selection or itemIds is required.');
  const maxBytes = input.maxBytes ?? DEFAULT_SNAPSHOT_CHUNK_BYTES;
  if (!Number.isInteger(maxBytes) || maxBytes < 1 || maxBytes > MAX_SNAPSHOT_CHUNK_BYTES) throw new HcanvasSnapshotError(400, 'snapshot_chunk_invalid', `maxBytes must be an integer from 1 to ${MAX_SNAPSHOT_CHUNK_BYTES}.`);
  if ((input.revision === undefined) !== (input.cursor === undefined)) throw new HcanvasSnapshotError(400, 'snapshot_cursor_invalid', 'revision and cursor must be provided together for continuation.');
  if (input.revision !== undefined && (!Number.isInteger(input.revision) || input.revision < 0)) throw new HcanvasSnapshotError(400, 'snapshot_revision_invalid', 'revision must be a non-negative integer.');
  return { ...input, docId, pageId, selectionId, itemIds, maxBytes };
}
function encodeCursor(cursor: CursorV1): string { return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url'); }
function decodeCursor(raw: string, request: HcanvasSnapshotRequestV1): CursorV1 {
  try {
    const cursor = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as CursorV1;
    const same = cursor.v === 1 && cursor.kind === request.kind && cursor.docId === request.docId
      && cursor.pageId === request.pageId && cursor.selectionId === request.selectionId
      && JSON.stringify(cursor.itemIds ?? []) === JSON.stringify(request.itemIds ?? [])
      && cursor.revision === request.revision && Number.isSafeInteger(cursor.offset) && cursor.offset >= 0
      && typeof cursor.capturedAt === 'string' && cursor.capturedAt;
    if (!same) throw new Error('mismatch');
    return cursor;
  } catch {
    throw new HcanvasSnapshotError(400, 'snapshot_cursor_invalid', 'The cursor does not match this snapshot locator and revision.');
  }
}
function pageOf(doc: HcDocument, pageId: string): HcPage {
  const page = doc.pages.find(item => item.id === pageId);
  if (!page) throw new HcanvasSnapshotError(404, 'snapshot_page_not_found', 'The requested page is not present in this document revision.');
  return page;
}
function selectionItems(page: HcPage, itemIds: string[]): unknown[] {
  const candidates = new Map<string, unknown>();
  for (const block of page.blocks ?? []) candidates.set(block.id, { id: block.id, type: 'canvasBlock', block });
  const data = page.extension?.data as { cells?: Array<Record<string, unknown>> } | undefined;
  for (const cell of data?.cells ?? []) {
    if (typeof cell.id === 'string') candidates.set(cell.id, {
      id: cell.id,
      type: cell.kind === 'code' ? 'codeCell' : 'markdownCell',
      label: typeof cell.name === 'string' ? cell.name : cell.id,
      source: cell.source,
      ...(cell.outputs !== undefined ? { outputs: cell.outputs } : {}),
    });
  }
  return itemIds.map(id => {
    if (!candidates.has(id)) throw new HcanvasSnapshotError(409, 'snapshot_selection_changed', `Selection item ${id} is no longer available; refresh or reselect it.`);
    return candidates.get(id);
  });
}
function snapshotPayload(doc: HcDocument, request: HcanvasSnapshotRequestV1): { payload: unknown; format: HcanvasSnapshotFormat; title: string; pageTitle?: string; selectionId?: string; itemIds?: string[] } {
  if (request.kind === 'document') {
    return {
      payload: { id: doc.id, title: doc.title, revision: doc.revision, notes: doc.notes, pages: doc.pages, annotations: doc.annotations },
      format: 'hcanvas-document-json/1', title: doc.title,
    };
  }
  const page = pageOf(doc, request.pageId as string);
  if (request.kind === 'page') {
    return {
      payload: { document: { id: doc.id, title: doc.title, revision: doc.revision }, page },
      format: 'hcanvas-page-json/1', title: `${doc.title} · ${page.name}`, pageTitle: page.name,
    };
  }
  const posted = request.selection && typeof request.selection === 'object' && !Array.isArray(request.selection)
    ? request.selection as Record<string, unknown>
    : undefined;
  const itemIds = request.itemIds
    ?? (Array.isArray(posted?.items) ? posted.items.map(item => (item as { id?: unknown })?.id).filter((id): id is string => typeof id === 'string') : []);
  const items = posted && !request.cursor
    ? posted.items
    : selectionItems(page, itemIds);
  if (!Array.isArray(items)) throw new HcanvasSnapshotError(400, 'snapshot_selection_invalid', 'selection.items must be an array.');
  const selectionId = request.selectionId ?? (typeof posted?.selectionId === 'string' ? posted.selectionId : `selection_${doc.revision}`);
  return {
    payload: {
      version: 1, selectionId,
      source: { kind: 'page', docId: doc.id, pageId: page.id, title: page.name },
      revision: doc.revision, items,
    },
    format: 'hcanvas-selection-json/1', title: `${doc.title} · ${page.name} selection`,
    pageTitle: page.name, selectionId, itemIds,
  };
}
function chunk(content: string, offset: number, maxBytes: number): { text: string; nextOffset: number } {
  const buffer = Buffer.from(content, 'utf8');
  if (offset > buffer.length) throw new HcanvasSnapshotError(400, 'snapshot_cursor_invalid', 'The cursor offset exceeds the snapshot size.');
  if (offset === buffer.length) return { text: '', nextOffset: offset };
  const tail = buffer.toString('utf8', offset);
  let text = '';
  let bytes = 0;
  for (const character of tail) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > maxBytes) {
      if (bytes === 0) throw new HcanvasSnapshotError(400, 'snapshot_chunk_invalid', 'maxBytes is too small for the next UTF-8 character.');
      break;
    }
    text += character;
    bytes += size;
    if (bytes === maxBytes) break;
  }
  return { text, nextOffset: offset + bytes };
}

export class HcanvasReferenceSnapshotter {
  constructor(private readonly store: HcanvasReferenceSnapshotStore) {}
  async capture(raw: HcanvasSnapshotRequestV1): Promise<HcanvasReferenceV1> {
    const request = normalizeRequest(raw);
    let cursor: CursorV1 | undefined;
    if (request.cursor) cursor = decodeCursor(request.cursor, request);
    let doc: HcDocument;
    try {
      doc = cursor
        ? await this.store.readRevision(request.docId, request.revision as number)
        : await this.store.readDoc(request.docId);
    } catch (error) {
      if (cursor || (error as Error)?.name === 'HcNotFoundError') {
        throw new HcanvasSnapshotError(cursor ? 409 : 404, cursor ? 'snapshot_revision_unavailable' : 'snapshot_not_found', cursor
          ? 'The pinned snapshot revision is unavailable. Refresh the reference to start a new snapshot.'
          : 'The requested Hcanvas document is unavailable.');
      }
      throw error;
    }
    if (cursor && doc.revision !== cursor.revision) throw new HcanvasSnapshotError(409, 'snapshot_revision_unavailable', 'The pinned revision changed; refresh the reference.');
    const projected = snapshotPayload(doc, request);
    const content = JSON.stringify(projected.payload);
    const totalBytes = Buffer.byteLength(content, 'utf8');
    const capturedAt = cursor?.capturedAt ?? new Date().toISOString();
    const offset = cursor?.offset ?? 0;
    const part = chunk(content, offset, request.maxBytes as number);
    const done = part.nextOffset >= totalBytes;
    const nextCursor = done ? null : encodeCursor({
      v: 1, kind: request.kind, docId: request.docId,
      ...(request.pageId ? { pageId: request.pageId } : {}),
      ...(projected.selectionId ? { selectionId: projected.selectionId } : {}),
      ...(projected.itemIds ? { itemIds: projected.itemIds } : {}),
      revision: doc.revision, offset: part.nextOffset, capturedAt,
    });
    return {
      schema: 'hcanvas-reference/1', kind: request.kind, title: projected.title,
      docId: doc.id, docTitle: doc.title, revision: doc.revision,
      ...(request.pageId ? { pageId: request.pageId, pageTitle: projected.pageTitle } : {}),
      ...(projected.selectionId ? { selectionId: projected.selectionId } : {}),
      ...(projected.itemIds ? { itemIds: projected.itemIds } : {}),
      capturedAt,
      snapshot: { format: projected.format, content: part.text, totalBytes, nextCursor },
    };
  }
}
