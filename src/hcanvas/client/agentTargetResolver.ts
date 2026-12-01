import type { HcDocument, HcPage } from '../types.js';
import type { HcSelectionContext, HcSelectionSource } from '../agent/selectionTypes.js';
import type { NotebookEditorData } from '../notebook/types.js';
import { HcAgentTargetError, type HcAgentTarget } from '../agent/targetTypes.js';

export interface ResolvedAgentTarget {
  target: HcAgentTarget;
  selectionId?: string;
  selection?: HcSelectionContext;
}

export interface AgentTargetResolverDeps {
  session: string;
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  getActiveNotebookSource?(): HcSelectionSource | null;
  hasNotebookCell?(cellId: string): boolean;
}

export function agentTargetForPage(doc: HcDocument, page: HcPage, session: string): HcAgentTarget {
  return { version: 1, document: { id: doc.id, title: doc.title }, page: { id: page.id, title: page.name }, source: { kind: 'page', docId: doc.id, pageId: page.id }, revision: doc.revision, windowSessionId: session };
}

export function agentTargetForNotebook(source: HcSelectionSource, doc: HcDocument | null, activePage: HcPage | null, session: string, revision: number): HcAgentTarget {
  return {
    version: 1,
    document: source.kind === 'page' ? { id: source.docId, title: doc?.title || source.title || source.docId } : { id: source.rootId, title: source.title || source.path },
    page: source.kind === 'page' ? { id: source.pageId, title: activePage?.name || source.title || source.pageId } : { id: source.path, title: source.title || source.path },
    source,
    revision,
    windowSessionId: session,
  };
}

export function agentTargetFromSelection(context: HcSelectionContext, doc: HcDocument | null, activePage: HcPage | null, session: string): HcAgentTarget {
  const item = context.items[0];
  const target: HcAgentTarget = {
    ...agentTargetForNotebook(context.source, doc, activePage, session, context.revision),
    selection: { id: context.selectionId, expiresAt: context.expiresAt },
    content: { kind: 'selection', items: JSON.parse(JSON.stringify(context.items)) as HcSelectionContext['items'] },
  };
  if (item?.type === 'codeCell' || item?.type === 'markdownCell') target.cell = { id: item.id, type: item.type };
  else if (item) target.block = { id: item.id, type: item.type };
  return target;
}

export function activeNotebookSourceFromDom(root: ParentNode = document): HcSelectionSource | null {
  const hosts = Array.from(root.querySelectorAll<HTMLElement>('.notebook-host'));
  const host = hosts.find(element => element.closest('.workspace-view-surface') && element.getClientRects().length) || hosts.find(element => element.getClientRects().length);
  if (!host) return null;
  const data = host.dataset;
  if (data.notebookKind === 'page' && data.notebookDoc && data.notebookPage) return { kind: 'page', docId: data.notebookDoc, pageId: data.notebookPage };
  if (data.notebookKind === 'file' && data.notebookRoot && data.notebookPath) return { kind: 'file', rootId: data.notebookRoot, path: data.notebookPath };
  return null;
}

export function notebookCellExistsInDom(cellId: string): boolean {
  return Boolean(document.querySelector('[data-nb-cell="' + CSS.escape(cellId) + '"]'));
}

function withInlineSelection(input: HcAgentTarget | undefined, target: HcAgentTarget): ResolvedAgentTarget {
  if (input?.selection) return { target, selectionId: input.selection.id };
  if (!input?.content) return { target };
  const now = Date.now();
  const selection: HcSelectionContext = {
    version: 1,
    selectionId: 'sel_inline_' + crypto.randomUUID(),
    source: input.source || { kind: 'page', docId: input.document.id, pageId: input.page.id },
    revision: input.revision,
    items: JSON.parse(JSON.stringify(input.content.items)) as HcSelectionContext['items'],
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
  };
  return { target, selection };
}

export function resolveAgentTarget(input: HcAgentTarget | undefined, deps: AgentTargetResolverDeps): ResolvedAgentTarget {
  if (input?.windowSessionId && input.windowSessionId !== deps.session) throw new HcAgentTargetError('target_window_mismatch', 'This target belongs to a different Hcanvas window. Open the target window or remove windowSessionId.', { expectedSession: input.windowSessionId, actualSession: deps.session });
  if (input?.source?.kind === 'file') {
    const active = deps.getActiveNotebookSource?.();
    if (!active || active.kind !== 'file') throw new HcAgentTargetError('target_notebook_mismatch', 'The target file Notebook is not active in this window.', { target: input.page, availableNotebooks: active ? [active] : [] });
    if (input.document.id !== active.rootId || input.page.id !== active.path) throw new HcAgentTargetError('target_page_not_active', 'The target file Notebook is not active in this window.', { target: input.page, active: { id: active.path, title: active.title || active.path } });
    if (input.cell && deps.hasNotebookCell && !deps.hasNotebookCell(input.cell.id)) throw new HcAgentTargetError('target_cell_not_found', 'Notebook cell not found in the active file: ' + input.cell.id, { cell: input.cell, page: input.page });
    return withInlineSelection(input, { ...input, windowSessionId: deps.session, stale: false });
  }
  const doc = deps.getDocument();
  if (!doc) throw new HcAgentTargetError('target_unavailable', 'No Hcanvas document is open in this window.');
  if (input && input.document.id !== doc.id) throw new HcAgentTargetError('target_document_mismatch', 'Target document is not open in this window. Open "' + input.document.title + '" (' + input.document.id + ') first.', { target: input.document, current: { id: doc.id, title: doc.title } });
  const activePageId = input?.page.id || deps.getActivePageId() || doc.pages[0]?.id || '';
  const page = doc.pages.find(item => item.id === activePageId);
  const availablePages = doc.pages.map(item => ({ id: item.id, title: item.name, mode: item.mode }));
  if (!page) throw new HcAgentTargetError('target_page_not_found', 'Target page was not found in "' + doc.title + '". Choose one of the available pages.', { target: input?.page, availablePages });
  if (deps.getActivePageId() !== page.id) throw new HcAgentTargetError('target_page_not_active', 'Target page is not active in this window. Open "' + page.name + '" (' + page.id + ') before running Agent code.', { target: { id: page.id, title: page.name }, activePageId: deps.getActivePageId(), availablePages });
  if (input?.cell) {
    const cells = page.extension?.format === 'hadamard-notebook' && page.extension.data && typeof page.extension.data === 'object' ? (page.extension.data as NotebookEditorData).cells || [] : [];
    if (!cells.some(cell => cell.id === input.cell!.id)) throw new HcAgentTargetError('target_cell_not_found', 'Notebook cell not found in "' + page.name + '".', { cell: input.cell, availableCells: cells.map(cell => ({ id: cell.id, type: cell.kind })) });
  }
  if (input?.block && !(page.blocks || []).some(block => block.id === input.block!.id)) throw new HcAgentTargetError('target_block_not_found', 'Canvas block not found in "' + page.name + '".', { block: input.block, availableBlocks: (page.blocks || []).map(block => ({ id: block.id, type: block.type })) });
  const target = input ? { ...input, document: { id: doc.id, title: doc.title }, page: { id: page.id, title: page.name }, baseRevision: input.revision, revision: doc.revision, stale: input.revision !== doc.revision, windowSessionId: deps.session } : agentTargetForPage(doc, page, deps.session);
  return withInlineSelection(input, target);
}

export interface AgentTargetActivationDeps extends AgentTargetResolverDeps {
  navigate(docId: string, pageId: string): Promise<void>;
  openFile(rootId: string, path: string): Promise<void>;
  flushSources(): Promise<void>;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

export async function activateAgentTarget(input: HcAgentTarget, deps: AgentTargetActivationDeps): Promise<void> {
  if (input.windowSessionId && input.windowSessionId !== deps.session) throw new HcAgentTargetError('target_window_mismatch', 'This target belongs to a different Hcanvas window.', { expectedSession: input.windowSessionId, actualSession: deps.session });
  await deps.flushSources();
  if (input.source?.kind === 'file') {
    const active = deps.getActiveNotebookSource?.();
    if (active?.kind === 'file' && active.rootId === input.source.rootId && active.path === input.source.path) return;
    try { await deps.openFile(input.source.rootId, input.source.path); }
    catch (error) {
      throw new HcAgentTargetError('target_notebook_activation_failed', 'The target file Notebook could not be opened: ' + input.source.path, { target: input.source, cause: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  const doc = deps.getDocument();
  const activeNotebook = deps.getActiveNotebookSource?.();
  if (doc?.id === input.document.id && deps.getActivePageId() === input.page.id && activeNotebook?.kind !== 'file') return;
  try { await deps.navigate(input.document.id, input.page.id); }
  catch (error) {
    let availableDocuments: Array<{ id: string; title: string }> | undefined;
    try {
      const result = await deps.request<{ docs?: Array<{ id: string; title: string }> }>('/api/docs');
      availableDocuments = (result.docs || []).map(item => ({ id: item.id, title: item.title }));
    } catch { /* The navigation error remains the primary diagnostic. */ }
    const missing = availableDocuments && !availableDocuments.some(item => item.id === input.document.id);
    throw new HcAgentTargetError(missing ? 'target_document_not_found' : 'target_activation_failed', missing ? 'Target document "' + input.document.title + '" (' + input.document.id + ') is not available in this workspace.' : 'Target document "' + input.document.title + '" could not be activated.', { target: input.document, ...(availableDocuments ? { availableDocuments } : {}), cause: error instanceof Error ? error.message : String(error) });
  }
}
