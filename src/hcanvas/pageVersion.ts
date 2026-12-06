import type { HcPage } from './types.js';

/**
 * Content token for page-scoped optimistic concurrency.
 *
 * Document revisions catch most writes. Editors that keep a page model in
 * memory can be stale even after the shell adopted a newer revision, so
 * page replacement ops also carry the token of the page they were based on.
 * Metadata such as name/size is intentionally excluded: renaming a page does
 * not invalidate a Notebook or Markdown buffer.
 */
export function pageContentToken(page: HcPage): string {
  // Only the payload an editor can replace is versioned. Derived HTML on a
  // Markdown page is intentionally excluded: markdown is the source of truth
  // and the stored HTML snapshot can legitimately differ after regeneration.
  return JSON.stringify({
    markdown: page.markdown !== undefined ? page.markdown : null,
    html: page.mode === 'html' && page.markdown === undefined ? page.html ?? null : null,
    blocks: page.mode === 'canvas' || page.mode === 'infinite' ? page.blocks ?? null : null,
    extension: page.mode === 'extension' ? page.extension ?? null : null,
  });
}
