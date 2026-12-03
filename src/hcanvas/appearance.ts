export const HCANVAS_APPEARANCES = ['warm', 'porcelain', 'sage', 'midnight'] as const;

export type HcanvasAppearance = typeof HCANVAS_APPEARANCES[number];

export function isHcanvasAppearance(value: unknown): value is HcanvasAppearance {
  return typeof value === 'string' && (HCANVAS_APPEARANCES as readonly string[]).includes(value);
}

export function normalizeHcanvasAppearance(value: unknown): HcanvasAppearance {
  return isHcanvasAppearance(value) ? value : 'warm';
}
