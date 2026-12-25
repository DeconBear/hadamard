/** Shared peer contract for Hadamard -> Hcanvas AI component drafts. */
export const HCANVAS_COMPONENT_DRAFTS_V1 = 'hcanvas.component-drafts.v1';

export interface HcanvasComponentDraftSubmissionV1 {
  version: 1;
  requestId?: string;
  summary?: string;
  /** Complete hadamard-canvas-pack/1 pack. */
  pack?: Record<string, unknown>;
  /** Convenience path: raw SVG source wrapped into an atomic pack by Hcanvas. */
  name?: string;
  svg?: string;
  width?: number;
  height?: number;
  license?: string;
  tags?: string[];
  author?: string;
}

export function isHcanvasComponentDraftSubmissionV1(value: unknown): value is HcanvasComponentDraftSubmissionV1 {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const body = value as Record<string, unknown>;
  if (body.version !== 1) return false;
  if (body.pack !== undefined && (!body.pack || typeof body.pack !== 'object' || Array.isArray(body.pack))) return false;
  if (typeof body.requestId !== 'undefined' && typeof body.requestId !== 'string') return false;
  if (typeof body.summary !== 'undefined' && typeof body.summary !== 'string') return false;
  if (typeof body.name !== 'undefined' && typeof body.name !== 'string') return false;
  if (typeof body.svg !== 'undefined' && typeof body.svg !== 'string') return false;
  if (typeof body.license !== 'undefined' && typeof body.license !== 'string') return false;
  if (typeof body.pack === 'undefined' && (typeof body.name !== 'string' || typeof body.svg !== 'string')) return false;
  return true;
}
