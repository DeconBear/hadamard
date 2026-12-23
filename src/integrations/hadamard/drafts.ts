import { isHcanvasReferenceV1, type HcanvasReferenceV1 } from '../hcanvas/references.js';

export interface HadamardComposerDraftRequestV1 {
  version: 1;
  draftId: string;
  target: { kind: 'new' } | { kind: 'existing'; sessionId: string };
  text: string;
  references: HcanvasReferenceV1[];
}
export class HadamardDraftValidationError extends Error {
  readonly status = 400;
  readonly code = 'DRAFT_INVALID';
  constructor(message: string) { super(message); this.name = 'HadamardDraftValidationError'; }
}
export function parseHadamardComposerDraft(value: unknown): HadamardComposerDraftRequestV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HadamardDraftValidationError('Draft body must be an object.');
  const body = value as Record<string, unknown>;
  if (body.version !== 1 || typeof body.draftId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/u.test(body.draftId)) throw new HadamardDraftValidationError('version 1 and a bounded draftId are required.');
  if (typeof body.text !== 'string' || Buffer.byteLength(body.text, 'utf8') > 16 * 1024) throw new HadamardDraftValidationError('Draft text must be a string of at most 16 KiB.');
  if (!Array.isArray(body.references) || body.references.length > 8 || !body.references.every(isHcanvasReferenceV1)) throw new HadamardDraftValidationError('A draft may contain at most eight valid Hcanvas references.');
  const target = body.target as Record<string, unknown> | undefined;
  if (!target || typeof target !== 'object' || !['new', 'existing'].includes(String(target.kind))) throw new HadamardDraftValidationError('target must select a new or existing session.');
  if (target.kind === 'existing' && (typeof target.sessionId !== 'string' || !target.sessionId.trim())) throw new HadamardDraftValidationError('Existing targets require sessionId.');
  return {
    version: 1,
    draftId: body.draftId,
    target: target.kind === 'new' ? { kind: 'new' } : { kind: 'existing', sessionId: String(target.sessionId).trim() },
    text: body.text,
    references: body.references.map(reference => ({ ...reference, snapshot: { ...reference.snapshot } })),
  };
}
