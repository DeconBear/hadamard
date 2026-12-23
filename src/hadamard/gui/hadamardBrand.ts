import markData from './hadamardBrandMark.json' with { type: 'json' };

/**
 * Single source of truth for the Hadamard brand mark. Both the in-app SVG
 * icon and assets/hadamard-icon.png are rendered from this data so chrome
 * icons and the desktop/taskbar icon cannot drift apart.
 */
export const HADAMARD_BRAND_MARK = markData;
/** Canonical icon key used by the in-app SVG icon renderer. */
export const HADAMARD_BRAND_ICON = 'logo' as const;

function point(value: readonly number[]): string {
  return String(value[0]) + ' ' + String(value[1]);
}

/** Inner SVG markup for the brand mark. */
export function hadamardBrandLogoSvgBody(): string {
  const mark = HADAMARD_BRAND_MARK;
  const parts: string[] = [];
  parts.push(
    `<circle cx="${mark.centerCircle.cx}" cy="${mark.centerCircle.cy}" r="${mark.centerCircle.r}"/>`,
  );
  for (const node of mark.nodes) {
    parts.push(`<circle cx="${node.cx}" cy="${node.cy}" r="${node.r}"/>`);
  }
  for (const connector of mark.connectors) {
    const from = connector[0] ?? [0, 0];
    const to = connector[1] ?? [0, 0];
    parts.push(`<path d="M${point(from)}L${point(to)}"/>`);
  }
  parts.push(`<path d="M${mark.spark.map(item => point(item)).join('L')}Z"/>`);
  return parts.join('');
}

/** Full canonical brand-mark SVG using the same wrapper classes as guiIcon(). */
export function hadamardBrandIconHtml(className = 'ui-icon'): string {
  const mark = HADAMARD_BRAND_MARK;
  return `<svg class="${className}" viewBox="${mark.viewBox}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${mark.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">${hadamardBrandLogoSvgBody()}</svg>`;
}
