import { installCurveTool } from './curveTool.js';
import { activeLayerId, configureLayersPanel, renderLayersPanel } from './layersPanel.js';
import { blockRenderZ, blocksInStackOrder, isBlockLocked } from '../layers.js';
import { installBlockDirectEdit, updateDirectEditUI } from './blockDirectEdit.js';
import type { HcBlock, HcDocument, HcHtmlPatch, HcOp, HcPage, HcProposal, HcShape } from '../types.js';
import { nativeBlocksToExcalidrawScene } from '../sceneBridge.js';
import { boundArrowGeometry, findBindingTarget } from '../bindings.js';
import { augmentFrameLayoutOps, augmentTextAutoHeightOps } from '../canvasLayout.js';
import { runCanvasAction, type CanvasActionContext } from './canvasActions.js';
import { arrowInspectorMarkup, bindArrowInspector } from './arrowInspector.js';
import { isHcShape, listHcShapeCategories, listHcShapes, shapeSvgMarkup } from '../shapes.js';
import { insertHtmlPreset, installHtmlHoverHighlight, installHtmlKeyboardShortcuts, type HtmlEditingContext } from './htmlEditing.js';
import { renderHtmlInspectorPanel } from './htmlInspector.js';
import { installFileBrowser, type FileBrowserController } from './fileBrowser.js';
import { getWindowSessionId } from './windowSession.js';
import { createHtmlSelectionEditor } from './htmlSelectionEditor.js';
import { closeSvgTextEditor, isSvgTextElement, openSvgTextEditor } from './svgTextEditor.js';
import { commitSvgText } from './svgTextCommit.js';
import { openFormulaEditing } from './formulaEditing.js';
import { closeHtmlFormulaEditor } from './htmlFormulaEditor.js';
import { renderLatexInElement } from './formulaText.js';
import { bindSidebarSections } from './sidebarCollapse.js';
import { initSidebarLayout, nextSidebarSection } from './sidebarLayout.js';
import { installToolRailInteractions, syncToolGroupSummaries } from './toolRailInteractions.js';
import { installPluginSidebar } from './pluginSidebar.js';
import { createProjectHub, type ProjectHubDesktopBridge } from './projectHub.js';
import { createModalHost } from './modalHost.js';
import { createExportActions, createSitePreview } from './exportActions.js';
import { createPresentSession } from './presentSession.js';
import { disposePresentExtensionPage } from './presentView.js';
import { installCoreCommands } from './coreCommands.js';
import { loadExtensionCatalog } from './extensionCatalog.js';
import { installExtensionRuntime, type ExtensionRuntime } from './extensionRuntime.js';
import { installCommandPalette } from './commandPalette.js';
import { createKernelManager, type KernelDescriptor, type KernelManager } from './kernelManager.js';
import { createTerminalDock, type TerminalDockController } from './terminalDock.js';
import { installExecCells, mountExecCell, runAllExecCells } from './execCell.js';
import { extensionContributions, getExtensionCatalog } from './extensionCatalog.js';
import { commandRegistry } from './commandRegistry.js';
import { registerBuiltinViewer } from './builtinViewers.js';
import { createNotebookViewer } from './notebookViewer.js';
import { createNotebookPageDefinition } from './notebookPage.js';
import { createNotebookReferenceController } from './notebookReferenceController.js';
import { listNotebookKernelChoices } from './notebookKernelChoices.js';
import { openExtensionManager } from './extensionManagerV2.js';
import { bindNotebookReferenceInspector, notebookReferenceActionMarkup, notebookReferenceInspectorMarkup } from './notebookReferenceInspector.js';
import { createExtensionPageDataWriter, disposeExtensionPage, flushExtensionPage, installExtensionPage, invalidateExtensionPage, renderExtensionPage } from './extensionPage.js';
import { installAssetLibrary, type HcAssetView } from './assetLibrary.js';
import { installHistoryPanel } from './historyPanel.js';
import { insertAssetIntoPage } from './assetInsert.js';
import { openMarkdownPageEditor as showMarkdownPageEditor } from './markdownPageEditor.js';
import { openNewDocModal as showNewDocModal } from './newDocModal.js';
import { openSourceEditorFor } from './sourceEditor.js';
import { FONT_OPTIONS, fontOptionFor } from './fonts.js';
import { getLanguage, setLanguage, startLocalization, translatePhrase } from './i18n.js';
import { openSourceModal, type SourceModalOptions } from './sourceModal.js';
import { createPageFromPreset } from './pageCreation.js';
import { createPageMasters } from './pageMasters.js';
import type { HcClientPagePreset } from './pageTemplates.js';
import { MarkdownPageController } from './markdownPageController.js';
import { installPageListInteractions } from './pageListInteractions.js';
import { installListSelection } from './listSelection.js';
import { installColorPickers } from './colorPicker.js';
import { bindSliderWidget } from './sliderWidget.js';
import { handleBlockWheelMessage, installCanvasWheel } from './wheelNavigation.js';
import { wrapBlockHtml } from './htmlBlockSurface.js';
import { agentIdsMarkup, bindAgentIdButtons, bindSkillsAgentIdButton, canvasAgentIdMenuActions, pageAgentIdMenuActions, skillsAgentIdsMarkup } from './agentIds.js';
import { installSkillsPanel } from './skillsPanel.js';
import { installGitPanel } from './gitPanel.js';
import { HCANVAS_SKILLS_GLOBAL_DOC_ID, isHcanvasSkillsDocId, skillsGuideCliCommand } from '../skillsShared.js';
import { createDocumentNotesTab } from './documentNotesTab.js';
import { installHcanvasAgentRuntime } from './agentRuntime.js'; import { agentTargetForPage } from './agentTargetResolver.js'; import { documentCliCommand, pageCliCommand } from '../agent/targetTypes.js';
import { installHcanvasIntegration, setHcanvasAgentUiEnabled, isHcanvasAgentUiEnabled } from './integration.js'; import { installContentWorkspace } from './contentWorkspace.js';
import { renderHtmlPageSurface } from './htmlPageReader.js';
import { startShapeTextEdit } from './shapeText.js';
import type { HcBlockPlugin } from '../blockPlugins.js';
import { createShapePicker, type ShapePicker } from './shapePicker.js';
import { createHtmlInsertFlyout } from './htmlInsertFlyout.js';
import { bindPluginInspector, bindPluginPicker, getPluginCatalog, loadExternalPlugins, pluginInspectorMarkup, pluginPickerMarkup } from './pluginBlocks.js';
import { blockPlugin } from '../blockPlugins.js';
import { bindSvgPresetSave, svgPresetSaveMarkup } from './svgPresetUi.js';
import { createSvgComponentPicker, type SvgComponentPicker } from './svgComponentPicker.js';
import { bindComponentPackExport, componentPackExportMarkup, downloadComponentPack } from './componentPackUi.js';
import { bindComponentInstanceInspector, buildComponentInstanceOps, componentInstanceInspectorMarkup, componentParameterDefaults } from './componentInstanceUi.js';
import { createComponentsPanel, type ComponentsPanelController } from './componentsPanel.js';
import type { HcComponentPack } from '../componentPack.js';
import { runPluginAction } from './pluginActions.js';
import { installPluginIframeBridge } from './pluginIframeBridge.js';
import { renderCanvasBlockContent } from './blockRenderers.js';
import { buildProposalDiff, installDecidedProposalCollapses, proposalOpSummary, renderProposalPreviewHtml } from './proposalPreview.js';
import { installAnnotationsPanel, type AnnotationsPanelHandle } from './annotationsPanel.js';
import { openPluginManager } from './pluginManager.js';
import { openPluginStudio } from './pluginStudio.js';
import { openPluginGallery } from './pluginGallery.js';
import { installImageInsert } from './imageInsert.js';
import { renderPresentCanvasHtml } from './presentCanvas.js';
import { fitPresentView, renderPresentView } from './presentView.js';
import { installPresentInteractions, type PresentInteractions } from './presentControls.js';
import { createSliceTool, type SliceTool } from './sliceTool.js';
import { snapMove } from './smartGuides.js';
import { bindResizeHandle as bindBlockResizeHandle, type ResizeDirection } from './resizeHandle.js';
import { addLineEndpointHandles } from './lineEndpoints.js';
import { cloneBlocksForPlacement, expandSelectionWithFrameDescendants, parseBlocksFromClipboard, serializeBlocksForClipboard } from '../blockClipboard.js';
import { constrainLinePoint, shapeDragBounds, type HcDragBounds } from '../drawing.js';
import { applyOpLocally, invertOps as invertDocumentOps } from './documentHistory.js';
import { SHORTCUTS_MODAL_HTML } from './shortcuts.js';
import { installNotebookTableActions } from './notebookTableActions.js';
import { refreshWorkspace } from './workspaceRefresh.js';
import { esc, genId, toHex } from './utils.js';
import { writeClipboardText } from './clipboard.js';
import { pageContentToken } from '../pageVersion.js';
import { applyCanvasViewState, captureCanvasViewState, resetCanvasViewState } from './canvasViewState.js';
import { applyHcanvasAppearance } from './appearance.js';
import type { HcanvasAppearance } from '../appearance.js';
interface BootConfig { token: string; workspace: string; syncHint?: string | null; mode?: string; version?: string; language?: 'en' | 'zh'; appearance?: HcanvasAppearance; agentUiEnabled?: boolean; }
interface DocSummary { id: string; title: string; revision: number; pages: number; updatedAt: string; pendingProposals: number; }
interface PresenceEntry { id: string; actor: string; docId: string; docTitle: string; pageId?: string; pageName: string; selection?: string[]; createdAt: string; updatedAt: string; stale: boolean; }
interface MasterSummary { id: string; name: string; mode: string; width: number; height: number; background?: string; createdAt: string; html?: string; blocks?: HcBlock[]; }
interface ApiErrorShape { error?: string; latestRevision?: number; latestDoc?: HcDocument; }
class ApiError extends Error {
  constructor(message: string, public readonly status: number, public readonly payload: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}
declare global {
  interface Window {
    hcanvasDesktop?: {
      openProject: (projectPath?: string) => Promise<{ projectPath: string | null; workspace: string } | null>;
      openProjectHub?: () => Promise<{ ok: boolean; workspace: string }>;
      chooseProject: () => Promise<{ projectPath: string | null; workspace: string } | null>;
    chooseDirectory: () => Promise<string | null>;
      chooseRuntimePath?: (kind: 'python' | 'octave' | 'cpp') => Promise<string | null>;
      openExternal?: (url: string) => Promise<boolean>;
      listProjects: () => Promise<Array<{ id: string; name: string; projectPath: string; workspacePath: string; runningUrl: string | null; workspaceExists: boolean }>>;
      deleteProject?: (projectPath: string, confirmName: string) => Promise<{ ok: boolean; name: string; deletedPath: string }>;
      getDataRoot: () => Promise<{ dataRoot: string; settingsPath: string }>;
      chooseDataRoot: () => Promise<{ dataRoot: string; migrated: boolean; existingData: boolean; restartRequired: boolean } | null>;
      restartApp: () => Promise<boolean>;
      platform?: string;
    };
  }
}
const boot = JSON.parse(document.getElementById('hc-boot')?.textContent || '{}') as BootConfig;
setHcanvasAgentUiEnabled(boot.agentUiEnabled === true);
applyHcanvasAppearance(boot.appearance); startLocalization(boot.language === 'zh' ? 'zh' : 'en');
function el<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element #' + id);
  return element as T;
}
function qs<T extends Element>(selector: string, root: ParentNode = document): T | null {
  return root.querySelector<T>(selector);
} const clientId = genId('client'); const windowSessionId = getWindowSessionId(sessionStorage, boot.workspace || '', () => genId('session'));
async function api<T = Record<string, unknown>>(pathname: string, init: RequestInit = {}): Promise<T> { if (pathname === '/api/state') pathname += '?session=' + encodeURIComponent(windowSessionId);
  const headers: Record<string, string> = { 'x-hcanvas-token': boot.token, 'x-hcanvas-client': 'gui', 'x-hcanvas-actor': 'human', 'x-hcanvas-request-id': genId('req'), 'x-hcanvas-window-session': windowSessionId };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(pathname, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
  const text = await response.text();
  let payload: unknown = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { raw: text }; }
  if (!response.ok) {
    const shape = payload as ApiErrorShape;
    throw new ApiError(shape.error || ('HTTP ' + response.status), response.status, payload);
  }
  return payload as T;
}
interface UiState {
  docs: DocSummary[];
  doc: HcDocument | null;
  activePageId: string | null;
  activeBlockId: string | null;
  selectedBlockIds: string[];
  editing: { pageId: string; blockId?: string } | null;
  selectedHtmlId: string | null;
  iframeDoc: Document | null;
  iframeElement: HTMLIFrameElement | null;
  zoom: number;
  panX: number;
  panY: number;
  fittedPageId: string | null;
  tab: 'inspector' | 'layers' | 'components' | 'proposals' | 'annotations' | 'history';
  saveKind: 'idle' | 'saving' | 'saved' | 'error';
  context: Record<string, unknown> | null;
  presence: PresenceEntry[];
  masters: MasterSummary[];
  presenting: boolean;
  presentIndex: number;
  sourceModalOpen: boolean;
  tool: 'select' | 'hand' | 'pen' | 'arrow' | 'curve' | 'eraser';
  showGrid: boolean;
  snap: boolean;
  spaceHeld: boolean;
  pendingInsert: HcBlock['type'] | null;
  pendingShape: HcShape | null;
}
interface PageItemCache {
  fingerprint: string;
  item: HTMLDivElement;
  thumb: HTMLDivElement;
  info: HTMLDivElement;
  index: number;
}
interface CanvasTabCacheEntry {
  activeBlockId: string | null;
  selectedBlockIds: string[];
  editing: { pageId: string; blockId?: string } | null;
  selectedHtmlId: string | null;
  zoom: number;
  panX: number;
  panY: number;
  fittedPageId: string | null;
  undoStack: HcOp[][];
  redoStack: HcOp[][];
  lastActiveAt: number;
}
const CANVAS_TAB_CACHE_TTL_MS = 3 * 60 * 60 * 1000;
const canvasTabCache = new Map<string, CanvasTabCacheEntry>();
/** Latest known document snapshot, shared by every page tab and kept fresh on render. */
const canvasDocCache = new Map<string, HcDocument>();
/** External revisions received while a document snapshot is inactive or being edited. */
const staleCanvasDocRevisions = new Map<string, number>();
/** Mirror FileBrowser's open/closed canvas-tab keys so snapshots have an explicit owner. */
const openCanvasTabKeys = new Set<string>();
const closedCanvasTabKeys = new Set<string>();
let canvasRestoreVersion = 0;
function canvasTabCacheKey(docId: string, pageId: string): string {
  return docId + ':' + pageId;
}
function syncCanvasTabKey(docId: string, pageId: string, reopen: boolean): void {
  if (!docId || !pageId) return;
  const key = canvasTabCacheKey(docId, pageId);
  if (reopen) closedCanvasTabKeys.delete(key);
  if (reopen || !closedCanvasTabKeys.has(key)) openCanvasTabKeys.add(key);
}
function hasOpenCanvasDocument(docId: string): boolean {
  const prefix = docId + ':';
  for (const key of openCanvasTabKeys) if (key.startsWith(prefix)) return true;
  return false;
}
function noteCanvasDocumentFresh(doc: HcDocument): void {
  if (hasOpenCanvasDocument(doc.id)) canvasDocCache.set(doc.id, doc);
  const staleRevision = staleCanvasDocRevisions.get(doc.id);
  if (staleRevision === undefined || staleRevision === 0 || doc.revision >= staleRevision) staleCanvasDocRevisions.delete(doc.id);
}
function markCanvasDocumentStale(docId: string, revision: number): void {
  const doc = state.doc?.id === docId ? state.doc : canvasDocCache.get(docId);
  if (!doc || (revision > 0 && doc.revision >= revision)) return;
  staleCanvasDocRevisions.set(docId, Math.max(staleCanvasDocRevisions.get(docId) || 0, revision));
}
function canvasDocumentNeedsRefresh(docId: string, doc: HcDocument | null): boolean {
  if (!doc) return true;
  const staleRevision = staleCanvasDocRevisions.get(docId);
  if (staleRevision === undefined) return false;
  if (staleRevision > 0 && doc.revision >= staleRevision) {
    staleCanvasDocRevisions.delete(docId);
    return false;
  }
  return true;
}
function evictCanvasDocument(docId: string): void {
  canvasDocCache.delete(docId);
  staleCanvasDocRevisions.delete(docId);
  const prefix = docId + ':';
  for (const key of canvasTabCache.keys()) if (key.startsWith(prefix)) canvasTabCache.delete(key);
  for (const key of openCanvasTabKeys) {
    if (!key.startsWith(prefix)) continue;
    openCanvasTabKeys.delete(key);
    closedCanvasTabKeys.add(key);
  }
}
async function refetchCanvasDocument(docId: string): Promise<HcDocument> {
  const result = await api<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(docId));
  noteCanvasDocumentFresh(result.doc);
  return result.doc;
}
const pageItemCache = new Map<string, PageItemCache>();
const htmlCursorCache = new Map<string, { left: number; top: number }>();
let htmlCursorCacheKey = '';
let remoteReloadTimer: ReturnType<typeof setTimeout> | undefined;
let reloadingDoc = false;
let pendingRemoteDocId = '';
let pendingRemoteRevision = 0;
let presenceRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let pagesRenderTimer: ReturnType<typeof setTimeout> | undefined;
let shapePicker: ShapePicker | null = null;
let svgComponentPicker: SvgComponentPicker | null = null;
let fileBrowser: FileBrowserController | null = null;
let componentsPanelController: ComponentsPanelController | null = null;
let extensionRuntime: ExtensionRuntime | null = null;
let kernelManager: KernelManager | null = null;
let terminalDock: TerminalDockController | null = null;
let presentInteractions: PresentInteractions | null = null;
let sliceTool: SliceTool | null = null;
let historyPanel: { render(): void } | null = null; let annotationsPanel: AnnotationsPanelHandle | null = null;
const state: UiState = {
  docs: [], doc: null, activePageId: null, activeBlockId: null, selectedBlockIds: [], editing: null,
  selectedHtmlId: null, iframeDoc: null, iframeElement: null,
  zoom: 1, panX: 0, panY: 0, fittedPageId: null,
  tab: 'inspector' as 'inspector' | 'layers' | 'agent' | 'proposals' | 'annotations', saveKind: 'idle', context: null, presence: [], masters: [],
  presenting: false, presentIndex: 0, sourceModalOpen: false,
  tool: 'select', showGrid: true, snap: true, spaceHeld: false, pendingInsert: null, pendingShape: null,
};
const pageTokenFor = (pageId: string): string => { const page = state.doc?.pages.find(item => item.id === pageId); return page ? pageContentToken(page) : ''; };
const saveExtensionPageData = createExtensionPageDataWriter({ getPage: pageId => state.doc?.pages.find(page => page.id === pageId) || null,
  applyOps: (ops, options) => applyOps(ops, { refreshArtboard: false, ...options }) });
const notebookReferences = createNotebookReferenceController({
  request: api, getKernelManager: () => kernelManager, getKernels: () => extensionContributions<KernelDescriptor>('kernels').map(item => item.contribution),
  getDocument: () => state.doc, getActivePageId: () => state.activePageId, newId: genId,
  selectPage, addPage: addPluginPage, addBlock, openDoc, openModal, closeModal, toast,
  flushSources: async () => { await fileBrowser?.flushActiveView(); await flushExtensionPage(); }, notifyCanvasTab: () => notifyCanvasTab(),
  openFile: (rootId, filePath) => fileBrowser ? fileBrowser.openFile(rootId, filePath) : Promise.reject(new Error('The workspace file browser is unavailable.')),
});
const hcanvasIntegration = installHcanvasIntegration({ request: api, getDocument: () => state.doc, getActivePageId: () => state.activePageId, getSelectedBlockIds: () => state.selectedBlockIds, toast, openModal, closeModal }); hcanvasIntegration.install();
if (!isHcanvasAgentUiEnabled()) { for (const id of ['agentBtn', 'sendSelectionToAgent']) { const button = document.getElementById(id); if (button) button.style.display = 'none'; } }
installHcanvasAgentRuntime({ getDocument: () => state.doc, getActivePageId: () => state.activePageId, getSelectedBlockIds: () => state.selectedBlockIds, session: windowSessionId, token: boot.token, request: api, selectBlocks: ids => setBlockSelection(ids, ids[ids.length - 1] || null), navigate: (docId, pageId) => openDoc(docId, pageId), openFile: (rootId, filePath) => fileBrowser ? fileBrowser.openFile(rootId, filePath) : Promise.reject(new Error('The workspace file browser is unavailable.')), openSettings: () => projectHub.openSettings(), flushSources: async () => { await fileBrowser?.flushActiveView(); await flushExtensionPage(); }, toast, onTaskSelection: (selection, target) => { void hcanvasIntegration.openSelection(selection, target); } });
document.getElementById('agentBtn')?.addEventListener('click', () => { void hcanvasIntegration.openCurrent(); });
const markdownPages = new MarkdownPageController({
  getPage: pageId => state.doc?.pages.find(page => page.id === pageId) || null,
  applyOps: (ops, options) => applyOps(ops, options),
  openSource: page => showMarkdownPageEditor({ page, pageToken: pageContentToken(page), openCodeModal, applyOps: (ops, options) => applyOps(ops, options) }),
});
const htmlSelectionEditor = createHtmlSelectionEditor({
  getIframe: () => state.iframeElement || document.querySelector<HTMLIFrameElement>('.html-page-surface iframe'),
  isEditing: () => Boolean(state.editing),
  getDocument: () => state.iframeDoc,
  canEdit: canEditHtmlText,
  startInline: startInlineTextEdit,
  enterEdit: pageId => enterHtmlEdit(pageId),
});
const formulaEditingContext = { getIframe: () => state.iframeElement, getEditing: () => state.editing, applyOps: (ops: Parameters<typeof applyOps>[0], options?: Parameters<typeof applyOps>[1]) => applyOps(ops, options), select: (element: Element) => selectHtmlElement(element), toast };

const canvasActionContext: CanvasActionContext = {
  getPage: activePage,
  getSelectedBlocks: selectedBlocks,
  getActiveBlock: activeBlock,
  getDocument: () => state.doc,
  applyOps: (ops, options) => applyOps(ops, options),
  cloneDocument: () => cloneJson(state.doc),
  artboard: () => el('artboard'),
  toast,
  newId: genId,
  select: (ids, primary) => setBlockSelection(ids, primary ?? null),
  prompt: (message, defaultValue) => window.prompt(message, defaultValue),
  saveProjectComponent: async component => { await api('/api/library/components', { method: 'POST', body: JSON.stringify({ id: component.id, name: component.name, blocks: component.blocks }) }); },
};function activePage(): HcPage | null {
  if (!state.doc) return null;
  return state.doc.pages.find(page => page.id === state.activePageId) ?? state.doc.pages[0] ?? null;
}
function activeBlock(): HcBlock | null {
  const page = activePage();
  return page?.blocks?.find(block => block.id === state.activeBlockId) ?? null;
}
function selectedBlocks(): HcBlock[] {
  const page = activePage();
  if (!page?.blocks?.length) return [];
  const ids = new Set(state.selectedBlockIds);
  return page.blocks.filter(block => ids.has(block.id));
}
function setBlockSelection(ids: string[], primaryId?: string | null): void {
  const page = activePage();
  const available = new Set((page?.blocks || []).map(block => block.id));
  const unique = [...new Set(ids)].filter(id => available.has(id));
  state.selectedBlockIds = unique;
  state.activeBlockId = primaryId && unique.includes(primaryId) ? primaryId : unique[unique.length - 1] ?? null;
  state.selectedHtmlId = null;
  document.querySelectorAll<HTMLElement>('.block-wrap').forEach(node => {
    node.classList.toggle('selected', unique.includes(node.dataset.blockId || ''));
  });
  refreshBlockSelectionDecorations();
  if (state.tab === 'layers') renderLayersPanel();
  else if (state.tab === 'components') componentsPanelController?.render();
  else renderInspector();
  renderTop();
  void syncActive(); document.dispatchEvent(new Event('hcanvas:canvas-selection-changed'));
}
function expandGroupSelection(block: HcBlock): string[] {
  const page = activePage();
  if (!page || !block.groupId) return [block.id];
  return (page.blocks || []).filter(item => item.groupId === block.groupId).map(item => item.id);
}
function docTitle(): string { return state.doc?.title || 'Untitled canvas'; }
function pageMetrics(page: HcPage): { width: number; height: number; content: { minX: number; minY: number; maxX: number; maxY: number } | null } {
  if (page.mode !== 'infinite') {
    return { width: page.width, height: page.height, content: null };
  }
  const blocks = page.blocks || [];
  if (!blocks.length) return { width: Math.max(3200, page.width), height: Math.max(2400, page.height), content: null };
  const minX = Math.min(...blocks.map(block => block.x));
  const minY = Math.min(...blocks.map(block => block.y));
  const maxX = Math.max(...blocks.map(block => block.x + block.w));
  const maxY = Math.max(...blocks.map(block => block.y + block.h));
  return {
    width: Math.max(3200, Math.ceil(maxX + 1600), page.width),
    height: Math.max(2400, Math.ceil(maxY + 1200), page.height),
    content: { minX, minY, maxX, maxY },
  };
}
function viewportWorldCenter(): { x: number; y: number } {
  const rect = el('viewport').getBoundingClientRect();
  return { x: (rect.width / 2 - state.panX) / state.zoom, y: (rect.height / 2 - state.panY) / state.zoom };
}
function snapCoordinate(value: number): number {
  return state.snap ? Math.round(value / 8) * 8 : Math.round(value);
}
function clampBlockPosition(page: HcPage, block: HcBlock, x: number, y: number): { x: number; y: number } {
  if (page.mode === 'infinite') return { x: snapCoordinate(x), y: snapCoordinate(y) };
  return {
    x: Math.max(0, Math.min(Math.max(0, page.width - block.w), snapCoordinate(x))),
    y: Math.max(0, Math.min(Math.max(0, page.height - block.h), snapCoordinate(y))),
  };
}
function toast(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  message = translatePhrase(message);
  const root = el('toastRoot');
  Array.from(root.children).find(item => item.textContent === message)?.remove();
  const node = document.createElement('div');
  node.className = 'toast ' + kind;
  node.setAttribute('role', 'status');
  node.textContent = message;
  root.appendChild(node);
  while (root.childElementCount > 3) root.firstElementChild?.remove();
  setTimeout(() => { node.style.opacity = '0'; node.style.transition = 'opacity .2s'; setTimeout(() => node.remove(), 220); }, 3200);
}
function setSaveStatus(message: string, kind: UiState['saveKind'] = 'idle'): void {
  state.saveKind = kind;
  const node = el('saveStatus');
  node.textContent = message;
  node.className = 'save-status' + (kind === 'saving' ? ' saving' : kind === 'error' ? ' error' : '');
}
function patchDocSummary(doc: HcDocument): void {
  if (isHcanvasSkillsDocId(doc.id)) return;
  const pendingProposals = doc.proposals.filter(proposal => proposal.status === 'pending').length;
  const index = state.docs.findIndex(summary => summary.id === doc.id);
  const summary: DocSummary = { id: doc.id, title: doc.title, revision: doc.revision, pages: doc.pages.length, updatedAt: doc.updatedAt, pendingProposals };
  if (index >= 0) state.docs[index] = summary;
  else state.docs.unshift(summary);
}
async function loadDocs(): Promise<void> {
  const result = await api<{ docs: DocSummary[] }>('/api/docs');
  state.docs = result.docs || [];
}
async function duplicateDocs(ids: string[]): Promise<void> {
  const unique = [...new Set(ids)];
  if (!unique.length) return;
  try {
    let last: HcDocument | null = null;
    for (const docId of unique) {
      const result = await api<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(docId) + '/duplicate', { method: 'POST' });
      last = result.doc;
    }
    await loadDocs();
    if (last) await openDoc(last.id);
    else renderDocs();
    toast(unique.length === 1 ? 'Canvas duplicated' : unique.length + ' canvases duplicated', 'success');
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error');
  }
}
async function deleteDocs(ids: string[]): Promise<void> {
  const unique = [...new Set(ids)].filter(id => state.docs.some(doc => doc.id === id));
  if (!unique.length) return;
  const activeId = state.doc?.id;
  const wasActive = Boolean(activeId && unique.includes(activeId));
  const syncWarning = boot.syncHint
    ? (getLanguage() === 'zh'
      ? '此工作区位于 ' + boot.syncHint + ' 同步目录中。Hcanvas 会直接删除本地文件，但同步盘仍可能从云端恢复已删除的文档。要彻底删除云端副本，请暂停同步、将工作区排除出同步目录，或在云盘中删除。'
      : 'This workspace is inside ' + boot.syncHint + '. Hcanvas unlinks the local file directly, but the sync client may still restore a cloud copy. To remove it completely, pause sync, exclude the workspace, or delete it in the cloud drive.')
    : '';
  const ok = await confirmDialog((unique.length === 1 ? 'Delete this canvas?' : 'Delete ' + unique.length + ' canvases?') + (syncWarning ? ' ' + syncWarning : ''));
  if (!ok) return;
  try {
    for (const docId of unique) await api('/api/docs/' + encodeURIComponent(docId), { method: 'DELETE' });
    await loadDocs();
    if (wasActive) {
      const next = state.docs[0];
      if (next) await openDoc(next.id);
      else {
        state.doc = null;
        state.activePageId = null;
        state.activeBlockId = null;
        state.selectedBlockIds = [];
        renderAll();
      }
    } else renderDocs();
    toast(unique.length === 1 ? 'Canvas deleted' : unique.length + ' canvases deleted', 'success');
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error');
  }
}
async function loadMasters(): Promise<void> {
  try {
    const result = await api<{ masters: MasterSummary[] }>('/api/masters');
    state.masters = result.masters || [];
  } catch { /* masters are optional */ }
}
function stopPageScopes(pages: readonly HcPage[]): void {
  for (const page of pages) void kernelManager?.stopScope({ kind: 'page', key: page.id });
}

function reconcileDocumentPages(previous: HcDocument | null, next: HcDocument): void {
  if (previous && previous.id === next.id) {
    const remaining = new Set(next.pages.map(page => page.id));
    stopPageScopes(previous.pages.filter(page => !remaining.has(page.id)));
  }
  fileBrowser?.reconcileCanvasTabs(next.id, next.pages.map(page => page.id));
}
function captureCurrentCanvasState(): void {
  if (!state.doc || !state.activePageId) return;
  const key = canvasTabCacheKey(state.doc.id, state.activePageId);
  if (!openCanvasTabKeys.has(key)) return;
  noteCanvasDocumentFresh(state.doc);
  canvasTabCache.set(key, captureCanvasViewState(state, undoStack, redoStack, Date.now()));
}
async function restoreCanvasTabState(docId: string, pageId: string): Promise<boolean> {
  const restoreVersion = ++canvasRestoreVersion;
  const key = canvasTabCacheKey(docId, pageId);
  const entry = canvasTabCache.get(key);
  if (!entry) return false;
  let doc = state.doc?.id === docId ? state.doc : canvasDocCache.get(docId) || null;
  const expired = Date.now() - entry.lastActiveAt >= CANVAS_TAB_CACHE_TTL_MS;
  if (expired || canvasDocumentNeedsRefresh(docId, doc) || !doc?.pages.some(page => page.id === pageId)) {
    try { doc = await refetchCanvasDocument(docId); }
    catch { return false; }
    if (restoreVersion !== canvasRestoreVersion || !openCanvasTabKeys.has(key)) return true;
  }
  if (!doc.pages.some(page => page.id === pageId)) {
    canvasTabCache.delete(key);
    return false;
  }
  // Returning from a file/view tab does not necessarily replace the canvas DOM.
  // Keep the live state (including focused extension pages) when it is already
  // the requested canvas tab.
  if (state.doc?.id === docId && state.activePageId === pageId) {
    entry.lastActiveAt = Date.now();
    return true;
  }
  const previousDoc = state.doc?.id === docId ? state.doc : canvasDocCache.get(docId) || null;
  state.doc = doc;
  noteCanvasDocumentFresh(doc);
  if (previousDoc && previousDoc !== doc) reconcileDocumentPages(previousDoc, doc);
  state.activePageId = pageId;
  const history = applyCanvasViewState(state, entry, pageId);
  undoStack = history.undoStack;
  redoStack = history.redoStack;
  entry.lastActiveAt = Date.now();
  if (doc.pages.find(page => page.id === pageId)?.mode === 'extension') invalidateExtensionPage();
  patchDocSummary(doc);
  renderAll();
  notifyCanvasTab(false);
  void syncActive();
  return true;
}

async function openDoc(docId: string, pageId?: string, reopenTab = true): Promise<void> {
  canvasRestoreVersion += 1;
  await flushPendingHtmlEdit();
  captureCurrentCanvasState();
  await flushExtensionPage();
  const result = { doc: await refetchCanvasDocument(docId) };
  const previousDoc = state.doc;
  state.doc = result.doc;
  state.activePageId = pageId && result.doc.pages.some(page => page.id === pageId) ? pageId : result.doc.pages[0]?.id || null;
  if (result.doc.pages.find(page => page.id === state.activePageId)?.mode === 'extension') invalidateExtensionPage();
  resetCanvasViewState(state);
  undoStack = [];
  redoStack = [];
  reconcileDocumentPages(previousDoc, result.doc);
  patchDocSummary(result.doc);
  renderAll();
  notifyCanvasTab(reopenTab);
  if (docId !== HCANVAS_SKILLS_GLOBAL_DOC_ID) void syncActive();
}
async function initialize(): Promise<void> {
  installColorPickers();
  bindStaticActions();
  installPluginIframeBridge(() => activePage());
  const pluginLoad = await loadExternalPlugins(api);
  if (pluginLoad.errors.length) console.warn('hcanvas plugins:', pluginLoad.errors);
  const extensionCatalog = await loadExtensionCatalog(api);
  if (extensionCatalog.errors.length) console.warn('hcanvas extensions:', extensionCatalog.errors);
  try {
    const context = await api<Record<string, unknown> & { active?: { docId?: string; pageId?: string }; docs?: DocSummary[]; presence?: PresenceEntry[] }>('/api/state');
    state.context = context;
    state.docs = context.docs || [];
    state.presence = context.presence || [];
    const activeId = context.active?.docId || state.docs[0]?.id;
    await loadMasters();
    if (activeId) await openDoc(activeId, context.active?.pageId);
    else renderAll();
    connectEvents();
    hideAppBoot();
  } catch (error) {
    hideAppBoot();
    toast(error instanceof Error ? error.message : String(error), 'error');
    setSaveStatus('Offline', 'error');
  }
  window.addEventListener('message', event => {
    const data = event.data as { type?: string; key?: string } | null;
    if (!data || data.type !== 'hcanvas:present-key' || !state.presenting) return;
    const frame = document.querySelector<HTMLIFrameElement>('#presentPage iframe');
    if (!frame || event.source !== frame.contentWindow) return;
    if (data.key === 'Escape') closePresent();
    else if (data.key === 'ArrowRight' || data.key === 'PageDown') nextPresent(1);
    else if (data.key === 'ArrowLeft' || data.key === 'PageUp') nextPresent(-1);
    else if (data.key === 'l' || data.key === 'L') presentInteractions?.toggleLaser();
  });
  const title = el<HTMLInputElement>('docTitle');
  title.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); title.blur(); }
  });
  title.addEventListener('blur', () => { if (state.doc && title.value.trim() && title.value.trim() !== state.doc.title) void renameDocument(title.value.trim()); });
  window.addEventListener('resize', () => { if (state.presenting) fitPresentPage(); });
  window.addEventListener('keydown', handleGlobalKeydown);
  window.addEventListener('keydown', event => {
    if (event.code !== 'Space') return;
    const target = event.target as HTMLElement;
    if (target.matches('input, textarea, [contenteditable="true"], select') || target.closest('.cm-editor')) return;
    state.spaceHeld = true;
    el('viewport').classList.add('tool-hand');
    event.preventDefault();
  });
  window.addEventListener('keyup', event => {
    if (event.code !== 'Space') return;
    state.spaceHeld = false;
    if (state.tool !== 'hand') el('viewport').classList.remove('tool-hand');
  });
  window.addEventListener('beforeunload', () => { kernelManager?.dispose(); terminalDock?.dispose(); if (state.doc) void syncActive(); });
  if (new URLSearchParams(window.location.search).get('hub') === '1') void openProjectHub();
  window.addEventListener('hcanvas:open-doc-notes', event => {
    const detail = (event as CustomEvent<{ docId: string; title: string }>).detail;
    if (!detail?.docId) return;
    const tab = createDocumentNotesTab({
      docId: detail.docId,
      title: detail.title,
      request: api,
      toast,
      copyText: (text, message) => copyText(text, message),
      workspace: boot.workspace,
    });
    fileBrowser?.openViewTab(tab);
  });
}
const DEFAULT_VECTOR_STROKE = '#1f2430';
const DEFAULT_VECTOR_STROKE_WIDTH = 2;
function viewportToWorldPoint(clientX: number, clientY: number): { x: number; y: number } {
  const rect = el('viewport').getBoundingClientRect();
  return { x: (clientX - rect.left - state.panX) / state.zoom, y: (clientY - rect.top - state.panY) / state.zoom };
}
function blockAtPoint(clientX: number, clientY: number): HcBlock | null {
  const element = document.elementFromPoint(clientX, clientY) as Element | null;
  const wrap = element?.closest('.block-wrap[data-block-id]') as HTMLElement | null;
  const blockId = wrap?.dataset.blockId;
  if (!blockId) return null;
  return activePage()?.blocks?.find(block => block.id === blockId) || null;
}
function beginErase(event: PointerEvent): void {
  const page = activePage();
  if (!page || (page.mode !== 'infinite' && page.mode !== 'canvas')) return;
  const viewport = el('viewport');
  const erased = new Set<string>();
  let pending: { x: number; y: number } | null = null;
  let busy = false;
  const eraseAt = async (clientX: number, clientY: number): Promise<void> => {
    if (busy) { pending = { x: clientX, y: clientY }; return; }
    busy = true;
    let point: { x: number; y: number } | null = { x: clientX, y: clientY };
    while (point) {
      const block = blockAtPoint(point.x, point.y);
      if (block && !erased.has(block.id)) {
        erased.add(block.id);
        state.activeBlockId = state.activeBlockId === block.id ? null : state.activeBlockId;
        await applyOps([{ op: 'delete_block', pageId: page.id, blockId: block.id } as HcOp], { refreshArtboard: true });
      }
      point = pending;
      pending = null;
    }
    busy = false;
  };
  viewport.classList.add('erasing');
  try { viewport.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  const move = (moveEvent: PointerEvent): void => { if (moveEvent.buttons & 1) void eraseAt(moveEvent.clientX, moveEvent.clientY); };
  const up = (): void => {
    viewport.classList.remove('erasing');
    viewport.removeEventListener('pointermove', move);
    viewport.removeEventListener('pointerup', up);
    try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    renderInspector();
  };
  void eraseAt(event.clientX, event.clientY);
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', up);
}
function beginShapeDraw(startEvent: PointerEvent): void {
  const page = activePage();
  if (!page || (page.mode !== 'infinite' && page.mode !== 'canvas')) return;
  const shape = state.pendingShape || 'rect';
  const viewport = el('viewport');
  const artboard = el('artboard');
  const preview = document.createElement('div');
  preview.className = 'shape-draw-preview';
  preview.innerHTML = shapeSvgMarkup({ shape, style: { fill: '#f3e8ff', stroke: '#a855f7', strokeWidth: 1, radius: 16 } });
  artboard.appendChild(preview);
  const pointForEvent = (event: PointerEvent): { x: number; y: number } => {
    const point = viewportToWorldPoint(event.clientX, event.clientY);
    const x = snapCoordinate(point.x);
    const y = snapCoordinate(point.y);
    return page.mode === 'canvas'
      ? { x: Math.max(0, Math.min(page.width, x)), y: Math.max(0, Math.min(page.height, y)) }
      : { x, y };
  };
  const start = pointForEvent(startEvent);
  let current = { ...start, square: startEvent.shiftKey, fromCenter: startEvent.altKey };
  let bounds: HcDragBounds;
  const updateBounds = (): void => {
    const next = shapeDragBounds(start, current, {
      square: current.square,
      fromCenter: current.fromCenter,
      defaultWidth: shape === 'frame' ? 480 : 240,
      defaultHeight: shape === 'frame' ? 320 : 160,
    });
    bounds = {
      x: snapCoordinate(next.x),
      y: snapCoordinate(next.y),
      w: Math.max(2, snapCoordinate(next.w)),
      h: Math.max(2, snapCoordinate(next.h)),
    };
  };
  const paint = (): void => {
    preview.style.left = bounds.x + 'px';
    preview.style.top = bounds.y + 'px';
    preview.style.width = bounds.w + 'px';
    preview.style.height = bounds.h + 'px';
  };
  updateBounds();
  paint();
  let frame = 0;
  const schedulePaint = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; paint(); });
  };
  const move = (event: PointerEvent): void => {
    current = { ...pointForEvent(event), square: event.shiftKey, fromCenter: event.altKey };
    updateBounds();
    schedulePaint();
  };
  const cleanup = (): void => {
    if (frame) cancelAnimationFrame(frame);
    viewport.removeEventListener('pointermove', move);
    viewport.removeEventListener('pointerup', up);
    viewport.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', escape, true);
    try { viewport.releasePointerCapture(startEvent.pointerId); } catch { /* ignore */ }
    viewport.classList.remove('drawing-shape');
    preview.remove();
    state.pendingInsert = null;
    state.pendingShape = null;
    renderToolbarState();
  };
  const cancel = (): void => cleanup();
  const escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cleanup();
  };
  const up = (event: PointerEvent): void => {
    move(event);
    updateBounds();
    cleanup();
    const block: HcBlock = {
      id: genId('block'),
      type: 'shape',
      shape,
      ...bounds,
      z: Math.max(0, ...(page.blocks || []).map(item => item.z)) + 1,
      name: listHcShapes().find(item => item.id === shape)?.label || 'Shape', layerId: activeLayerId(page),
      style: { fill: '#f3e8ff', stroke: '#a855f7', strokeWidth: 1, radius: 16 },
    };
    void applyOps([{ op: 'add_block', pageId: page.id, block }], { refreshArtboard: true }).then(result => {
      if (result) setBlockSelection([block.id], block.id);
    });
  };
  viewport.classList.add('drawing-shape');
  try { viewport.setPointerCapture(startEvent.pointerId); } catch { /* ignore */ }
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', up);
  viewport.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', escape, true);
}
function beginVectorDraw(startEvent: PointerEvent): void {
  const page = activePage();
  if (!page || page.mode !== 'infinite') return;
  const viewport = el('viewport');
  const artboard = el('artboard');
  const tool = state.tool === 'pen' ? 'freehand' : 'arrow';
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'vector-draw-preview');
  svg.setAttribute('width', '100%');
  svg.setAttribute('height', '100%');
  const vector = document.createElementNS('http://www.w3.org/2000/svg', tool === 'freehand' ? 'polyline' : 'line');
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  vector.setAttribute('fill', 'none');
  vector.setAttribute('stroke', DEFAULT_VECTOR_STROKE);
  vector.setAttribute('stroke-width', String(DEFAULT_VECTOR_STROKE_WIDTH));
  vector.setAttribute('stroke-linecap', 'round');
  vector.setAttribute('stroke-linejoin', 'round');
  head.setAttribute('fill', DEFAULT_VECTOR_STROKE);
  svg.appendChild(vector);
  if (tool === 'arrow') svg.appendChild(head);
  artboard.appendChild(svg);
  const points: Array<{ x: number; y: number }> = [viewportToWorldPoint(startEvent.clientX, startEvent.clientY)];
  const paint = (): void => {
    if (tool === 'freehand') {
      vector.setAttribute('points', points.map(point => point.x + ',' + point.y).join(' '));
      return;
    }
    const start = points[0]!;
    const end = points[points.length - 1]!;
    vector.setAttribute('x1', String(start.x)); vector.setAttribute('y1', String(start.y));
    vector.setAttribute('x2', String(end.x)); vector.setAttribute('y2', String(end.y));
    const length = Math.hypot(end.x - start.x, end.y - start.y);
    if (length > 2) {
      const size = Math.min(16, Math.max(6, length * 0.22));
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const left = { x: end.x - size * Math.cos(angle - Math.PI / 6), y: end.y - size * Math.sin(angle - Math.PI / 6) };
      const right = { x: end.x - size * Math.cos(angle + Math.PI / 6), y: end.y - size * Math.sin(angle + Math.PI / 6) };
      head.setAttribute('points', end.x + ',' + end.y + ' ' + left.x + ',' + left.y + ' ' + right.x + ',' + right.y);
    } else head.setAttribute('points', '');
  };
  let frame = 0;
  const schedulePaint = (): void => {
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; paint(); });
  };
  const collect = (event: PointerEvent): void => {
    const coalesced = tool === 'freehand' && typeof event.getCoalescedEvents === 'function' ? event.getCoalescedEvents() : [];
    const samples = coalesced.length ? coalesced : [event];
    for (const sample of samples) {
      let point = viewportToWorldPoint(sample.clientX, sample.clientY);
      if (tool === 'arrow') {
        if (event.shiftKey) point = constrainLinePoint(points[0]!, point);
        points.splice(1, points.length, point);
      } else {
        const previous = points[points.length - 1]!;
        if (Math.hypot(point.x - previous.x, point.y - previous.y) >= 1.25 / state.zoom && points.length < 5000) points.push(point);
      }
    }
    schedulePaint();
  };
  const cleanup = (): void => {
    if (frame) cancelAnimationFrame(frame);
    viewport.classList.remove('drawing-vector');
    viewport.removeEventListener('pointermove', move);
    viewport.removeEventListener('pointerup', up);
    viewport.removeEventListener('pointercancel', cancel);
    window.removeEventListener('keydown', escape, true);
    try { viewport.releasePointerCapture(startEvent.pointerId); } catch { /* ignore */ }
    svg.remove();
  };
  const cancel = (): void => cleanup();
  const escape = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    cleanup();
  };
  const move = (event: PointerEvent): void => collect(event);
  const up = (event: PointerEvent): void => {
    collect(event);
    cleanup();
    if (points.length < 2 || (tool === 'arrow' && Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y) < 2)) return;
    const xs = points.map(point => point.x);
    const ys = points.map(point => point.y);
    const padding = tool === 'arrow' ? 18 : DEFAULT_VECTOR_STROKE_WIDTH + 4;
    const originX = Math.round(Math.min(...xs) - padding);
    const originY = Math.round(Math.min(...ys) - padding);
    const maxX = Math.max(...xs) + padding;
    const maxY = Math.max(...ys) + padding;
    const block: HcBlock = {
      id: genId('block'), type: tool, x: originX, y: originY,
      w: Math.max(8, Math.round(maxX - originX)), h: Math.max(8, Math.round(maxY - originY)),
      z: Math.max(0, ...(page.blocks || []).map(item => item.z)) + 1,
      name: tool === 'freehand' ? 'Freehand' : 'Arrow',
      ...(tool === 'arrow' ? { connectorRoute: 'orthogonal' as const } : {}),
      points: points.map(point => ({ x: point.x - originX, y: point.y - originY })),
      arrowhead: tool === 'arrow' ? 'arrow' : undefined,
      style: { stroke: DEFAULT_VECTOR_STROKE, strokeWidth: DEFAULT_VECTOR_STROKE_WIDTH },
    };
    if (tool === 'arrow') {
      const start = points[0]!;
      const end = points[points.length - 1]!;
      const startTarget = findBindingTarget(page.blocks || [], start.x, start.y, { padding: 18 });
      const endTarget = findBindingTarget(page.blocks || [], end.x, end.y, { padding: 18 });
      block.startBinding = startTarget?.id ?? null;
      block.endBinding = endTarget?.id ?? null;
      const geometry = boundArrowGeometry(block, page.blocks || []);
      if (geometry) {
        block.x = geometry.x; block.y = geometry.y; block.w = geometry.w; block.h = geometry.h; block.points = geometry.points;
        if (geometry.clearStart) block.startBinding = null;
        if (geometry.clearEnd) block.endBinding = null;
      }
    }
    void applyOps([{ op: 'add_block', pageId: page.id, block } as HcOp], { refreshArtboard: true }).then(result => {
      if (result) setBlockSelection([block.id], block.id);
    });
  };
  paint();
  viewport.classList.add('drawing-vector');
  try { viewport.setPointerCapture(startEvent.pointerId); } catch { /* ignore */ }
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', up);
  viewport.addEventListener('pointercancel', cancel);
  window.addEventListener('keydown', escape, true);
}
function beginMarquee(event: PointerEvent): void {
  const page = activePage();
  if (!page || (page.mode !== 'infinite' && page.mode !== 'canvas')) return;
  const viewport = el('viewport');
  const box = document.createElement('div');
  box.className = 'marquee-box';
  viewport.appendChild(box);
  const start = { x: event.clientX, y: event.clientY };
  let moved = false;
  const updateBox = (clientX: number, clientY: number): void => {
    const rect = viewport.getBoundingClientRect();
    const left = Math.min(start.x, clientX) - rect.left;
    const top = Math.min(start.y, clientY) - rect.top;
    box.style.left = left + 'px'; box.style.top = top + 'px';
    box.style.width = Math.abs(clientX - start.x) + 'px'; box.style.height = Math.abs(clientY - start.y) + 'px';
  };
  updateBox(start.x, start.y);
  try { viewport.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  const move = (moveEvent: PointerEvent): void => {
    if (Math.abs(moveEvent.clientX - start.x) > 3 || Math.abs(moveEvent.clientY - start.y) > 3) moved = true;
    updateBox(moveEvent.clientX, moveEvent.clientY);
  };
  const up = (upEvent: PointerEvent): void => {
    viewport.removeEventListener('pointermove', move);
    viewport.removeEventListener('pointerup', up);
    try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    box.remove();
    if (!moved) { setBlockSelection([]); return; }
    const a = viewportToWorldPoint(start.x, start.y);
    const b = viewportToWorldPoint(upEvent.clientX, upEvent.clientY);
    const minX = Math.min(a.x, b.x); const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y); const maxY = Math.max(a.y, b.y);
    const hits = (page.blocks || []).filter(block => block.x + block.w >= minX && block.x <= maxX && block.y + block.h >= minY && block.y <= maxY);
    const ids = new Set<string>();
    for (const block of hits) for (const id of expandGroupSelection(block)) ids.add(id);
    if (upEvent.shiftKey || upEvent.ctrlKey || upEvent.metaKey) for (const id of state.selectedBlockIds) ids.add(id);
    setBlockSelection([...ids], hits[hits.length - 1]?.id ?? null);
  };
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', up);
}

function bindStaticActions(): void {
  initSidebarLayout();
  componentsPanelController = createComponentsPanel(el('componentsPanel'), {
    getDoc: () => state.doc,
    getPage: activePage,
    getSelectedIds: () => state.selectedBlockIds,
    select: id => { setBlockSelection([id], id); state.tab = 'inspector'; renderInspector(); },
    addSvg: () => addBlock('svg', { name: 'SVG graphic' }),
    duplicate: async id => { setBlockSelection([id], id); await duplicateActiveBlock(); },
    rename: async (id, name) => { const page = activePage(); if (page) await applyOps([{ op: 'update_block', pageId: page.id, blockId: id, patch: { name } }], { refreshArtboard: false }); },
    export: id => { setBlockSelection([id], id); return exportSelectedComponentPack(); },
    remove: async id => {
      const page = activePage();
      const block = page?.blocks?.find(item => item.id === id);
      if (!page || !block) return;
      const descendants = expandSelectionWithFrameDescendants(page.blocks || [], [block]);
      await applyOps(descendants.map(item => ({ op: 'delete_block', pageId: page.id, blockId: item.id } as HcOp)), { refreshArtboard: true });
      setBlockSelection([]);
    },
    importPack: (pack, values) => importComponentPack(pack, values),
    request: api,
    openHadamard: async () => { if (window.hcanvasDesktop?.openHadamard) await hcanvasIntegration.openCurrent(); },
    setComponentFolders: async folders => { const page = activePage(); if (page) await applyOps([{ op: 'update_page', pageId: page.id, patch: { componentFolders: folders } } as HcOp], { refreshArtboard: false }); },
    exportFolder: async folderId => {
      const doc = state.doc; const page = activePage(); if (!doc || !page) return;
      try {
        const result = await api<{ pack: HcComponentPack; filename: string }>('/api/component-pack/export', { method: 'POST', body: JSON.stringify({ docId: doc.id, pageId: page.id, folderId }) });
        downloadComponentPack(result.pack, result.filename);
        toast('Component folder pack exported', 'success');
      } catch (error) { toast(error instanceof Error ? error.message : String(error), 'error'); }
    },
    prompt: (title, defaultValue, inputLabel) => promptDialog(title, defaultValue, inputLabel),
    confirm: message => confirmDialog(message),
    toast,
  });
  shapePicker = createShapePicker({ onChoose: shape => { state.pendingShape = shape; requestInsert('shape'); } });
  svgComponentPicker = createSvgComponentPicker({
    request: api,
    confirm: message => confirmDialog(message),
    toast,
    insert: preset => addBlock('svg', { name: preset.name, w: preset.width, h: preset.height, data: { title: preset.name, background: 'transparent', svg: preset.svg } }),
    onChanged: () => renderInspector(),
    onExport: async (preset, scope) => {
      const result = await api<{ pack: HcComponentPack; filename?: string }>('/api/component-pack/from-preset', { method: 'POST', body: JSON.stringify({ scope, id: preset.id }) });
      downloadComponentPack(result.pack, result.filename);
      toast('Component pack exported', 'success');
    },
  });
  createHtmlInsertFlyout(el('htmlInsertBtn'), htmlEditingContext(), presetId => { void insertHtmlPreset(presetId, htmlEditingContext()); });
  installImageInsert({
    getPage: activePage,
    getPoint: viewportToWorldPoint,
    getCenter: viewportWorldCenter,
    addImage: (src, alt, w, h, point) => addBlock('image', { src, alt, w, h }, point),
    onPasteText: text => {
      const blocks = text ? parseBlocksFromClipboard(text) : null;
      if (blocks?.length) { void pasteBlock(text); return true; }
      if (!text && clipboardBlocks.length) { void pasteBlock(); return true; }
      return false;
    },
    toast,
  });
  el('newDocMini').addEventListener('click', () => openNewDocModal());
  el('projectMenuBtn').addEventListener('click', event => { event.stopPropagation(); void openProjectHub(); });
  el('openProjectFolderBtn').addEventListener('click', () => { void revealProjectFolder(undefined, 'project'); });
  qs<HTMLButtonElement>('#hubRefreshBtn')?.addEventListener('click', () => { void renderProjectHub(); });
  qs<HTMLButtonElement>('#hubNewProjectBtn')?.addEventListener('click', () => {
    if (window.hcanvasDesktop) void window.hcanvasDesktop.chooseProject();
    else projectHub.showBrowserProjectHelp();
  });
  el('workspacePath').addEventListener('click', () => { void openWorkspaceModal(); });
  el('addPageMini').addEventListener('click', () => openAddPageModal());
  bindSidebarSections();
  let pendingSidebarDocOpen: { docId: string; promise: Promise<boolean> } | null = null;
  const openDocFromSidebar = (docId: string): Promise<boolean> => {
    if (state.doc?.id === docId) return Promise.resolve(true);
    if (pendingSidebarDocOpen?.docId === docId) return pendingSidebarDocOpen.promise;
    const promise = openDoc(docId).then(() => true).catch(error => {
      toast(error instanceof Error ? error.message : String(error), 'error');
      return false;
    });
    pendingSidebarDocOpen = { docId, promise };
    void promise.then(() => { if (pendingSidebarDocOpen?.promise === promise) pendingSidebarDocOpen = null; });
    return promise;
  };
  el('docsList').addEventListener('click', event => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.doc-item[data-doc-id]');
    const docId = item?.dataset.docId;
    if (docId) void openDocFromSidebar(docId);
  });
  el('docsList').addEventListener('dblclick', async event => {
    const item = (event.target as HTMLElement).closest<HTMLElement>('.doc-item[data-doc-id]');
    const docId = item?.dataset.docId;
    if (!docId) return;
    event.preventDefault();
    if (await openDocFromSidebar(docId)) qs<HTMLButtonElement>('[data-sidebar-target="pages"]')?.click();
  });
  installPageListInteractions({ root: el('pagesList'), onReorder: (pageId, index) => movePageToIndex(pageId, index) });
  installListSelection({
    root: el('pagesList'),
    rowSelector: '.page-item[data-page-id]',
    idOf: row => row.dataset.pageId || '',
    noun: 'page',
    orderRows: rows => rows.sort((a, b) => Number(a.style.order) - Number(b.style.order)),
    onDuplicate: ids => { void duplicatePages(ids); },
    onDelete: ids => { void deletePages(ids); },
    canDelete: ids => (state.doc?.pages.length || 0) > ids.length,
    menuActions: ids => {
      const doc = state.doc;
      if (!doc) return [];
      const pages = ids.map(id => doc.pages.find(item => item.id === id)).filter((page): page is HcPage => Boolean(page));
      if (!pages.length) return [];
      const actions = pageAgentIdMenuActions(doc, pages, (text, message) => { void copyText(text, message); }, boot.workspace);
      if (pages.length === 1 && pages[0]!.markdown !== undefined) actions.push({ label: translatePhrase('Edit Markdown source'), action: () => { void markdownPages.openSource(pages[0]!.id); } });
      return actions;
    },
  });
  installListSelection({
    root: el('docsList'),
    rowSelector: '.doc-item[data-doc-id]',
    idOf: row => row.dataset.docId || '',
    noun: 'canvas',
    onDuplicate: ids => { void duplicateDocs(ids); },
    onDelete: ids => { void deleteDocs(ids); },
    menuActions: ids => canvasAgentIdMenuActions(ids, (text, message) => { void copyText(text, message); }, boot.workspace),
  });
  installPluginSidebar({ request: api, openModal: html => openModal(html), closeModal: () => closeModal(), confirm: message => confirmDialog(message), toast, reload: () => loadExternalPlugins(api), onChanged: () => renderInspector() });
  installCoreCommands({
    openAddPageModal: () => openAddPageModal(),
    openProjectHub: () => openProjectHub(),
    openPresent: () => openPresent(),
    openWorkspaceModal: () => openWorkspaceModal(),
    exportCurrent: (format, options) => exportCurrent(format, options),
    reloadPlugins: async () => { await loadExternalPlugins(api); renderInspector(); },
  });
  installNotebookTableActions(toast);
  fileBrowser = installFileBrowser({
    mount: el('filesPanel'), tabs: el('workspaceTabs'), viewport: el('viewport'),
    request: api, toast, chooseDirectory: () => window.hcanvasDesktop?.chooseDirectory?.() ?? null,
    serveUrl: (rootId, filePath) => '/api/files/raw/' + encodeURIComponent(rootId) + '/' + encodeURIComponent(boot.token) + '/' + filePath.split('/').map(encodeURIComponent).join('/'),
    canvasLabel: () => activePage()?.name || state.doc?.title || 'Canvas',
    onShowCanvas: () => { renderArtboard(); },
    openCanvas: (docId, pageId) => { void openDoc(docId, pageId); },
    restoreCanvasTab: (docId, pageId) => restoreCanvasTabState(docId, pageId),
    onCanvasTabLeave: async () => { await flushPendingHtmlEdit(); await flushExtensionPage(); captureCurrentCanvasState(); },
    resolveCustomViewer: input => extensionRuntime?.resolveCustomViewer(input) ?? false,
    onCanvasTabClosed: (docId, pageId, remainingForDocument) => {
      const key = canvasTabCacheKey(docId, pageId);
      openCanvasTabKeys.delete(key);
      closedCanvasTabKeys.add(key);
      canvasTabCache.delete(canvasTabCacheKey(docId, pageId));
      if (remainingForDocument === 0 || !hasOpenCanvasDocument(docId)) evictCanvasDocument(docId);
      void kernelManager?.stopScope({ kind: 'page', key: pageId });
    },
    onFileClosed: (rootId, filePath) => { void kernelManager?.stopScope({ kind: 'file', key: rootId + ':' + filePath }); },
    revealInFolder: async (rootId, filePath) => {
      if (!window.hcanvasDesktop?.revealInFolder) {
        toast('Reveal in folder is only available in the desktop app.', 'info');
        return;
      }
      try {
        await window.hcanvasDesktop.revealInFolder(rootId, filePath);
        toast(translatePhrase('Opened the folder location'), 'success');
      } catch (error) {
        toast(error instanceof Error ? error.message : String(error), 'error');
      }
    },
  });
  extensionRuntime = installExtensionRuntime({
    request: api,
    toast,
    openViewTab: tab => { fileBrowser?.openViewTab(tab); },
    getLanguage: () => boot.language === 'zh' ? 'zh' : 'en',
    getWorkspaceRootId: () => 'root_default',
    applyPageData: saveExtensionPageData,
    getPageToken: pageTokenFor,
  });
  installCommandPalette({
    openModal: html => openModal(html),
    closeModal: () => closeModal(),
    toast,
    openExtensionView: viewId => extensionRuntime?.openView(viewId) ?? false,
  });
  kernelManager = createKernelManager({ request: api, token: () => boot.token, connectOnInit: true });
  terminalDock = createTerminalDock({ request: api, token: () => boot.token, toast });
  installExecCells({
    kernelManager,
    getKernels: () => extensionContributions<KernelDescriptor>('kernels').map(item => item.contribution),
    getDocId: () => state.doc?.id || '',
    request: api,
    patchData: async (pageId, blockId, data) => {
      const result = await applyOps([{ op: 'update_block', pageId, blockId, patch: { data } } as HcOp], { refreshArtboard: true });
      return Boolean(result);
    },
    openEditor: (pageId, blockId) => openSourceEditor({ pageId, blockId }),
    toast,
  });
  installExtensionPage({ viewport: () => el('viewport'), runtime: () => extensionRuntime });
  registerBuiltinViewer('hcanvas.notebook', createNotebookViewer({
    request: api, getKernelManager: () => kernelManager, getKernels: () => extensionContributions<KernelDescriptor>('kernels').map(item => item.contribution), getKernelChoices: listNotebookKernelChoices,
    manageKernels: () => { void openExtensionManager({ request: api, openModal, closeModal, confirm: confirmDialog, toast }); }, getDocumentId: () => state.doc?.id || '', getDocument: () => state.doc, windowSessionId, workspace: boot.workspace, addToCanvas: notebookReferences.addToCanvas, notifyCellChange: notebookReferences.notifyCellChange, consumeFocusCell: notebookReferences.consumeFocusCell,
    savePageData: saveExtensionPageData,
    getPageToken: pageTokenFor,
    renamePage: async (pageId, name) => {
      const trimmed = name.trim();
      if (!trimmed || !state.doc?.pages.some(page => page.id === pageId)) return false;
      const result = await applyOps([{ op: 'update_page', pageId, patch: { name: trimmed } }], { refreshArtboard: false });
      if (result) setSaveStatus('Renamed', 'saved');
      return Boolean(result);
    },
    toast,
  }));
  commandRegistry.register({ id: 'page.addExtension', title: 'Page: Add extension page', category: 'Page', handler: () => openAddExtensionPageModal() });
  commandRegistry.register({ id: 'terminal.toggle', title: 'Terminal: Toggle terminal panel', category: 'Terminal', handler: () => terminalDock?.toggle() });
  commandRegistry.register({ id: 'tools.run', title: 'Tools: Run a contributed tool', category: 'Tools', handler: () => { void openToolRunner(); } });
  commandRegistry.register({ id: 'cell.insert', title: 'Cell: Insert code cell', category: 'Cell', handler: () => { void addBlock('exec', { code: 'print("hello")', language: 'python', w: 560, h: 360 }, viewportWorldCenter()); } });
  commandRegistry.register({ id: 'cell.runAll', title: 'Cell: Run all code cells', category: 'Cell', handler: () => { const page = activePage(); if (page) void runAllExecCells(page); } });
  historyPanel = installHistoryPanel({
    mount: el('historyPanel'),
    request: api,
    getDoc: () => state.doc,
    getActivePageId: () => state.activePageId,
    openViewTab: tab => { fileBrowser?.openViewTab(tab as Parameters<FileBrowserController['openViewTab']>[0]); },
    onRestored: async docId => { await openDoc(docId, undefined, false); },
    confirm: message => confirmDialog(message),
    toast,
  });
  annotationsPanel = installAnnotationsPanel({
    mount: el('annotationsPanel'),
    request: api,
    getDoc: () => state.doc,
    getActivePageId: () => state.activePageId,
    onChange: doc => { state.doc = doc; patchDocSummary(doc); renderAnnotationBadge(); renderAnnotations(); },
    toast,
    confirm: message => confirmDialog(message),
  });
  installAssetLibrary({
    mount: el('assetsPanel'),
    dropTarget: el('viewport'),
    request: api,
    serveUrl: id => '/api/assets/raw/' + encodeURIComponent(boot.token) + '/' + id,
    onInsert: asset => insertAsset(asset),
    openPreview: asset => openAssetPreview(asset),
    isReferenced: url => JSON.stringify(state.doc || {}).includes(url),
    toast,
    confirm: message => confirmDialog(message),
  });
  el('refreshWorkspaceBtn').addEventListener('click', () => { void refreshWorkspace({
    button: el<HTMLButtonElement>('refreshWorkspaceBtn'), editing: () => Boolean(state.sourceModalOpen || state.editing),
    request: api, flush: () => markdownPages.flush(), loadMasters, enqueue: enqueueMutation,
    apply: async (context: Record<string, unknown> & { active?: { docId?: string; pageId?: string }; docs?: DocSummary[]; presence?: PresenceEntry[] }) => {
      const previousDoc = state.doc;
      state.context = context; state.docs = context.docs || []; state.presence = context.presence || [];
      const activeId = context.active?.docId || state.docs[0]?.id || null;
      const previousDeleted = Boolean(previousDoc && !state.docs.some(doc => doc.id === previousDoc.id));
      if (previousDeleted && previousDoc) {
        disposeExtensionPage();
        stopPageScopes(previousDoc.pages);
        void kernelManager?.stopScope({ kind: 'document', key: previousDoc.id });
        fileBrowser?.removeDocumentTabs(previousDoc.id);
      }
      if (!activeId) { state.doc = null; state.activePageId = null; state.activeBlockId = null; renderAll(); return null; }
      invalidateExtensionPage();
      await openDoc(activeId, context.active?.docId === activeId ? context.active.pageId : state.activePageId || undefined, false); await fileBrowser?.refreshWorkspace();
      return state.doc?.revision ?? null;
    },
    status: setSaveStatus, toast,
  }); });
  el('presentBtn').addEventListener('click', () => openPresent());
  sliceTool = createSliceTool({
    viewport: el('viewport'),
    getPage: activePage,
    getBlock: id => activePage()?.blocks?.find(block => block.id === id) || null,
    getPoint: viewportToWorldPoint,
    nextId: genId,
    applyOps: ops => applyOps(ops, { refreshArtboard: true }).then(Boolean),
    selectBlocks: (ids, primaryId) => setBlockSelection(ids, primaryId),
    toast,
  });
  installBlockDirectEdit({ viewport: el('viewport'), getPage: activePage, getBlocks: () => activePage()?.blocks || [], getSelectedIds: () => state.selectedBlockIds, getWorldPoint: viewportToWorldPoint, getZoom: () => state.zoom, isLocked: id => { const pg = activePage(); const item = pg?.blocks?.find(block => block.id === id); return Boolean(pg && item && isBlockLocked(pg, item)); }, select: (ids, primary) => setBlockSelection(ids, primary), applyOps: ops => applyOps(ops, { refreshArtboard: true }).then(Boolean), edit: editActiveBlock, duplicate: () => { void duplicateActiveBlock(); }, cut: () => { void copySelectedBlocks(true); }, copy: () => { void copySelectedBlocks(); }, paste: () => { void pasteBlock(); }, remove: () => { void deleteSelectedBlocks(); }, copyDocumentCli: () => { if (state.doc) copyText(documentCliCommand(state.doc.id, { workspace: boot.workspace }), 'Copied document CLI command'); }, copyPageCli: () => { const page = activePage(); if (state.doc && page) copyText(pageCliCommand(state.doc.id, page.id, { workspace: boot.workspace }), 'Copied page CLI command'); }, toast });
  configureLayersPanel({
    panel: el('layersPanel'), getPage: activePage, getSelectedIds: () => state.selectedBlockIds,
    select: (ids, primary) => setBlockSelection(ids, primary),
    applyOps: ops => applyOps(ops, { refreshArtboard: true }).then(Boolean), toast,
  });
  installCurveTool({
    viewport: el('viewport'), artboard: el('artboard'), getPage: activePage, getWorldPoint: viewportToWorldPoint, getZoom: () => state.zoom, nextId: () => genId('block'), layerId: () => activeLayerId(activePage()),
    canDraw: () => state.tool === 'curve' && !state.editing,
    createBlock: block => { void applyOps([{ op: 'add_block', pageId: activePage()!.id, block } as HcOp], { refreshArtboard: true }).then(result => { if (result) setBlockSelection([block.id], block.id); }); },
  });
  presentInteractions = installPresentInteractions({
    root: el('presentRoot'),
    isActive: () => state.presenting,
    isDocument: () => state.doc?.pages[state.presentIndex]?.mode === 'html',
    next: delta => nextPresent(delta),
    close: () => closePresent(),
    toggleNotes: () => togglePresentNotes(),
    canPrev: () => Boolean(state.doc && state.presentIndex > 0),
    canNext: () => Boolean(state.doc && state.presentIndex < state.doc.pages.length - 1),
  });
  el('exportBtn').addEventListener('click', event => { event.stopPropagation(); toggleExportMenu(); });
  document.addEventListener('click', event => {
    const menu = el('exportMenu');
    if (!menu.classList.contains('hidden') && !(event.target as Element).closest('.menu-wrap')) toggleExportMenu(false);
  });
  el('exportMenu').addEventListener('click', event => {
    const target = (event.target as HTMLElement).closest('[data-export]') as HTMLElement | null;
    if (!target) return;
    toggleExportMenu(false);
    void exportCurrent(target.dataset.export || 'html', { bleedMm: Number(target.dataset.bleed || 0), cropMarks: target.dataset.crop === '1', singleFile: target.dataset.singleFile === '1' });
  });
  el('zoomIn').addEventListener('click', () => setZoom(state.zoom * 1.15));
  el('zoomOut').addEventListener('click', () => setZoom(state.zoom / 1.15));
  el('zoomReset').addEventListener('click', () => setZoom(1));
  el('zoomFit').addEventListener('click', () => fitPage());
  el('doneEditingBtn').addEventListener('click', () => exitHtmlEdit());
  el('editSourceBtn').addEventListener('click', () => {
    if (!state.editing) return;
    openSourceEditor({ pageId: state.editing.pageId, blockId: state.editing.blockId });
  });
  el('toolRail').addEventListener('click', event => {
    const tool = (event.target as HTMLElement).closest('[data-tool]') as HTMLElement | null;
    if (tool) {
      cancelInsert();
      const next = tool.dataset.tool;
      state.tool = next === 'hand' || next === 'pen' || next === 'arrow' || next === 'curve' || next === 'eraser' ? next : 'select';
      const group = tool.closest<HTMLDetailsElement>('details.tool-group');
      if (group) group.open = false;
      renderToolbarState();
      return;
    }
    const blockButton = (event.target as HTMLElement).closest('[data-block]') as HTMLElement | null;
    if (blockButton) {
      const blockType = blockButton.dataset.block as HcBlock['type'];
      const group = blockButton.closest<HTMLDetailsElement>('details.tool-group');
      if (group) group.open = false;
      if (blockType === 'shape') openShapePicker();
      else if (blockType === 'svg') { cancelInsert(); svgComponentPicker?.toggle(); }
      else requestInsert(blockType);
      return;
    }
    const target = event.target as HTMLElement;
    if (target.closest('#toggleGrid')) { state.showGrid = !state.showGrid; renderArtboard(); renderToolbarState(); return; }
    if (target.closest('#toggleSnap')) { state.snap = !state.snap; renderToolbarState(); toast(state.snap ? 'Snap: 8px' : 'Snap off', 'info'); return; }
    if (target.closest('#shortcutsBtn')) { const group = target.closest<HTMLDetailsElement>('details.tool-group'); if (group) group.open = false; openShortcutsModal(); }
  });
  installToolRailInteractions(el('toolRail'));
  qs<HTMLButtonElement>('#undoBtn')?.addEventListener('click', () => { void undo(); });
  qs<HTMLButtonElement>('#redoBtn')?.addEventListener('click', () => { void redo(); });
  el('selectionToolbar').addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest('[data-sel-action]') as HTMLElement | null;
    if (!button) return;
    const action = button.dataset.selAction;
    if (action === 'edit') { editActiveBlock(); return; }
    if (action === 'slice') { const block = activeBlock(); if (block) sliceTool?.begin(block); return; }
    if (action === 'group') { void groupSelectedBlocks(); return; }
    if (action === 'ungroup') { void ungroupSelectedBlocks(); return; }
    if (action === 'duplicate') { void duplicateActiveBlock(); return; }
    if (action === 'front') { void setActiveBlockLayer('front'); return; }
    if (action === 'back') { void setActiveBlockLayer('back'); return; }
    if (action === 'delete') { void deleteSelectedBlocks(); }
  });
  el('alignSelect').addEventListener('change', event => {
    const value = (event.target as HTMLSelectElement).value;
    if (value) void alignActiveBlock(value);
    (event.target as HTMLSelectElement).value = '';
  });
  document.querySelectorAll<HTMLSelectElement>('.canvas-action-select').forEach(select => select.addEventListener('change', event => {
    const value = (event.target as HTMLSelectElement).value;
    if (value) void runCanvasAction(value, canvasActionContext);
    (event.target as HTMLSelectElement).value = '';
  }));
  qs<HTMLDivElement>('.tabs')?.addEventListener('click', event => {
    const target = (event.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
    if (!target) return;
    state.tab = target.dataset.tab as UiState['tab'];
    renderTabs();
    renderActivePanel();
  });
  qs<HTMLDivElement>('.tabs')?.addEventListener('keydown', event => {
    const target = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-tab]');
    const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('.tabs [data-tab]'));
    const next = nextSidebarSection(tabs.indexOf(target!), event.key, tabs.length);
    if (!target || next < 0 || !tabs[next]) return;
    event.preventDefault();
    event.stopPropagation();
    state.tab = tabs[next].dataset.tab as UiState['tab'];
    renderTabs();
    renderActivePanel();
    tabs[next].focus();
  });
  const viewport = el('viewport');
  const beginPan = (event: PointerEvent): void => {
    const start = { x: event.clientX, y: event.clientY, panX: state.panX, panY: state.panY };
    viewport.classList.add('panning');
    try { viewport.setPointerCapture(event.pointerId); } catch { /* ignore */ }
    const move = (moveEvent: PointerEvent): void => {
      state.panX = start.panX + moveEvent.clientX - start.x;
      state.panY = start.panY + moveEvent.clientY - start.y;
      scheduleStageTransform();
    };
    const stop = (): void => {
      viewport.classList.remove('panning');
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', stop);
      viewport.removeEventListener('pointercancel', stop);
      try { viewport.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', stop);
    viewport.addEventListener('pointercancel', stop);
  };
  viewport.addEventListener('pointerdown', event => {
    if (!state.pendingInsert || event.button !== 0) return;
    if ((event.target as Element).closest('.workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .infinite-badge, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    const type = state.pendingInsert;
    if (type === 'shape') {
      beginShapeDraw(event);
      return;
    }
    state.pendingInsert = null;
    state.pendingShape = null;
    const point = viewportToWorldPoint(event.clientX, event.clientY);
    renderToolbarState();
    void addBlock(type, {}, point);
  }, { capture: true });
  viewport.addEventListener('pointerdown', event => {
    const targetElement = event.target as Element;
    if (targetElement.closest('.workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .infinite-badge, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle')) return;
    if (event.button === 1) {
      event.preventDefault();
      beginPan(event);
      return;
    }
    const panMode = state.tool === 'hand' || state.spaceHeld;
    if (event.button !== 0 || !panMode) return;
    event.preventDefault();
    beginPan(event);
  });
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || state.tool !== 'select' || state.spaceHeld || state.editing) return;
    const target = event.target as Element;
    if (target.closest('.workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .infinite-badge, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle, .block-wrap, .extension-page-surface')) return;
    event.preventDefault();
    beginMarquee(event);
  });
  viewport.addEventListener('auxclick', event => { if (event.button === 1) event.preventDefault(); });
  installCanvasWheel(viewport, () => ({
    mode: activePage()?.mode || '',
    pan: (deltaX, deltaY) => { state.panX += deltaX; state.panY += deltaY; scheduleStageTransform(); },
    zoomAt: (factor, clientX, clientY) => smoothWheelZoom(factor, clientX, clientY),
  }), '.extension-page-surface, .workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .infinite-badge, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle');
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || state.tool !== 'eraser') return;
    if (activePage()?.mode !== 'infinite' || state.editing) return;
    if ((event.target as Element).closest('.workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    beginErase(event);
  }, { capture: true });
  // Native vector tools draw above existing blocks, so capture the pointer before
  // block selection/drag handlers can claim it.
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || (state.tool !== 'pen' && state.tool !== 'arrow')) return;
    if (activePage()?.mode !== 'infinite' || state.editing) return;
    if ((event.target as Element).closest('.workspace-view-surface, .file-surface, .workspace-no-tabs, .extension-page-surface, .html-page-surface, .tool-rail, .selection-toolbar, .zoom-controls, .editing-banner, .block-toolbar, .agent-cursor, .hc-node-handle, .hc-rotate-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    beginVectorDraw(event);
  }, { capture: true });
}
function viewportWorldBounds(): { minX: number; minY: number; maxX: number; maxY: number } {
  const rect = el('viewport').getBoundingClientRect();
  return {
    minX: (0 - state.panX) / state.zoom,
    minY: (0 - state.panY) / state.zoom,
    maxX: (rect.width - state.panX) / state.zoom,
    maxY: (rect.height - state.panY) / state.zoom,
  };
}
function renderToolbarState(): void {
  const page = activePage();
  const block = activeBlock();
  document.querySelectorAll<HTMLElement>('[data-tool]').forEach(button => {
    button.classList.toggle('active', button.dataset.tool === state.tool);
    if (button.dataset.tool === 'pen' || button.dataset.tool === 'arrow' || button.dataset.tool === 'eraser') button.classList.toggle('disabled', page?.mode !== 'infinite');
    if (button.dataset.tool === 'curve') button.classList.toggle('disabled', page?.mode !== 'infinite' && page?.mode !== 'canvas');
  });
  updateHistoryButtons();
  const placing = Boolean(state.pendingInsert);
  el('viewport').classList.toggle('placing-block', placing);
  document.querySelectorAll<HTMLElement>('[data-block]').forEach(button => button.classList.toggle('placing', button.dataset.block === state.pendingInsert));
  // Grouped tools live inside <details>; mirror their active state onto the summary so the rail still shows it.
  syncToolGroupSummaries({ tool: state.tool, pendingInsert: state.pendingInsert, showGrid: state.showGrid, snap: state.snap });
  el('viewport').classList.toggle('tool-pen', state.tool === 'pen' && page?.mode === 'infinite');
  el('viewport').classList.toggle('tool-arrow', state.tool === 'arrow' && page?.mode === 'infinite');
  el('viewport').classList.toggle('tool-curve', state.tool === 'curve' && (page?.mode === 'infinite' || page?.mode === 'canvas'));
  el('viewport').classList.toggle('tool-eraser', state.tool === 'eraser' && page?.mode === 'infinite');
  el('toggleGrid').classList.toggle('active', state.showGrid);
  el('toggleSnap').classList.toggle('active', state.snap);
  el('infiniteBadge').classList.toggle('hidden', page?.mode !== 'infinite');
  document.querySelectorAll<HTMLElement>('[data-block]').forEach(button => {
    button.classList.toggle('disabled', page?.mode === 'html');
  });
  el('viewport').classList.toggle('tool-hand', state.tool === 'hand' || state.spaceHeld);
  const selection = el('selectionToolbar');
  const selectedCount = selectedBlocks().length;
  const showSelection = Boolean(block) && !state.editing && !state.presenting;
  selection.classList.toggle('hidden', !showSelection);
  if (block) {
    const editButton = el('selEditBtn');
    editButton.textContent = block.type === 'html' ? 'Edit HTML' : block.type === 'shape' ? 'Edit text' : block.type === 'math' ? 'Edit formula' : block.type === 'markdown' || block.type === 'code' || block.type === 'text' ? 'Edit source' : block.type === 'image' ? 'Image' : 'Style';
    editButton.style.display = selectedCount > 1 ? 'none' : '';
    const sliceButton = qs<HTMLElement>('#selSliceBtn');
    if (sliceButton) sliceButton.style.display = selectedCount === 1 && block.type === 'shape' && (block.shape === 'rect' || block.shape === 'polygon') && !block.rotation ? '' : 'none';
    qs<HTMLElement>('#autoLayoutSelect')?.style.setProperty('display', '');
    qs<HTMLElement>('[data-sel-action="group"]')?.style.setProperty('display', selectedCount > 1 ? '' : 'none');
    qs<HTMLElement>('[data-sel-action="ungroup"]')?.style.setProperty('display', selectedCount > 1 ? '' : 'none');
  }
  updateDirectEditUI();
}
function editActiveBlock(): void {
  const page = activePage();
  const block = activeBlock();
  if (!page || !block) return;
  if (block.type === 'html') enterHtmlEdit(page.id, block.id);
  else if (block.type === 'shape') {
    const wrap = qs<HTMLDivElement>('.block-wrap[data-block-id="' + block.id + '"]');
    if (wrap) startShapeTextEdit(block, wrap, { getDoc: () => state.doc, commit: (target, patch, historyBase) => { void persistBlock(target, patch, historyBase || undefined); } });
  }
  else if (block.type === 'markdown' || block.type === 'code' || block.type === 'text' || block.type === 'exec') openSourceEditor({ pageId: page.id, blockId: block.id });
  else if (block.type === 'math') openFormulaModal(block);
  else if (block.type === 'image') openImageModal(block);
  else renderInspector();
}
async function copySelectedBlocks(cut = false): Promise<void> {
  const page = activePage();
  const blocks = expandSelectionWithFrameDescendants(page?.blocks || [], selectedBlocks());
  if (!page || !blocks.length || page.mode === 'html') return;
  clipboardBlocks = cloneJson(blocks);
  clipboardPasteCount = 0;
  try { await navigator.clipboard?.writeText(serializeBlocksForClipboard(blocks)); } catch { /* in-memory clipboard remains available */ }
  if (cut) {
    const result = await applyOps(blocks.map(block => ({ op: 'delete_block', pageId: page.id, blockId: block.id } as HcOp)), { refreshArtboard: true });
    if (!result) return;
    setBlockSelection([]);
  }
  toast((cut ? 'Cut ' : 'Copied ') + blocks.length + ' block' + (blocks.length === 1 ? '' : 's'), 'info');
}
async function pasteBlock(clipboardText?: string): Promise<void> {
  const page = activePage();
  if (!page || page.mode === 'html') return;
  let source = clipboardText ? (parseBlocksFromClipboard(clipboardText) || []) : clipboardBlocks;
  if (!source.length && !clipboardText) {
    try { source = parseBlocksFromClipboard(await navigator.clipboard?.readText() || '') || []; } catch { source = []; }
  }
  if (!source.length) return;
  clipboardPasteCount += 1;
  const offset = 24 * clipboardPasteCount;
  const copies = cloneBlocksForPlacement(source, {
    offsetX: offset,
    offsetY: offset,
    nextZ: Math.max(0, ...(page.blocks || []).map(block => block.z)) + 1,
    createId: genId,
  });
  for (const copy of copies) {
    const next = clampBlockPosition(page, copy, copy.x, copy.y);
    copy.x = next.x;
    copy.y = next.y;
  }
  const result = await applyOps(copies.map(copy => ({ op: 'add_block', pageId: page.id, block: copy } as HcOp)), { refreshArtboard: true });
  if (result) setBlockSelection(copies.map(copy => copy.id), copies[copies.length - 1]?.id ?? null);
}
async function wrapSelectedInContainer(): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks();
  if (!page || !blocks.length) { toast('Select at least one block to wrap in a container.', 'info'); return; }
  const pad = 16;
  const minX = Math.min(...blocks.map(block => block.x)) - pad;
  const minY = Math.min(...blocks.map(block => block.y)) - pad;
  const maxX = Math.max(...blocks.map(block => block.x + block.w)) + pad;
  const maxY = Math.max(...blocks.map(block => block.y + block.h)) + pad;
  const frame: HcBlock = {
    id: genId('block'), type: 'shape', shape: 'frame', name: 'Container',
    x: minX, y: minY, w: Math.max(40, maxX - minX), h: Math.max(40, maxY - minY),
    z: Math.min(...blocks.map(block => block.z || 0)) - 1,
    style: { fill: 'transparent', frameChrome: 'hidden' },
  };
  const ops: HcOp[] = [
    { op: 'add_block', pageId: page.id, block: frame } as HcOp,
    ...blocks.map(block => ({ op: 'update_block', pageId: page.id, blockId: block.id, patch: { frameId: frame.id } } as HcOp)),
  ];
  const result = await applyOps(ops, { refreshArtboard: true });
  if (result) {
    setBlockSelection([frame.id], frame.id);
    toast('Wrapped ' + blocks.length + ' block' + (blocks.length === 1 ? '' : 's') + ' in a transparent container', 'success');
  }
}
async function groupSelectedBlocks(): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks();
  if (!page || blocks.length < 2) { toast('Select at least two blocks to group.', 'info'); return; }
  const groupId = genId('group');
  await applyOps(blocks.map(block => ({ op: 'update_block', pageId: page.id, blockId: block.id, patch: { groupId } } as HcOp)), { refreshArtboard: true });
  renderInspector();
  toast('Grouped ' + blocks.length + ' blocks', 'success');
}
async function ungroupSelectedBlocks(): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks().filter(block => block.groupId);
  if (!page || !blocks.length) { toast('No grouped blocks selected.', 'info'); return; }
  await applyOps(blocks.map(block => ({ op: 'update_block', pageId: page.id, blockId: block.id, patch: { groupId: null } } as HcOp)), { refreshArtboard: true });
  renderInspector();
  toast('Ungrouped ' + blocks.length + ' blocks', 'success');
}
async function deleteSelectedBlocks(): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks();
  if (!page || !blocks.length) return;
  await applyOps(blocks.map(block => ({ op: 'delete_block', pageId: page.id, blockId: block.id } as HcOp)), { refreshArtboard: true });
  setBlockSelection([]);
}
async function duplicateActiveBlock(): Promise<void> {
  const page = activePage();
  const blocks = expandSelectionWithFrameDescendants(page.blocks || [], selectedBlocks());
  if (!page || !blocks.length) return;
  const copies = cloneBlocksForPlacement(blocks, {
    offsetX: 24,
    offsetY: 24,
    nextZ: Math.max(0, ...(page.blocks || []).map(item => item.z)) + 1,
    createId: genId,
  });
  for (const copy of copies) {
    const next = clampBlockPosition(page, copy, copy.x, copy.y);
    copy.x = next.x;
    copy.y = next.y;
  }
  const result = await applyOps(copies.map(copy => ({ op: 'add_block', pageId: page.id, block: copy } as HcOp)), { refreshArtboard: true });
  if (result) setBlockSelection(copies.map(copy => copy.id), copies[copies.length - 1]?.id ?? null);
}
async function exportSelectedComponentPack(): Promise<void> {
  const doc = state.doc;
  const page = activePage();
  if (!doc || !page) return;
  if (!state.selectedBlockIds.length) { toast('Select an SVG block or frame container to export.', 'info'); return; }
  try {
    const result = await api<{ pack: HcComponentPack; filename: string }>('/api/component-pack/export', {
      method: 'POST',
      body: JSON.stringify({ docId: doc.id, pageId: page.id, blockIds: state.selectedBlockIds, name: activeBlock()?.name || page.name + ' components' }),
    });
    downloadComponentPack(result.pack, result.filename);
    toast('Component pack exported', 'success');
  } catch (error) { toast(error instanceof Error ? error.message : String(error), 'error'); }
}

async function importComponentPack(pack: unknown, values?: Record<string, Record<string, string>>): Promise<boolean> {
  const doc = state.doc;
  const page = activePage();
  if (!doc || !page) { toast('Open a canvas page before importing a component pack.', 'info'); return false; }
  try {
    const result = await api<{ doc: HcDocument; rootBlockIds: string[] }>('/api/component-pack/import', {
      method: 'POST',
      body: JSON.stringify({ docId: doc.id, pageId: page.id, baseRevision: doc.revision, pack, position: { x: 24, y: 24 }, source: clientId, ...(values && Object.keys(values).length ? { values } : {}) }),
    });
    state.doc = result.doc;
    patchDocSummary(result.doc);
    renderAll();
    setBlockSelection(result.rootBlockIds, result.rootBlockIds[0] || null);
    toast('Component pack imported', 'success');
    return true;
  } catch (error) { toast(error instanceof Error ? error.message : String(error), 'error'); return false; }
}

async function setActiveBlockLayer(direction: 'front' | 'back'): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks();
  if (!page || !blocks.length) return;
  const z = direction === 'front' ? Math.max(0, ...(page.blocks || []).map(item => item.z)) + 1 : Math.min(0, ...(page.blocks || []).map(item => item.z)) - 1;
  await applyOps(blocks.map((block, index) => ({ op: 'update_block', pageId: page.id, blockId: block.id, patch: { z: z + index } } as HcOp)), { refreshArtboard: true });
  renderInspector();
}
async function alignActiveBlock(mode: string): Promise<void> {
  const page = activePage();
  const block = activeBlock();
  if (!page || !block) return;
  const bounds = page.mode === 'infinite' ? viewportWorldBounds() : { minX: 24, minY: 24, maxX: page.width - 24, maxY: page.height - 24 };
  let x = block.x;
  let y = block.y;
  if (mode === 'left') x = bounds.minX;
  if (mode === 'center') x = (bounds.minX + bounds.maxX) / 2 - block.w / 2;
  if (mode === 'right') x = bounds.maxX - block.w;
  if (mode === 'top') y = bounds.minY;
  if (mode === 'middle') y = (bounds.minY + bounds.maxY) / 2 - block.h / 2;
  if (mode === 'bottom') y = bounds.maxY - block.h;
  const next = clampBlockPosition(page, block, x, y);
  const historyBase = cloneJson(state.doc);
  block.x = next.x; block.y = next.y;
  await applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch: { x: next.x, y: next.y } }], { refreshArtboard: true, historyBase: historyBase || undefined });
  renderInspector();
}
async function nudgeSelectedBlocks(dx: number, dy: number): Promise<void> {
  const page = activePage();
  const blocks = selectedBlocks();
  if (!page || !blocks.length) return;
  const historyBase = cloneJson(state.doc);
  await applyOps(blocks.map(block => {
    const next = clampBlockPosition(page, block, block.x + dx, block.y + dy);
    block.x = next.x; block.y = next.y;
    const wrap = qs<HTMLElement>('.block-wrap[data-block-id="' + block.id + '"]');
    if (wrap) { wrap.style.left = next.x + 'px'; wrap.style.top = next.y + 'px'; }
    return { op: 'update_block', pageId: page.id, blockId: block.id, patch: { x: next.x, y: next.y } } as HcOp;
  }), { refreshArtboard: false, historyBase: historyBase || undefined });
}
async function nudgeActiveBlock(dx: number, dy: number): Promise<void> {
  const page = activePage();
  const block = activeBlock();
  if (!page || !block) return;
  const next = clampBlockPosition(page, block, block.x + dx, block.y + dy);
  const historyBase = cloneJson(state.doc);
  block.x = next.x; block.y = next.y;
  const wrap = qs<HTMLElement>('.block-wrap[data-block-id="' + block.id + '"]');
  if (wrap) { wrap.style.left = next.x + 'px'; wrap.style.top = next.y + 'px'; }
  await applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch: { x: next.x, y: next.y } }], { refreshArtboard: false, historyBase: historyBase || undefined });
}
function openShortcutsModal(): void {
  openModal(SHORTCUTS_MODAL_HTML);
}
function handleGlobalKeydown(event: KeyboardEvent): void {
  if (el('modalRoot').childElementCount) {
    if (event.key === 'Escape') { event.preventDefault(); closeModal(); }
    return;
  }
  const hub = qs<HTMLElement>('#projectHub');
  if (hub && !hub.classList.contains('hidden')) {
    if (event.key === 'Escape') closeProjectHub();
    return;
  }
  if (state.presenting) {
    if (event.key === 'Escape') closePresent();
    else if (event.key === 'ArrowRight' || event.key === 'PageDown') nextPresent(1);
    else if (event.key === 'ArrowLeft' || event.key === 'PageUp') nextPresent(-1);
    return;
  }
  const target = event.target as HTMLElement;
  const typing = target.matches('input, textarea, [contenteditable="true"]') || Boolean(target.closest('.cm-editor'));
  if (target.matches('[contenteditable="true"]') && target.closest('.block-wrap') && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    target.blur();
    if (event.shiftKey) void redo(); else void undo();
    return;
  }
  if (event.key === 'Escape') {
    if (typing) { target.blur(); return; }
    if (state.editing) { exitHtmlEdit(); return; }
    const interactivePlugin = document.querySelector<HTMLElement>('.block-wrap.plugin-interactive');
    if (interactivePlugin) { interactivePlugin.classList.remove('plugin-interactive'); return; }
    if (state.pendingInsert) { cancelInsert(); return; }
    if (state.selectedBlockIds.length) { setBlockSelection([]); return; }
    if (state.tool !== 'select') { state.tool = 'select'; renderToolbarState(); }
    return;
  }
  if (typing) return;
  const key = event.key.toLowerCase();
  const command = event.ctrlKey || event.metaKey;
  if (command && key === 'z') {
    event.preventDefault();
    if (event.shiftKey) void redo(); else void undo();
    return;
  }
  if (command && key === 'y') {
    event.preventDefault();
    void redo();
    return;
  }
  if (command && key === 'a') {
    const page = activePage();
    if (page?.blocks?.length) {
      event.preventDefault();
      setBlockSelection(page.blocks.map(block => block.id), page.blocks[page.blocks.length - 1]!.id);
    }
    return;
  }
  if (command && key === 'c') {
    if (state.selectedBlockIds.length) { event.preventDefault(); void copySelectedBlocks(); }
    return;
  }
  if (command && key === 'x') {
    if (state.selectedBlockIds.length) { event.preventDefault(); void copySelectedBlocks(true); }
    return;
  }
  if (command && key === 'd') {
    event.preventDefault();
    void duplicateActiveBlock();
    return;
  }
  if (command && key === 'g') {
    event.preventDefault();
    if (event.shiftKey) void ungroupSelectedBlocks(); else void groupSelectedBlocks();
    return;
  }
  if (command && key === 'p') {
    event.preventDefault();
    void exportCurrent('pdf');
    return;
  }
  if (command && (event.code === 'Digit0' || event.code === 'Digit1')) {
    event.preventDefault();
    if (event.code === 'Digit0') setZoom(1); else fitPage();
    return;
  }
  if (command && (event.code === 'Equal' || event.code === 'Minus')) {
    event.preventDefault();
    setZoom(state.zoom * (event.code === 'Equal' ? 1.15 : 1 / 1.15));
    return;
  }
  if (command || event.altKey) return;
  if (event.shiftKey && event.code === 'Digit1') {
    event.preventDefault();
    fitPage();
    return;
  }
  if (key === 'v' || key === 'h') {
    cancelInsert();
    state.tool = key === 'h' ? 'hand' : 'select';
    renderToolbarState();
    return;
  }
  if (key === 'p' || key === 'a' || key === 'c' || key === 'e') {
    if (activePage()?.mode === 'infinite' || (key === 'c' && activePage()?.mode === 'canvas')) {
      cancelInsert();
      state.tool = key === 'p' ? 'pen' : key === 'a' ? 'arrow' : key === 'c' ? 'curve' : 'eraser';
      renderToolbarState();
    }
    return;
  }
  if (key === 'r' || key === 'o') {
    event.preventDefault();
    state.pendingShape = key === 'r' ? 'rect' : 'ellipse';
    requestInsert('shape');
    return;
  }
  if (key === 't') {
    event.preventDefault();
    requestInsert('text');
    return;
  }
  if (key === 'g') { state.showGrid = !state.showGrid; renderArtboard(); return; }
  if (key === 's') { state.snap = !state.snap; renderToolbarState(); return; }
  if (event.key === '?') { openShortcutsModal(); return; }
  if (/^Digit[1-6]$/.test(event.code) && !event.shiftKey) {
    const map: Record<string, HcBlock['type']> = { Digit1: 'html', Digit2: 'text', Digit3: 'markdown', Digit4: 'code', Digit6: 'shape', Digit7: 'math' };
    const type = map[event.code];
    if (!type) return;
    event.preventDefault();
    if (type === 'shape') openShapePicker();
    else requestInsert(type);
    return;
  }
  if (event.key.startsWith('Arrow') && state.selectedBlockIds.length) {
    event.preventDefault();
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
    const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
    void nudgeSelectedBlocks(dx, dy);
    return;
  }
  if ((event.key === 'Delete' || event.key === 'Backspace') && state.selectedBlockIds.length) {
    event.preventDefault();
    void deleteSelectedBlocks();
  }
}
function renderActivePanel(): void {
  if (state.tab === 'proposals') renderProposals();
  else if (state.tab === 'annotations') renderAnnotations();
  else if (state.tab === 'history') historyPanel?.render();
  else if (state.tab === 'layers') renderLayersPanel();
  else if (state.tab === 'components') componentsPanelController?.render();
  else renderInspector();
}
function renderAnnotations(): void { annotationsPanel?.render(); renderAnnotationBadge(); }
function renderAll(): void {
  renderTop();
  renderToolbarState();
  renderDocs();
  renderPages();
  componentsPanelController?.render();
  renderArtboard();
  renderProposalBadge();
  renderAnnotationBadge();
  renderActivePanel();
  renderTabs();
}
function renderTop(): void {
  if (state.doc && state.activePageId) syncCanvasTabKey(state.doc.id, state.activePageId, false);
  if (state.doc) noteCanvasDocumentFresh(state.doc);
  const title = el<HTMLInputElement>('docTitle');
  if (document.activeElement !== title) title.value = docTitle();
  el('docRevision').textContent = 'rev ' + (state.doc?.revision ?? 0);
  el('workspacePath').textContent = boot.workspace || '';
  renderPresence();
  const banner = el('editingBanner');
  if (state.editing) banner.classList.remove('hidden'); else banner.classList.add('hidden');
  el('editingLabel').textContent = state.editing?.blockId ? 'Editing HTML block' : 'Editing HTML page';
  el('presentBtn').style.display = state.doc ? '' : 'none';
  el('exportBtn').style.display = state.doc ? '' : 'none';
  fileBrowser?.syncCanvasTab(state.doc?.id || '', state.activePageId || '', activePage()?.name || state.doc?.title || 'Canvas');
  renderToolbarState();
}
function renderTabs(): void {
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach(tab => {
    const selected = tab.dataset.tab === state.tab;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  });
  el('inspectorPanel').classList.toggle('hidden', state.tab !== 'inspector');
  el('layersPanel').classList.toggle('hidden', state.tab !== 'layers');
  el('componentsPanel').classList.toggle('hidden', state.tab !== 'components');
  el('proposalsPanel').classList.toggle('hidden', state.tab !== 'proposals');
  el('annotationsPanel').classList.toggle('hidden', state.tab !== 'annotations');
  el('historyPanel').classList.toggle('hidden', state.tab !== 'history');
}
function renderDocs(): void {
  const root = el('docsList');
  root.textContent = '';
  if (!state.docs.length) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    empty.textContent = 'No canvases yet. Create one to start.';
    root.appendChild(empty);
    return;
  }
  for (const doc of state.docs) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'doc-item' + (state.doc?.id === doc.id ? ' active' : '');
    button.dataset.docId = doc.id;
    if (state.doc?.id === doc.id) button.setAttribute('aria-current', 'page');
    button.innerHTML = '<span class="doc-mark" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.3"><rect x="3" y="4" width="12" height="10" rx="2"/><path d="M7 16v1m2-9h7v9H9"/></svg></span><span class="doc-copy"><strong>' + esc(doc.title) + '</strong><small>' + doc.pages + ' page' + (doc.pages === 1 ? '' : 's') + ' · rev ' + doc.revision + (doc.pendingProposals ? ' · ' + doc.pendingProposals + ' pending' : '') + '</small></span>';
    button.title = translatePhrase('Open document · double-click to browse pages');
    root.appendChild(button);
  }
}
function extensionPageFormatLabel(formatId: string): string {
  if (!formatId) return 'Extension';
  for (const extension of getExtensionCatalog().extensions) {
    for (const format of extension.contributes.formats) if (format.id === formatId) return format.label || formatId;
  }
  return formatId;
}
function pageThumbHtml(page: HcPage): string {
  const ratio = Math.min(46 / page.width, 30 / page.height);
  if (page.mode === 'extension') {
    return '<div class="page-thumb-placeholder">' + esc(extensionPageFormatLabel(page.extension?.format || '')) + '</div>';
  }
  if (page.mode === 'html' && page.html) {
    return '<iframe sandbox srcdoc="' + esc(page.html) + '" style="width:' + page.width + 'px;height:' + page.height + 'px;transform:scale(' + ratio + ');transform-origin:top left" tabindex="-1"></iframe>';
  }
  if (page.mode === 'canvas' || page.mode === 'infinite') {
    const source = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}*{box-sizing:border-box}</style></head><body>' + renderPresentCanvasHtml(exportPageForThumb(page)) + '</body></html>';
    return '<iframe sandbox srcdoc="' + esc(source) + '" style="width:' + page.width + 'px;height:' + page.height + 'px;transform:scale(' + Math.min(46 / page.width, 30 / page.height) + ');transform-origin:top left" tabindex="-1"></iframe>';
  }
  return '<div class="page-thumb-placeholder">Page</div>';
}
function exportPageForThumb(page: HcPage): HcPage {
  if (page.mode !== 'infinite') return page;
  const blocks = page.blocks || [];
  if (!blocks.length) return { ...page, width: 1280, height: 720 };
  const minX = Math.min(...blocks.map(block => block.x));
  const minY = Math.min(...blocks.map(block => block.y));
  const maxX = Math.max(...blocks.map(block => block.x + block.w));
  const maxY = Math.max(...blocks.map(block => block.y + block.h));
  const padding = 60;
  return { ...page, width: Math.max(320, Math.ceil(maxX - minX) + padding * 2), height: Math.max(240, Math.ceil(maxY - minY) + padding * 2), blocks: blocks.map(block => ({ ...block, x: block.x - minX + padding, y: block.y - minY + padding })) };
}
function duplicatePages(ids: string[]): void {
  const doc = state.doc;
  if (!doc) return;
  const pages = ids.map(id => doc.pages.find(page => page.id === id)).filter((page): page is HcPage => Boolean(page));
  const ops: HcOp[] = [];
  let lastId = '';
  pages.forEach((page, offset) => {
    const copy = JSON.parse(JSON.stringify(page)) as HcPage;
    copy.id = genId('page');
    copy.name = 'Copy of ' + page.name;
    if (copy.blocks) copy.blocks = copy.blocks.map(block => ({ ...block, id: genId('block') }));
    const index = doc.pages.findIndex(item => item.id === page.id) + 1 + offset;
    ops.push({ op: 'add_page', page: copy, index } as HcOp);
    lastId = copy.id;
  });
  if (!ops.length) return;
  void applyOps(ops, { refreshArtboard: false }).then(result => {
    if (!result) return;
    captureCurrentCanvasState();
    state.activePageId = lastId;
    state.activeBlockId = null;
    state.selectedBlockIds = [];
    state.fittedPageId = null;
    renderAll();
    toast(pages.length === 1 ? 'Page duplicated' : pages.length + ' pages duplicated', 'success');
  });
}
async function deletePages(ids: string[]): Promise<void> {
  const doc = state.doc;
  if (!doc) return;
  const unique = [...new Set(ids)].filter(id => doc.pages.some(page => page.id === id));
  if (!unique.length) return;
  if (unique.length >= doc.pages.length) { toast('Keep at least one page.', 'info'); return; }
  const ok = await confirmDialog(unique.length === 1 ? 'Delete this page?' : 'Delete ' + unique.length + ' pages?');
  if (!ok) return;
  const deletingActive = Boolean(state.activePageId && unique.includes(state.activePageId));
  if (deletingActive) captureCurrentCanvasState();
  const result = await applyOps(unique.map(pageId => ({ op: 'delete_page', pageId } as HcOp)), { refreshArtboard: false });
  if (!result) return;
  if (deletingActive) state.activePageId = result.pages[0]?.id ?? null;
  state.activeBlockId = null;
  state.selectedBlockIds = [];
  renderAll();
  toast(unique.length === 1 ? 'Page deleted' : unique.length + ' pages deleted', 'success');
}
function movePageToIndex(pageId: string, toIndex: number): void {
  const pages = state.doc?.pages;
  if (!pages) return;
  const from = pages.findIndex(page => page.id === pageId);
  const target = Math.max(0, Math.min(pages.length - 1, toIndex));
  if (from < 0 || from === target) return;
  const direction = target > from ? 'down' : 'up';
  const ops = Array.from({ length: Math.abs(target - from) }, () => ({ op: 'reorder_page' as const, pageId, direction: direction as 'up' | 'down' }));
  void applyOps(ops, { refreshArtboard: false }).then(result => {
    if (!result) return;
    renderPages();
    renderTop();
  });
}
function hashString(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36) + ':' + value.length;
}
function pageFingerprint(page: HcPage): string {
  const base = page.name + '|' + page.mode + '|' + page.width + '|' + page.height + '|' + page.background;
  if (page.mode === 'extension') return base + '|' + hashString(JSON.stringify(page.extension || {}));
  if (page.mode === 'html') return base + '|' + hashString(page.html || '');
  return base + '|' + hashString(JSON.stringify(page.blocks || []));
}
const pageThumbHydrators = new WeakMap<HTMLElement, () => void>();
let pageThumbObserver: IntersectionObserver | null = null;
function observePageThumb(item: HTMLElement, thumb: HTMLDivElement, page: HcPage, force = false): void {
  if (thumb.dataset.hydrated === '1') return;
  const hydrate = (): void => {
    if (thumb.dataset.hydrated === '1') return;
    thumb.dataset.hydrated = '1';
    thumb.innerHTML = pageThumbHtml(page);
  };
  pageThumbHydrators.set(item, hydrate);
  if (force) {
    hydrate();
    pageThumbObserver?.unobserve(item);
    return;
  }
  if (!('IntersectionObserver' in window)) { hydrate(); return; }
  if (!pageThumbObserver) {
    pageThumbObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const hydrateEntry = pageThumbHydrators.get(entry.target as HTMLElement);
        hydrateEntry?.();
        pageThumbObserver?.unobserve(entry.target);
      }
    }, { root: el('pagesList'), rootMargin: '240px 0px' });
  }
  pageThumbObserver.observe(item);
}
function createPageItem(page: HcPage, index: number): PageItemCache {
  const item = document.createElement('div');
  item.className = 'page-item' + (page.id === state.activePageId ? ' active' : '');
  item.dataset.pageId = page.id;
  item.style.order = String(index);
  item.title = 'Drag to reorder · right-click for actions';
  const thumb = document.createElement('div');
  thumb.className = 'page-thumb';
  thumb.innerHTML = '<div class="page-thumb-loading"></div>';
  const info = document.createElement('div');
  info.className = 'page-info';
  const meta = page.mode === 'infinite' ? '∞ · no page bounds' : esc(page.markdown !== undefined ? 'markdown' : page.mode) + ' · ' + page.width + '×' + page.height;
  info.innerHTML = '<strong>' + esc(page.name || 'Page ' + (index + 1)) + '</strong><small>' + meta + '</small>';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'page-open';
  button.dataset.pageId = page.id;
  if (page.id === state.activePageId) button.setAttribute('aria-current', 'page');
  button.title = 'Open ' + (page.name || 'page') + ' · ↑↓ to browse · F2 to rename';
  button.append(thumb, info);
  item.appendChild(button);
  item.addEventListener('click', () => selectPage(page.id));
  item.addEventListener('keydown', event => {
    if (event.key !== 'F2') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'F2') {
      if (state.activePageId !== page.id) selectPage(page.id);
      if (document.getElementById('app')?.classList.contains('right-collapsed')) qs<HTMLButtonElement>('#toggleRightSidebarBtn')?.click();
      state.tab = 'inspector';
      renderTabs();
      renderInspector();
      const focusRename = (attempt = 0): void => {
        const input = document.getElementById('pageName');
        if (input instanceof HTMLInputElement) { input.focus(); input.select(); return; }
        const titles = Array.from(document.querySelectorAll<HTMLElement>('.notebook-host [data-nb-title][contenteditable="true"]'));
        const title = titles.find(element => element.getClientRects().length > 0) || titles[0];
        if (title) { title.focus({ preventScroll: true }); return; }
        if (attempt < 12) window.setTimeout(() => focusRename(attempt + 1), 50);
      };
      focusRename();
    }
  });
  return { fingerprint: pageFingerprint(page), item, thumb, info, index };
}
function schedulePagesRender(): void {
  if (pagesRenderTimer !== undefined) return;
  pagesRenderTimer = setTimeout(() => {
    pagesRenderTimer = undefined;
    renderPages();
  }, 160);
}
function renderPages(): void {
  if (pagesRenderTimer !== undefined) {
    clearTimeout(pagesRenderTimer);
    pagesRenderTimer = undefined;
  }
  const root = el('pagesList');
  const pages = state.doc?.pages || [];
  if (!pages.length) {
    root.textContent = '';
    pageItemCache.clear();
    return;
  }
  if (!pageItemCache.size && root.childElementCount) root.textContent = '';
  const pageIds = new Set(pages.map(page => page.id));
  for (const [pageId, cached] of pageItemCache) {
    if (!pageIds.has(pageId)) {
      pageThumbObserver?.unobserve(cached.item);
      pageThumbHydrators.delete(cached.item);
      cached.item.remove();
      pageItemCache.delete(pageId);
    }
  }
  pages.forEach((page, index) => {
    const fingerprint = pageFingerprint(page);
    const editingThisPage = state.editing?.pageId === page.id;
    let cached = pageItemCache.get(page.id);
    if (!cached || (cached.fingerprint !== fingerprint && !editingThisPage)) {
      const previous = cached;
      if (previous) {
        pageThumbObserver?.unobserve(previous.item);
        pageThumbHydrators.delete(previous.item);
      }
      const next = createPageItem(page, index);
      if (previous) previous.item.replaceWith(next.item);
      else root.appendChild(next.item);
      pageItemCache.set(page.id, next);
      observePageThumb(next.item, next.thumb, page, page.id === state.activePageId);
      cached = next;
    } else if (page.id === state.activePageId) {
      observePageThumb(cached.item, cached.thumb, page, true);
    }
    cached.index = index;
    cached.item.style.order = String(index);
    cached.item.classList.toggle('active', page.id === state.activePageId);
    const open = cached.item.querySelector<HTMLButtonElement>('.page-open');
    if (page.id === state.activePageId) open?.setAttribute('aria-current', 'page');
    else open?.removeAttribute('aria-current');
  });
}
function notifyCanvasTab(reopen = true): void {
  if (state.doc && state.activePageId) syncCanvasTabKey(state.doc.id, state.activePageId, reopen);
  if (state.doc) noteCanvasDocumentFresh(state.doc);
  window.dispatchEvent(new CustomEvent('hcanvas:canvas-opened', { detail: { docId: state.doc?.id, pageId: state.activePageId, label: activePage()?.name || 'Canvas', reopen } }));
}
function selectPage(pageId: string): void {
  if (state.activePageId === pageId) { notifyCanvasTab(); return; }
  captureCurrentCanvasState();
  if (state.editing) state.editing = null;
  state.pendingInsert = null;
  state.activePageId = pageId;
  state.activeBlockId = null;
  state.selectedBlockIds = [];
  state.selectedHtmlId = null;
  state.iframeDoc = null;
  state.iframeElement = null;
  state.fittedPageId = null;
  renderPages();
  renderArtboard();
  renderInspector();
  renderTop();
  notifyCanvasTab();
  void syncActive();
}
let stageFrame = 0;
let undoStack: HcOp[][] = [];
let redoStack: HcOp[][] = [];
let applyingHistory = false;
let pendingHistoryUndo = 0;
let pendingHistoryRedo = 0;
let opQueue: Promise<unknown> = Promise.resolve();
let clipboardBlocks: HcBlock[] = [];
let clipboardPasteCount = 0;
function enqueueMutation<T>(task: () => Promise<T>): Promise<T> {
  const next = opQueue.then(task, task);
  opQueue = next.then(() => undefined, () => undefined);
  return next;
}
function scheduleStageTransform(): void {
  if (stageFrame) return;
  stageFrame = requestAnimationFrame(() => {
    stageFrame = 0;
    applyStageTransform();
  });
}
function applyStageTransform(): void {
  const stage = el('stage');
  stage.style.transform = 'translate(' + state.panX + 'px,' + state.panY + 'px) scale(' + state.zoom + ')';
  el('zoomReset').textContent = Math.round(state.zoom * 100) + '%';
  const viewport = el('viewport');
  if (viewport.classList.contains('infinite-surface')) {
    const gridSize = 22 * state.zoom;
    viewport.style.backgroundSize = gridSize + 'px ' + gridSize + 'px';
    viewport.style.backgroundPosition = state.panX + 'px ' + state.panY + 'px';
  }
}
const MIN_CANVAS_ZOOM = 0.1;
const MAX_CANVAS_ZOOM = 3;
const WHEEL_ZOOM_TAU_MS = 48;
let wheelZoomTarget: number | null = null;
let wheelZoomAnchor: { clientX: number; clientY: number } | null = null;
let wheelZoomFrame = 0;
let wheelZoomLastTime = 0;
let wheelZoomLastApplied: number | null = null;

function cancelWheelZoom(): void {
  if (wheelZoomFrame) cancelAnimationFrame(wheelZoomFrame);
  wheelZoomFrame = 0;
  wheelZoomTarget = null;
  wheelZoomAnchor = null;
  wheelZoomLastApplied = null;
}

function applyZoomAt(next: number, clientX?: number, clientY?: number): void {
  const target = Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, next));
  if (clientX === undefined || clientY === undefined) {
    state.zoom = target;
    scheduleStageTransform();
    return;
  }
  const rect = el('viewport').getBoundingClientRect();
  const localX = clientX - rect.left;
  const localY = clientY - rect.top;
  const worldX = (localX - state.panX) / state.zoom;
  const worldY = (localY - state.panY) / state.zoom;
  state.zoom = target;
  state.panX = localX - worldX * target;
  state.panY = localY - worldY * target;
  scheduleStageTransform();
}

function stepWheelZoom(now: number): void {
  wheelZoomFrame = 0;
  const target = wheelZoomTarget;
  const anchor = wheelZoomAnchor;
  if (target === null || !anchor) return;
  if (wheelZoomLastApplied !== null && Math.abs(state.zoom - wheelZoomLastApplied) > 0.00001) {
    cancelWheelZoom();
    return;
  }
  const elapsed = Math.max(1, Math.min(50, now - wheelZoomLastTime));
  wheelZoomLastTime = now;
  const remaining = target - state.zoom;
  if (Math.abs(remaining) <= 0.00025) {
    applyZoomAt(target, anchor.clientX, anchor.clientY);
    wheelZoomLastApplied = state.zoom;
    wheelZoomTarget = null;
    wheelZoomAnchor = null;
    return;
  }
  applyZoomAt(state.zoom + remaining * (1 - Math.exp(-elapsed / WHEEL_ZOOM_TAU_MS)), anchor.clientX, anchor.clientY);
  wheelZoomLastApplied = state.zoom;
  wheelZoomFrame = requestAnimationFrame(stepWheelZoom);
}

/** Ease pointer-anchored wheel zoom instead of snapping one large step per event. */
function smoothWheelZoom(factor: number, clientX: number, clientY: number): void {
  if (wheelZoomLastApplied !== null && Math.abs(state.zoom - wheelZoomLastApplied) > 0.00001) cancelWheelZoom();
  const base = wheelZoomTarget ?? state.zoom;
  wheelZoomTarget = Math.max(MIN_CANVAS_ZOOM, Math.min(MAX_CANVAS_ZOOM, base * factor));
  wheelZoomAnchor = { clientX, clientY };
  if (!wheelZoomFrame) {
    wheelZoomLastApplied = state.zoom;
    wheelZoomLastTime = performance.now();
    wheelZoomFrame = requestAnimationFrame(stepWheelZoom);
  }
}

function setZoomAt(next: number, clientX?: number, clientY?: number): void {
  cancelWheelZoom();
  applyZoomAt(next, clientX, clientY);
}
function setZoom(next: number): void {
  const rect = el('viewport').getBoundingClientRect();
  setZoomAt(next, rect.left + rect.width / 2, rect.top + rect.height / 2);
}
function fitPage(): void {
  cancelWheelZoom();
  const page = activePage();
  if (!page) return;
  const viewport = el('viewport').getBoundingClientRect();
  const metrics = pageMetrics(page);
  const padding = 84;
  if (page.mode === 'infinite') {
    if (metrics.content) {
      const contentWidth = Math.max(120, metrics.content.maxX - metrics.content.minX);
      const contentHeight = Math.max(120, metrics.content.maxY - metrics.content.minY);
      const zoom = Math.max(0.12, Math.min(1.15, Math.min((viewport.width - padding * 2) / contentWidth, (viewport.height - padding * 2) / contentHeight)));
      state.zoom = zoom;
      state.panX = (viewport.width - contentWidth * zoom) / 2 - metrics.content.minX * zoom;
      state.panY = (viewport.height - contentHeight * zoom) / 2 - metrics.content.minY * zoom;
    } else {
      state.zoom = 0.8;
      state.panX = viewport.width / 2 - (metrics.width / 2) * state.zoom;
      state.panY = viewport.height / 2 - (metrics.height / 2) * state.zoom;
    }
    state.fittedPageId = state.activePageId;
    applyStageTransform();
    return;
  }
  const zoom = Math.max(0.08, Math.min(1.4, Math.min((viewport.width - padding * 2) / metrics.width, (viewport.height - padding * 2) / metrics.height)));
  state.zoom = zoom;
  state.panX = Math.max(20, (viewport.width - metrics.width * zoom) / 2);
  state.panY = Math.max(20, (viewport.height - metrics.height * zoom) / 2);
  state.fittedPageId = state.activePageId;
  applyStageTransform();
}
function renderArtboard(): void {
  cancelWheelZoom();
  htmlSelectionEditor.hide();
  const artboard = el('artboard'), viewport = el('viewport');
  const page = activePage();
  artboard.textContent = '';
  if (!page) return;
  if (page.mode === 'extension') {
    artboard.style.display = 'none';
    document.body.classList.remove('html-page-mode');
    viewport.classList.remove('html-page-mode', 'infinite-surface');
    viewport.querySelectorAll('.html-page-surface, .html-reader-badge').forEach(node => node.remove());
    renderExtensionPage(page);
    renderToolbarState();
    return;
  }
  disposeExtensionPage();
  document.body.classList.toggle('html-page-mode', page.mode === 'html');
  viewport.classList.toggle('html-page-mode', page.mode === 'html');
  const markdownPage = page.mode === 'html' && page.markdown !== undefined;
  if (page.mode === 'html') {
    markdownPages.rememberPage(page);
    artboard.style.display = 'none';
    renderHtmlPageSurface(viewport, page, {
      editing: markdownPage ? false : Boolean(state.editing),
      richMarkdown: markdownPage,
      showEdit: !markdownPage,
      label: markdownPage ? 'MARKDOWN PAGE' : undefined,
      hint: markdownPage ? 'click text to edit · right-click for source' : undefined,
      language: getLanguage(),
      onLoad: iframe => { if (state.editing && !markdownPage) setupHtmlEditing(iframe, page.id); htmlSelectionEditor.applyPending(page.id); },
      onEdit: pageId => enterHtmlEdit(pageId),
      onMarkdownChange: markdown => markdownPages.schedule(page.id, markdown),
      onMarkdownCommit: markdown => markdownPages.commit(page.id, markdown),
      onMarkdownSource: (pageId, x, y) => markdownPages.showSourceMenu(pageId, x, y),
    });
    renderToolbarState();
    return;
  }
  viewport.querySelectorAll('.html-page-surface, .html-reader-badge').forEach(node => node.remove());
  artboard.style.display = '';
  const infiniteSurface = page.mode === 'infinite';
  const viewportRect = viewport.getBoundingClientRect();
  const metrics = infiniteSurface ? { width: Math.max(320, viewportRect.width), height: Math.max(240, viewportRect.height) } : pageMetrics(page);
  viewport.classList.toggle('infinite-surface', infiniteSurface);
  artboard.className = 'artboard mode-' + page.mode + (state.editing ? ' editing' : '') + (infiniteSurface ? ' infinite-surface' : '');
  artboard.style.width = metrics.width + 'px';
  artboard.style.height = metrics.height + 'px';
  artboard.style.background = infiniteSurface ? 'transparent' : page.background;
  if (infiniteSurface) {
    viewport.style.backgroundColor = page.background;
    viewport.style.backgroundImage = state.showGrid ? 'radial-gradient(rgba(80,70,55,.14) 1px, transparent 1px)' : 'none';
    viewport.style.backgroundSize = '22px 22px';
    artboard.style.backgroundImage = '';
    artboard.style.backgroundSize = '';
  } else {
    viewport.style.backgroundColor = '';
    viewport.style.backgroundImage = '';
    viewport.style.backgroundSize = '';
  }
  artboard.style.backgroundImage = '';
  artboard.style.backgroundSize = '';
  renderCanvasPage(artboard, page);
  renderAgentCursors(artboard, page);
  if (state.fittedPageId !== state.activePageId) fitPage();
  else applyStageTransform();
  renderToolbarState();
}
function agentHue(actor: string): number {
  return actor.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360;
}
async function followAgent(session: PresenceEntry): Promise<void> {
  if (!state.doc || session.docId !== state.doc.id) {
    await openDoc(session.docId, session.pageId);
  } else if (session.pageId && session.pageId !== state.activePageId) {
    state.activePageId = session.pageId;
    state.fittedPageId = null;
    state.activeBlockId = null;
  state.selectedBlockIds = [];
    state.selectedHtmlId = null;
    renderAll();
  }
  const selection = session.selection?.[0];
  const page = activePage();
  if (selection && page) {
    if (page.mode === 'html') state.selectedHtmlId = selection;
    else if (page.blocks?.some(block => block.id === selection)) {
      const block = page.blocks.find(item => item.id === selection)!;
      setBlockSelection(expandGroupSelection(block), block.id);
    }
  }
  renderArtboard();
  renderInspector();
  toast('Following ' + session.actor + (page ? ' on ' + page.name : ''), 'info');
}
function renderAgentCursors(container: HTMLElement, page: HcPage): void {
  if (!state.doc) return;
  const sessions = state.presence.filter(session => !session.stale && session.docId === state.doc?.id && (!session.pageId || session.pageId === page.id));
  if (!sessions.length) return;
  const overlay = document.createElement('div');
  overlay.className = 'agent-cursors';
  sessions.forEach((session, index) => {
    const hue = agentHue(session.actor);
    const cursor = document.createElement('button');
    cursor.type = 'button';
    cursor.className = 'agent-cursor';
    cursor.dataset.agentSession = session.id;
    cursor.style.color = 'hsl(' + hue + ', 60%, 42%)';
    let left = 20 + index * 8;
    let top = 16 + index * 30;
    const selection = session.selection?.[0];
    if (selection && page.mode !== 'html') {
      const block = (page.blocks || []).find(item => item.id === selection);
      if (block) {
        left = Math.max(4, block.x + block.w - 8);
        top = Math.max(24, block.y - 6);
      }
    } else if (page.mode === 'html') {
      left = 18;
      top = 14 + index * 30;
    }
    cursor.style.left = left + 'px';
    cursor.style.top = top + 'px';
    cursor.title = session.actor + ' · ' + (selection || page.name) + ' · click to follow';
    cursor.innerHTML = '<span class="agent-cursor-label" style="background:hsl(' + hue + ', 55%, 38%)">' + esc(session.actor) + '</span><span class="agent-cursor-dot" style="background:hsl(' + hue + ', 65%, 50%)"></span>';
    cursor.addEventListener('click', event => { event.stopPropagation(); void followAgent(session); });
    overlay.appendChild(cursor);
  });
  container.appendChild(overlay);
  if (page.mode === 'html' && page.html) {
    const htmlSessions = sessions.filter(session => session.selection?.[0]);
    if (htmlSessions.length) {
      const cursorKey = page.id + '|' + page.width + 'x' + page.height + '|' + hashString(page.html) + '|' + htmlSessions.map(session => session.id + ':' + (session.selection?.[0] || '')).join(',');
      if (htmlCursorCacheKey === cursorKey && htmlCursorCache.size) {
        for (const session of htmlSessions) {
          const position = htmlCursorCache.get(session.id);
          const cursor = overlay.querySelector<HTMLElement>('[data-agent-session="' + CSS.escape(session.id) + '"]');
          if (!position || !cursor) continue;
          cursor.style.left = position.left + 'px';
          cursor.style.top = position.top + 'px';
        }
        return;
      }
      htmlCursorCacheKey = cursorKey;
      htmlCursorCache.clear();
      const measure = document.createElement('iframe');
      measure.className = 'agent-measure-frame';
      measure.setAttribute('sandbox', 'allow-same-origin');
      measure.setAttribute('title', 'Agent selection measurement');
      measure.style.width = page.width + 'px';
      measure.style.height = page.height + 'px';
      measure.srcdoc = page.html;
      measure.addEventListener('load', () => {
        try {
          const frameDoc = measure.contentDocument;
          if (!frameDoc) return;
          for (const session of htmlSessions) {
            const selection = session.selection?.[0];
            if (!selection) continue;
            const target = frameDoc.querySelector('[data-hc-id="' + CSS.escape(selection) + '"]');
            const cursor = overlay.querySelector<HTMLElement>('[data-agent-session="' + CSS.escape(session.id) + '"]');
            if (!target || !cursor) continue;
            const rect = target.getBoundingClientRect();
            const position = { left: rect.left + rect.width / 2, top: Math.max(22, rect.top + 2) };
            htmlCursorCache.set(session.id, position);
            cursor.style.left = position.left + 'px';
            cursor.style.top = position.top + 'px';
          }
        } catch { /* measurement is best effort */ }
        setTimeout(() => measure.remove(), 0);
      });
      container.appendChild(measure);
    }
  }
}
window.addEventListener('message', event => {
  const data = event.data as { type?: string; pageId?: string; docId?: string; requestId?: string; mime?: string; data?: string; name?: string; kind?: 'note' | 'todo'; selectionText?: string; syncId?: string; html?: string; blockId?: string; text?: string; hcId?: string; x?: number; y?: number; deltaMode?: number; deltaX?: number; deltaY?: number; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; clientX?: number; clientY?: number; rect?: { left: number; top: number; width: number; height: number } } | null;
  if (data?.type === 'hcanvas:editor-asset-upload' && typeof data.requestId === 'string') {
    const requestId = data.requestId;
    const respond = (payload: { asset?: unknown; error?: string }): void => {
      const message = { type: 'hcanvas:editor-asset-upload-result', requestId, ...payload };
      window.postMessage(message, '*');
      document.querySelectorAll<HTMLIFrameElement>('iframe').forEach(frame => frame.contentWindow?.postMessage(message, '*'));
    };
    const encoded = typeof data.data === 'string' ? data.data : '';
    if (!encoded || encoded.length > Math.ceil(32 * 1024 * 1024 / 3) * 4) {
      respond({ error: 'Asset payload is empty or exceeds the 32 MB limit' });
      return;
    }
    void api<{ asset: { id: string; name: string; mime: string; size: number; url: string } }>('/api/assets', {
      method: 'POST',
      body: JSON.stringify({ name: typeof data.name === 'string' ? data.name : 'asset', mime: data.mime || 'application/octet-stream', data: encoded }),
    }).then(result => {
      respond({ asset: result.asset });
      document.dispatchEvent(new CustomEvent('hcanvas:assets-changed'));
    }).catch(error => { respond({ error: error instanceof Error ? error.message : String(error) }); });
    return;
  }
  if (data?.type === 'hcanvas:annotation-create' && typeof data.text === 'string' && state.doc) {
    const docId = state.doc.id;
    const requestedPageId = typeof data.pageId === 'string' && state.doc.pages.some(page => page.id === data.pageId) ? data.pageId : state.activePageId || undefined;
    const body = {
      text: data.text,
      kind: data.kind === 'todo' ? 'todo' : 'note',
      actor: 'human',
      ...(requestedPageId ? { pageId: requestedPageId } : {}),
      ...(typeof data.selectionText === 'string' ? { selectionText: data.selectionText } : {}),
      ...(typeof data.hcId === 'string' ? { hcId: data.hcId } : {}),
    };
    void api<{ doc: HcDocument }>('/api/docs/' + docId + '/annotations', { method: 'POST', body: JSON.stringify(body) }).then(result => {
      state.doc = result.doc;
      patchDocSummary(result.doc);
      state.tab = 'annotations';
      renderAll();
      toast(data.kind === 'todo' ? 'Todo added' : 'Note added', 'success');
    }).catch(error => { toast(error instanceof Error ? error.message : String(error), 'error'); });
    return;
  }
  if (data?.type === 'hcanvas:rich-open-document' && typeof data.docId === 'string') {
    void openDoc(data.docId, undefined, true);
    return;
  }
  if (data?.type === 'hcanvas:open-external' && typeof (data as { url?: unknown }).url === 'string') {
    const url = String((data as { url: string }).url);
    if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url)) {
      if (window.hcanvasDesktop?.openExternal) void window.hcanvasDesktop.openExternal(url);
      else window.open(url, '_blank', 'noopener,noreferrer');
    }
    return;
  }
  if (data?.type === 'hcanvas:sync-block-update' && typeof data.syncId === 'string' && typeof data.html === 'string') {
    document.querySelectorAll<HTMLIFrameElement>('.html-page-surface iframe').forEach(frame => {
      if (frame.contentWindow === event.source) return;
      const doc = frame.contentDocument;
      if (!doc) return;
      doc.querySelectorAll<HTMLElement>('.hc-sync-block[data-sync-id]').forEach(block => {
        if (block.dataset.syncId !== data.syncId) return;
        const body = block.querySelector<HTMLElement>('.hc-sync-body');
        if (!body || body.innerHTML === data.html) return;
        body.innerHTML = data.html || '';
        body.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    return;
  }
  if (data?.type === 'hcanvas:block-wheel' && typeof data.blockId === 'string' && activePage()?.mode !== 'html') {
    handleBlockWheelMessage(data, {
      mode: activePage()?.mode || '',
      pan: (deltaX, deltaY) => { state.panX += deltaX; state.panY += deltaY; scheduleStageTransform(); },
      zoomAt: (factor, clientX, clientY) => smoothWheelZoom(factor, clientX, clientY),
    });
    return;
  }
  if (data?.type === 'hcanvas:html-selection') {
    if (state.editing || data.blockId || !data.pageId || data.pageId !== state.activePageId || activePage()?.mode !== 'html' || activePage()?.markdown !== undefined || !data.text || !data.hcId || !data.rect) { htmlSelectionEditor.hide(); return; }
    htmlSelectionEditor.show(data.pageId, data.hcId, data.rect);
    return;
  }
  if (data?.type === 'hcanvas:dismiss-context-menus') { markdownPages.dismissAllMenus(); return; }
  if (data?.type === 'hcanvas:markdown-context' && typeof data.pageId === 'string') {
    markdownPages.showSourceMenu(data.pageId, Number(data.x) || 0, Number(data.y) || 0);
    return;
  }
  if (!data || data.type !== 'hcanvas:edit-html' || typeof data.pageId !== 'string') return;
  if (state.editing || !data.pageId || !state.doc?.pages.some(page => page.id === data.pageId)) return;
  if (data.blockId && !state.doc.pages.find(page => page.id === data.pageId)?.blocks?.some(block => block.id === data.blockId && block.type === 'html')) return;
  enterHtmlEdit(data.pageId, data.blockId || undefined);
});
function blockWrapper(block: HcBlock, page: HcPage): HTMLDivElement {
  const editing = state.editing?.pageId === page.id && state.editing?.blockId === block.id;
  const wrap = document.createElement('div');
  wrap.className = 'block-wrap type-' + block.type + (block.shape ? ' shape-' + block.shape : '') + (state.selectedBlockIds.includes(block.id) ? ' selected' : '') + (editing ? ' editing' : '');
  wrap.dataset.blockId = block.id;
  wrap.style.left = block.x + 'px';
  wrap.style.top = block.y + 'px';
  wrap.style.width = block.w + 'px';
  wrap.style.height = block.h + 'px';
  if (block.type === 'markdown') wrap.style.borderRadius = String(block.style?.radius || 16) + 'px';
  wrap.style.zIndex = String(blockRenderZ(page, block));
  if (block.rotation || block.style?.flipX || block.style?.flipY) { wrap.style.transform = (block.rotation ? 'rotate(' + block.rotation + 'deg) ' : '') + (block.style?.flipX ? 'scaleX(-1) ' : '') + (block.style?.flipY ? 'scaleY(-1)' : ''); wrap.style.transformOrigin = 'center center'; }
  if (block.style?.opacity !== undefined) wrap.style.opacity = String(block.style.opacity);
  return wrap;
}
function renderCanvasPage(container: HTMLElement, page: HcPage): void {
  const blocks = blocksInStackOrder(page);
  for (const block of blocks) {
    const wrap = blockWrapper(block, page);
    const editing = state.editing?.pageId === page.id && state.editing?.blockId === block.id;
    const content = document.createElement('div');
    content.className = 'block-content';
    content.appendChild(renderCanvasBlockContent(block, page, { editing, wrapHtml: wrapBlockHtml, setupHtmlEditing, execCell: (host, bloc, pg) => mountExecCell(host, bloc, pg), notebookReference: (host, block) => notebookReferences.mount(host, block), imageCacheScope: 'artboard' }));
    wrap.appendChild(content);
    if (!editing) {
      const hit = document.createElement('div');
      hit.className = 'block-hit';
      wrap.appendChild(hit);
    }
    if (state.activeBlockId === block.id && state.selectedBlockIds.length <= 1 && !editing) addBlockSelectionDecorations(wrap, block);
    bindBlockEvents(wrap, block);
    container.appendChild(wrap);
  }
}
function previewBlockStyle(blockId: string, stylePatch: Record<string, unknown>): void {
  const page = activePage();
  if (!page) return;
  const block = (page.blocks || []).find(item => item.id === blockId);
  const wrap = document.querySelector<HTMLElement>('.block-wrap[data-block-id="' + CSS.escape(blockId) + '"]');
  const content = wrap?.querySelector<HTMLElement>('.block-content');
  if (!block || !content) return;
  const preview = { ...block, style: { ...(block.style || {}), ...stylePatch } };
  content.replaceChildren(renderCanvasBlockContent(preview, page, { editing: false, wrapHtml: wrapBlockHtml, setupHtmlEditing, execCell: (host, bloc, pg) => mountExecCell(host, bloc, pg), notebookReference: (host, block) => notebookReferences.mount(host, block), imageCacheScope: 'preview' }));
}
function previewPageBackground(color: string): void {
  const page = activePage();
  el('artboard').style.background = color;
  if (page?.mode === 'infinite') el('viewport').style.backgroundColor = color;
  const surface = document.querySelector<HTMLElement>('.html-page-surface');
  if (surface) surface.style.background = color;
}
function cycleBlockSelectionAt(clientX: number, clientY: number, currentId: string): void {
  const page = activePage();
  if (!page) return;
  const nodes = document.elementsFromPoint(clientX, clientY)
    .map(node => (node as Element).closest?.('.block-wrap') as HTMLElement | null)
    .filter((node): node is HTMLElement => Boolean(node));
  const ids = [...new Set(nodes.map(node => node.dataset.blockId).filter((id): id is string => Boolean(id)))];
  const index = ids.indexOf(currentId);
  const nextId = ids[(index + 1) % ids.length] || currentId;
  const block = (page.blocks || []).find(item => item.id === nextId);
  if (block) selectBlock(block.id);
}
function beginBlockDrag(event: PointerEvent, block: HcBlock, handle: HTMLElement, wrap: HTMLDivElement): void {
  const page = activePage();
  if (!page) return;
  const dragBlocks = block.shape === 'frame'
    ? expandSelectionWithFrameDescendants(page.blocks || [], selectedBlocks())
    : selectedBlocks();
  const starts = new Map(dragBlocks.map(item => [item.id, { x: item.x, y: item.y, w: item.w, h: item.h }]));
  const historyBase = cloneJson(state.doc);
  const start = { x: event.clientX, y: event.clientY, moved: false }; const duplicateOnDrag = event.ctrlKey || event.metaKey;
  const guideLayer = el('artboard');
  const guideNodes: HTMLElement[] = [];
  const showGuides = (guides: Array<{ axis: 'x' | 'y'; value: number }>): void => {
    for (const node of guideNodes) node.remove();
    guideNodes.length = 0;
    for (const guide of guides) {
      const node = document.createElement('div');
      node.className = 'alignment-guide ' + (guide.axis === 'x' ? 'vertical' : 'horizontal');
      node.style[guide.axis === 'x' ? 'left' : 'top'] = guide.value + 'px';
      guideLayer.appendChild(node);
      guideNodes.push(node);
    }
  };
  try { handle.setPointerCapture(event.pointerId); } catch { /* ignore */ }
  let dragFrame = 0;
  const paintDrag = (): void => {
    for (const item of dragBlocks) {
      const node = qs<HTMLElement>('.block-wrap[data-block-id="' + item.id + '"]');
      if (node) { node.style.left = item.x + 'px'; node.style.top = item.y + 'px'; }
    }
  };
  const move = (moveEvent: PointerEvent): void => {
    const rawX = (moveEvent.clientX - start.x) / state.zoom;
    const rawY = (moveEvent.clientY - start.y) / state.zoom;
    if (Math.abs(rawX) < 2 && Math.abs(rawY) < 2) return;
    start.moved = true;
    const lockX = moveEvent.shiftKey && Math.abs(rawX) >= Math.abs(rawY);
    const lockY = moveEvent.shiftKey && !lockX;
    const origins = dragBlocks.map(item => { const origin = starts.get(item.id)!; return { id: item.id, x: origin.x, y: origin.y, w: item.w, h: item.h }; });
    const snap = snapMove(page, origins, lockY ? 0 : rawX, lockX ? 0 : rawY, state.zoom, state.snap);
    showGuides(snap.guides);
    if (dragBlocks.length > 1) {
      const solid = dragBlocks.filter(item => !(item.shape === 'frame' && item.style?.frameChrome === 'hidden')).map(item => starts.get(item.id)!);
      const box = solid.length ? solid : origins;
      const minX = Math.min(...box.map(item => item.x)), minY = Math.min(...box.map(item => item.y));
      const maxX = Math.max(...box.map(item => item.x + item.w)), maxY = Math.max(...box.map(item => item.y + item.h));
      const dx = page.mode === 'infinite' ? snap.dx : Math.max(-minX, Math.min(page.width - maxX, snap.dx));
      const dy = page.mode === 'infinite' ? snap.dy : Math.max(-minY, Math.min(page.height - maxY, snap.dy));
      for (const item of dragBlocks) { const origin = starts.get(item.id)!; item.x = origin.x + dx; item.y = origin.y + dy; }
    } else for (const item of dragBlocks) {
      const origin = starts.get(item.id)!;
      const next = clampBlockPosition(page, item, lockY ? origin.x : origin.x + snap.dx, lockX ? origin.y : origin.y + snap.dy);
      item.x = next.x; item.y = next.y;
    }
    if (!dragFrame) dragFrame = requestAnimationFrame(() => { dragFrame = 0; paintDrag(); });
  };
  const up = (): void => {
    for (const node of guideNodes) node.remove();
    guideNodes.length = 0;
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    if (dragFrame) { cancelAnimationFrame(dragFrame); dragFrame = 0; }
    paintDrag();
    if (start.moved) {
      const movedIds = new Set(dragBlocks.map(item => item.id));
      const hasBoundArrows = (page.blocks || []).some(item => item.type === 'arrow' && ((item.startBinding && movedIds.has(item.startBinding)) || (item.endBinding && movedIds.has(item.endBinding))));
      const copies = duplicateOnDrag ? cloneBlocksForPlacement(dragBlocks, { offsetX: 0, offsetY: 0, nextZ: Math.max(0, ...(page.blocks || []).map(block => block.z)) + 1, createId: genId }).map((copy, index) => { const source = dragBlocks[index]!; const origin = starts.get(source.id)!; return { ...copy, x: origin.x, y: origin.y, name: source.shape === 'frame' ? (source.name || 'Frame') + ' copy' : copy.name }; }) : [];
      const ops: HcOp[] = [...dragBlocks.map(item => ({ op: 'update_block' as const, pageId: page.id, blockId: item.id, patch: { x: item.x, y: item.y } })), ...copies.map(block => ({ op: 'add_block' as const, pageId: page.id, block }))];
      void applyOps(ops, { refreshArtboard: hasBoundArrows || Boolean(copies.length), historyBase: historyBase || undefined });
    }
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up);
}
function bindBlockEvents(wrap: HTMLDivElement, block: HcBlock): void {
  const hit = qs<HTMLElement>('.block-hit', wrap);
  if (!hit) return;
  const sliderInput = wrap.querySelector<HTMLInputElement>('[data-hc-slider-input]');
  if (sliderInput) {
    bindSliderWidget(sliderInput, wrap, {
      onCommit: value => {
        const page = activePage();
        if (!page) return;
        void applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch: { data: { ...(block.data || {}), value } } } as HcOp]);
      },
    });
  }
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || state.tool !== 'select' || state.spaceHeld) return;
    event.stopPropagation();
    if (event.altKey) {
      cycleBlockSelectionAt(event.clientX, event.clientY, block.id);
      return;
    }
    selectBlock(block.id, { additive: (event.shiftKey || event.ctrlKey || event.metaKey) && !state.selectedBlockIds.includes(block.id) });
    if (!state.selectedBlockIds.includes(block.id)) return;
    beginBlockDrag(event, block, event.currentTarget as HTMLElement, wrap);
  };
  hit.addEventListener('pointerdown', onPointerDown);
  if (block.type === 'arrow') wrap.querySelector('svg')?.addEventListener('pointerdown', onPointerDown);
  hit.addEventListener('dblclick', event => {
    event.stopPropagation();
    if (wrap.querySelector('.block-plugin-iframe')) { wrap.classList.toggle('plugin-interactive'); return; }
    if (block.type === 'html') enterHtmlEdit(activePage()!.id, block.id);
    else if (block.type === 'shape') startShapeTextEdit(block, wrap, { getDoc: () => state.doc, commit: (target, patch, historyBase) => { void persistBlock(target, patch, historyBase || undefined); } });
    else if (block.type === 'text') {
      const text = qs<HTMLElement>('.block-text', wrap);
      if (!text) return;
      wrap.classList.add('text-editing');
      text.contentEditable = 'true';
      text.focus();
      const finish = (): void => {
        if (!text.isContentEditable) return;
        text.contentEditable = 'false';
        wrap.classList.remove('text-editing');
        const value = text.innerText;
        if (value !== (block.text || '')) {
          const historyBase = cloneJson(state.doc);
          block.text = value;
          void persistBlock(block, { text: value }, historyBase || undefined);
        }
      };
      text.addEventListener('blur', finish, { once: true });
      text.addEventListener('keydown', event => {
        if (event.key === 'Escape') { event.preventDefault(); text.blur(); }
        if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); text.blur(); }
      });
    } else if (block.type === 'markdown' || block.type === 'code' || block.type === 'svg') openSourceEditor({ pageId: activePage()!.id, blockId: block.id });
    else if (block.type === 'math') openFormulaModal(block);
    else if (block.type === 'image') openImageModal(block);
  });
}
function clearBlockSelectionDecorations(): void {
  document.querySelectorAll('.block-label, .resize-handle, .line-endpoint').forEach(node => node.remove());
}
function addBlockSelectionDecorations(wrap: HTMLDivElement, block: HcBlock): void {
  if (wrap.querySelector(':scope > .block-label')) return;
  const label = document.createElement('span');
  label.className = 'block-label';
  label.textContent = block.name || block.type;
  label.title = 'Drag to move; Alt+click the block to cycle overlapping layers';
  label.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (!state.selectedBlockIds.includes(block.id)) selectBlock(block.id);
    beginBlockDrag(event, block, label, wrap);
  });
  wrap.appendChild(label);
  if (block.type === 'shape' && block.shape === 'line') {
    addLineEndpointHandles(wrap, block, {
      getZoom: () => state.zoom,
      getHistoryBase: () => cloneJson(state.doc),
      onChange: (target: HcBlock, node: HTMLElement) => {
        const host = node.querySelector<HTMLElement>('.block-shape-host');
        if (host) host.innerHTML = shapeSvgMarkup(target);
      },
      commit: (target: HcBlock, patch: Partial<HcBlock>, historyBase: HcDocument | null) => { void persistBlock(target, patch, historyBase || undefined); },
    });
    return;
  }
  if (block.type === 'curve') return;
  const directions: ResizeDirection[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
  const resizeContext = {
    getZoom: () => state.zoom,
    getHistoryBase: () => cloneJson(state.doc),
    commit: (target: HcBlock, patch: Partial<HcBlock>, historyBase: HcDocument | null) => { void persistBlock(target, patch, historyBase || undefined); },
  };
  for (const direction of directions) {
    const resize = document.createElement('div');
    resize.className = 'resize-handle handle-' + direction;
    wrap.appendChild(resize);
    bindBlockResizeHandle(resize, wrap, block, direction, resizeContext);
  }
}
function refreshBlockSelectionDecorations(): void {
  clearBlockSelectionDecorations();
  if (state.editing) return;
  const selected = selectedBlocks();
  if (selected.length !== 1) return;
  const block = selected[0]!;
  const wrap = qs<HTMLDivElement>('.block-wrap[data-block-id="' + block.id + '"]');
  if (wrap) addBlockSelectionDecorations(wrap, block);
}
function selectBlock(blockId: string | null, options: { additive?: boolean } = {}): void {
  if (!blockId) { setBlockSelection([]); return; }
  const block = activePage()?.blocks?.find(item => item.id === blockId);
  if (!block) { setBlockSelection([]); return; }
  if (isBlockLocked(activePage()!, block)) { toast('This block is on a locked layer.', 'info'); return; }
  const groupIds = expandGroupSelection(block);
  if (options.additive) {
    const current = new Set(state.selectedBlockIds);
    const allSelected = groupIds.every(id => current.has(id));
    for (const id of groupIds) { if (allSelected) current.delete(id); else current.add(id); }
    setBlockSelection([...current], allSelected ? null : blockId);
    return;
  }
  setBlockSelection(groupIds, blockId);
}
async function persistBlock(block: HcBlock, patch: Partial<HcBlock>, historyBase?: HcDocument): Promise<void> {
  const page = activePage();
  if (!page) return;
  await applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch } as HcOp], { refreshArtboard: false, ...(historyBase ? { historyBase } : {}) });
  renderInspector();
}
function cloneJson<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}
function invertOps(ops: HcOp[], baseDoc: HcDocument | null = state.doc): HcOp[] | null {
  return invertDocumentOps(ops, baseDoc);
}
function updateHistoryButtons(): void {
  const undoBtn = qs<HTMLButtonElement>('#undoBtn');
  const redoBtn = qs<HTMLButtonElement>('#redoBtn');
  if (undoBtn) undoBtn.disabled = undoStack.length === 0;
  if (redoBtn) redoBtn.disabled = redoStack.length === 0;
}
async function undo(): Promise<void> {
  if (!undoStack.length || !state.doc) return;
  if (applyingHistory) { pendingHistoryUndo = Math.min(pendingHistoryUndo + 1, 10); return; }
  applyingHistory = true;
  updateHistoryButtons();
  try {
    await enqueueMutation(async () => {
      if (!undoStack.length || !state.doc) return;
      const ops = undoStack.pop()!;
      const redoOps = invertOps(ops);
      const result = await applyOpsNow(ops, { recordHistory: false, refreshArtboard: true });
      if (!result) { undoStack.push(ops); return; }
      if (redoOps) redoStack.push(redoOps);
    });
  } finally {
    applyingHistory = false;
    updateHistoryButtons();
    if (pendingHistoryUndo > 0 && undoStack.length) { pendingHistoryUndo -= 1; void undo(); }
    else pendingHistoryUndo = 0;
  }
}
async function redo(): Promise<void> {
  if (!redoStack.length || !state.doc) return;
  if (applyingHistory) { pendingHistoryRedo = Math.min(pendingHistoryRedo + 1, 10); return; }
  applyingHistory = true;
  updateHistoryButtons();
  try {
    await enqueueMutation(async () => {
      if (!redoStack.length || !state.doc) return;
      const ops = redoStack.pop()!;
      const undoOps = invertOps(ops);
      const result = await applyOpsNow(ops, { recordHistory: false, refreshArtboard: true });
      if (!result) { redoStack.push(ops); return; }
      if (undoOps) undoStack.push(undoOps);
    });
  } finally {
    applyingHistory = false;
    updateHistoryButtons();
    if (pendingHistoryRedo > 0 && redoStack.length) { pendingHistoryRedo -= 1; void redo(); }
    else pendingHistoryRedo = 0;
  }
}
function augmentBindingOps(ops: HcOp[]): HcOp[] {
  if (!state.doc) return ops;
  const changed = new Map<string, Set<string>>();
  for (const op of ops) {
    if (op.op !== 'update_block' && op.op !== 'delete_block') continue;
    if (!changed.has(op.pageId)) changed.set(op.pageId, new Set());
    changed.get(op.pageId)!.add(op.blockId);
  }
  if (!changed.size) return ops;
  let hasAffectedArrow = false;
  for (const [pageId, touched] of changed) {
    const page = state.doc.pages.find(item => item.id === pageId);
    if ((page?.blocks || []).some(arrow => arrow.type === 'arrow' && (arrow.startBinding || arrow.endBinding)
      && (touched.has(arrow.id) || Boolean(arrow.startBinding && touched.has(arrow.startBinding)) || Boolean(arrow.endBinding && touched.has(arrow.endBinding))))) {
      hasAffectedArrow = true;
      break;
    }
  }
  if (!hasAffectedArrow) return ops;
  const working = cloneJson(state.doc);
  for (const op of ops) applyOpLocally(working, op);
  const extra: HcOp[] = [];
  for (const page of working.pages) {
    const touched = changed.get(page.id);
    if (!touched) continue;
    for (const arrow of page.blocks || []) {
      if (arrow.type !== 'arrow' || (!arrow.startBinding && !arrow.endBinding)) continue;
      if (!(arrow.startBinding && touched.has(arrow.startBinding)) && !(arrow.endBinding && touched.has(arrow.endBinding)) && touched.has(arrow.id) === false) continue;
      const geometry = boundArrowGeometry(arrow, page.blocks || []);
      if (!geometry) continue;
      const patch: Partial<HcBlock> = { x: geometry.x, y: geometry.y, w: geometry.w, h: geometry.h, points: geometry.points };
      if (geometry.clearStart) patch.startBinding = null;
      if (geometry.clearEnd) patch.endBinding = null;
      if (JSON.stringify({ x: arrow.x, y: arrow.y, w: arrow.w, h: arrow.h, points: arrow.points, startBinding: arrow.startBinding ?? null, endBinding: arrow.endBinding ?? null })
        === JSON.stringify({ x: patch.x, y: patch.y, w: patch.w, h: patch.h, points: patch.points, startBinding: patch.startBinding === undefined ? arrow.startBinding ?? null : patch.startBinding, endBinding: patch.endBinding === undefined ? arrow.endBinding ?? null : patch.endBinding })) continue;
      extra.push({ op: 'update_block', pageId: page.id, blockId: arrow.id, patch });
    }
  }
  return extra.length ? [...ops, ...extra] : ops;
}

type ApplyOptions = { refreshArtboard?: boolean; actor?: string; silent?: boolean; recordHistory?: boolean; historyBase?: HcDocument; basePageTokens?: Record<string, string> };
function applyOps(ops: HcOp[], options: ApplyOptions = {}): Promise<HcDocument | null> {
  return enqueueMutation(() => applyOpsNow(ops, options));
}
async function applyOpsNow(ops: HcOp[], options: ApplyOptions = {}): Promise<HcDocument | null> {
  if (!state.doc) return null;
  try { await settleRemoteChange(); }
  catch (error) {
    setSaveStatus('Sync failed', 'error');
    toast(error instanceof Error ? error.message : String(error), 'error');
    return null;
  }
  if (!state.doc) return null;
  setSaveStatus('Saving…', 'saving');
  try {
    const finalOps = augmentBindingOps(augmentFrameLayoutOps(state.doc, augmentTextAutoHeightOps(state.doc, ops)));
    const historyInverse = options.recordHistory !== false && options.silent !== true && !applyingHistory ? invertOps(finalOps, options.historyBase || state.doc) : null;
    const previousDoc = state.doc;
    const result = await api<{ doc: HcDocument }>('/api/docs/' + state.doc.id + '/apply', {
      method: 'POST',
      body: JSON.stringify({ ops: finalOps, baseRevision: state.doc.revision, ...(options.basePageTokens ? { basePageTokens: options.basePageTokens } : {}), actor: options.actor || 'human', source: clientId }),
    });
    state.doc = result.doc;
    noteCanvasDocumentFresh(result.doc);
    for (const pageId of new Set(finalOps.map(op => op.pageId))) {
      const page = result.doc.pages.find(item => item.id === pageId);
      if (page) markdownPages.rememberPage(page);
    }
    reconcileDocumentPages(previousDoc, result.doc);
    if (historyInverse) {
      undoStack.push(historyInverse);
      if (undoStack.length > 60) undoStack.shift();
      redoStack = [];
      updateHistoryButtons();
    }
    patchDocSummary(result.doc);
    componentsPanelController?.render();
    for (const op of finalOps) {
      if (op.op !== 'update_page' || typeof op.patch?.name !== 'string') continue;
      const renamed = result.doc.pages.find(page => page.id === op.pageId)?.name;
      if (!renamed) continue;
      window.dispatchEvent(new CustomEvent('hcanvas:page-renamed', { detail: { docId: result.doc.id, pageId: op.pageId, name: renamed } }));
    }
    setSaveStatus('Saved · rev ' + result.doc.revision, 'saved');
    if (options.silent) {
      renderTop();
      if (state.tab === 'history') historyPanel?.refresh();
      return result.doc;
    }
    renderTop();
    renderDocs();
    schedulePagesRender();
    renderProposalBadge();
    if (state.tab === 'proposals') renderProposals();
    else if (state.tab === 'history') historyPanel?.refresh();
    if (options.refreshArtboard !== false) renderArtboard();
    if (state.tab === 'inspector' && !(state.editing && options.refreshArtboard === false)) renderInspector();
    else if (state.tab === 'layers') renderLayersPanel();
    void syncActive();
    return result.doc;
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      const latest = (error.payload as ApiErrorShape).latestDoc;
      if (state.sourceModalOpen && latest) {
        adoptLatestDoc(latest, true);
        setSaveStatus('Changed elsewhere · edit to retry', 'error');
        toast('Canvas changed elsewhere. Your source editor remains open; continue editing to save the latest text.', 'error');
        return null;
      }
      setSaveStatus('Revision conflict — reloading', 'error');
      toast('Someone else changed this canvas. Reloading the latest revision.', 'error');
      await reloadActiveDoc();
      return null;
    }
    setSaveStatus('Save failed', 'error');
    toast(error instanceof Error ? error.message : String(error), 'error');
    return null;
  }
}
function adoptLatestDoc(latest: HcDocument, refreshArtboard: boolean): void {
  const previousDoc = state.doc;
  state.doc = latest;
  noteCanvasDocumentFresh(latest);
  if (state.activePageId && !latest.pages.some(page => page.id === state.activePageId)) state.activePageId = latest.pages[0]?.id || null;
  if (previousDoc) reconcileDocumentPages(previousDoc, latest);
  patchDocSummary(latest);
  renderTop();
  renderDocs();
  schedulePagesRender();
  renderProposalBadge();
  if (state.tab === 'proposals') renderProposals();
  else if (state.tab === 'history') historyPanel?.refresh();
  if (refreshArtboard) renderArtboard();
  if (state.tab === 'inspector') renderInspector();
  else if (state.tab === 'layers') renderLayersPanel();
}
let deletedDocInFlight = '';
async function handleDeletedDocument(docId: string): Promise<void> {
  if (deletedDocInFlight === docId) return;
  evictCanvasDocument(docId);
  if (state.doc?.id !== docId) {
    fileBrowser?.removeDocumentTabs(docId);
    state.docs = state.docs.filter(doc => doc.id !== docId);
    renderDocs();
    return;
  }
  deletedDocInFlight = docId;
  if (state.sourceModalOpen) { closeModal(); state.sourceModalOpen = false; }
  if (state.presenting) closePresent();
  const deletedPages = [...state.doc.pages];
  try { await flushExtensionPage(); } catch { /* the document is already gone */ }
  disposeExtensionPage();
  stopPageScopes(deletedPages);
  void kernelManager?.stopScope({ kind: 'document', key: docId });
  state.doc = null;
  state.activePageId = null;
  state.activeBlockId = null;
  state.selectedBlockIds = [];
  state.selectedHtmlId = null;
  state.iframeDoc = null;
  state.iframeElement = null;
  state.editing = null;
  state.fittedPageId = null;
  state.docs = state.docs.filter(doc => doc.id !== docId);
  undoStack = [];
  redoStack = [];
  fileBrowser?.removeDocumentTabs(docId);
  try {
    const context = await api<Record<string, unknown> & { active?: { docId?: string; pageId?: string }; docs?: DocSummary[]; presence?: PresenceEntry[] }>('/api/state');
    state.context = context;
    state.docs = context.docs || [];
    state.presence = context.presence || [];
    const nextId = context.active?.docId || state.docs[0]?.id;
    if (nextId) await openDoc(nextId, context.active?.pageId, false);
    else renderAll();
    toast('The document was deleted. Open tabs for it were closed.', 'info');
  } catch (error) {
    renderAll();
    toast(error instanceof Error ? error.message : String(error), 'error');
  } finally {
    deletedDocInFlight = '';
  }
}

async function reloadActiveDoc(): Promise<void> {
  if (!state.doc || reloadingDoc) return;
  reloadingDoc = true;
  const docId = state.doc.id;
  const pageId = state.activePageId || undefined;
  try {
    if (state.sourceModalOpen || state.editing) {
      const result = await api<{ doc: HcDocument }>('/api/docs/' + docId);
      if (state.doc?.id !== docId || result.doc.revision < state.doc.revision) return;
      adoptLatestDoc(result.doc, state.sourceModalOpen);
      setSaveStatus('Synced · editor kept open', 'saved');
      return;
    }
    await openDoc(docId, pageId, false);
    setSaveStatus('Reloaded', 'idle');
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && state.doc?.id === docId) {
      await handleDeletedDocument(docId);
      return;
    }
    throw error;
  } finally {
    reloadingDoc = false;
  }
}
async function settleRemoteChange(): Promise<void> {
  if (!remoteReloadTimer) return;
  clearTimeout(remoteReloadTimer);
  remoteReloadTimer = undefined;
  const docId = pendingRemoteDocId;
  const revision = pendingRemoteRevision;
  pendingRemoteDocId = '';
  pendingRemoteRevision = 0;
  if (!state.doc || state.doc.id !== docId || (revision > 0 && state.doc.revision > revision)) return;
  await reloadActiveDoc();
}
let activeSyncKey = '';
let activeSyncInFlight = false;
let activeSyncQueued = false;

async function syncActive(): Promise<void> {
  if (!state.doc) return;
  const key = JSON.stringify([state.doc.id, state.activePageId, state.selectedHtmlId || state.activeBlockId]);
  if (key === activeSyncKey) return;
  activeSyncKey = key;
  activeSyncQueued = true;
  if (activeSyncInFlight) return;
  activeSyncInFlight = true;
  try {
    while (activeSyncQueued && state.doc) {
      activeSyncQueued = false;
      const snapshot = { docId: state.doc.id, pageId: state.activePageId, blockId: state.selectedHtmlId || state.activeBlockId, actor: 'human', sessionId: windowSessionId };
      await api('/api/context/activate', { method: 'POST', body: JSON.stringify(snapshot) });
    }
  } catch {
    activeSyncKey = '';
  } finally {
    activeSyncInFlight = false;
  }
}
async function renameDocument(title: string): Promise<void> {
  if (!state.doc) return;
  const result = await api<{ doc: HcDocument }>('/api/docs/' + state.doc.id, { method: 'PATCH', body: JSON.stringify({ title, source: clientId }) });
  state.doc = result.doc;
  patchDocSummary(result.doc);
  renderTop(); renderDocs();
  setSaveStatus('Renamed', 'saved');
}
function enterHtmlEdit(pageId: string, blockId?: string): void {
  const page = state.doc?.pages.find(item => item.id === pageId);
  if (!page) return;
  if (!blockId && page.markdown !== undefined) { showMarkdownPageEditor({ page, pageToken: pageContentToken(page), openCodeModal, applyOps: (ops, options) => applyOps(ops, options) }); return; }
  htmlSelectionEditor.hide();
  state.editing = blockId ? { pageId, blockId } : { pageId };
  state.activeBlockId = blockId || null;
  state.fittedPageId = null;
  state.selectedHtmlId = null;
  state.iframeDoc = null;
  state.iframeElement = null;
  renderTop();
  renderArtboard();
  renderInspector();
}
function exitHtmlEdit(): void {
  if (!state.editing) return;
  closeSvgTextEditor();
  closeHtmlFormulaEditor();
  htmlSelectionEditor.hide();
  const active = state.iframeDoc?.querySelector<HTMLElement>('[contenteditable="true"]');
  if (active) void commitHtmlElement(active);
  state.editing = null;
  state.selectedHtmlId = null;
  state.iframeDoc = null;
  state.iframeElement = null;
  renderTop();
  renderArtboard();
  renderPages();
  renderInspector();
}
function canEditHtmlText(element: Element): boolean {
  if (isSvgTextElement(element)) return Boolean(element.textContent?.trim());
  if (element === element.ownerDocument.body) return false;
  const tag = element.tagName.toLowerCase();
  if (['img', 'br', 'hr', 'input', 'textarea', 'select', 'option', 'iframe', 'svg', 'path', 'style', 'script'].includes(tag)) return false;
  if (!element.textContent?.trim()) return false;
  const inlineTags = new Set(['A', 'SPAN', 'STRONG', 'EM', 'B', 'I', 'BR', 'CODE', 'SMALL', 'MARK', 'U', 'S']);
  return Array.from(element.children).every(child => inlineTags.has(child.tagName));
}
function setupHtmlEditing(iframe: HTMLIFrameElement, pageId: string, blockId?: string): void {
  const contentDocument = iframe.contentDocument;
  if (!contentDocument) { toast('Cannot enter HTML edit mode.', 'error'); return; }
  state.iframeDoc = contentDocument;
  state.iframeElement = iframe;
  const style = contentDocument.createElement('style');
  style.setAttribute('data-hc-editor', '');
  style.textContent = '[data-hc-hover]{outline:1px solid rgba(109,91,208,.52) !important;outline-offset:3px !important;}[data-hc-selected]{outline:2px solid #6d5bd0 !important;outline-offset:3px !important;}[data-hc-editing]{outline:2px dashed #7c3aed !important;outline-offset:4px !important;cursor:text !important;}a[href]{cursor:default !important;}';
  contentDocument.head?.appendChild(style);
  installHtmlHoverHighlight(contentDocument);
  installHtmlKeyboardShortcuts(contentDocument, htmlEditingContext());
  contentDocument.addEventListener('click', event => {
    const target = event.target as Element;
    if (openFormulaEditing(target, formulaEditingContext)) { event.preventDefault(); event.stopPropagation(); return; }
    if (target.closest('[contenteditable="true"]')) return;
    event.preventDefault(); event.stopPropagation();
    const candidate = target.closest('[data-hc-id]') || contentDocument.body;
    if (candidate === selectedHtmlElement() && canEditHtmlText(candidate)) {
      startInlineTextEdit(candidate as HTMLElement);
      return;
    }
    selectHtmlElement(candidate);
  }, true);
  contentDocument.addEventListener('dblclick', event => {
    event.preventDefault(); event.stopPropagation();
    const target = event.target as Element;
    startInlineTextEdit((target.closest('[data-hc-id]') || contentDocument.body) as HTMLElement);
  }, true);
  contentDocument.addEventListener('input', event => {
    const target = (event.target as Element).closest('[contenteditable="true"]');
    if (target) scheduleHtmlCommit(target as HTMLElement);
  }, true);
  contentDocument.addEventListener('blur', event => {
    const target = event.target as HTMLElement;
    if (target && target.getAttribute && target.getAttribute('contenteditable') === 'true') void commitHtmlElement(target);
  }, true);
  contentDocument.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !(event.target as Element).closest('input, textarea, select, [contenteditable="true"]')) {
      const selected = selectedHtmlElement();
      if (selected && canEditHtmlText(selected)) {
        event.preventDefault();
        startInlineTextEdit(selected as HTMLElement);
      }
      return;
    }
    if (event.key !== 'Escape') return;
    event.preventDefault();
    const active = contentDocument.activeElement as HTMLElement | null;
    if (active && active.getAttribute('contenteditable') === 'true') {
      active.setAttribute('contenteditable', 'false');
      active.removeAttribute('data-hc-editing');
      void commitHtmlElement(active);
    } else exitHtmlEdit();
  }, true);
  contentDocument.addEventListener('selectionchange', () => {
    if (!state.editing) return;
    const selection = contentDocument.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) { htmlSelectionEditor.hide(); return; }
    const node = selection.anchorNode?.nodeType === 3 ? selection.anchorNode.parentElement : selection.anchorNode as Element | null;
    const element = node?.closest?.('[data-hc-id]') || null;
    if (!element) { htmlSelectionEditor.hide(); return; }
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    htmlSelectionEditor.show(state.activePageId || '', element.getAttribute('data-hc-id') || '', rect);
  }, true);
  contentDocument.addEventListener('submit', event => { event.preventDefault(); }, true);
  renderInspector();
}
function selectHtmlElement(element: Element): void {
  const contentDocument = state.iframeDoc;
  if (!contentDocument) return;
  contentDocument.querySelectorAll('[data-hc-selected]').forEach(node => node.removeAttribute('data-hc-selected'));
  element.setAttribute('data-hc-selected', 'true');
  state.selectedHtmlId = element.getAttribute('data-hc-id');
  renderInspector();
  void syncActive();
}
function startInlineTextEdit(element: Element): void {
  if (!state.iframeDoc) return;
  if (openFormulaEditing(element, formulaEditingContext)) return;
  const previous = state.iframeDoc.querySelector('[contenteditable="true"]') as HTMLElement | null;
  if (previous && previous !== element) {
    previous.setAttribute('contenteditable', 'false');
    previous.removeAttribute('data-hc-editing');
    void commitHtmlElement(previous);
  }
  if (isSvgTextElement(element)) {
    if (!state.iframeElement) return;
    openSvgTextEditor({
      iframe: state.iframeElement,
      element,
      onCommit: text => {
        element.textContent = text;
        if (!state.editing) return;
        void commitSvgText(element, text, { pageId: state.editing.pageId, blockId: state.editing.blockId, newId: genId, apply: ops => applyOps(ops, { refreshArtboard: false }), select: selectHtmlElement, toast });
      },
    });
    return;
  }
  const htmlElement = element as HTMLElement;
  selectHtmlElement(htmlElement);
  htmlElement.setAttribute('contenteditable', 'true');
  htmlElement.setAttribute('data-hc-editing', 'true');
  htmlElement.focus();
  try {
    const range = state.iframeDoc.createRange();
    range.selectNodeContents(htmlElement);
    range.collapse(false);
    const selection = state.iframeDoc.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
  } catch { /* caret fallback */ }
}

let htmlCommitTimer: ReturnType<typeof setTimeout> | undefined;
let htmlCommitElement: HTMLElement | null = null;
let htmlCommitInFlight: { element: HTMLElement; promise: Promise<void> } | null = null;
function scheduleHtmlCommit(element: HTMLElement): void {
  htmlCommitElement = element;
  if (htmlCommitTimer) clearTimeout(htmlCommitTimer);
  htmlCommitTimer = setTimeout(() => { if (htmlCommitElement) void commitHtmlElement(htmlCommitElement); }, 700);
}
async function commitHtmlElement(element: HTMLElement): Promise<void> {
  if (htmlCommitInFlight?.element === element) return htmlCommitInFlight.promise;
  if (htmlCommitElement === element) htmlCommitElement = null;
  if (htmlCommitTimer) { clearTimeout(htmlCommitTimer); htmlCommitTimer = undefined; }
  if (!state.doc || !state.editing || !element.isConnected) return;
  const targetId = element.getAttribute('data-hc-id');
  if (!targetId) return;
  renderLatexInElement(element, genId);
  const clone = element.cloneNode(true) as HTMLElement;
  clone.removeAttribute('contenteditable');
  clone.removeAttribute('data-hc-selected');
  clone.removeAttribute('data-hc-editing');
  const pageId = state.editing.pageId;
  const blockId = state.editing.blockId;
  const op: HcOp = { op: 'html_patch', pageId, ...(blockId ? { blockId } : {}), patches: [{ op: 'set_html', target: targetId, html: clone.innerHTML }] };
  const promise = applyOps([op], { refreshArtboard: false }).then(() => undefined);
  htmlCommitInFlight = { element, promise };
  try { await promise; }
  finally { if (htmlCommitInFlight?.promise === promise) htmlCommitInFlight = null; }
}
/** Commit pending DOM text before a tab switch can detach its editing iframe. */
async function flushPendingHtmlEdit(): Promise<void> {
  while (htmlCommitInFlight || htmlCommitElement) {
    const inFlight = htmlCommitInFlight;
    if (inFlight) { await inFlight.promise; continue; }
    const element = htmlCommitElement;
    if (!element) continue;
    if (!element.isConnected) {
      if (htmlCommitElement === element) htmlCommitElement = null;
      if (htmlCommitTimer) { clearTimeout(htmlCommitTimer); htmlCommitTimer = undefined; }
      continue;
    }
    await commitHtmlElement(element);
  }
}
function selectedHtmlElement(): Element | null {
  if (!state.iframeDoc || !state.selectedHtmlId) return null;
  return state.iframeDoc.querySelector('[data-hc-id="' + state.selectedHtmlId.replace(/"/g, '\\"') + '"]');
}
function htmlEditingContext(): HtmlEditingContext {
  return {
    getEditing: () => state.editing,
    getIframeDoc: () => state.iframeDoc,
    getSelectedElement: () => selectedHtmlElement(),
    selectElement: element => selectHtmlElement(element),
    applyOps: (ops, options) => applyOps(ops, options),
    toast,
    renderInspector,
    newId: genId,
    undo: () => { void undo(); },
    redo: () => { void redo(); },
  };
}
function renderHtmlInspector(): void {
  renderHtmlInspectorPanel({
    root: el('inspectorPanel'), contentDocument: state.iframeDoc, editing: state.editing, context: htmlEditingContext(),
    editText: element => startInlineTextEdit(element),
    openSource: target => openSourceEditor(target),
  });
}
function field(id: string, label: string, inputHtml: string): string {
  const labelId = id + 'Label';
  const labelledInput = inputHtml.replace(/<(input|textarea|select)\b/, '<$1 aria-labelledby="' + labelId + '"');
  return '<div class="field"><span id="' + labelId + '">' + esc(label) + '</span>' + labelledInput + '</div>';
}
function renderInspector(): void {
  if (state.editing) { renderHtmlInspector(); return; }
  if (!state.doc) return;
  const selected = selectedBlocks();
  if (selected.length > 1) { renderMultiSelectionInspector(selected); return; }
  const block = activeBlock();
  if (block) { renderBlockInspector(); return; }
  renderPageInspector();
}
function renderMultiSelectionInspector(blocks: HcBlock[]): void {
  const root = el('inspectorPanel');
  const groupIds = new Set(blocks.map(block => block.groupId).filter(Boolean));
  let html = '<section class="inspector-section"><div class="inspector-title">Selection · ' + blocks.length + ' blocks</div>';
  html += '<p class="muted">' + blocks.map(block => esc(block.name || block.type)).join(' · ') + '</p>';
  if (groupIds.size) html += '<p class="muted">Group: ' + esc([...groupIds].join(', ')) + '</p>';
  html += '<div class="actions-row"><button id="multiGroupBtn" class="btn tiny">Group</button><button id="multiContainerBtn" class="btn tiny">Wrap in container</button><button id="multiUngroupBtn" class="btn tiny">Ungroup</button><button id="multiDuplicateBtn" class="btn tiny">Duplicate</button><button id="multiComponentPackExportBtn" class="btn tiny">Export pack</button><button id="multiClearBtn" class="btn tiny">Clear</button><button id="multiDeleteBtn" class="btn tiny danger">Delete</button></div></section>';
  html += '<section class="inspector-section"><div class="inspector-title">Multi-transform</div><div class="hint-card">Drag any selected block to move the whole selection. Arrow keys nudge all selected blocks. Group keeps them selectable as one unit. Click empty canvas and drag to marquee-select.</div></section>';
  root.innerHTML = html;
  qs<HTMLButtonElement>('#multiGroupBtn')?.addEventListener('click', () => { void groupSelectedBlocks(); });
  qs<HTMLButtonElement>('#multiContainerBtn')?.addEventListener('click', () => { void wrapSelectedInContainer(); });
  qs<HTMLButtonElement>('#multiUngroupBtn')?.addEventListener('click', () => { void ungroupSelectedBlocks(); });
  qs<HTMLButtonElement>('#multiDuplicateBtn')?.addEventListener('click', () => { void duplicateActiveBlock(); });
  qs<HTMLButtonElement>('#multiComponentPackExportBtn')?.addEventListener('click', () => { void exportSelectedComponentPack(); });
  qs<HTMLButtonElement>('#multiClearBtn')?.addEventListener('click', () => setBlockSelection([]));
  qs<HTMLButtonElement>('#multiDeleteBtn')?.addEventListener('click', () => { void deleteSelectedBlocks(); });
}
function renderPageInspector(): void {
  const root = el('inspectorPanel');
  const page = activePage();
  if (!page) { root.innerHTML = '<p class="empty-state">No canvas open.</p>'; return; }
  const blocks = page.blocks || [];
  const skillsGuide = Boolean(state.doc && isHcanvasSkillsDocId(state.doc.id));
  let html = state.doc ? (skillsGuide ? skillsAgentIdsMarkup(agentTargetForPage(state.doc, page, windowSessionId)) : agentIdsMarkup(agentTargetForPage(state.doc, page, windowSessionId))) : '';
  html += '<section class="inspector-section"><div class="inspector-title">Page</div>';
  // Notebook pages have an inline-editable toolbar title, so the Inspector's
  // duplicate Name field is unnecessary there. Other page modes still need it.
  const inlineTitleEditable = page.mode === 'extension' && page.extension?.format === 'hadamard-notebook';
  if (!inlineTitleEditable) html += field('pageName', 'Name', '<input id="pageName" value="' + esc(page.name) + '">');
  if (page.mode === 'infinite') html += field('pageSurface', 'Surface', '<input id="pageSurface" readonly value="Infinite · no page bounds">');
  else html += '<div class="field-row">' + field('pageWidth', 'Width', '<input id="pageWidth" type="number" value="' + page.width + '">') + field('pageHeight', 'Height', '<input id="pageHeight" type="number" value="' + page.height + '">') + '</div>';
  html += '<div class="field"><span>Background</span><div class="swatch-row"><input id="pageBgPicker" type="color" aria-label="Background color picker" value="' + esc(toHex(page.background)) + '"><input id="pageBg" aria-label="Background color value" value="' + esc(page.background) + '"></div></div>';
  html += '<div class="field"><span>Mode</span><input aria-label="Page mode" readonly value="' + esc(page.mode === 'extension' ? 'extension page · ' + extensionPageFormatLabel(page.extension?.format || '') : page.markdown !== undefined ? 'markdown document' : page.mode === 'infinite' ? 'infinite canvas' : page.mode) + '"></div>';
  html += field('pageNotes', 'Notes for agent', '<textarea id="pageNotes" rows="2">' + esc(page.notes || '') + '</textarea>');
  html += '<div class="actions-row">';
  if (page.mode === 'html') html += '<button id="pageSourceBtn" class="btn tiny">Edit HTML source</button>';
  else html += '<button id="pageAddHtmlBtn" class="btn tiny">Add HTML block</button><button id="pageAddTextBtn" class="btn tiny">Add text</button>';
  if (page.mode === 'infinite') html += '<button id="pageFitContentBtn" class="btn tiny">Fit content</button>';
  html += '<button id="pageOpenFolderBtn" class="btn tiny">Open page files</button>';
  html += '<button id="pageSaveMasterBtn" class="btn tiny">Save as master</button>';
  html += '<button id="pageDeleteBtn" class="btn tiny danger">Delete page</button></div></section>';
  html += '<section class="inspector-section"><div class="inspector-title">Page structure</div><p class="muted">' + (page.mode === 'extension' ? 'Extension page · ' + esc(extensionPageFormatLabel(page.extension?.format || '')) : page.mode === 'html' ? 'HTML page · direct edit enabled' : page.mode === 'infinite' ? 'Infinite canvas · ' + blocks.length + ' block' + (blocks.length === 1 ? '' : 's') + ' · no page bounds' : blocks.length + ' block' + (blocks.length === 1 ? '' : 's') + ' · double-click a block to edit') + '</p>';
  if (page.mode === 'html') html += '<div class="hint-card">Double-click anywhere in the page to enter HTML edit mode. Double-click text or SVG labels to edit them; Esc exits. The Agent tab exposes the CLI protocol.</div>';
  if (page.mode === 'infinite') html += '<div class="hint-card">Two-finger scroll to pan, pinch or Ctrl/Cmd+wheel to zoom, Shift+wheel to pan horizontally. Hold Space or middle-drag for temporary panning. Drag shapes to size them; exports crop to content.</div>';
  if (page.mode === 'canvas') html += '<div class="hint-card">Two-finger scroll to pan, pinch or Ctrl/Cmd+wheel to zoom. Hold Space or middle-drag for temporary panning.</div>';
  html += '</section>';
  if (page.mode === 'canvas' || page.mode === 'infinite') { html += pluginPickerMarkup(); }
  root.innerHTML = html;
  bindPageInspector(page);
}
function bindPageInspector(page: HcPage): void {
  const applyPage = async (patch: Record<string, unknown>, refresh = false): Promise<void> => {
    await applyOps([{ op: 'update_page', pageId: page.id, patch } as HcOp], { refreshArtboard: refresh });
  };
  if (state.doc && isHcanvasSkillsDocId(state.doc.id)) bindSkillsAgentIdButton(el('inspectorPanel'), skillsGuideCliCommand({ workspace: boot.workspace }), (text, message) => { void copyText(text, message); });
  else if (state.doc) bindAgentIdButtons(el('inspectorPanel'), agentTargetForPage(state.doc, page, windowSessionId), (text, message) => { void copyText(text, message); }, boot.workspace);
  qs<HTMLInputElement>('#pageName')?.addEventListener('change', event => { void applyPage({ name: (event.target as HTMLInputElement).value }); });
  qs<HTMLInputElement>('#pageWidth')?.addEventListener('change', event => { void applyPage({ width: Math.max(100, Number((event.target as HTMLInputElement).value) || page.width) }, true); });
  qs<HTMLInputElement>('#pageHeight')?.addEventListener('change', event => { void applyPage({ height: Math.max(100, Number((event.target as HTMLInputElement).value) || page.height) }, true); });
  const bg = el<HTMLInputElement>('pageBg');
  const picker = el<HTMLInputElement>('pageBgPicker');
  picker.addEventListener('input', () => { bg.value = picker.value; previewPageBackground(picker.value); });
  bg.addEventListener('change', () => { picker.value = toHex(bg.value); void applyPage({ background: bg.value }, true); });
  el<HTMLTextAreaElement>('pageNotes').addEventListener('change', event => { void applyPage({ notes: (event.target as HTMLTextAreaElement).value }); });
  qs<HTMLButtonElement>('#pageSourceBtn')?.addEventListener('click', () => openSourceEditor({ pageId: page.id }));
  qs<HTMLButtonElement>('#pageAddHtmlBtn')?.addEventListener('click', () => requestInsert('html'));
  qs<HTMLButtonElement>('#pageAddTextBtn')?.addEventListener('click', () => requestInsert('text'));
  qs<HTMLButtonElement>('#pageFitContentBtn')?.addEventListener('click', () => fitPage());
  qs<HTMLButtonElement>('#pageOpenFolderBtn')?.addEventListener('click', () => { void revealProjectFolder(undefined, 'documents'); });
  qs<HTMLButtonElement>('#pageSaveMasterBtn')?.addEventListener('click', () => openSaveMasterModal(page));
  qs<HTMLButtonElement>('#pageDeleteBtn')?.addEventListener('click', () => { void deletePages([page.id]); });
  const openGallery = (): void => openPluginGallery({
    request: api,
    reload: () => loadExternalPlugins(api),
    onChanged: renderInspector,
    open: openGallery,
    close: () => closeModal(),
    openManager,
    openModal: html => openModal(html),
    toast,
  });
  const openStudio = (pluginId?: string): void => openPluginStudio({
    catalog: getPluginCatalog(),
    request: api,
    reload: () => loadExternalPlugins(api),
    openManager,
    openModal: html => openModal(html),
    closeModal: () => closeModal(),
    confirm: message => confirmDialog(message),
    toast,
  }, pluginId);
  const openManager = (): void => openPluginManager({
    catalog: getPluginCatalog(),
    request: api,
    reload: () => loadExternalPlugins(api),
    onChanged: renderInspector,
    open: openManager,
    openGallery,
    openStudio,
    confirm: message => confirmDialog(message),
    close: () => closeModal(),
    openModal: html => openModal(html),
    toast,
  });
  const addPluginBlock = (plugin: HcBlockPlugin): void => {
    const extra: Partial<HcBlock> = { data: plugin.defaultData(), name: plugin.label };
    if (plugin.defaultSize) { extra.w = plugin.defaultSize.w; extra.h = plugin.defaultSize.h; }
    void addBlock(plugin.type, extra);
  };
  bindPluginPicker(el('inspectorPanel'), plugin => {
    addPluginBlock(plugin);
  }, async () => {
    const result = await loadExternalPlugins(api);
    toast('Plugins: ' + result.loaded + ' block' + (result.loaded === 1 ? '' : 's') + ' loaded' + (result.errors.length ? ' · ' + result.errors.length + ' error' + (result.errors.length === 1 ? '' : 's') : ''), result.errors.length ? 'error' : 'success');
    renderInspector();
  }, () => openManager());
}
function renderBlockInspector(): void {
  const block = activeBlock();
  const page = activePage();
  if (!block || !page) return;
  const root = el('inspectorPanel');
  let html = '<section class="inspector-section"><div class="inspector-title">Block · ' + esc(block.type) + '</div>';
  html += field('blockName', 'Name', '<input id="blockName" value="' + esc(block.name || '') + '" placeholder="Optional label">');
  html += '<div class="field-row">' + field('blockX', 'X', '<input id="blockX" type="number" value="' + block.x + '">') + field('blockY', 'Y', '<input id="blockY" type="number" value="' + block.y + '">') + '</div>';
  html += '<div class="field-row">' + field('blockW', 'W', '<input id="blockW" type="number" value="' + block.w + '">') + field('blockH', 'H', '<input id="blockH" type="number" value="' + block.h + '">') + '</div>';
  if (block.type === 'html') html += '<div class="hint-card">Double-click the block to edit HTML in place. Stable IDs stay attached to elements.</div>';
  if (block.shape === 'frame') html += '<div class="hint-card">A frame is a visual container, not a canvas boundary. It does not clip content. Drag the frame to move its <code>frameId</code> children, or <strong>Dissolve frame</strong> to keep children and remove the frame.</div>';
  html += notebookReferenceInspectorMarkup(block);
  html += '<div class="actions-row">';
  if (block.type === 'html') html += '<button id="blockEditHtmlBtn" class="btn tiny primary">Edit HTML</button><button id="blockSourceBtn" class="btn tiny">Source</button>';
  if (block.type === 'markdown' || block.type === 'code' || block.type === 'text' || block.type === 'svg') html += '<button id="blockSourceBtn" class="btn tiny' + (block.type === 'svg' ? ' primary' : '') + '">' + (block.type === 'svg' ? 'Edit SVG code' : 'Edit source') + '</button>';
  if (block.type === 'math') html += '<button id="blockMathEditBtn" class="btn tiny primary">Edit formula</button>';
  if (block.type === 'image') html += '<button id="blockImageBtn" class="btn tiny">Set image URL</button>';
  html += notebookReferenceActionMarkup(block);
  if (block.shape === 'frame') html += '<button id="blockDissolveFrameBtn" class="btn tiny">Dissolve frame</button>';
  html += '<button id="blockFrontBtn" class="btn tiny">Front</button><button id="blockBackBtn" class="btn tiny">Back</button><button id="blockDeleteBtn" class="btn tiny danger">Delete</button></div></section>';
  html += '<section class="inspector-section"><div class="inspector-title">Style</div>';
  html += '<div class="field"><span>Rotation</span><input id="blockRotation" type="number" step="1" value="' + (Number(block.rotation) || 0) + '"></div>';
  if (block.type === 'math') html += '<div class="field"><span>LaTeX</span><textarea id="blockMathTex" rows="3">' + esc(String(block.data?.tex || '')) + '</textarea></div>';
  if (block.type === 'shape') {
    const shapeOptions = listHcShapeCategories().map(category => '<optgroup label="' + esc(category) + '">' + listHcShapes().filter(shape => !shape.hidden && shape.category === category).map(shape => '<option value="' + shape.id + '"' + (block.shape === shape.id ? ' selected' : '') + '>' + esc(shape.label) + '</option>').join('') + '</optgroup>').join('');
    html += '<div class="field"><span>Shape</span><select id="blockShape">' + shapeOptions + (block.shape === 'polygon' ? '<optgroup label="Cut"><option value="polygon" selected>Polygon</option></optgroup>' : '') + '</select></div>';
    html += '<div class="field"><span>Shape text</span><textarea id="blockShapeText" rows="2">' + esc(block.text || '') + '</textarea></div>';
  }
  if (block.type === 'text' || block.type === 'markdown' || block.type === 'shape') {
    const selectedFont = fontOptionFor(block.style?.fontFamily);
    html += '<div class="field"><span>Font</span><select id="blockFontFamily">' + FONT_OPTIONS.map(option => '<option value="' + esc(option.family) + '"' + (option.id === selectedFont.id ? ' selected' : '') + '>' + esc(option.label) + ' · ' + esc(option.description) + '</option>').join('') + '</select></div>';
    html += '<div class="field-row">' + field('blockFontSize', 'Font size', '<input id="blockFontSize" type="number" value="' + (block.style?.fontSize || (block.type === 'shape' ? 18 : 20)) + '">') + field('blockColor', 'Color', '<input id="blockColor" type="color" value="' + esc(toHex(String(block.style?.color || '#1d232e'))) + '">') + '</div>';
  }
  if (block.type === 'shape' || block.type === 'html' || block.type === 'markdown') {
    html += '<div class="field-row">' + field('blockFill', 'Fill', '<input id="blockFill" type="color" value="' + esc(toHex(String(block.style?.fill || '#f3e8ff'))) + '">') + field('blockStroke', 'Stroke', '<input id="blockStroke" type="color" value="' + esc(toHex(String(block.style?.stroke || '#a855f7'))) + '">') + '</div>';
  }
  if (block.type === 'freehand' || block.type === 'arrow' || block.type === 'curve' || block.type === 'arc') {
    html += '<div class="field-row">' + field('blockStroke', 'Stroke', '<input id="blockStroke" type="color" value="' + esc(toHex(String(block.style?.stroke || block.style?.color || '#1f2430'))) + '">') + field('blockVectorWidth', 'Width', '<input id="blockVectorWidth" type="number" min="1" max="40" value="' + (block.style?.strokeWidth || 2) + '">') + '</div>';
    if (block.type === 'arrow') html += arrowInspectorMarkup(block);
  }
  html += '</section>';
  html += componentInstanceInspectorMarkup(block);
  html += pluginInspectorMarkup(block);
  html += componentPackExportMarkup(block);
  html += svgPresetSaveMarkup(block);
  root.innerHTML = html;
  bindBlockInspector(block);
}
function bindBlockInspector(block: HcBlock): void {
  const page = activePage();
  if (!page) return;
  const update = async (patch: Partial<HcBlock>, refresh = true): Promise<void> => {
    await applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch } as HcOp], { refreshArtboard: refresh });
    renderInspector();
  };
  bindPluginInspector(el('inspectorPanel'), block, data => { void update({ data }); }, action => { void runPluginAction(block, action, { page, applyOps, createId: genId, select: setBlockSelection, toast }); });
  const applyInstanceValues = (values: Record<string, string>, changedKeys: string[]): void => {
    const currentPage = activePage();
    if (!currentPage) return;
    const ops = buildComponentInstanceOps(currentPage.id, currentPage.blocks || [], block, values, changedKeys);
    if (!ops.length) return;
    void applyOps(ops, { refreshArtboard: true }).then(() => renderInspector());
  };
  bindComponentInstanceInspector(el('inspectorPanel'), block, {
    apply: applyInstanceValues,
    reset: () => {
      const defaults = componentParameterDefaults(block);
      applyInstanceValues(defaults, Object.keys(defaults));
    },
  });
  bindComponentPackExport(el('inspectorPanel'), () => { void exportSelectedComponentPack(); });
  bindSvgPresetSave(el('inspectorPanel'), block, { request: api, toast, onChanged: () => { if (state.doc && activePage()?.id === page.id && state.selectedBlockIds.length === 0 && !state.editing) renderInspector(); } });
  el<HTMLInputElement>('blockName').addEventListener('change', event => { void update({ name: (event.target as HTMLInputElement).value }, false); });
  el<HTMLInputElement>('blockX').addEventListener('change', event => { void update({ x: Number((event.target as HTMLInputElement).value) || 0 }); });
  el<HTMLInputElement>('blockY').addEventListener('change', event => { void update({ y: Number((event.target as HTMLInputElement).value) || 0 }); });
  const resizeVector = (nextW: number, nextH: number): Partial<HcBlock> => {
    if ((block.type !== 'freehand' && block.type !== 'arrow' && block.type !== 'curve') || !block.points?.length) return { w: nextW, h: nextH };
    return { w: nextW, h: nextH, points: block.points.map(point => ({ x: point.x * nextW / block.w, y: point.y * nextH / block.h })) };
  };
  el<HTMLInputElement>('blockW').addEventListener('change', event => { const nextW = Math.max(20, Number((event.target as HTMLInputElement).value) || block.w); void update(resizeVector(nextW, block.h)); });
  el<HTMLInputElement>('blockH').addEventListener('change', event => { const nextH = Math.max(20, Number((event.target as HTMLInputElement).value) || block.h); void update(resizeVector(block.w, nextH)); });
  qs<HTMLButtonElement>('#blockEditHtmlBtn')?.addEventListener('click', () => enterHtmlEdit(page.id, block.id));
  qs<HTMLButtonElement>('#blockSourceBtn')?.addEventListener('click', () => openSourceEditor({ pageId: page.id, blockId: block.id }));
  qs<HTMLButtonElement>('#blockImageBtn')?.addEventListener('click', () => openImageModal(block));
  bindNotebookReferenceInspector(el('inspectorPanel'), block, { update: patch => { void update(patch); }, openSource: notebookReferences.openSource, refresh: notebookReferences.refresh });
  qs<HTMLInputElement>('#blockRotation')?.addEventListener('change', event => { void update({ rotation: Number((event.target as HTMLInputElement).value) || 0 }); });
  qs<HTMLButtonElement>('#blockMathEditBtn')?.addEventListener('click', () => openFormulaModal(block));
  qs<HTMLTextAreaElement>('#blockMathTex')?.addEventListener('change', event => { void update({ data: { ...(block.data || {}), tex: (event.target as HTMLTextAreaElement).value } }); });
  qs<HTMLButtonElement>('#blockDissolveFrameBtn')?.addEventListener('click', () => { void dissolveFrame(block); });
  qs<HTMLButtonElement>('#blockDeleteBtn')?.addEventListener('click', () => { void confirmDialog('Delete this block?').then(ok => { if (ok) void deleteBlock(page.id, block.id); }); });
  qs<HTMLButtonElement>('#blockFrontBtn')?.addEventListener('click', () => { void update({ z: Math.max(...(page.blocks || []).map(item => item.z)) + 1 }); });
  qs<HTMLButtonElement>('#blockBackBtn')?.addEventListener('click', () => { void update({ z: Math.min(...(page.blocks || []).map(item => item.z)) - 1 }); });
  const fontSize = qs<HTMLInputElement>('#blockFontSize');
  const fontFamily = qs<HTMLSelectElement>('#blockFontFamily');
  const color = qs<HTMLInputElement>('#blockColor');
  const fill = qs<HTMLInputElement>('#blockFill');
  const stroke = qs<HTMLInputElement>('#blockStroke');
  const vectorWidth = qs<HTMLInputElement>('#blockVectorWidth');

  const shapeSelect = qs<HTMLSelectElement>('#blockShape');
  if (shapeSelect) shapeSelect.addEventListener('change', () => { if (isHcShape(shapeSelect.value)) void update({ shape: shapeSelect.value }, true); });
  qs<HTMLTextAreaElement>('#blockShapeText')?.addEventListener('change', () => { void update({ text: qs<HTMLTextAreaElement>('#blockShapeText')?.value || '' }); });
  if (fontSize) fontSize.addEventListener('change', () => { void update({ style: { ...(block.style || {}), fontSize: Number(fontSize.value) || 20 } }); });
  if (fontFamily) fontFamily.addEventListener('change', () => { void update({ style: { ...(block.style || {}), fontFamily: fontFamily.value } }); });
  if (color) color.addEventListener('input', () => previewBlockStyle(block.id, { color: color.value }));
  if (color) color.addEventListener('change', () => { void update({ style: { ...(block.style || {}), color: color.value } }); });
  if (fill) fill.addEventListener('input', () => previewBlockStyle(block.id, { fill: fill.value }));
  if (fill) fill.addEventListener('change', () => { void update({ style: { ...(block.style || {}), fill: fill.value } }); });
  if (stroke) stroke.addEventListener('input', () => previewBlockStyle(block.id, { stroke: stroke.value }));
  if (stroke) stroke.addEventListener('change', () => { void update({ style: { ...(block.style || {}), stroke: stroke.value } }); });
  if (vectorWidth) vectorWidth.addEventListener('change', () => { void update({ style: { ...(block.style || {}), strokeWidth: Math.max(1, Math.min(40, Number(vectorWidth.value) || 2)) } }); });
  if (block.type === 'arrow') bindArrowInspector(block, el('inspectorPanel'), patch => { void update(patch); });
}
function initials(value: string): string {
  return value.split(/[\s_-]+/).filter(Boolean).slice(0, 2).map(part => part[0]!.toUpperCase()).join('') || 'A';
}
function renderPresence(): void {
  const bar = el('presenceBar');
  if (!bar) return;
  const active = state.presence.filter(item => !item.stale);
  bar.textContent = '';
  if (!active.length) { bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  bar.title = active.map(item => item.actor + ' · ' + item.docTitle + (item.pageName ? ' / ' + item.pageName : '')).join('\n');
  active.slice(0, 5).forEach(item => {
    const avatar = document.createElement('span');
    avatar.className = 'presence-avatar';
    avatar.style.background = 'hsl(' + (item.actor.split('').reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 360) + ', 55%, 58%)';
    avatar.textContent = initials(item.actor);
    bar.appendChild(avatar);
  });
  if (active.length > 5) {
    const more = document.createElement('span');
    more.className = 'presence-more';
    more.textContent = '+' + (active.length - 5);
    bar.appendChild(more);
  }
}
async function refreshPresence(): Promise<void> {
  try {
    const snapshot = await api<{ presence?: PresenceEntry[]; docs?: DocSummary[] }>('/api/state');
    state.presence = snapshot.presence || [];
    if (snapshot.docs) state.docs = snapshot.docs;
    renderPresence();
    renderDocs();

  } catch { /* presence is best effort */ }
}
function renderProposalBadge(): void {
  const proposals = state.doc?.proposals || [];
  const pending = proposals.filter(proposal => proposal.status === 'pending');
  const badge = el('proposalCount');
  badge.textContent = String(pending.length);
  badge.classList.toggle('hidden', pending.length === 0);
}
function renderAnnotationBadge(): void {
  const open = (state.doc?.annotations || []).filter(annotation => annotation.status === 'open').length;
  const badge = el('annotationCount');
  badge.textContent = String(open);
  badge.classList.toggle('hidden', open === 0);
}
function renderProposals(): void {
  const root = el('proposalsPanel');
  if (!state.doc) return;
  const proposals = state.doc.proposals;
  renderProposalBadge();
  if (!proposals.length) { root.innerHTML = '<p class="empty-state">No proposals yet. Agents can submit changes with <code>hcanvas propose</code>.</p>'; return; }
  let html = '';
  for (const proposal of proposals.slice().reverse()) {
    const feedback = (proposal.feedback || []).map(item => '<div class="proposal-feedback-item"><strong>' + esc(item.actor) + '</strong><p>' + esc(item.text) + '</p></div>').join('');
    html += '<div class="proposal-card" data-proposal-status="' + esc(proposal.status) + '" data-proposal-id="' + esc(proposal.id) + '"><strong>' + esc(proposal.intent) + '</strong><div class="proposal-meta">' + esc(proposal.actor) + ' · base rev ' + proposal.baseRevision + ' · ' + esc(proposal.status) + '</div>' +
      '<ul class="proposal-op-summary">' + proposalOpSummary(proposal).map(item => '<li>' + esc(item) + '</li>').join('') + '</ul>' +
      '<details class="proposal-raw"><summary>Raw operations</summary><pre>' + esc(JSON.stringify(proposal.ops, null, 2)).slice(0, 4000) + '</pre></details>';
    if (feedback) html += '<div class="proposal-feedback-list"><h5>Feedback</h5>' + feedback + '</div>';
    if (proposal.status === 'pending') {
      html += '<div class="proposal-actions"><button class="btn tiny" data-preview="' + esc(proposal.id) + '">Preview</button><button class="btn tiny primary" data-accept="' + esc(proposal.id) + '">Accept</button><button class="btn tiny" data-reject="' + esc(proposal.id) + '">Reject</button></div>' +
        '<div class="proposal-feedback-compose"><textarea rows="2" data-feedback-input="' + esc(proposal.id) + '" placeholder="Tell the agent what to change in this proposal…"></textarea><button class="btn tiny" data-feedback-send="' + esc(proposal.id) + '">Send feedback</button></div>';
    }
    if (proposal.conflict) html += '<p class="inspector-note">Conflict: ' + esc(proposal.conflict) + '</p>';
    html += '</div>';
  }
  root.innerHTML = html;
  installDecidedProposalCollapses(root);
  root.querySelectorAll<HTMLButtonElement>('[data-preview]').forEach(button => button.addEventListener('click', () => { void openProposalPreview(button.dataset.preview || ''); }));
  root.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach(button => button.addEventListener('click', () => { void resolveProposal(button.dataset.accept || '', true); }));
  root.querySelectorAll<HTMLButtonElement>('[data-reject]').forEach(button => button.addEventListener('click', () => { void resolveProposal(button.dataset.reject || '', false); }));
  root.querySelectorAll<HTMLButtonElement>('[data-feedback-send]').forEach(button => button.addEventListener('click', () => {
    const id = button.dataset.feedbackSend || '';
    const input = root.querySelector<HTMLTextAreaElement>('[data-feedback-input="' + CSS.escape(id) + '"]');
    const text = input?.value.trim() || '';
    if (!text) { toast('Write feedback for the agent first', 'info'); return; }
    button.disabled = true;
    void api<{ doc: HcDocument }>('/api/docs/' + state.doc!.id + '/proposals/' + id + '/feedback', { method: 'POST', body: JSON.stringify({ text, actor: 'human' }) })
      .then(result => { state.doc = result.doc; renderProposals(); toast('Feedback sent to the agent', 'success'); })
      .catch(error => { toast(error instanceof Error ? error.message : String(error), 'error'); button.disabled = false; });
  }));
}

async function openProposalPreview(proposalId: string): Promise<void> {
  if (!state.doc) return;
  const docId = state.doc.id;
  try {
    const result = await api<{ proposal: HcProposal; proposed: HcDocument; stale: boolean }>('/api/docs/' + docId + '/proposals/' + proposalId + '/preview');
    const sections = buildProposalDiff(state.doc, result.proposed);
    openModal('<div class="modal proposal-preview-modal"><div class="modal-head"><div><strong>Proposal preview</strong><small>' + esc(result.proposal.intent) + '</small></div><button class="icon-btn" data-proposal-preview-close title="Close preview" aria-label="Close preview">×</button></div><div class="modal-body">' + renderProposalPreviewHtml(result.proposal, sections, result.stale) + '</div><div class="modal-foot"><button class="btn" data-proposal-preview-close>Close</button></div></div>');
    document.querySelectorAll<HTMLElement>('[data-proposal-preview-close]').forEach(button => button.addEventListener('click', () => closeModal()));
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error');
  }
}
async function resolveProposal(proposalId: string, accept: boolean): Promise<void> {
  if (!state.doc) return;
  try {
    const result = await api<{ doc: HcDocument; conflict?: string }>('/api/docs/' + state.doc.id + '/proposals/' + proposalId + '/' + (accept ? 'accept' : 'reject'), { method: 'POST', body: JSON.stringify({ actor: 'human' }) });
    state.doc = result.doc;
    patchDocSummary(result.doc);
    renderAll();
    toast(result.conflict ? 'Proposal conflicted: ' + result.conflict : accept ? 'Proposal accepted' : 'Proposal rejected', result.conflict ? 'error' : 'success');
  } catch (error) { toast(error instanceof Error ? error.message : String(error), 'error'); }
}
function connectEvents(): void {
  try {
    const source = new EventSource('/api/events?token=' + encodeURIComponent(boot.token));
    source.addEventListener('canvas', event => {
      let payload: Record<string, unknown> = {};
      try { payload = JSON.parse((event as MessageEvent).data) as Record<string, unknown>; } catch { return; }
      if (payload.type === 'doc.changed' && typeof payload.docId === 'string') {
        if (payload.source === clientId) return;
        const docId = payload.docId;
        const revision = Number(payload.revision) || 0;
        // Inactive page tabs share this snapshot too; mark every matching cached
        // document so returning to any of them refetches before restoring its view.
        markCanvasDocumentStale(docId, revision);
        if (docId !== state.doc?.id) return;
        // Keep a pending remote revision while HTML editing. reloadActiveDoc's
        // editing path adopts the latest document without replacing the live DOM.
        pendingRemoteDocId = docId;
        pendingRemoteRevision = Math.max(pendingRemoteRevision, revision);
        if (remoteReloadTimer) clearTimeout(remoteReloadTimer);
        remoteReloadTimer = setTimeout(() => {
          remoteReloadTimer = undefined;
          const pendingRevision = pendingRemoteRevision;
          pendingRemoteDocId = '';
          pendingRemoteRevision = 0;
          void enqueueMutation(async () => {
            if (!state.doc || state.doc.id !== docId || (pendingRevision > 0 && state.doc.revision > pendingRevision)) return;
            await reloadActiveDoc();
          }).catch(error => { setSaveStatus('Reload failed', 'error'); toast(error instanceof Error ? error.message : String(error), 'error'); });
        }, 120);
      }
      if (payload.type === 'annotations.changed' && payload.docId === state.doc?.id) {
        void api<{ doc: HcDocument }>('/api/docs/' + state.doc.id).then(result => {
          state.doc = result.doc;
          patchDocSummary(result.doc);
          renderAnnotationBadge();
          if (state.tab === 'annotations') renderAnnotations();
        }).catch(() => undefined);
      }
      if (payload.type === 'doc.deleted' && typeof payload.docId === 'string') {
        void handleDeletedDocument(payload.docId);
      }
      if (payload.type === 'settings.changed' && payload.settings && typeof payload.settings === 'object' && !Array.isArray(payload.settings)) {
        applyHcanvasAppearance((payload.settings as { appearance?: HcanvasAppearance }).appearance);
      }
      if (payload.type === 'session.changed') {
        if (presenceRefreshTimer) clearTimeout(presenceRefreshTimer);
        presenceRefreshTimer = setTimeout(() => { presenceRefreshTimer = undefined; void refreshPresence(); }, 250);
      }
      if ((payload.type === 'proposal.created' || payload.type === 'proposal.resolved' || payload.type === 'proposal.feedback') && state.doc) {
        void api<{ doc: HcDocument }>('/api/docs/' + state.doc.id).then(result => { state.doc = result.doc; renderProposals(); renderAll(); }).catch(() => undefined);
      }
    });
  } catch { /* SSE optional */ }
}
async function deletePage(pageId: string): Promise<void> {
  await deletePages([pageId]);
}
async function deleteActiveBlock(): Promise<void> {
  const page = activePage();
  if (!page || !state.activeBlockId) return;
  await deleteBlock(page.id, state.activeBlockId);
}
async function deleteBlock(pageId: string, blockId: string): Promise<void> {
  state.activeBlockId = null;
  state.selectedBlockIds = [];
  await applyOps([{ op: 'delete_block', pageId, blockId }], { refreshArtboard: true });
  renderInspector();
}
interface ExtensionPageFormatOption {
  extensionId: string;
  formatId: string;
  label: string;
}

function extensionPageFormats(): ExtensionPageFormatOption[] {
  const result: ExtensionPageFormatOption[] = [];
  for (const extension of getExtensionCatalog().extensions) {
    if (!extension.enabled) continue;
    for (const format of extension.contributes.formats) {
      const viewer = extension.contributes.viewers.find(item => item.id === format.viewer);
      if (!viewer) continue;
      const pageCapable = (format.surfaces || []).includes('page') || (viewer.surfaces || []).includes('page');
      if (pageCapable) result.push({ extensionId: extension.id, formatId: format.id, label: format.label || format.id });
    }
  }
  return result;
}

function openAddExtensionPageModal(): void {
  const formats = extensionPageFormats();
  if (!formats.length) {
    toast('No extension page formats are installed. Enable an extension with a page viewer.', 'info');
    return;
  }
  const rows = formats.map((format, index) => '<button type="button" class="btn" data-ext-page-format="' + index + '" style="display:block;width:100%;text-align:left;margin:0 0 8px">' + esc(format.label) + '<small style="display:block;color:#8a8276;font-size:10px;margin-top:2px">' + esc(format.extensionId) + ' · ' + esc(format.formatId) + '</small></button>').join('');
  openModal('<div class="modal small"><div class="modal-head"><div><strong>Add extension page</strong><small>Choose a page format contributed by an enabled extension.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body">' + rows + '</div><div class="modal-foot"><button class="btn" data-close>Cancel</button></div></div>');
  document.querySelectorAll<HTMLButtonElement>('[data-ext-page-format]').forEach(button => {
    button.addEventListener('click', () => {
      const format = formats[Number(button.dataset.extPageFormat)];
      if (format) void createExtensionPage(format);
    });
  });
}

async function createExtensionPage(option: ExtensionPageFormatOption): Promise<void> {
  closeModal();
  const page: HcPage = {
    id: genId('page'),
    name: option.label,
    mode: 'extension',
    width: 1280,
    height: 800,
    background: '#ffffff',
    extension: { format: option.formatId, data: {} },
  };
  const result = await applyOps([{ op: 'add_page', page } as HcOp], { refreshArtboard: false });
  if (!result) return;
  selectPage(page.id);
  toast('Added extension page: ' + option.label, 'success');
}

interface ToolListEntry {
  id: string;
  label: string;
  extensionId: string;
  extensionName: string;
  enabled: boolean;
  trusted: boolean;
  command: string[];
}

async function openToolRunner(): Promise<void> {
  let tools: ToolListEntry[] = [];
  try {
    const result = await api<{ tools?: ToolListEntry[] }>('/api/tools');
    tools = Array.isArray(result.tools) ? result.tools : [];
  } catch (error) {
    toast(error instanceof Error ? error.message : String(error), 'error');
    return;
  }
  if (!tools.length) {
    toast('No user tools are contributed by installed extensions.', 'info');
    return;
  }
  const rows = tools.map((tool, index) => {
    const state = !tool.enabled ? 'disabled' : !tool.trusted ? 'needs trust' : 'ready';
    return '<button type="button" class="btn" data-tool-index="' + index + '" style="display:block;width:100%;text-align:left;margin:0 0 8px"' + (tool.enabled && tool.trusted ? '' : ' disabled') + '>' +
      esc(tool.label) + '<small style="display:block;color:#8a8276;font-size:10px;margin-top:2px">' + esc(tool.extensionName) + ' · ' + esc(tool.command.join(' ')) + ' · ' + state + '</small></button>';
  }).join('');
  openModal('<div class="modal small"><div class="modal-head"><div><strong>Run a contributed tool</strong><small>Tools run argv-only commands declared by trusted extensions. Output appears in the bottom Output panel.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body">' + rows + '</div><div class="modal-foot"><button class="btn" data-close>Cancel</button></div></div>');
  document.querySelectorAll<HTMLButtonElement>('[data-tool-index]').forEach(button => {
    button.addEventListener('click', async () => {
      const tool = tools[Number(button.dataset.toolIndex)];
      if (!tool) return;
      closeModal();
      terminalDock?.showOutput();
      terminalDock?.appendOutput('$ ' + tool.command.join(' '));
      try {
        const result = await api<{ exitCode?: number | null; stdout?: string; stderr?: string; timedOut?: boolean; error?: string }>('/api/tools/run', { method: 'POST', body: JSON.stringify({ id: tool.id }) });
        if (result.stdout) for (const line of String(result.stdout).split(/\r?\n/)) if (line) terminalDock?.appendOutput(line);
        if (result.stderr) for (const line of String(result.stderr).split(/\r?\n/)) if (line) terminalDock?.appendOutput('[stderr] ' + line);
        const diagnostic = /^(.*?):(\d+):(?:(\d+):)?\s*(error|warning):\s*(.*)$/i;
        for (const line of (String(result.stdout || '') + '\n' + String(result.stderr || '')).split(/\r?\n/)) {
          const match = diagnostic.exec(line);
          if (!match) continue;
          terminalDock?.appendProblem({
            file: match[1],
            line: Number(match[2]),
            ...(match[3] ? { column: Number(match[3]) } : {}),
            severity: match[4]!.toLowerCase() === 'warning' ? 'warning' : 'error',
            message: match[5] || '',
          });
        }
        if (result.timedOut) terminalDock?.appendOutput('[tool timed out]');
        else terminalDock?.appendOutput('[exit ' + String(result.exitCode ?? '?') + ']');
        toast(tool.label + ' finished' + (result.exitCode === 0 ? '' : ' with errors'), result.exitCode === 0 ? 'success' : 'error');
      } catch (error) {
        terminalDock?.appendOutput('[tool error] ' + (error instanceof Error ? error.message : String(error)));
        toast(error instanceof Error ? error.message : String(error), 'error');
      }
    });
  });
}

function openShapePicker(): void {
  shapePicker?.open();
}
function requestInsert(type: HcBlock['type']): void {
  if (type === 'image') { openImageModal(); return; }
  const page = activePage();
  if (!page) return;
  if (page.mode === 'html' || page.mode === 'extension') { toast('Switch to a Canvas or Infinite page to add blocks.', 'info'); return; }
  state.pendingInsert = type;
  state.tool = 'select';
  setBlockSelection([]);
  toast(type === 'shape' ? 'Click for a default shape or drag to draw it. Esc cancels.' : 'Click the canvas to place ' + type + '. Esc cancels.', 'info');
}
function cancelInsert(): void {
  if (!state.pendingInsert) return;
  state.pendingInsert = null;
  state.pendingShape = null;
  renderToolbarState();
}
async function dissolveFrame(block: HcBlock): Promise<void> {
  const page = activePage();
  if (!page || block.shape !== 'frame') return;
  const children = (page.blocks || []).filter(item => item.frameId === block.id);
  const ops: HcOp[] = children.map(child => ({ op: 'update_block', pageId: page.id, blockId: child.id, patch: { frameId: null } } as HcOp));
  ops.push({ op: 'delete_block', pageId: page.id, blockId: block.id } as HcOp);
  const result = await applyOps(ops, { refreshArtboard: true });
  if (!result) return;
  setBlockSelection(children.map(child => child.id));
  toast('Frame dissolved; ' + children.length + ' child block(s) kept', 'success');
}
async function addBlock(type: HcBlock['type'], extra: Partial<HcBlock> = {}, position?: { x: number; y: number }): Promise<boolean> {
  const page = activePage();
  if (!page) return false;
  if (page.mode === 'html' || page.mode === 'extension') { toast('Add blocks on a canvas or infinite page, not an HTML or extension page.', 'error'); return false; }
  const z = Math.max(0, ...(page.blocks || []).map(block => block.z)) + 1;
  const center = position || (page.mode === 'infinite' ? viewportWorldCenter() : { x: page.width / 2, y: page.height / 2 });
  const plugin = blockPlugin(type);
  const blockW = Number(extra.w) || plugin?.defaultSize?.w || 420;
  const blockH = Number(extra.h) || plugin?.defaultSize?.h || 240;
  const startX = page.mode === 'infinite' ? snapCoordinate(center.x - blockW / 2) : Math.max(0, Math.min(Math.max(0, page.width - blockW), Math.round(center.x - blockW / 2)));
  const startY = page.mode === 'infinite' ? snapCoordinate(center.y - blockH / 2) : Math.max(0, Math.min(Math.max(0, page.height - blockH), Math.round(center.y - blockH / 2)));
  const block: HcBlock = {
    id: genId('block'), type, x: startX, y: startY, w: blockW, h: blockH, z, layerId: activeLayerId(page), name: extra.name || plugin?.label || type + ' block',
    ...(plugin && extra.data === undefined ? { data: plugin.defaultData() } : {}),
    ...(type === 'html' ? { html: '<div style="box-sizing:border-box;height:100%;padding:28px;border:1px solid #e7e0d2;border-radius:18px;background:#fffdf8;font-family:Inter,sans-serif;color:#2e2a24"><h2 style="margin:0 0 8px;font-family:Georgia,serif;font-weight:500;font-size:28px;letter-spacing:-.03em">New HTML block</h2><p style="margin:0;font-size:15px;line-height:1.6;color:#655e52">Double-click to edit text directly.</p></div>' } : {}),
    ...(type === 'text' ? { text: 'New text block', style: { fontSize: 30, fontWeight: 600, color: '#1d232e' } } : {}),
    ...(type === 'markdown' ? { markdown: '## New markdown block\n\nWrite **markdown** here.', style: { fill: '#ffffff', radius: 16 } } : {}),
    ...(type === 'code' ? { code: 'const answer = 42;', language: 'ts', style: { fill: '#171923', color: '#e2e8f0', radius: 14 } } : {}),
    ...(type === 'image' ? { src: 'https://images.unsplash.com/photo-1518005020951-eccb494ad742?w=1200&q=80', alt: 'Image' } : {}),
    ...(type === 'shape' ? { shape: 'rect', style: { fill: '#f3e8ff', stroke: '#a855f7', strokeWidth: 1, radius: 16 } } : {}),
    ...(type === 'math' ? { data: { tex: 'E = mc^2' }, w: 520, h: 160 } : {}),
    ...extra,
  };
  const result = await applyOps([{ op: 'add_block', pageId: page.id, block }], { refreshArtboard: true });
  if (result) setBlockSelection([block.id], block.id);
  return Boolean(result);
}
function openImageModal(block?: HcBlock): void {
  const page = activePage();
  if (!page) return;
  const html = '<div class="modal small"><div class="modal-head"><div><strong>' + (block ? 'Set image URL' : 'Add image block') + '</strong><small>Use a public URL or data URL.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body"><div class="field"><span>Image URL</span><input id="imageUrlInput" value="' + esc(block?.src || '') + '" placeholder="https://..."></div><div class="field"><span>Alt text</span><input id="imageAltInput" value="' + esc(block?.alt || '') + '"></div></div><div class="modal-foot"><button class="btn" data-close>Cancel</button><button id="imageSaveBtn" class="btn primary">Apply</button></div></div>';
  openModal(html);
  qs<HTMLButtonElement>('#imageSaveBtn')?.addEventListener('click', () => {
    const src = qs<HTMLInputElement>('#imageUrlInput')?.value || '';
    const alt = qs<HTMLInputElement>('#imageAltInput')?.value || '';
    closeModal();
    if (block) void applyOps([{ op: 'update_block', pageId: page.id, blockId: block.id, patch: { src, alt } }], { refreshArtboard: true }).then(renderInspector);
    else void addBlock('image', { src, alt, w: 420, h: 260 });
  });
}

const pageMasters = createPageMasters({
  request: api,
  openModal: html => openModal(html),
  closeModal: () => closeModal(),
  toast,
  confirm: message => confirmDialog(message),
  getDocument: () => state.doc,
  getMasters: () => state.masters,
  loadMasters,
  createPage,
  addPluginPage,
  getKernels: () => extensionContributions<KernelDescriptor>('kernels').map(item => item.contribution),
  openDoc,
  pageThumbHtml,
});
const openSaveMasterModal = pageMasters.openSaveMasterModal;
const openAddPageModal = pageMasters.openAddPageModal;

async function addPluginPage(page: HcPage): Promise<void> {
  const result = await applyOps([{ op: 'add_page', page }], { refreshArtboard: false });
  if (result) { captureCurrentCanvasState(); state.activePageId = page.id; state.activeBlockId = null; state.fittedPageId = null; renderAll(); void syncActive(); }
}

function openAssetPreview(asset: HcAssetView): void {
  const kind = asset.mime.startsWith('image/') ? 'image' : asset.mime.startsWith('video/') ? 'video' : asset.mime === 'application/pdf' ? 'pdf' : 'file';
  const ext = (asset.name.split('.').pop() || 'file').toUpperCase().slice(0, 5);
  const body = kind === 'image'
    ? '<img class="asset-preview-image" src="' + esc(asset.url) + '" alt="' + esc(asset.name) + '">'
    : kind === 'video'
      ? '<video class="asset-preview-video" src="' + esc(asset.url) + '" controls autoplay playsinline></video>'
      : kind === 'pdf'
        ? '<iframe class="asset-preview-frame" src="' + esc(asset.url) + '" title="' + esc(asset.name) + '"></iframe>'
        : '<div class="asset-preview-fallback"><span class="asset-preview-file-icon">' + esc(ext) + '</span><strong>' + esc(asset.name) + '</strong><small>No inline preview for this file type</small></div>';
  const html = '<div class="modal asset-preview-modal"><div class="modal-head"><div><strong>' + esc(asset.name) + '</strong><small>' + esc(asset.mime) + ' · ' + esc(formatAssetSize(asset.size)) + '</small></div><button class="icon-btn" data-close title="Close preview" aria-label="Close preview">×</button></div><div class="modal-body asset-preview-body">' + body + '</div><div class="modal-foot"><button class="btn" data-close>Close</button><button id="assetPreviewInsert" class="btn primary">Insert into page</button></div></div>';
  openModal(html);
  qs<HTMLButtonElement>('#assetPreviewInsert')?.addEventListener('click', () => { closeModal(); void insertAsset(asset); });
}

function formatAssetSize(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

async function insertAsset(asset: HcAssetView, point?: { clientX: number; clientY: number }): Promise<void> {
  await insertAssetIntoPage(asset, point, {
    getPage: () => activePage(),
    viewport: el('viewport'),
    zoom: () => state.zoom,
    panX: () => state.panX,
    panY: () => state.panY,
    genId,
    copyText,
    toast,
    applyOps: (ops, options) => applyOps(ops, options),
    setBlockSelection,
  });
}

async function createPage(preset: HcClientPagePreset): Promise<void> {
  if (!state.doc) return;
  await createPageFromPreset(preset, {
    applyOps: (ops, options) => applyOps(ops, options),
    onCreated: page => { captureCurrentCanvasState(); state.activePageId = page.id; state.activeBlockId = null; state.fittedPageId = null; renderAll(); void syncActive(); },
  });
}

function openNewDocModal(): void {
  showNewDocModal({ openModal: html => openModal(html), closeModal, request: api, openDoc, toast });
}

function openSourceEditor(target: { pageId: string; blockId?: string }): void {
  const page = state.doc?.pages.find(item => item.id === target.pageId);
  if (!page) return;
  const block = target.blockId ? page.blocks?.find(item => item.id === target.blockId) : undefined;
  if (target.blockId && !block) return;
  openSourceEditorFor({ page, pageToken: pageContentToken(page), block, openCodeModal, applyOps: (ops, options) => applyOps(ops, options) });
}

function openFormulaModal(block: HcBlock): void {
  openCodeModal({
    title: block.name || 'LaTeX formula',
    kind: 'math',
    value: String(block.data?.tex || ''),
    language: 'tex',
    save: async next => {
      const result = await applyOps([{ op: 'update_block', pageId: activePage()!.id, blockId: block.id, patch: { data: { ...(block.data || {}), tex: next } } } as HcOp], { refreshArtboard: true });
      if (!result) throw new Error('Formula changes were not saved.');
      return true;
    },
  });
}

function openCodeModal(options: SourceModalOptions): void {
  openSourceModal(options, {
    open: openModal,
    close: closeModal,
    toast,
    onOpenChange: open => { state.sourceModalOpen = open; },
  });
}

async function copyText(text: string, successMessage = 'Copied to clipboard'): Promise<void> {
  if (await writeClipboardText(text)) toast(translatePhrase(successMessage), 'success');
  else toast('Clipboard unavailable', 'error');
}


const modalHost = createModalHost({ isSourceModalOpen: () => state.sourceModalOpen });
function openModal(html: string): void { modalHost.openModal(html); }
function closeModal(): void { modalHost.closeModal(); }
function confirmDialog(message: string): Promise<boolean> { return modalHost.confirmDialog(message); }
function promptDialog(title: string, defaultValue?: string, inputLabel?: string): Promise<string | null> { return modalHost.promptDialog(title, defaultValue, inputLabel); }

const exportActions = createExportActions({
  getDoc: () => state.doc,
  getPage: () => activePage(),
  request: api,
  token: () => boot.token,
  toast,
});
const sitePreview = createSitePreview({ getDoc: () => state.doc, request: api, openModal, closeModal, toast });
el('sitePreviewBtn').addEventListener('click', () => { exportActions.toggleExportMenu(false); void sitePreview.open(); });
function toggleExportMenu(force?: boolean): void { exportActions.toggleExportMenu(force); }
function exportCurrent(format: string, options?: { bleedMm?: number; cropMarks?: boolean }): Promise<void> { return exportActions.exportCurrent(format, options); }

const presentSession = createPresentSession({
  getDoc: () => state.doc,
  getActivePageId: () => state.activePageId,
  getIndex: () => state.presentIndex,
  setIndex: index => { state.presentIndex = index; },
  setPresenting: active => { state.presenting = active; },
  resetInteractions: () => { presentInteractions?.reset(); },
  renderToolbarState: () => renderToolbarState(),
  root: () => el('presentRoot'),
  mountExtensionPage: (page, host) => extensionRuntime ? extensionRuntime.mountPage(page, host) : null,
});
function openPresent(): void {
  presentSession.openPresent();
}
function closePresent(): void { disposePresentExtensionPage(); presentSession.closePresent(); }
function togglePresentNotes(): void { presentSession.togglePresentNotes(); }
function nextPresent(delta: number): void { presentSession.nextPresent(delta); }
function renderPresent(): void { presentSession.renderPresent(); }
function fitPresentPage(): void { presentSession.fitPresentPage(); }

const projectHub = createProjectHub({
  request: api,
  toast,
  openModal: html => openModal(html),
  closeModal: () => closeModal(),
  copyText: (text, message) => copyText(text, message),
  renderAll: () => renderAll(),
  desktop: () => window.hcanvasDesktop as unknown as ProjectHubDesktopBridge | undefined,
});

function closeProjectHub(): void { projectHub.closeProjectHub(); }
function openProjectHub(): Promise<void> {
  const isHub = new URLSearchParams(window.location.search).get('hub') === '1';
  if (!isHub && window.hcanvasDesktop?.openProjectHub) return window.hcanvasDesktop.openProjectHub().then(() => undefined);
  if (!isHub && !window.hcanvasDesktop) {
    window.open(window.location.pathname + '?hub=1', '_blank', 'noopener,noreferrer');
    return Promise.resolve();
  }
  return projectHub.openProjectHub();
}
function renderProjectHub(): Promise<void> { return projectHub.renderProjectHub(); }
function revealProjectFolder(projectPath?: string, kind?: 'project' | 'workspace' | 'documents'): Promise<void> { return projectHub.revealProjectFolder(projectPath, kind); }
function openWorkspaceModal(): Promise<void> { return projectHub.openWorkspaceModal(); }

installContentWorkspace({
  request: api,
  openModal: html => openModal(html),
  closeModal: () => closeModal(),
  toast,
  confirm: message => confirmDialog(message),
  copyText: (text, message) => copyText(text, message),
  openDoc: async (docId, pageId) => openDoc(docId, pageId),
  openFile: async (rootId, path) => { if (!fileBrowser) throw new Error('The workspace file browser is unavailable.'); await fileBrowser.openFile(rootId, path); },
  openNotebookSource: reference => notebookReferences.openSource(reference),
  getDocument: () => state.doc,
  getActivePage: activePage,
  getActivePageId: () => state.activePageId,
  setBlockSelection: (ids, primary) => setBlockSelection(ids, primary),
  selectedBlocks,
  applyOps,
  openPageTemplates: () => { void openAddPageModal(); },
  saveCurrentPage: page => openSaveMasterModal(page),
  genId,
});
installSkillsPanel({ request: api, openDoc: (docId, pageId) => openDoc(docId, pageId), openModal: html => openModal(html), toast });

/** Flush pending Hcanvas editors and queued document writes before a Git mutation; abort on failure. */
async function flushBeforeGitWrite(): Promise<boolean> {
  try {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    await flushPendingHtmlEdit();
    await markdownPages.flush();
    await fileBrowser?.flushActiveView();
    await flushExtensionPage();
    if (document.querySelector('.workspace-tab.file-tab.active')) await fileBrowser?.refreshWorkspace();
    await opQueue;
    return true;
  } catch (error) {
    toast('Could not flush pending edits: ' + (error instanceof Error ? error.message : String(error)) + '. Git operation cancelled.', 'error');
    return false;
  }
}
installGitPanel({
  mount: el('gitPanel'),
  section: document.querySelector<HTMLElement>('[data-sidebar-section="git"]'),
  request: api,
  toast,
  confirm: message => confirmDialog(message),
  openModal: html => openModal(html),
  closeModal: () => closeModal(),
  openViewTab: tab => { fileBrowser?.openViewTab(tab); },
  openFile: (rootId, path) => fileBrowser ? fileBrowser.openFile(rootId, path) : Promise.reject(new Error('The workspace file browser is unavailable.')),
  copyText: (text, message) => copyText(text, message),
  flushBeforeWrite: () => flushBeforeGitWrite(),
});
/** Dismiss the static boot splash once the first workspace render is done. */
function hideAppBoot(): void { document.getElementById('appBoot')?.classList.add('hidden'); }

void initialize();
