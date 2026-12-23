/**
 * Shared Hcanvas integration wire contract.
 *
 * These structural types describe only the payloads exchanged over the peer
 * HTTP API, so the integration layer and Hadamard tools never import Hcanvas
 * product implementation files.
 */
export type HcProtocolPageMode = 'canvas' | 'html' | 'infinite' | 'extension';

export interface HcProtocolExtensionPageContent {
  format: string;
  data: unknown;
}

export interface HcProtocolPage {
  id: string;
  name: string;
  mode: HcProtocolPageMode;
  width: number;
  height: number;
  background?: string;
  html?: string;
  markdown?: string;
  blocks?: readonly unknown[];
  extension?: HcProtocolExtensionPageContent;
  notes?: string;
}

export interface HcProtocolDocument {
  id: string;
  title?: string;
  revision: number;
  pages: readonly HcProtocolPage[];
  [key: string]: unknown;
}

export interface HcNotebookCell {
  id: string;
  kind: 'code' | 'markdown';
  source: string;
  language?: string;
  kernelId?: string;
  executable?: boolean;
  outputs?: readonly unknown[];
  [key: string]: unknown;
}

export interface HcNotebookEditorData {
  cells: HcNotebookCell[];
  defaultKernelId?: string;
  variables?: Record<string, unknown>;
  initialVariables?: Record<string, unknown>;
  variablesInitialized?: boolean;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Content token for page-scoped optimistic concurrency.
 *
 * Document revisions catch most writes. Editors that keep a page model in
 * memory can be stale even after the shell adopted a newer revision, so page
 * replacement ops also carry the token of the page they were based on.
 * Metadata such as name/size is intentionally excluded: renaming a page does
 * not invalidate a Notebook or Markdown buffer.
 */
export function pageContentToken(page: HcProtocolPage): string {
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
