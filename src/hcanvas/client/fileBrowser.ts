import { basicSetup, EditorView } from 'codemirror';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { codeEditorThemeForAppearance, registerCodeEditorTheme } from './codeEditorTheme.js';
import { completeFromList } from '@codemirror/autocomplete';
import { tabCompletionKeymap } from './completionKeys.js';
import { undo, redo } from '@codemirror/commands';
import { StreamLanguage } from '@codemirror/language';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { ruby } from '@codemirror/legacy-modes/mode/ruby';
import { swift } from '@codemirror/legacy-modes/mode/swift';
import { lua } from '@codemirror/legacy-modes/mode/lua';
import { perl } from '@codemirror/legacy-modes/mode/perl';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { r } from '@codemirror/legacy-modes/mode/r';
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { markdown } from '@codemirror/lang-markdown';
import { sql } from '@codemirror/lang-sql';
import { cpp } from '@codemirror/lang-cpp';
import { java } from '@codemirror/lang-java';
import { rust } from '@codemirror/lang-rust';
import { go } from '@codemirror/lang-go';
import { xml } from '@codemirror/lang-xml';
import { php } from '@codemirror/lang-php';
import { yaml } from '@codemirror/lang-yaml';
import { markdownPageHtml } from '../markdownPage.js';
import { mountPdfPreview } from './pdfPreview.js';
import { renderHtmlPageSurface } from './htmlPageReader.js';
import { showFileConflictBanner } from './fileConflictUi.js';
import { fileConflictFromError, writeFileWithVersion } from './fileSaveVersion.js';
import { WorkspaceViewLifecycle } from './workspaceViewLifecycle.js';
import { openTabContextMenu } from './tabContextMenu.js';
import { getLanguage } from './i18n.js';
import { readWrapPreference, syncWrapButton, wrapStorageKey, writeWrapPreference } from './wrapPreference.js';

interface FileRoot { id: string; name: string; path: string; }
interface FileEntry { name: string; path: string; type: 'file' | 'directory'; ext?: string; size?: number; }
type FilePreview = 'text' | 'image' | 'pdf' | 'office' | 'binary';
interface FileContent { path: string; name: string; ext: string; size: number; binary: boolean; content: string; language: string; preview: FilePreview; oversized?: boolean; hash?: string; mtime?: number; }
interface FileConflict { message: string; hash?: string; mtime?: number; }
interface CanvasTab { id: string; docId: string; pageId: string; label: string; }
interface FileTab {
  id: string;
  rootId: string;
  path: string;
  name: string;
  language: string;
  content: string;
  size: number;
  binary: boolean;
  ext: string;
  preview: FilePreview;
  mode: 'view' | 'edit';
  dirty: boolean;
  /** Text file larger than the inline-editing limit: preview only, no source editor. */
  oversized?: boolean;
  hash?: string;
  mtime?: number;
  conflict?: FileConflict;
  /** The backing file disappeared on disk; never repeatedly toast for it. */
  missing?: boolean;
  fontSize: number;
  wordWrap: boolean;
  wrapCompartment?: Compartment;
  editor?: EditorView;
}

const themeCompartments = new WeakMap<FileTab, Compartment>();
function themeCompartmentForTab(tab: FileTab): Compartment {
  let compartment = themeCompartments.get(tab);
  if (!compartment) { compartment = new Compartment(); themeCompartments.set(tab, compartment); }
  return compartment;
}

export interface WorkspaceViewTab {
  id: string;
  title: string;
  icon?: string;
  rootId?: string;
  path?: string;
  mount(host: HTMLElement): void | { flush?(): Promise<void> | void; dispose?(): void };
}

interface CachedTabElement {
  element: HTMLElement;
  /** Last time this tab was visible. Inactive tabs are rebuilt after the 3-hour TTL. */
  lastActiveAt: number;
}

export interface FileBrowserOptions {
  mount: HTMLElement;
  tabs: HTMLElement;
  viewport: HTMLElement;
  request<T>(path: string, init?: RequestInit): Promise<T>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  chooseDirectory?(): Promise<string | null> | null;
  serveUrl(rootId: string, path: string): string;
  canvasLabel(): string;
  openCanvas(docId: string, pageId: string): void;
  /** Restore a fresh canvas tab cache instead of refetching the document. */
  restoreCanvasTab?(docId: string, pageId: string): boolean | Promise<boolean>;
  /** Capture the active canvas tab before switching away. */
  onCanvasTabLeave?(): Promise<void> | void;
  onShowCanvas(): void;
  /** Return true when an extension viewer took over opening this file. */
  resolveCustomViewer?(input: { rootId: string; path: string; name: string; ext: string }): boolean;
  /** Stop kernels owned by a closed page tab. */
  onCanvasTabClosed?(docId: string, pageId: string, remainingForDocument?: number): void;
  /** Stop kernels owned by a closed/deleted file tab or custom file viewer. */
  onFileClosed?(rootId: string, path: string): void;
  /** Reveal a file or directory in the OS file manager (Windows Explorer, macOS Finder, Linux file manager). */
  revealInFolder?(rootId: string, path: string): Promise<void> | void;
}

export interface FileBrowserController {
  syncCanvasTab(docId: string, pageId: string, label: string): void;
  openViewTab(tab: WorkspaceViewTab): void;
  openFile(rootId: string, path: string): Promise<void>;
  closeViewTab(id: string): void;
  flushActiveView(): Promise<void>;
  refreshWorkspace(): Promise<void>;
  /** Drop page tabs that no longer exist in a refreshed document. */
  reconcileCanvasTabs(docId: string, pageIds: readonly string[]): void;
  /** Drop every tab owned by a document removed by a local or Agent delete. */
  removeDocumentTabs(docId: string): void;
  /** Close clean tabs whose files were deleted outside Hcanvas. */
  checkOpenFiles(): Promise<void>;
}

const KEYWORDS: Record<string, string[]> = {
  javascript: ['const', 'let', 'function', 'return', 'import', 'export', 'class', 'async', 'await', 'interface', 'type', 'if', 'else', 'for', 'while', 'try', 'catch', 'throw'],
  typescript: ['interface', 'type', 'enum', 'implements', 'extends', 'readonly', 'public', 'private', 'protected', 'as', 'satisfies', 'keyof', 'unknown', 'never'],
  python: ['def', 'class', 'return', 'import', 'from', 'as', 'if', 'elif', 'else', 'for', 'while', 'try', 'except', 'finally', 'with', 'lambda', 'yield', 'async', 'await', 'True', 'False', 'None'],
  rust: ['fn', 'let', 'mut', 'pub', 'struct', 'enum', 'impl', 'trait', 'match', 'if', 'else', 'loop', 'while', 'for', 'return', 'use', 'mod', 'async', 'await', 'Result', 'Option'],
  go: ['func', 'package', 'import', 'type', 'struct', 'interface', 'var', 'const', 'if', 'else', 'for', 'range', 'return', 'go', 'defer', 'select', 'switch', 'case'],
  java: ['class', 'interface', 'public', 'private', 'protected', 'static', 'final', 'void', 'new', 'return', 'if', 'else', 'for', 'while', 'try', 'catch', 'throws', 'extends', 'implements'],
  cpp: ['int', 'float', 'double', 'char', 'void', 'const', 'auto', 'class', 'struct', 'namespace', 'template', 'return', 'if', 'else', 'for', 'while', 'public', 'private', 'std'],
  sql: ['SELECT', 'FROM', 'WHERE', 'JOIN', 'LEFT JOIN', 'INNER JOIN', 'GROUP BY', 'ORDER BY', 'INSERT INTO', 'UPDATE', 'DELETE', 'CREATE TABLE', 'ALTER TABLE', 'LIMIT'],
  shell: ['if', 'then', 'else', 'fi', 'for', 'do', 'done', 'while', 'case', 'esac', 'function', 'export', 'local', 'echo', 'cd', 'set'],
  markdown: ['# ', '## ', '### ', '- ', '1. ', '> ', '**', '[]()', '- [ ] '],
  csharp: ['class', 'interface', 'public', 'private', 'protected', 'static', 'void', 'var', 'new', 'return', 'if', 'else', 'for', 'foreach', 'while', 'try', 'catch', 'using', 'namespace'],
  kotlin: ['fun', 'class', 'object', 'interface', 'val', 'var', 'when', 'if', 'else', 'for', 'while', 'return', 'package', 'import', 'data'],
  swift: ['func', 'class', 'struct', 'enum', 'protocol', 'let', 'var', 'if', 'else', 'for', 'while', 'return', 'guard', 'import', 'extension'],
  ruby: ['def', 'class', 'module', 'end', 'if', 'else', 'elsif', 'unless', 'while', 'do', 'each', 'require', 'attr_accessor'],
  lua: ['function', 'local', 'end', 'if', 'then', 'else', 'elseif', 'for', 'while', 'repeat', 'until', 'return', 'require'],
  powershell: ['function', 'param', 'if', 'else', 'elseif', 'foreach', 'while', 'return', 'Write-Host', 'Get-ChildItem', 'Set-Location'],
};

function languageExtension(language: string, filePath: string): Extension | null {
  const ext = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  if (ext === '.ts' || ext === '.tsx') return javascript({ typescript: true, jsx: ext === '.tsx' });
  if (['.js', '.jsx', '.mjs', '.cjs'].includes(ext)) return javascript({ jsx: ext === '.jsx' });
  if (['.html', '.htm', '.vue', '.svelte'].includes(ext)) return html();
  if (['.css', '.scss', '.less'].includes(ext)) return css();
  if (ext === '.json') return json();
  if (['.md', '.markdown'].includes(ext)) return markdown();
  if (ext === '.py') return python();
  if (ext === '.sql') return sql();
  if (['.c', '.h', '.cc', '.cpp', '.hpp'].includes(ext)) return cpp();
  if (ext === '.java') return java();
  if (['.cs', '.kt', '.kts', '.scala', '.dart'].includes(ext)) return java();
  if (ext === '.rs') return rust();
  if (ext === '.go') return go();
  if (['.xml', '.svg'].includes(ext)) return xml();
  if (ext === '.php') return php();
  if (['.yaml', '.yml'].includes(ext)) return yaml();
  if (['.sh', '.bash', '.zsh', '.fish'].includes(ext)) return StreamLanguage.define(shell);
  if (ext === '.rb') return StreamLanguage.define(ruby);
  if (ext === '.swift') return StreamLanguage.define(swift);
  if (ext === '.lua') return StreamLanguage.define(lua);
  if (ext === '.pl') return StreamLanguage.define(perl);
  if (ext === '.ps1') return StreamLanguage.define(powerShell);
  if (ext === '.r') return StreamLanguage.define(r);
  if (filePath.toLowerCase().endsWith('dockerfile') || ext === '.dockerfile') return StreamLanguage.define(dockerFile);
  return null;
}

function completionExtension(language: string): Extension | null {
  const items = KEYWORDS[language];
  if (!items) return null;
  return EditorState.languageData.of(() => [{ autocomplete: completeFromList(items.map(label => ({ label, type: 'keyword' }))) }]);
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escapeAttr(value: string): string {
  return escapeHtml(value).replace(/'/g, '&#39;');
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1) + ' MB';
  if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
  return bytes + ' B';
}

interface MarkdownFrontmatterParts {
  /** Exact leading YAML frontmatter block, including its line endings. */
  frontmatter: string;
  /** The Markdown body rendered by the rich editor. */
  body: string;
}

function splitMarkdownFrontmatter(source: string): MarkdownFrontmatterParts {
  const opening = /^(?:\uFEFF)?---[ \t]*\r?\n/.exec(source);
  if (!opening) return { frontmatter: '', body: source };
  const rest = source.slice(opening[0].length);
  const closing = /(?:^|\r?\n)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/.exec(rest);
  if (!closing) return { frontmatter: '', body: source };
  const end = closing.index + closing[0].length;
  return {
    frontmatter: source.slice(0, opening[0].length + end),
    body: rest.slice(end),
  };
}

function joinMarkdownFrontmatter(frontmatter: string, bodyMarkdown: string): string {
  return frontmatter + (bodyMarkdown.trim() ? bodyMarkdown : '');
}

function iconFor(name: string): string {
  const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
  if (['.html', '.htm'].includes(ext)) return '<>';
  if (['.md', '.markdown'].includes(ext)) return 'M';
  if (['.json', '.css', '.scss'].includes(ext)) return '{}';
  if (['.ts', '.tsx', '.js', '.jsx'].includes(ext)) return 'JS';
  if (ext === '.py') return 'PY';
  if (['.doc', '.docx', '.odt', '.rtf'].includes(ext)) return 'W';
  if (['.ppt', '.pptx', '.odp'].includes(ext)) return 'P';
  if (['.xls', '.xlsx', '.ods'].includes(ext)) return 'X';
  if (ext === '.pdf') return 'PDF';
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) return 'I';
  return '.';
}

export function installFileBrowser(options: FileBrowserOptions): FileBrowserController {
  let roots: FileRoot[] = [];
  let tabs: FileTab[] = [];
  let canvasTabs: CanvasTab[] = [];
  const viewTabs = new Map<string, WorkspaceViewTab>();
  const viewLifecycle = new WorkspaceViewLifecycle();
const fileSurfaces = new Map<string, CachedTabElement>();
const fileRevalidations = new Set<string>();
const viewVersions = new Map<string, number>();
  const viewSurfaces = new Map<string, CachedTabElement>();
  const TAB_CACHE_TTL_MS = 3 * 60 * 60 * 1000;
  const closedCanvasTabs = new Set<string>();
  let activeId = '';
  let canvasLabel = options.canvasLabel();
  let surface: HTMLElement | null = null;
  let searchQuery = '';
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  const expandedRoots = new Set<string>();
  const expandedDirs = new Set<string>();
  const autoSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  const saveQueues = new Map<string, Promise<boolean>>();
  const AUTO_SAVE_DELAY = 700;
  const panel = options.mount;
  const tabRoot = document.createElement('div');
  tabRoot.className = 'workspace-tab-list';
  options.tabs.appendChild(tabRoot);
  const noTabs = document.createElement('div');
  noTabs.className = 'workspace-no-tabs hidden';
  noTabs.innerHTML = '<div class="workspace-no-tabs-card"><strong>No open tabs</strong><p>Choose a page from Pages, or open a file from Files.</p></div>';
  options.viewport.appendChild(noTabs);
  const showNoTabs = (): void => { noTabs.classList.remove('hidden'); };
  const hideNoTabs = (): void => { noTabs.classList.add('hidden'); };
  let closeTabContextMenu: (() => void) | null = null;

  const tabIds = (): string[] => [
    ...canvasTabs.map(tab => tab.id),
    ...tabs.map(tab => tab.id),
    ...Array.from(viewTabs.keys(), id => 'view:' + id),
  ];
  const hasTab = (id: string): boolean => tabIds().includes(id);

  async function closeTabById(id: string): Promise<void> {
    if (id.startsWith('canvas:')) { closeCanvasTab(id); return; }
    if (id.startsWith('view:')) {
      if (activeId === id) { try { await flushActiveView(); } catch { /* the viewer reports its own save failures */ } }
      closeViewTab(id.slice('view:'.length));
      return;
    }
    if (tabs.some(tab => tab.id === id)) await closeTab(id);
  }

  function activateTabById(id: string): void {
    if (id.startsWith('canvas:')) {
      const tab = canvasTabs.find(item => item.id === id);
      if (tab) activateCanvasTab(tab);
      return;
    }
    if (id.startsWith('view:')) {
      const tab = viewTabs.get(id.slice('view:'.length));
      if (tab) activateViewTab(tab);
      return;
    }
    if (tabs.some(tab => tab.id === id)) void activateFile(id);
  }

  async function closeManyTabs(exceptId?: string): Promise<void> {
    for (const id of tabIds()) {
      if (id === exceptId || !hasTab(id)) continue;
      try { await closeTabById(id); } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }
    if (exceptId && hasTab(exceptId)) activateTabById(exceptId);
  }

  function openTabMenu(event: MouseEvent, targetId: string): void {
    closeTabContextMenu?.();
    closeTabContextMenu = openTabContextMenu({
      x: event.clientX,
      y: event.clientY,
      canCloseOthers: tabIds().length > 1,
      onCloseCurrent: () => { void closeTabById(targetId); },
      onCloseAll: () => { void closeManyTabs(); },
      onCloseOthers: () => { void closeManyTabs(targetId); },
    });
  }

  function bindTabClose(tab: HTMLElement, close: HTMLButtonElement, onClose: () => void): void {
    close.addEventListener('click', event => { event.stopPropagation(); onClose(); });
    tab.addEventListener('auxclick', event => {
      if (event.button !== 1) return;
      event.preventDefault();
      onClose();
    });
  }

  function renderTabs(): void {
    tabRoot.textContent = '';
    for (const tab of canvasTabs) {
      const wrapper = document.createElement('div');
      wrapper.className = 'workspace-tab canvas-tab' + (activeId === tab.id ? ' active' : '');
      wrapper.dataset.tabId = tab.id;
      wrapper.innerHTML = '<button type="button" class="tab-open"><span class="tab-name"></span></button><button type="button" class="tab-close" title="Close tab · middle-click" aria-label="Close ' + escapeHtml(tab.label) + '">×</button>';
      wrapper.querySelector('.tab-name')!.textContent = tab.label;
      wrapper.addEventListener('click', event => {
        if ((event.target as HTMLElement).closest('.tab-close')) return;
        activateCanvasTab(tab);
      });
      bindTabClose(wrapper, wrapper.querySelector<HTMLButtonElement>('.tab-close')!, () => closeCanvasTab(tab.id));
      wrapper.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); openTabMenu(event, tab.id); });
      tabRoot.appendChild(wrapper);
    }
    for (const tab of tabs) {
      const wrapper = document.createElement('div');
      wrapper.className = 'workspace-tab file-tab' + (activeId === tab.id ? ' active' : '') + (tab.dirty ? ' dirty' : '');
      wrapper.innerHTML = '<button type="button" class="tab-open"><span class="tab-file-icon">' + escapeHtml(iconFor(tab.name)) + '</span><span class="tab-name"></span></button><button type="button" class="tab-close" title="Close tab · middle-click" aria-label="Close ' + escapeHtml(tab.name) + '">×</button>';
      wrapper.querySelector('.tab-name')!.textContent = tab.name;
      wrapper.addEventListener('click', event => {
        if ((event.target as HTMLElement).closest('.tab-close')) return;
        void activateFile(tab.id);
      });
      bindTabClose(wrapper, wrapper.querySelector<HTMLButtonElement>('.tab-close')!, () => { void closeTab(tab.id); });
      wrapper.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); openTabMenu(event, tab.id); });
      tabRoot.appendChild(wrapper);
    }
    for (const tab of viewTabs.values()) {
      const viewId = 'view:' + tab.id;
      const wrapper = document.createElement('div');
      wrapper.className = 'workspace-tab view-tab' + (activeId === viewId ? ' active' : '');
      wrapper.dataset.tabId = viewId;
      wrapper.innerHTML = '<button type="button" class="tab-open"><span class="tab-view-icon">' + escapeHtml(tab.icon || '▢') + '</span><span class="tab-name"></span></button><button type="button" class="tab-close" title="Close tab · middle-click" aria-label="Close ' + escapeHtml(tab.title) + '">×</button>';
      wrapper.querySelector('.tab-name')!.textContent = tab.title;
      wrapper.addEventListener('click', event => {
        if ((event.target as HTMLElement).closest('.tab-close')) return;
        activateViewTab(tab);
      });
      bindTabClose(wrapper, wrapper.querySelector<HTMLButtonElement>('.tab-close')!, () => closeViewTab(tab.id));
      wrapper.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); openTabMenu(event, viewId); });
      tabRoot.appendChild(wrapper);
    }
  }

  function removeCachedView(id: string): void {
    const cached = viewSurfaces.get(id);
    if (!cached) return;
    cached.element.remove();
    viewSurfaces.delete(id);
  }

  function removeCachedFile(id: string): void {
    const cached = fileSurfaces.get(id);
    if (!cached) return;
    if (surface === cached.element) surface = null;
    cached.element.remove();
    fileSurfaces.delete(id);
  }

  /**
   * Hide the currently visible tab without tearing down its DOM. Kept surfaces
   * retain scroll, PDF viewer, iframe and editor state until the 3-hour TTL.
   */
  async function hideActiveSurface(): Promise<void> {
    const id = activeId;
    if (!id) return;
    if (id.startsWith('view:')) {
      try { await flushActiveView(); } catch { /* keep the dirty cached viewer available without blocking navigation */ }
      const cached = viewSurfaces.get(id.slice('view:'.length));
      if (cached) {
        cached.lastActiveAt = Date.now();
        cached.element.classList.add('hidden');
      }
      surface = null;
      document.body.classList.remove('workspace-view-mode');
      return;
    }
    if (id.startsWith('canvas:')) {
      await options.onCanvasTabLeave?.();
      surface = null;
      return;
    }
    const cached = fileSurfaces.get(id);
    if (cached) {
      cached.lastActiveAt = Date.now();
      cached.element.classList.add('hidden');
    } else if (surface) {
      surface.classList.add('hidden');
    }
    surface = null;
    document.body.classList.remove('file-browser-mode');
  }

  async function revalidateViewTab(tab: WorkspaceViewTab, initializeOnly = false): Promise<void> {
    if (!tab.rootId || !tab.path) return;
    try {
      const stat = await options.request<{ mtime?: number }>('/api/files/stat?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path));
      if (stat.mtime === undefined) return;
      const previous = viewVersions.get(tab.id);
      if (previous === undefined || initializeOnly) { viewVersions.set(tab.id, stat.mtime); return; }
      if (previous === stat.mtime || activeId !== 'view:' + tab.id) return;
      if (await remountViewTab(tab)) viewVersions.set(tab.id, stat.mtime);
    } catch { /* keep the current viewer on transient stat/read failures */ }
  }

  async function remountViewTab(tab: WorkspaceViewTab): Promise<boolean> {
    if (activeId !== 'view:' + tab.id) return false;
    if (viewLifecycle.isDirty(tab.id)) {
      await viewLifecycle.flush(tab.id);
      if (activeId !== 'view:' + tab.id || viewLifecycle.isDirty(tab.id)) return false;
    }
    viewLifecycle.dispose(tab.id);
    removeCachedView(tab.id);
    await activateViewTab(tab);
    return true;
  }

  async function activateViewTab(tab: WorkspaceViewTab): Promise<void> {
    hideNoTabs();
    flushActiveSave();
    const id = 'view:' + tab.id;
    if (activeId !== id) await hideActiveSurface();
    activeId = id;
    document.body.classList.remove('file-browser-mode');
    document.body.classList.add('workspace-view-mode');
    renderTabs();
    const now = Date.now();
    const cached = viewSurfaces.get(tab.id);
    if (cached && cached.element.isConnected && now - cached.lastActiveAt < TAB_CACHE_TTL_MS) {
      cached.element.classList.remove('hidden');
      cached.lastActiveAt = now;
      void revalidateViewTab(tab);
      return;
    }
    if (cached) {
      if (viewLifecycle.isDirty(tab.id)) {
        cached.element.classList.remove('hidden');
        cached.lastActiveAt = now;
        return;
      }
      viewLifecycle.dispose(tab.id);
      removeCachedView(tab.id);
    }
    const host = document.createElement('div');
    host.className = 'workspace-view-surface';
    options.viewport.appendChild(host);
    viewSurfaces.set(tab.id, { element: host, lastActiveAt: now });
    void revalidateViewTab(tab, true);
    try {
      const mounted = tab.mount(host);
      if (mounted && typeof mounted === 'object') viewLifecycle.track(tab.id, mounted);
    } catch (error) {
      host.innerHTML = '<p class="files-empty">' + escapeHtml(error instanceof Error ? error.message : String(error)) + '</p>';
    }
  }

  async function flushActiveView(): Promise<void> { if (activeId.startsWith('view:')) await viewLifecycle.flush(activeId.slice('view:'.length)); }

  async function closeViewTab(id: string, stopKernel = false): Promise<void> {
    const tab = viewTabs.get(id);
    if (!tab) return;
    const wasActive = activeId === 'view:' + id;
    if (viewLifecycle.isDirty(id)) {
      await viewLifecycle.flush(id);
      if (viewLifecycle.isDirty(id)) { options.toast('Resolve the viewer save conflict before closing this tab.', 'error'); return; }
    }
    viewLifecycle.dispose(id);
    removeCachedView(id);
    if (stopKernel && tab.rootId && tab.path) options.onFileClosed?.(tab.rootId, tab.path);
    viewTabs.delete(id);
    if (!wasActive) { renderTabs(); return; }
    document.body.classList.remove('workspace-view-mode');
    activeId = '';
    if (canvasTabs[0]) { activateCanvasTab(canvasTabs[0]); return; }
    if (tabs[0]) { void activateFile(tabs[0].id); return; }
    const nextView = [...viewTabs.values()][0];
    if (nextView) { activateViewTab(nextView); return; }
    renderTabs();
    showNoTabs();
    options.onShowCanvas();
  }

  function openViewTab(tab: WorkspaceViewTab): void {
    viewTabs.set(tab.id, tab);
    void activateViewTab(tab);
  }

  function syncCanvasTab(docId: string, pageId: string, label: string, reopen = false): void {
    if (!docId || !pageId) return;
    const id = 'canvas:' + docId + ':' + pageId;
    if (closedCanvasTabs.has(id) && !reopen) return;
    closedCanvasTabs.delete(id);
    let tab = canvasTabs.find(item => item.id === id);
    if (!tab) { tab = { id, docId, pageId, label: label || 'Canvas' }; canvasTabs.push(tab); }
    tab.label = label || tab.label;
    if (!activeId) activeId = id;
    else if (activeId.startsWith('canvas:') && activeId !== id) activeId = id;
    renderTabs();
  }

  async function activateCanvasTab(tab: CanvasTab): Promise<void> {
    hideNoTabs();
    if (activeId === tab.id) { renderTabs(); return; }
    flushActiveSave();
    await hideActiveSurface();
    closedCanvasTabs.delete(tab.id);
    activeId = tab.id;
    surface = null;
    document.body.classList.remove('file-browser-mode', 'workspace-view-mode');
    renderTabs();
    if (tab.docId && tab.pageId) {
      const restored = await options.restoreCanvasTab?.(tab.docId, tab.pageId) === true;
      if (!restored) options.openCanvas(tab.docId, tab.pageId);
    }
  }

  function closeCanvasTab(id: string): void {
    const index = canvasTabs.findIndex(tab => tab.id === id);
    if (index < 0) return;
    const closing = canvasTabs[index]!;
    closedCanvasTabs.add(id);
    canvasTabs.splice(index, 1);
    options.onCanvasTabClosed?.(closing.docId, closing.pageId, canvasTabs.filter(tab => tab.docId === closing.docId).length);
    if (activeId !== id) { renderTabs(); return; }
    activeId = '';
    const nextCanvas = canvasTabs[Math.min(index, canvasTabs.length - 1)];
    if (nextCanvas) { activateCanvasTab(nextCanvas); return; }
    if (tabs[0]) { void activateFile(tabs[0].id); return; }
    const nextView = [...viewTabs.values()][0];
    if (nextView) { activateViewTab(nextView); return; }
    surface?.remove();
    surface = null;
    document.body.classList.remove('file-browser-mode');
    renderTabs();
    showNoTabs();
    options.onShowCanvas();
  }

  function reconcileFileResponse(tab: FileTab, file: FileContent, force = false): void {
    const sameContent = file.content === tab.content;
    const sameMode = file.preview === tab.preview && file.oversized === tab.oversized;
    const sameVersion = file.hash ? file.hash === tab.hash : file.mtime === tab.mtime;
    tab.name = file.name;
    tab.language = file.language;
    tab.content = file.content;
    tab.size = file.size;
    tab.binary = file.binary;
    tab.ext = file.ext;
    tab.preview = file.preview;
    tab.oversized = file.oversized === true;
    tab.hash = file.hash;
    tab.mtime = file.mtime;
    tab.dirty = false;
    tab.conflict = undefined;
    tab.missing = false;
    if (!force && sameContent && sameMode && sameVersion) return;
    tab.editor?.destroy();
    tab.editor = undefined;
    removeCachedFile(tab.id);
    if (activeId === tab.id) renderSurface(tab);
  }

  /** Reuse the live tab immediately, then reconcile disk changes in the background. */
  async function revalidateFileTab(tab: FileTab): Promise<void> {
    if (fileRevalidations.has(tab.id)) return;
    fileRevalidations.add(tab.id);
    const previousContent = tab.content;
    try {
      const stat = await options.request<{ exists?: boolean; mtime?: number }>('/api/files/stat?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path));
      if (stat.exists === false) {
        if (tab.dirty) tab.missing = true;
        else removeFileTab(tab.id, true);
        return;
      }
      tab.missing = false;
      if (stat.mtime !== undefined && tab.mtime !== undefined && stat.mtime === tab.mtime) return;
      if (tab.dirty) {
        tab.conflict = { message: 'File changed on disk. Reload, overwrite, or save a copy before saving again.', ...(stat.mtime !== undefined ? { mtime: stat.mtime } : {}) };
        if (activeId === tab.id) showConflictBanner(tab);
        return;
      }
      const result = await options.request<{ file: FileContent }>('/api/files/read?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path) + '&refresh=' + Date.now());
      const file = result.file;
      if (tab.dirty || tab.content !== previousContent) {
        tab.conflict = { message: 'File changed on disk. Reload, overwrite, or save a copy before saving again.', ...(file.hash ? { hash: file.hash } : {}), ...(file.mtime !== undefined ? { mtime: file.mtime } : {}) };
        if (activeId === tab.id) showConflictBanner(tab);
        return;
      }
      reconcileFileResponse(tab, file);
    } catch {
      // Keep the cached tab on transient server/read failures; the next activation retries.
    } finally {
      fileRevalidations.delete(tab.id);
    }
  }

  async function activateFile(id: string): Promise<void> {
    hideNoTabs();
    const tab = tabs.find(item => item.id === id);
    if (!tab) return;
    if (activeId === id) { renderTabs(); return; }
    flushActiveSave(id);
    await hideActiveSurface();
    activeId = id;
    document.body.classList.remove('workspace-view-mode');
    document.body.classList.add('file-browser-mode');
    renderTabs();
    const now = Date.now();
    const cached = fileSurfaces.get(id);
    if (cached && cached.element.isConnected && now - cached.lastActiveAt < TAB_CACHE_TTL_MS) {
      surface = cached.element;
      cached.element.classList.remove('hidden');
      cached.lastActiveAt = now;
      if (tab.conflict) showConflictBanner(tab);
      void revalidateFileTab(tab);
      return;
    }
    if (cached) {
      if (tab.dirty) {
        // Never throw away unsaved edits because of the cache TTL.
        surface = cached.element;
        cached.element.classList.remove('hidden');
        cached.lastActiveAt = now;
        if (tab.conflict) showConflictBanner(tab);
        return;
      }
      try {
        const result = await options.request<{ file: FileContent }>('/api/files/read?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path) + '&refresh=' + Date.now());
        const file = result.file;
        reconcileFileResponse(tab, file);
      } catch (error) {
        options.toast(error instanceof Error ? error.message : String(error), 'error');
        surface = cached.element;
        cached.element.classList.remove('hidden');
        cached.lastActiveAt = now;
        return;
      }
    }
    renderSurface(tab);
  }

  function removeFileTab(id: string, stopKernel = false): void {
    const tab = tabs.find(item => item.id === id);
    if (!tab) return;
    clearAutoSave(tab);
    tab.editor?.destroy();
    tab.editor = undefined;
    removeCachedFile(id);
    tabs = tabs.filter(item => item.id !== id);
    if (stopKernel) options.onFileClosed?.(tab.rootId, tab.path);
    if (activeId !== id) { renderTabs(); return; }
    activeId = '';
    surface = null;
    document.body.classList.remove('file-browser-mode');
    if (tabs[0]) { void activateFile(tabs[0].id); return; }
    if (canvasTabs[0]) { activateCanvasTab(canvasTabs[0]); return; }
    const nextView = [...viewTabs.values()][0];
    if (nextView) { activateViewTab(nextView); return; }
    renderTabs();
    showNoTabs();
    options.onShowCanvas();
  }

  async function closeTab(id: string): Promise<void> {
    const tab = tabs.find(item => item.id === id);
    if (!tab) return;
    if (activeId === id) flushRichMarkdown(tab);
    if (tab.conflict) { showConflictBanner(tab); return; }
    if (tab.dirty) {
      const saved = await saveTab(tab);
      if (!saved) return;
    }
    removeFileTab(id);
  }


  function reconcileCanvasTabs(docId: string, pageIds: readonly string[]): void {
    const allowed = new Set(pageIds);
    const removed = canvasTabs.filter(tab => tab.docId === docId && !allowed.has(tab.pageId));
    if (!removed.length) return;
    const removedIds = new Set(removed.map(tab => tab.id));
    canvasTabs = canvasTabs.filter(tab => !removedIds.has(tab.id));
    for (const tab of removed) options.onCanvasTabClosed?.(tab.docId, tab.pageId, canvasTabs.filter(item => item.docId === tab.docId).length);
    const activeRemoved = removedIds.has(activeId);
    if (activeRemoved) {
      activeId = '';
      surface?.remove();
      surface = null;
      document.body.classList.remove('file-browser-mode', 'workspace-view-mode');
    }
    renderTabs();
    if (activeRemoved) showNoTabs();
  }

  function removeDocumentTabs(docId: string): void {
    const removed = canvasTabs.filter(tab => tab.docId === docId);
    const removedIds = new Set(removed.map(tab => tab.id));
    canvasTabs = canvasTabs.filter(tab => tab.docId !== docId);
    for (const tab of removed) options.onCanvasTabClosed?.(tab.docId, tab.pageId, canvasTabs.filter(item => item.docId === tab.docId).length);
    const removedViews = [...viewTabs.values()].filter(tab => tab.docId === docId);
    for (const tab of removedViews) closeViewTab(tab.id);
    if (!removedIds.has(activeId)) { renderTabs(); return; }
    activeId = '';
    surface?.remove();
    surface = null;
    document.body.classList.remove('file-browser-mode', 'workspace-view-mode');
    const nextView = [...viewTabs.values()][0];
    if (nextView) { activateViewTab(nextView); return; }
    if (tabs[0]) { void activateFile(tabs[0].id); return; }
    renderTabs();
    showNoTabs();
    options.onShowCanvas();
  }

  let checkingOpenFiles = false;
  async function checkOpenFiles(): Promise<void> {
    if (checkingOpenFiles) return;
    checkingOpenFiles = true;
    try {
      for (const tab of [...tabs]) {
        try {
          const result = await options.request<{ exists?: boolean }>('/api/files/stat?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path));
          if (result.exists !== false) { tab.missing = false; continue; }
          if (tab.dirty) {
            if (!tab.missing) options.toast('File deleted on disk: ' + tab.name + '. Save the tab to recreate it.', 'info');
            tab.missing = true;
            continue;
          }
          removeFileTab(tab.id, true);
          options.toast('File deleted on disk; closed ' + tab.name + '.', 'info');
        } catch {
          // The server may be restarting; keep the tab and retry on the next focus.
        }
      }
      for (const view of [...viewTabs.values()]) {
        if (!view.rootId || !view.path) continue;
        try {
          const result = await options.request<{ exists?: boolean }>('/api/files/stat?root=' + encodeURIComponent(view.rootId) + '&path=' + encodeURIComponent(view.path));
          if (result.exists === false) {
            if (viewLifecycle.isDirty(view.id)) continue;
            void closeViewTab(view.id, true);
            options.toast('File deleted on disk; closed ' + view.title + '.', 'info');
          }
        } catch { /* retry later */ }
      }
    } finally {
      checkingOpenFiles = false;
    }
  }

  async function refreshWorkspace(): Promise<void> {
    await loadRoots();
    await checkOpenFiles();
    if (activeId.startsWith('view:')) {
      // Custom viewers (for example .hnb.md notebooks) keep their own mounted
      // state. Flush pending edits, then remount so they re-read the file from
      // disk: this is what the top refresh button promises.
      const viewId = activeId.slice('view:'.length);
      const view = viewTabs.get(viewId);
      if (!view) return;
      if (!(await remountViewTab(view))) { options.toast('Resolve the viewer save conflict before refreshing this tab.', 'error'); }
      return;
    }
    const tab = tabs.find(item => item.id === activeId);
    if (!tab) return;
    flushRichMarkdown(tab);
    if (tab.dirty && !(await saveTab(tab))) return;
    try {
      const result = await options.request<{ file: FileContent }>('/api/files/read?root=' + encodeURIComponent(tab.rootId) + '&path=' + encodeURIComponent(tab.path) + '&refresh=' + Date.now());
      reconcileFileResponse(tab, result.file, true);
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }
  function flushRichMarkdown(tab: FileTab): void {
    if (tab.mode !== 'view' || !['.md', '.markdown'].includes(tab.ext)) return;
    surface?.querySelector('iframe')?.contentDocument?.dispatchEvent(new Event('blur'));
  }

  function flushActiveSave(excludeId?: string): void {
    const current = tabs.find(item => item.id === activeId);
    if (!current || current.id === excludeId) return;
    flushRichMarkdown(current);
    if (!current.dirty) return;
    clearAutoSave(current);
    void saveTab(current);
  }

  function setFileSaveStatus(text: string, tone?: 'saving' | 'saved' | 'error'): void {
    const label = surface?.querySelector<HTMLElement>('[data-file-save-status]');
    if (!label) return;
    label.textContent = text;
    label.className = 'file-save-status' + (tone ? ' ' + tone : '');
  }

  function clearAutoSave(tab: FileTab): void {
    const timer = autoSaveTimers.get(tab.id);
    if (timer) clearTimeout(timer);
    autoSaveTimers.delete(tab.id);
  }

  function scheduleAutoSave(tab: FileTab): void {
    clearAutoSave(tab);
    autoSaveTimers.set(tab.id, setTimeout(() => {
      autoSaveTimers.delete(tab.id);
      if (tab.dirty) void saveTab(tab);
    }, AUTO_SAVE_DELAY));
  }

  function saveTab(tab: FileTab): Promise<boolean> {
    const previous = saveQueues.get(tab.id) || Promise.resolve(true);
    const next = previous.then(() => performSave(tab), () => performSave(tab));
    saveQueues.set(tab.id, next);
    void next.finally(() => { if (saveQueues.get(tab.id) === next) saveQueues.delete(tab.id); });
    return next;
  }

  async function performSave(tab: FileTab): Promise<boolean> {
    clearAutoSave(tab);
    if (!tab.dirty) {
      if (activeId === tab.id) setFileSaveStatus('Auto-save on', 'saved');
      return true;
    }
    if (tab.conflict) {
      if (activeId === tab.id) setFileSaveStatus('Conflict', 'error');
      return false;
    }
    const content = tab.content;
    if (activeId === tab.id) setFileSaveStatus('Saving…', 'saving');
    try {
      const written = await writeFileWithVersion(options.request, {
        rootId: tab.rootId,
        path: tab.path,
        content,
        version: { ...(tab.hash === undefined ? {} : { hash: tab.hash }), ...(tab.mtime === undefined ? {} : { mtime: tab.mtime }) },
      });
      if (typeof written.hash === 'string') tab.hash = written.hash;
      if (typeof written.mtime === 'number') tab.mtime = written.mtime;
      tab.conflict = undefined;
      tab.dirty = tab.content !== content;
      if (tab.dirty) {
        if (tabs.includes(tab)) scheduleAutoSave(tab);
        if (activeId === tab.id) setFileSaveStatus('Auto-save pending', 'saving');
      } else if (activeId === tab.id) setFileSaveStatus('Auto-save on', 'saved');
      if (activeId === tab.id) surface?.querySelector('[data-file-conflict]')?.remove();
      renderTabs();
      return true;
    } catch (error) {
      const conflict = fileConflictFromError(error);
      if (conflict) {
        tab.conflict = conflict;
        if (activeId === tab.id) {
          setFileSaveStatus('Conflict', 'error');
          showConflictBanner(tab);
        }
        options.toast('File changed on disk. Choose Reload, Overwrite, or Save copy before saving again.', 'error');
        return false;
      }
      if (activeId === tab.id) setFileSaveStatus('Save failed', 'error');
      options.toast(error instanceof Error ? error.message : String(error), 'error');
      return false;
    }
  }

  function showConflictBanner(tab: FileTab): void {
    if (!surface || activeId !== tab.id || !tab.conflict) return;
    showFileConflictBanner({
      surface,
      message: tab.conflict.message,
      rootId: tab.rootId,
      path: tab.path,
      getContent: () => tab.content,
      request: options.request,
      toast: options.toast,
      onReload: file => {
        clearAutoSave(tab);
        reconcileFileResponse(tab, file, true);
      },
      onOverwrite: () => {
        tab.conflict = undefined;
        tab.hash = undefined;
        tab.mtime = undefined;
        clearAutoSave(tab);
        void saveTab(tab);
      },
    });
  }

  function editorExtensions(tab: FileTab, editable: boolean): Extension[] {
    if (!tab.wrapCompartment) tab.wrapCompartment = new Compartment();
    const extensions: Extension[] = [basicSetup, tab.wrapCompartment.of(tab.wordWrap ? EditorView.lineWrapping : []), themeCompartmentForTab(tab).of(codeEditorThemeForAppearance(document.documentElement.dataset.hcanvasTheme)), EditorView.editable.of(editable), EditorState.readOnly.of(!editable), tabCompletionKeymap()];
    const language = languageExtension(tab.language, tab.path);
    if (language) extensions.push(language);
    const completion = completionExtension(tab.language);
    if (completion) extensions.push(completion);
    extensions.push(EditorView.updateListener.of(update => {
      if (!update.docChanged) return;
      tab.content = update.state.doc.toString();
      tab.dirty = true;
      renderTabs();
      if (activeId === tab.id) setFileSaveStatus('Auto-save pending', 'saving');
      scheduleAutoSave(tab);
    }));
    return extensions;
  }

  function mountEditor(host: HTMLElement, tab: FileTab, value: string): void {
    const editorHost = document.createElement('div');
    editorHost.className = 'file-editor-host';
    host.appendChild(editorHost);
    if (tab.editor) {
      if (tab.editor.state.doc.toString() !== value) {
        tab.editor.dispatch({ changes: { from: 0, to: tab.editor.state.doc.length, insert: value } });
      }
      editorHost.appendChild(tab.editor.dom);
      applyEditorZoom(tab);
      return;
    }
    tab.editor = new EditorView({ doc: value, extensions: editorExtensions(tab, tab.mode === 'edit'), parent: editorHost });
    registerCodeEditorTheme(tab.editor, themeCompartmentForTab(tab));
    applyEditorZoom(tab);
  }
  function applyEditorZoom(tab: FileTab): void {
    tab.editor?.dom.style.setProperty('--hc-editor-font-size', tab.fontSize + 'px');
  }
  function setEditorZoom(tab: FileTab, nextSize: number): void {
    tab.fontSize = Math.max(9, Math.min(30, nextSize));
    applyEditorZoom(tab);
    const label = surface?.querySelector<HTMLElement>('[data-file-zoom]');
    if (label) label.textContent = Math.round(tab.fontSize / 13 * 100) + '%';
  }

  function mountRichMarkdown(host: HTMLElement, tab: FileTab): void {
    // YAML frontmatter is not part of the rendered Markdown body; the rich view only edits
    // the body and the exact frontmatter prefix is prepended again on every change.
    const { frontmatter, body } = splitMarkdownFrontmatter(tab.content);
    const update = (bodyMarkdown: string, commit: boolean): void => {
      const markdown = joinMarkdownFrontmatter(frontmatter, bodyMarkdown);
      const changed = tab.content !== markdown;
      tab.content = markdown;
      if (changed) tab.dirty = true;
      if (!tab.dirty) {
        if (activeId === tab.id) setFileSaveStatus('Auto-save on', 'saved');
        return;
      }
      if (changed) {
        renderTabs();
        if (activeId === tab.id) setFileSaveStatus('Auto-save pending', 'saving');
      }
      if (commit) {
        clearAutoSave(tab);
        void saveTab(tab);
      } else if (changed) scheduleAutoSave(tab);
    };
    renderHtmlPageSurface(host, {
      id: tab.id,
      name: tab.name,
      mode: 'html',
      width: 1280,
      height: 720,
      background: '#ffffff',
      html: markdownPageHtml(body),
    }, {
      editing: false,
      richMarkdown: true,
      contextEventType: 'hcanvas:file-markdown-context',
      onMarkdownChange: markdown => update(markdown, false),
      onMarkdownCommit: markdown => update(markdown, true),
      onMarkdownSource: () => { tab.mode = 'edit'; renderSurface(tab); },
    });
  }

  function renderSurface(tab: FileTab): void {
    const previous = fileSurfaces.get(tab.id);
    if (previous) {
      if (surface === previous.element) surface = null;
      previous.element.remove();
      fileSurfaces.delete(tab.id);
    }
    if (surface && activeId === tab.id) {
      surface.remove();
      surface = null;
    }
    surface = document.createElement('div');
    surface.className = 'file-surface' + (activeId === tab.id ? '' : ' hidden');
    const image = tab.preview === 'image';
    const editable = tab.preview === 'text' && tab.oversized !== true;
    const isHtml = ['.html', '.htm'].includes(tab.ext);
    const isMarkdown = ['.md', '.markdown'].includes(tab.ext);
    const canToggle = editable && (isHtml || isMarkdown);
    const editorActive = editable && tab.mode === 'edit';
    const richEditing = isMarkdown && tab.mode === 'view';
    const toggle = canToggle ? '<button type="button" class="btn tiny" data-file-action="toggle">' + (tab.mode === 'edit' ? 'Preview' : 'Source') + '</button>' : '';
    const zoom = editorActive ? '<span class="file-zoom-group" title="Ctrl/Cmd + wheel to zoom"><button type="button" class="file-zoom-btn" data-file-action="zoom-out">−</button><span class="file-zoom-value" data-file-zoom>' + Math.round(tab.fontSize / 13 * 100) + '%</span><button type="button" class="file-zoom-btn" data-file-action="zoom-in">+</button></span>' : '';
    const wrap = editorActive ? '<button type="button" class="icon-btn hc-wrap-toggle" data-file-action="wrap">↵</button>' : '';
    const history = editorActive ? '<button type="button" class="btn tiny" data-file-action="undo" title="Undo (Ctrl/Cmd+Z)">Undo</button><button type="button" class="btn tiny" data-file-action="redo" title="Redo (Ctrl/Cmd+Shift+Z)">Redo</button>' : '';
    const saveStatus = tab.oversized ? '<span class="file-save-status" data-file-save-status>Preview only · ' + escapeHtml(formatBytes(tab.size)) + '</span>' : editorActive || richEditing ? '<span class="file-save-status" data-file-save-status>Auto-save on</span>' : '';
    surface.innerHTML = '<div class="file-surface-head"><div class="file-surface-title"><span class="file-type">' + escapeHtml(iconFor(tab.name)) + '</span><div><strong>' + escapeHtml(tab.name) + '</strong><small>' + escapeHtml(tab.language) + ' · ' + escapeHtml(tab.path) + '</small></div></div><div class="file-surface-actions">' + saveStatus + zoom + wrap + toggle + history + '<button type="button" class="btn tiny" data-file-action="close">Close</button></div></div><div class="file-surface-body"></div>';
    const wrapButton = surface.querySelector<HTMLElement>('[data-file-action="wrap"]');
    if (wrapButton) syncWrapButton(wrapButton, tab.wordWrap, getLanguage());
    const surfaceElement = surface;
    options.viewport.appendChild(surface);
    fileSurfaces.set(tab.id, { element: surfaceElement, lastActiveAt: Date.now() });
    if (tab.conflict) showConflictBanner(tab);
    for (const eventName of ['pointerdown', 'mousedown', 'click', 'wheel']) {
      surface.addEventListener(eventName, event => event.stopPropagation(), { passive: eventName === 'wheel' });
    }
    const body = surface.querySelector<HTMLElement>('.file-surface-body')!;
    surface.querySelector('[data-file-action="toggle"]')?.addEventListener('click', () => {
      flushRichMarkdown(tab);
      tab.mode = tab.mode === 'edit' ? 'view' : 'edit';
      renderSurface(tab);
    });
    surface.querySelector('[data-file-action="undo"]')?.addEventListener('click', () => { if (tab.editor) { undo(tab.editor); tab.editor.focus(); } });
    surface.querySelector('[data-file-action="redo"]')?.addEventListener('click', () => { if (tab.editor) { redo(tab.editor); tab.editor.focus(); } });
    surface.querySelector('[data-file-action="wrap"]')?.addEventListener('click', () => {
      tab.wordWrap = !tab.wordWrap;
      writeWrapPreference(wrapStorageKey('file', tab.rootId + ':' + tab.path), tab.wordWrap);
      if (tab.editor && tab.wrapCompartment) tab.editor.dispatch({ effects: tab.wrapCompartment.reconfigure(tab.wordWrap ? EditorView.lineWrapping : []) });
      if (wrapButton) syncWrapButton(wrapButton, tab.wordWrap, getLanguage());
      tab.editor?.focus();
    });
    surface.querySelector('[data-file-action="zoom-out"]')?.addEventListener('click', () => setEditorZoom(tab, tab.fontSize - 1));
    surface.querySelector('[data-file-action="zoom-in"]')?.addEventListener('click', () => setEditorZoom(tab, tab.fontSize + 1));
    surface.addEventListener('wheel', event => {
      if (!(event.ctrlKey || event.metaKey)) return;
      if (!tab.editor) return;
      event.preventDefault();
      event.stopPropagation();
      setEditorZoom(tab, tab.fontSize + (event.deltaY < 0 ? 1 : -1));
    }, { passive: false });
    surface.querySelector('[data-file-action="close"]')?.addEventListener('click', () => { void closeTab(tab.id); });
    if (image) { body.innerHTML = '<div class="file-image-view"><img src="' + escapeAttr(options.serveUrl(tab.rootId, tab.path)) + '" alt="' + escapeAttr(tab.name) + '"></div>'; return; }
    if (tab.oversized && !isHtml) {
      // Large text (Markdown, source, logs) cannot be loaded into the editor or
      // rendered inline, but the raw file remains reachable from disk.
      body.innerHTML = '<div class="file-oversized"><strong>Preview unavailable</strong><span>' + escapeHtml(tab.name) + ' is ' + escapeHtml(formatBytes(tab.size)) + ' — larger than the 4 MB inline-editing limit.</span><a href="' + escapeAttr(options.serveUrl(tab.rootId, tab.path)) + '" target="_blank" rel="noopener">Open raw file</a></div>';
      return;
    }
    if (tab.preview === 'pdf') {
      void mountPdfPreview(body, {
        rootId: tab.rootId,
        path: tab.path,
        request: options.request,
        fallbackUrl: options.serveUrl(tab.rootId, tab.path),
        toast: options.toast,
      });
      return;
    }
    if (tab.preview === 'office') {
      body.innerHTML = '<div class="file-preview-loading">Converting Office document…</div>';
      const frame = document.createElement('iframe');
      frame.className = 'file-html-frame';
      frame.title = tab.name;
      frame.setAttribute('src', options.serveUrl(tab.rootId, tab.path) + '?office=1');
      frame.addEventListener('load', () => body.querySelector('.file-preview-loading')?.remove());
      body.appendChild(frame);
      return;
    }
    if (tab.preview === 'binary') { body.innerHTML = '<div class="file-binary">Binary file · ' + escapeHtml(tab.name) + ' · no inline preview</div>'; return; }
    if (['.html', '.htm'].includes(tab.ext)) {
      if (tab.mode === 'view') {
        const iframe = document.createElement('iframe');
        iframe.className = 'file-html-frame';
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.setAttribute('src', options.serveUrl(tab.rootId, tab.path));
        body.appendChild(iframe);
      } else mountEditor(body, tab, tab.editor?.state.doc.toString() || tab.content);
      return;
    }
    if (['.md', '.markdown'].includes(tab.ext)) {
      if (tab.mode === 'view') mountRichMarkdown(body, tab);
      else mountEditor(body, tab, tab.content);
      return;
    }
    mountEditor(body, tab, tab.editor?.state.doc.toString() || tab.content);
  }

  async function openFile(rootId: string, relative: string): Promise<void> {
    const existing = tabs.find(tab => tab.rootId === rootId && tab.path === relative);
    if (existing) { await activateFile(existing.id); return; }
    try {
      const result = await options.request<{ file: FileContent }>('/api/files/read?root=' + encodeURIComponent(rootId) + '&path=' + encodeURIComponent(relative));
      const file = result.file;
      if (options.resolveCustomViewer?.({ rootId, path: relative, name: file.name, ext: file.ext })) return;
      const oversized = file.oversized === true;
      const viewOnly = oversized || file.preview !== 'text' || ['.html', '.htm', '.md', '.markdown'].includes(file.ext);
    const tab: FileTab = { id: 'file_' + rootId + '_' + relative, rootId, path: relative, name: file.name, language: file.language, content: file.content, size: file.size, binary: file.binary, ext: file.ext, preview: file.preview, mode: viewOnly ? 'view' : 'edit', dirty: false, ...(oversized ? { oversized: true } : {}), ...(file.hash === undefined ? {} : { hash: file.hash }), ...(file.mtime === undefined ? {} : { mtime: file.mtime }), fontSize: 13, wordWrap: readWrapPreference(wrapStorageKey('file', rootId + ':' + relative), true) };
      if (oversized && ['.html', '.htm'].includes(file.ext)) options.toast('Previewing ' + formatBytes(file.size) + ' HTML without the source editor (4 MB inline limit).', 'info');
      tabs.push(tab);
      await activateFile(tab.id);
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  async function loadRoots(): Promise<void> {
    try {
      const result = await options.request<{ roots: FileRoot[] }>('/api/files/roots');
      roots = result.roots || [];
      renderRoots();
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  async function refreshFiles(showToast = false): Promise<void> {
    await loadRoots();
    await checkOpenFiles();
    if (showToast) options.toast('Files refreshed', 'success');
  }

  let focusRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleFocusRefresh(): void {
    if (document.hidden) return;
    const section = document.querySelector<HTMLElement>('[data-sidebar-section="files"]');
    if (section?.hidden) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && panel.contains(active) && active.matches('input, textarea, [contenteditable="true"]')) return;
    if (focusRefreshTimer) clearTimeout(focusRefreshTimer);
    focusRefreshTimer = setTimeout(() => { focusRefreshTimer = undefined; void loadRoots(); void checkOpenFiles(); }, 250);
  }

  function fileContextMenu(event: MouseEvent, rootId: string, relative: string, type: 'file' | 'directory', rootName: string): void {
    event.preventDefault();
    event.stopPropagation();
    document.querySelectorAll('.page-context-menu').forEach(node => node.remove());
    const menu = document.createElement('div');
    menu.className = 'page-context-menu file-context-menu';
    const actions: Array<[string, () => void]> = [];
    if (type === 'directory') {
      actions.push(['New file', () => void createEntry(rootId, relative, 'file')]);
      actions.push(['New folder', () => void createEntry(rootId, relative, 'directory')]);
    } else actions.push(['Open', () => void openFile(rootId, relative)]);
    if (options.revealInFolder) {
      actions.push(['Reveal in folder', () => { void options.revealInFolder!(rootId, relative); }]);
    }
    if (relative) {
      actions.push(['Rename', () => void renameEntry(rootId, relative)]);
      actions.push(['Delete', () => void deleteEntry(rootId, relative)]);
    }
    menu.innerHTML = actions.map(([label]) => '<button type="button">' + escapeHtml(label) + '</button>').join('');
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(event.clientX, window.innerWidth - rect.width - 10)) + 'px';
    menu.style.top = Math.max(8, Math.min(event.clientY, window.innerHeight - rect.height - 10)) + 'px';
    menu.querySelectorAll<HTMLButtonElement>('button').forEach((button, index) => {
      button.addEventListener('click', () => { menu.remove(); actions[index]![1](); });
    });
    const close = (): void => { menu.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', escape, true); };
    const outside = (down: PointerEvent): void => { if (!menu.contains(down.target as Node)) close(); };
    const escape = (key: KeyboardEvent): void => { if (key.key === 'Escape') close(); };
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', escape, true); }, 0);
  }

  async function refreshTree(): Promise<void> {
    await loadRoots();
  }

  function askText(title: string, defaultValue = ''): Promise<string | null> {
    return new Promise(resolve => {
      const modal = document.createElement('div');
      modal.className = 'modal small file-prompt-modal';
      modal.innerHTML = '<div class="modal-head"><div><strong>' + escapeHtml(title) + '</strong><small>Use / for folders, or just enter a name.</small></div></div><div class="modal-body"><div class="field"><span>Name</span><input id="filePromptInput" autocomplete="off" spellcheck="false"></div></div><div class="modal-foot"><button type="button" class="btn" id="filePromptCancel">Cancel</button><button type="button" class="btn primary" id="filePromptOk">OK</button></div>';
      document.body.appendChild(modal);
      const input = modal.querySelector<HTMLInputElement>('#filePromptInput')!;
      input.value = defaultValue;
      let settled = false;
      const finish = (value: string | null): void => {
        if (settled) return;
        settled = true;
        modal.remove();
        resolve(value);
      };
      modal.querySelector('#filePromptCancel')?.addEventListener('click', () => finish(null));
      modal.querySelector('#filePromptOk')?.addEventListener('click', () => finish(input.value));
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); finish(input.value); }
        else if (event.key === 'Escape') { event.preventDefault(); finish(null); }
      });
      setTimeout(() => { input.focus(); input.select(); }, 0);
    });
  }

  async function createEntry(rootId: string, directory: string, kind: 'file' | 'directory'): Promise<void> {
    const name = await askText(kind === 'directory' ? 'New folder' : 'New file');
    if (!name?.trim()) return;
    const relative = directory ? directory + '/' + name.trim() : name.trim();
    expandedRoots.add(rootId);
    if (directory) expandedDirs.add(rootId + ':' + directory);
    try {
      await options.request('/api/files/create', { method: 'POST', body: JSON.stringify({ root: rootId, path: relative, kind }) });
      await refreshTree();
      if (kind === 'file') await openFile(rootId, relative);
      options.toast((kind === 'directory' ? 'Folder' : 'File') + ' created', 'success');
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  async function renameEntry(rootId: string, relative: string): Promise<void> {
    const name = await askText('Rename', relative.split('/').pop() || '');
    if (!name?.trim() || name.trim() === relative.split('/').pop()) return;
    try {
      await options.request('/api/files/rename', { method: 'POST', body: JSON.stringify({ root: rootId, path: relative, name: name.trim() }) });
      await refreshTree();
      options.toast('Renamed', 'success');
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  async function deleteEntry(rootId: string, relative: string): Promise<void> {
    if (!window.confirm('Delete "' + relative + '" from disk?')) return;
    try {
      await options.request('/api/files/delete', { method: 'POST', body: JSON.stringify({ root: rootId, path: relative }) });
      const prefix = relative + '/';
      for (const tab of [...tabs].filter(item => item.rootId === rootId && (item.path === relative || item.path.startsWith(prefix)))) removeFileTab(tab.id, true);
      for (const view of [...viewTabs.values()].filter(item => item.rootId === rootId && item.path && (item.path === relative || item.path.startsWith(prefix)))) closeViewTab(view.id, true);
      await refreshTree();
      options.toast('Deleted', 'success');
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  function renderToolbar(): void {
    const toolbar = document.createElement('div');
    toolbar.className = 'file-search-row';
    toolbar.innerHTML = '<input id="fileSearchInput" type="search" placeholder="Search files" value="' + escapeAttr(searchQuery) + '"><button type="button" id="fileSearchClear" title="Clear search">×</button>';
    panel.appendChild(toolbar);
    const input = toolbar.querySelector<HTMLInputElement>('#fileSearchInput')!;
    const clear = toolbar.querySelector<HTMLButtonElement>('#fileSearchClear')!;
    clear.style.visibility = searchQuery ? 'visible' : 'hidden';
    input.addEventListener('input', () => {
      searchQuery = input.value;
      clear.style.visibility = searchQuery ? 'visible' : 'hidden';
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { if (searchQuery.trim()) void renderSearchResults(); else renderRoots(); }, 180);
    });
    input.addEventListener('keydown', event => { if (event.key === 'Escape') { searchQuery = ''; input.value = ''; clear.style.visibility = 'hidden'; renderRoots(); } });
    clear.addEventListener('click', () => { searchQuery = ''; input.value = ''; clear.style.visibility = 'hidden'; renderRoots(); });
  }

  async function renderSearchResults(): Promise<void> {
    for (const child of Array.from(panel.children)) {
      if (!child.classList.contains('file-search-row')) child.remove();
    }
    const host = document.createElement('div');
    host.className = 'file-search-results';
    host.innerHTML = '<p class="files-empty">Searching…</p>';
    panel.appendChild(host);
    try {
      const result = await options.request<{ results: Array<{ rootId: string; rootName: string; name: string; path: string; type: 'file' | 'directory' }> }>('/api/files/search?q=' + encodeURIComponent(searchQuery));
      host.innerHTML = '';
      for (const entry of result.results || []) {
        const row = document.createElement('div');
        row.className = 'file-search-result ' + entry.type;
        row.innerHTML = '<span class="file-tree-icon">' + (entry.type === 'directory' ? '▸' : escapeHtml(iconFor(entry.name))) + '</span><span class="file-search-copy"><strong>' + escapeHtml(entry.name) + '</strong><small>' + escapeHtml(entry.rootName + ' / ' + entry.path) + '</small></span>';
        row.addEventListener('click', () => { if (entry.type === 'file') void openFile(entry.rootId, entry.path); });
        row.addEventListener('contextmenu', event => fileContextMenu(event, entry.rootId, entry.path, entry.type, entry.rootName));
        host.appendChild(row);
      }
      if (!result.results?.length) host.innerHTML = '<p class="files-empty">No matching files</p>';
    } catch (error) { host.innerHTML = '<p class="files-empty">' + escapeHtml(error instanceof Error ? error.message : String(error)) + '</p>'; }
  }

  function renderRoots(): void {
    panel.innerHTML = '';
    renderToolbar();
    if (searchQuery.trim()) { void renderSearchResults(); return; }
    for (const root of roots) {
      const group = document.createElement('div');
      group.className = 'file-tree-root';
      const head = document.createElement('div');
      head.className = 'file-tree-root-head';
      head.innerHTML = '<button type="button" class="file-tree-disclosure">▸</button><button type="button" class="file-tree-root-name" title="' + escapeAttr(root.path) + '">' + escapeHtml(root.name) + '</button><button type="button" class="file-tree-root-remove" title="Remove folder">×</button>';
      const children = document.createElement('div');
      children.className = 'file-tree-children hidden';
      const toggle = (): void => {
        const open = !children.classList.contains('hidden');
        if (open) { children.classList.add('hidden'); head.querySelector('.file-tree-disclosure')!.textContent = '▸'; expandedRoots.delete(root.id); return; }
        children.classList.remove('hidden');
        head.querySelector('.file-tree-disclosure')!.textContent = '▾';
        expandedRoots.add(root.id);
        if (!children.dataset.loaded) { children.dataset.loaded = '1'; void renderDirectory(root.id, '', children); }
      };
      head.querySelector('.file-tree-disclosure')!.addEventListener('click', toggle);
      head.querySelector('.file-tree-root-name')!.addEventListener('click', toggle);
      head.addEventListener('contextmenu', event => fileContextMenu(event, root.id, '', 'directory', root.name));
      head.querySelector('.file-tree-root-remove')!.addEventListener('click', async event => {
        event.stopPropagation();
        if (!window.confirm('Remove workspace folder ' + root.path + '?')) return;
        await options.request('/api/files/roots/' + encodeURIComponent(root.id), { method: 'DELETE' }).catch(() => undefined);
        await loadRoots();
      });
      group.appendChild(head);
      group.appendChild(children);
      panel.appendChild(group);
      if (expandedRoots.has(root.id)) {
        children.classList.remove('hidden');
        head.querySelector('.file-tree-disclosure')!.textContent = '▾';
        children.dataset.loaded = '1';
        void renderDirectory(root.id, '', children);
      }
    }
    if (roots.length) {
      const hint = document.createElement('p');
      hint.className = 'files-empty-hint';
      hint.textContent = 'Expand a folder to browse files.';
      panel.appendChild(hint);
    } else panel.innerHTML = '<p class="files-empty">No workspace folders</p>';
  }

  async function renderDirectory(rootId: string, relative: string, host: HTMLElement): Promise<void> {
    host.innerHTML = '<p class="files-empty">Loading…</p>';
    try {
      const result = await options.request<{ entries: FileEntry[] }>('/api/files/list?root=' + encodeURIComponent(rootId) + '&path=' + encodeURIComponent(relative));
      host.innerHTML = '';
      for (const entry of result.entries || []) {
        const row = document.createElement('div');
        row.className = 'file-tree-node ' + entry.type;
        row.innerHTML = '<span class="file-tree-icon">' + (entry.type === 'directory' ? '▸' : escapeHtml(iconFor(entry.name))) + '</span><span class="file-tree-label">' + escapeHtml(entry.name) + '</span>';
        host.appendChild(row);
        row.addEventListener('contextmenu', event => fileContextMenu(event, rootId, entry.path, entry.type, rootId));
        if (entry.type === 'directory') {
          const nested = document.createElement('div');
          const dirKey = rootId + ':' + entry.path;
          nested.className = 'file-tree-nested' + (expandedDirs.has(dirKey) ? '' : ' hidden');
          row.after(nested);
          if (expandedDirs.has(dirKey)) {
            row.querySelector('.file-tree-icon')!.textContent = '▾';
            nested.dataset.loaded = '1';
            void renderDirectory(rootId, entry.path, nested);
          }
          row.addEventListener('click', () => {
            const open = !nested.classList.contains('hidden');
            if (open) { nested.classList.add('hidden'); row.querySelector('.file-tree-icon')!.textContent = '▸'; expandedDirs.delete(dirKey); return; }
            nested.classList.remove('hidden');
            row.querySelector('.file-tree-icon')!.textContent = '▾';
            expandedDirs.add(dirKey);
            if (!nested.dataset.loaded) { nested.dataset.loaded = '1'; void renderDirectory(rootId, entry.path, nested); }
          });
        } else row.addEventListener('click', () => void openFile(rootId, entry.path));
      }
      if (!host.children.length) host.innerHTML = '<p class="files-empty">Empty folder</p>';
    } catch (error) {
      host.innerHTML = '<p class="files-empty">' + escapeHtml(error instanceof Error ? error.message : String(error)) + '</p>';
    }
  }

  async function addRoot(): Promise<void> {
    let chosen: string | null = null;
    if (options.chooseDirectory) chosen = await options.chooseDirectory();
    if (!chosen) chosen = await askText('Add workspace folder');
    if (!chosen) return;
    try {
      await options.request('/api/files/roots', { method: 'POST', body: JSON.stringify({ path: chosen }) });
      await loadRoots();
      options.toast('Workspace folder added', 'success');
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  }

  document.getElementById('refreshFilesBtn')?.addEventListener('click', () => { void refreshFiles(true); });
  window.addEventListener('focus', scheduleFocusRefresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleFocusRefresh(); });
  document.getElementById('addRootBtn')?.addEventListener('click', () => void addRoot());
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && activeId !== '') {
      const tab = tabs.find(item => item.id === activeId);
      if (tab?.mode === 'edit') { event.preventDefault(); void saveTab(tab); }
    }
  });
  window.addEventListener('message', event => {
    const data = event.data as { type?: string; pageId?: string } | null;
    if (data?.type !== 'hcanvas:file-markdown-context' || !data.pageId) return;
    const tab = tabs.find(item => item.id === data.pageId);
    if (!tab || activeId !== tab.id || tab.mode !== 'view') return;
    tab.mode = 'edit';
    renderSurface(tab);
  });
  window.addEventListener('hcanvas:canvas-opened', async event => {
    const detail = (event as CustomEvent<{ docId?: string; pageId?: string; label?: string; reopen?: boolean }>).detail || {};
    if (!detail.docId || !detail.pageId) return;
    const id = 'canvas:' + detail.docId + ':' + detail.pageId;
    syncCanvasTab(detail.docId, detail.pageId, detail.label || 'Canvas', detail.reopen === true);
    const tab = canvasTabs.find(item => item.id === id);
    if (tab) {
      const activeFile = tabs.some(item => item.id === activeId);
      const activeView = activeId.startsWith('view:') && viewTabs.has(activeId.slice('view:'.length));
      // A background canvas sync (openDoc(..., reopen=false), for example the
      // top refresh) must not steal focus from an open viewer tab: doing so
      // tore down the notebook view and made refresh look like it only worked
      // after switching tabs.
      if (detail.reopen === true || (!activeFile && !activeView)) {
        if (activeId && !activeId.startsWith('canvas:')) await hideActiveSurface();
        activeId = tab.id;
        surface = null;
        document.body.classList.remove('file-browser-mode', 'workspace-view-mode');
      }
      hideNoTabs();
      renderTabs();
    }
  });
  renderTabs();
  void loadRoots();
  const missingFileTimer = window.setInterval(() => { if (!document.hidden) void checkOpenFiles(); }, 5000);
  const onWindowFocus = (): void => { void checkOpenFiles(); };
  const onVisibility = (): void => { if (!document.hidden) void checkOpenFiles(); };
  window.addEventListener('focus', onWindowFocus);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', () => { clearInterval(missingFileTimer); window.removeEventListener('focus', onWindowFocus); document.removeEventListener('visibilitychange', onVisibility); }, { once: true });
  return {
    syncCanvasTab(docId: string, pageId: string, label: string): void {
      syncCanvasTab(docId, pageId, label);
    },
    reconcileCanvasTabs(docId: string, pageIds: readonly string[]): void { reconcileCanvasTabs(docId, pageIds); },
    removeDocumentTabs(docId: string): void { removeDocumentTabs(docId); },
    checkOpenFiles(): Promise<void> { return checkOpenFiles(); },
    openViewTab(tab: WorkspaceViewTab): void {
      openViewTab(tab);
    },
    openFile(rootId: string, path: string): Promise<void> { return openFile(rootId, path); },
    flushActiveView(): Promise<void> { return flushActiveView(); },
    closeViewTab(id: string): void {
      closeViewTab(id);
    },
    refreshWorkspace(): Promise<void> {
      return refreshWorkspace();
    },
  };
}
