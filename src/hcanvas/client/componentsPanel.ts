import { pluginBlockMarkup } from './pluginBlocks.js';
import type { HcBlock, HcComponentFolder, HcDocument, HcPage } from '../types.js';
import type { HcComponentPack } from '../componentPack.js';
import type { HcComponentLibraryEntry, HcComponentLibraryScope } from '../componentLibraryStore.js';
import { componentFolderBlockMap, componentFolderDescendantIds, normalizeComponentFolders, orderedComponentFolders } from '../componentFolders.js';
import type { HcComponentDraft } from '../componentDraftStore.js';
import { activeLibraryPack, componentDraftEntryHtml, componentLibraryEntryHtml, openComponentDraftDialog, openComponentPackPreview, openLibrarySaveDialog } from './componentLibraryUi.js';
import { downloadComponentPack } from './componentPackUi.js';
import { isHcanvasAgentUiEnabled } from './integration.js';
import { esc } from './utils.js';

export interface ComponentsPanelDeps {
  getDoc(): HcDocument | null;
  getPage(): HcPage | null;
  getSelectedIds(): string[];
  select(id: string): void;
  addSvg(): void | Promise<boolean>;
  duplicate(id: string): void | Promise<void>;
  rename(id: string, name: string): void | Promise<void>;
  export(id: string): void | Promise<void>;
  remove(id: string): void | Promise<void>;
  importPack(pack: unknown, values?: Record<string, Record<string, string>>): boolean | void | Promise<boolean | void>;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openHadamard?(): void | Promise<void>;
  setComponentFolders(folders: HcComponentFolder[]): void | Promise<void>;
  exportFolder(folderId: string): void | Promise<void>;
  prompt(title: string, defaultValue?: string, inputLabel?: string): Promise<string | null>;
  confirm(message: string): Promise<boolean>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export interface ComponentsPanelController {
  render(): void;
}

type DragPayload = { kind: 'component' | 'folder'; id: string };

const FOLDER_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.7 4.1c0-.7.5-1.2 1.2-1.2h3l1.4 1.5h5.8c.7 0 1.2.5 1.2 1.2v6.2c0 .7-.5 1.2-1.2 1.2H2.9c-.7 0-1.2-.5-1.2-1.2V4.1Z"/></svg>';
const MOVE_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.7 4.1c0-.7.5-1.2 1.2-1.2h3l1.4 1.5h5.8c.7 0 1.2.5 1.2 1.2v6.2c0 .7-.5 1.2-1.2 1.2H2.9c-.7 0-1.2-.5-1.2-1.2V4.1Z"/><path d="M8.3 9.2h3.4m0 0-1.4-1.4m1.4 1.4-1.4 1.4"/></svg>';

function rowHtml(block: HcBlock, selectedIds: string[], folderDepth: number): string {
  const selected = selectedIds.includes(block.id);
  const preview = block.type === 'svg'
    ? '<span class="component-preview">' + (pluginBlockMarkup(block) || '') + '</span>'
    : '<span class="component-frame-icon" aria-hidden="true">▣</span>';
  return '<article class="component-row' + (selected ? ' active' : '') + '" data-component-id="' + esc(block.id) + '" draggable="true" style="--folder-depth:' + folderDepth + '">' +
    '<button type="button" class="component-main" data-component-action="select" data-component-id="' + esc(block.id) + '" title="Select and edit">' +
      preview + '<span class="component-copy"><strong>' + esc(block.name || block.type) + '</strong><small>' + (block.shape === 'frame' ? 'Group' : 'SVG') + ' · ' + block.w + '×' + block.h + '</small></span></button>' +
    '<span class="component-actions">' +
      '<button type="button" class="component-mini" data-component-action="duplicate" data-component-id="' + esc(block.id) + '" title="Duplicate" aria-label="Duplicate">⧉</button>' +
      '<button type="button" class="component-mini" data-component-action="move" data-component-id="' + esc(block.id) + '" title="Move to folder" aria-label="Move to folder">' + MOVE_ICON + '</button>' +
      '<button type="button" class="component-mini" data-component-action="rename" data-component-id="' + esc(block.id) + '" title="Rename" aria-label="Rename">✎</button>' +
      '<button type="button" class="component-mini" data-component-action="export" data-component-id="' + esc(block.id) + '" title="Export component pack" aria-label="Export component pack">⇩</button>' +
      '<button type="button" class="component-mini danger" data-component-action="delete" data-component-id="' + esc(block.id) + '" title="Delete" aria-label="Delete">×</button>' +
    '</span></article>';
}

function folderHtml(
  folder: HcComponentFolder,
  depth: number,
  folders: HcComponentFolder[],
  blocks: HcBlock[],
  membership: Map<string, string>,
  selectedIds: string[],
  collapsed: Set<string>,
): string {
  const childFolders = folders.filter(item => item.parentId === folder.id);
  const childBlocks = blocks.filter(block => membership.get(block.id) === folder.id);
  const isCollapsed = collapsed.has(folder.id);
  const descendantIds = componentFolderDescendantIds(folders, folder.id);
  const count = blocks.filter(block => {
    const owner = membership.get(block.id);
    return Boolean(owner && descendantIds.has(owner));
  }).length;
  return '<section class="component-folder' + (isCollapsed ? ' collapsed' : '') + '" data-folder-id="' + esc(folder.id) + '" style="--folder-depth:' + depth + '">' +
    '<div class="component-folder-row" data-folder-id="' + esc(folder.id) + '" draggable="true">' +
      '<button type="button" class="component-folder-toggle" data-folder-action="toggle" data-folder-id="' + esc(folder.id) + '" aria-expanded="' + String(!isCollapsed) + '" title="' + esc(isCollapsed ? 'Expand folder' : 'Collapse folder') + '">' + (isCollapsed ? '▸' : '▾') + '</button>' +
      '<span class="component-folder-icon" aria-hidden="true">' + FOLDER_ICON + '</span>' +
      '<button type="button" class="component-folder-main" data-folder-action="toggle" data-folder-id="' + esc(folder.id) + '" title="' + esc(folder.name) + '"><strong>' + esc(folder.name) + '</strong><small>' + count + '</small></button>' +
      '<span class="component-folder-actions">' +
        '<button type="button" class="component-mini" data-folder-action="save-folder" data-folder-id="' + esc(folder.id) + '" title="Save folder to library" aria-label="Save folder to library">⊞</button>' +
        '<button type="button" class="component-mini" data-folder-action="export-folder" data-folder-id="' + esc(folder.id) + '" title="Export folder" aria-label="Export folder">⇩</button>' +
        '<button type="button" class="component-mini" data-folder-action="new-subfolder" data-folder-id="' + esc(folder.id) + '" title="New subfolder" aria-label="New subfolder">＋</button>' +
        '<button type="button" class="component-mini" data-folder-action="rename-folder" data-folder-id="' + esc(folder.id) + '" title="Rename folder" aria-label="Rename folder">✎</button>' +
        '<button type="button" class="component-mini danger" data-folder-action="delete-folder" data-folder-id="' + esc(folder.id) + '" title="Delete folder" aria-label="Delete folder">×</button>' +
      '</span>' +
    '</div>' +
    '<div class="component-folder-children">' +
      childFolders.map(child => folderHtml(child, depth + 1, folders, blocks, membership, selectedIds, collapsed)).join('') +
      childBlocks.map(block => rowHtml(block, selectedIds, depth + 1)).join('') +
    '</div></section>';
}

export function createComponentsPanel(mount: HTMLElement, deps: ComponentsPanelDeps): ComponentsPanelController {
  let query = '';
  let dragPayload: DragPayload | null = null;
  let moveMenu: HTMLDivElement | null = null;
  const collapsedFolders = new Set<string>();
  let view: 'page' | 'library' = 'page';
  let libraryScope: HcComponentLibraryScope = 'project';
  let libraryEntries: Record<HcComponentLibraryScope, HcComponentLibraryEntry[]> = { project: [], user: [] };
  let libraryLoaded = false;
  let libraryLoading = false;
  let libraryError = '';
  let libraryQuery = '';
  let draftEntries: HcComponentDraft[] = [];

  const pageState = (): { blocks: HcBlock[]; folders: HcComponentFolder[]; membership: Map<string, string> } => {
    const page = deps.getPage();
    const blocks = (page?.blocks || []).filter(block => block.type === 'svg' || block.shape === 'frame');
    const validIds = new Set(blocks.map(block => block.id));
    const folders = normalizeComponentFolders(page?.componentFolders, validIds) || [];
    return { blocks, folders, membership: componentFolderBlockMap(folders, validIds) };
  };

  const closeMoveMenu = (): void => {
    moveMenu?.remove();
    moveMenu = null;
  };

  const clearDropTargets = (): void => {
    mount.querySelectorAll('.drop-target').forEach(node => node.classList.remove('drop-target'));
  };
  const clearDragUi = (): void => {
    mount.querySelectorAll('.drop-target, .dragging').forEach(node => node.classList.remove('drop-target', 'dragging'));
  };

  const applyFilter = (): void => {
    const normalized = query.trim().toLowerCase();
    const list = mount.querySelector<HTMLElement>('.components-list');
    if (list) list.classList.toggle('filtering', Boolean(normalized));
    let visible = 0;
    mount.querySelectorAll<HTMLElement>('.component-row').forEach(row => {
      const show = !normalized || (row.textContent || '').toLowerCase().includes(normalized);
      row.hidden = !show;
      if (show) visible += 1;
    });
    mount.querySelectorAll<HTMLElement>('.component-folder').forEach(section => {
      const hasVisible = Array.from(section.querySelectorAll<HTMLElement>('.component-row')).some(row => !row.hidden);
      section.hidden = Boolean(normalized) && !hasVisible;
    });
    const root = mount.querySelector<HTMLElement>('.component-folder-root');
    if (root) {
      const hasVisibleRoot = Array.from(root.querySelectorAll<HTMLElement>('.component-row')).some(row => !row.hidden);
      root.hidden = Boolean(normalized) && !hasVisibleRoot;
    }
    if (list) list.dataset.visibleCount = String(visible);
  };

  const viewTabsHtml = (): string => '<div class="components-view-tabs" role="tablist">' +
    '<button type="button" role="tab" class="components-view-tab' + (view === 'page' ? ' active' : '') + '" data-components-view="page" aria-selected="' + String(view === 'page') + '">This page</button>' +
    '<button type="button" role="tab" class="components-view-tab' + (view === 'library' ? ' active' : '') + '" data-components-view="library" aria-selected="' + String(view === 'library') + '">Component library</button></div>';

  const applyLibraryFilter = (): void => {
    const normalized = libraryQuery.trim().toLowerCase();
    let visible = 0;
    mount.querySelectorAll<HTMLElement>('.component-library-entry').forEach(row => {
      const show = !normalized || (row.textContent || '').toLowerCase().includes(normalized);
      row.hidden = !show;
      if (show) visible += 1;
    });
    const noMatch = mount.querySelector<HTMLElement>('.component-library-no-match');
    if (noMatch) noMatch.hidden = visible > 0;
  };

  const loadLibrary = async (): Promise<void> => {
    if (libraryLoading) return;
    libraryLoading = true;
    libraryError = '';
    if (view === 'library') render();
    try {
      const [data, drafts] = await Promise.all([
        deps.request<{ project?: HcComponentLibraryEntry[]; user?: HcComponentLibraryEntry[] }>('/api/component-library'),
        isHcanvasAgentUiEnabled()
          ? deps.request<{ drafts?: HcComponentDraft[] }>('/api/component-library/drafts').catch(() => ({ drafts: [] as HcComponentDraft[] }))
          : Promise.resolve({ drafts: [] as HcComponentDraft[] }),
      ]);
      libraryEntries = { project: Array.isArray(data.project) ? data.project : [], user: Array.isArray(data.user) ? data.user : [] };
      draftEntries = Array.isArray(drafts.drafts) ? drafts.drafts : [];
      libraryLoaded = true;
    } catch (error) {
      libraryError = error instanceof Error ? error.message : String(error);
      libraryLoaded = true;
    } finally {
      libraryLoading = false;
      if (view === 'library') render();
    }
  };

  const libraryEntryFor = (scope: HcComponentLibraryScope, id: string): HcComponentLibraryEntry | undefined =>
    libraryEntries[scope].find(entry => entry.id === id);

  const upsertLibraryEntry = (scope: HcComponentLibraryScope, entry: HcComponentLibraryEntry): void => {
    const existing = libraryEntries[scope].some(item => item.id === entry.id);
    libraryEntries[scope] = existing ? libraryEntries[scope].map(item => item.id === entry.id ? entry : item) : [entry, ...libraryEntries[scope]];
  };

  const openSaveDialog = (options: { folderId?: string; defaultName: string }): void => {
    openLibrarySaveDialog({
      defaultName: options.defaultName || 'Component',
      defaultScope: libraryScope,
      onSave: async payload => {
        const doc = deps.getDoc();
        const page = deps.getPage();
        if (!doc || !page) throw new Error('Open a canvas page before saving to the component library.');
        const blockIds = options.folderId ? [] : deps.getSelectedIds();
        if (!options.folderId && !blockIds.length) throw new Error('Select an SVG block or frame first.');
        await deps.request('/api/component-library/save', {
          method: 'POST',
          body: JSON.stringify({
            scope: payload.scope,
            docId: doc.id,
            pageId: page.id,
            ...(options.folderId ? { folderId: options.folderId } : { blockIds }),
            name: payload.name,
            ...(payload.version ? { version: payload.version } : {}),
          }),
        });
        libraryLoaded = false;
        deps.toast('Saved to component library', 'success');
        if (view === 'library') { libraryScope = payload.scope; void loadLibrary(); }
      },
    });
  };

  const refreshDrafts = async (silent = false): Promise<void> => {
    if (!isHcanvasAgentUiEnabled()) return;
    try {
      const data = await deps.request<{ drafts?: HcComponentDraft[] }>('/api/component-library/drafts');
      const next = Array.isArray(data.drafts) ? data.drafts : [];
      if (JSON.stringify(next.map(draft => [draft.id, draft.updatedAt])) === JSON.stringify(draftEntries.map(draft => [draft.id, draft.updatedAt]))) return;
      draftEntries = next;
      if (view === 'library') render();
    } catch (error) {
      if (!silent) deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const openGenerateDialog = async (): Promise<void> => {
    if (!isHcanvasAgentUiEnabled()) return;
    let sessions: Array<{ id: string; title?: string; preview?: string }> = [];
    try {
      const listing = await deps.request<{ sessions?: Array<{ id: string; title?: string; preview?: string }> }>('/api/integration/v1/hadamard/sessions');
      sessions = Array.isArray(listing.sessions) ? listing.sessions : [];
    } catch { sessions = []; }
    const doc = deps.getDoc();
    const page = deps.getPage();
    const selected = deps.getSelectedIds();
    const reference = doc && page
      ? (selected.length ? { kind: 'selection', docId: doc.id, pageId: page.id, itemIds: selected.slice(0, 200) } : { kind: 'page', docId: doc.id, pageId: page.id })
      : undefined;
    openComponentDraftDialog({
      sessions,
      referenceLabel: selected.length ? selected.length + ' selected block(s)' : (page?.name || 'Current page'),
      onSubmit: async payload => {
        await deps.request('/api/integration/v1/hadamard/component-draft', {
          method: 'POST',
          body: JSON.stringify({ prompt: payload.prompt, target: payload.target, ...(reference ? { reference } : {}) }),
        });
        deps.toast('Component draft request sent to Hadamard', 'success');
        try { await deps.openHadamard?.(); } catch { /* focus is best-effort */ }
        void refreshDrafts(true);
      },
    });
  };

  const render = (): void => {
    closeMoveMenu();
    clearDragUi();
    dragPayload = null;
    const doc = deps.getDoc();
    const page = deps.getPage();
    if (!doc || !page) {
      mount.innerHTML = '<p class="empty-state">Open a canvas page to manage components.</p>';
      return;
    }
    const tabs = viewTabsHtml();
    if (view === 'library') {
      if (!libraryLoaded && !libraryLoading) void loadLibrary();
      const entries = libraryEntries[libraryScope] || [];
      const scopes = '<div class="components-library-scopes" role="group" aria-label="Library scope">' +
        '<button type="button" class="components-library-scope' + (libraryScope === 'project' ? ' active' : '') + '" data-library-scope-btn="project">Project</button>' +
        '<button type="button" class="components-library-scope' + (libraryScope === 'user' ? ' active' : '') + '" data-library-scope-btn="user">User</button></div>';
      const generateButton = isHcanvasAgentUiEnabled() ? '<button type="button" class="btn tiny primary" id="generateComponentWithHadamardBtn" title="Generate a component draft with Hadamard">Generate with Hadamard</button>' : '';
      const toolbar = '<div class="components-toolbar">' + scopes + '<div class="components-toolbar-actions">' + generateButton + '<button type="button" class="btn tiny" id="refreshComponentLibraryBtn" title="Refresh library">Refresh</button><button type="button" class="btn tiny" id="importComponentLibraryBtn">Import pack</button></div></div>';
      const filter = '<input class="components-filter" type="search" placeholder="Search library…" aria-label="Search library" value="' + esc(libraryQuery) + '">';
      const draftsHtml = isHcanvasAgentUiEnabled() && draftEntries.length
        ? '<div class="component-drafts-section"><div class="component-drafts-head"><strong>AI component drafts</strong><small>' + draftEntries.length + '</small></div>' + draftEntries.map(componentDraftEntryHtml).join('') + '</div>'
        : '';
      let body: string;
      if (libraryLoading && !libraryLoaded) body = '<p class="empty-state">Loading component library…</p>';
      else if (libraryError) body = '<p class="empty-state">' + esc(libraryError) + '</p>';
      else if (!entries.length) body = '<p class="empty-state">No component packs in this library yet. Save a selection or import a .hcanvas-pack.</p>';
      else body = entries.map(entry => componentLibraryEntryHtml(entry, libraryScope)).join('') + '<p class="empty-state component-library-no-match" hidden>No component packs match this search.</p>';
      mount.innerHTML = tabs + toolbar + filter + draftsHtml + '<div class="components-list component-library-list">' + body + '</div>' +
        '<input id="componentLibraryFileInput" type="file" accept=".hcanvas-pack,.json,application/json" hidden>';
      applyLibraryFilter();
      return;
    }
    const { blocks, folders, membership } = pageState();
    const folderIds = new Set(folders.map(folder => folder.id));
    for (const id of [...collapsedFolders]) if (!folderIds.has(id)) collapsedFolders.delete(id);
    const selectedIds = deps.getSelectedIds();
    const rootFolders = folders.filter(folder => !folder.parentId);
    const rootBlocks = blocks.filter(block => !membership.has(block.id));
    const rootHtml = folders.length
      ? '<div class="component-folder-root" data-component-root-drop="true"><div class="component-folder-root-head"><span>Uncategorized</span><small>' + rootBlocks.length + '</small></div>' + rootBlocks.map(block => rowHtml(block, selectedIds, 0)).join('') + '</div>'
      : rootBlocks.map(block => rowHtml(block, selectedIds, 0)).join('');
    const treeHtml = rootFolders.map(folder => folderHtml(folder, 0, folders, blocks, membership, selectedIds, collapsedFolders)).join('') + rootHtml;
    const empty = !blocks.length && !folders.length;
    mount.innerHTML = tabs + '<div class="components-toolbar"><strong>' + blocks.length + ' component' + (blocks.length === 1 ? '' : 's') + '</strong>' +
      '<div class="components-toolbar-actions"><button type="button" class="btn tiny" id="saveComponentLibraryBtn" title="Save selection to library">Save</button><button type="button" class="btn tiny" id="newComponentFolderBtn" title="New folder">New folder</button><button type="button" class="btn tiny primary" id="addSvgComponentBtn">Add SVG</button><button type="button" class="btn tiny" id="importComponentPackPanelBtn">Import pack</button></div></div>' +
      '<input class="components-filter" type="search" placeholder="Filter components…" aria-label="Filter components" value="' + esc(query) + '">' +
      '<div class="components-list">' + (empty ? '<p class="empty-state">No SVG components on this page yet.</p>' : treeHtml) + '</div>' +
      '<input id="componentPackPanelFileInput" type="file" accept=".hcanvas-pack,.json,application/json" hidden>';
    applyFilter();
  };

  const toggleFolder = (folderId: string): void => {
    if (collapsedFolders.has(folderId)) collapsedFolders.delete(folderId);
    else collapsedFolders.add(folderId);
    const section = Array.from(mount.querySelectorAll<HTMLElement>('.component-folder')).find(node => node.dataset.folderId === folderId);
    if (!section) return;
    const isCollapsed = collapsedFolders.has(folderId);
    section.classList.toggle('collapsed', isCollapsed);
    const toggle = section.querySelector<HTMLElement>('.component-folder-toggle');
    if (toggle) {
      toggle.textContent = isCollapsed ? '▸' : '▾';
      toggle.setAttribute('aria-expanded', String(!isCollapsed));
      toggle.title = isCollapsed ? 'Expand folder' : 'Collapse folder';
    }
  };

  const uniqueFolderId = (folders: HcComponentFolder[]): string => {
    const ids = new Set(folders.map(folder => folder.id));
    for (;;) {
      const id = 'folder_' + Math.random().toString(36).slice(2, 10);
      if (!ids.has(id)) return id;
    }
  };

  const createFolder = async (name: string, parentId: string | null): Promise<void> => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { folders } = pageState();
    if (parentId) collapsedFolders.delete(parentId);
    await deps.setComponentFolders([...folders, { id: uniqueFolderId(folders), name: trimmed, parentId }]);
  };

  const renameFolder = async (folderId: string, name: string): Promise<void> => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const { folders } = pageState();
    await deps.setComponentFolders(folders.map(folder => folder.id === folderId ? { ...folder, name: trimmed } : folder));
  };

  const deleteFolder = async (folderId: string): Promise<void> => {
    const { folders } = pageState();
    const removing = componentFolderDescendantIds(folders, folderId);
    for (const id of removing) collapsedFolders.delete(id);
    await deps.setComponentFolders(folders.filter(folder => !removing.has(folder.id)));
  };

  const moveComponentToFolder = async (blockId: string, targetFolderId: string | null): Promise<void> => {
    const { blocks, folders, membership } = pageState();
    if (!blocks.some(block => block.id === blockId)) return;
    const target = targetFolderId && folders.some(folder => folder.id === targetFolderId) ? targetFolderId : null;
    if ((membership.get(blockId) || null) === target) return;
    if (target) collapsedFolders.delete(target);
    const next = folders.map(folder => {
      const blockIds = (folder.blockIds || []).filter(id => id !== blockId);
      if (folder.id === target) blockIds.push(blockId);
      const copy: HcComponentFolder = { ...folder };
      if (blockIds.length) copy.blockIds = blockIds; else delete copy.blockIds;
      return copy;
    });
    await deps.setComponentFolders(next);
  };

  const moveFolderToParent = async (folderId: string, parentId: string | null): Promise<void> => {
    const { folders } = pageState();
    const folder = folders.find(item => item.id === folderId);
    if (!folder) return;
    const target: string | null = parentId && folders.some(item => item.id === parentId) ? parentId : null;
    if (target && componentFolderDescendantIds(folders, folderId).has(target)) {
      deps.toast('Cannot move a folder into its own subfolder.', 'info');
      return;
    }
    if ((folder.parentId || null) === target) return;
    if (target) collapsedFolders.delete(target);
    await deps.setComponentFolders(folders.map(item => item.id === folderId ? { ...item, parentId: target } : item));
  };

  const openMoveMenu = (trigger: HTMLElement, block: HcBlock): void => {
    closeMoveMenu();
    const { folders, membership } = pageState();
    const current = membership.get(block.id) || null;
    const menu = document.createElement('div');
    menu.className = 'component-move-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Move to folder');
    menu.innerHTML = '<div class="component-move-title">Move to folder</div>' +
      '<button type="button" role="menuitem" data-move-folder="" class="' + (current === null ? 'active' : '') + '"><span>Uncategorized</span>' + (current === null ? '<em>✓</em>' : '') + '</button>' +
      orderedComponentFolders(folders).map(({ folder, depth }) => '<button type="button" role="menuitem" data-move-folder="' + esc(folder.id) + '" style="padding-left:' + (10 + depth * 14) + 'px" class="' + (current === folder.id ? 'active' : '') + '"><span>' + esc(folder.name) + '</span>' + (current === folder.id ? '<em>✓</em>' : '') + '</button>').join('');
    document.body.appendChild(menu);
    moveMenu = menu;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(220, window.innerWidth - 16);
    menu.style.width = width + 'px';
    const height = menu.offsetHeight || 120;
    menu.style.left = Math.max(8, Math.min(rect.left - width + rect.width, window.innerWidth - width - 8)) + 'px';
    menu.style.top = Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - height - 8)) + 'px';
    menu.addEventListener('click', event => {
      const option = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-move-folder]');
      if (!option) return;
      const folderId = option.dataset.moveFolder || null;
      closeMoveMenu();
      void moveComponentToFolder(block.id, folderId);
    });
  };

  mount.addEventListener('input', event => {
    const input = event.target as HTMLElement;
    if (!input.classList.contains('components-filter')) return;
    if (view === 'library') { libraryQuery = (input as HTMLInputElement).value; applyLibraryFilter(); return; }
    query = (input as HTMLInputElement).value;
    applyFilter();
  });
  mount.addEventListener('click', async event => {
    const target = event.target as HTMLElement;
    const viewButton = target.closest<HTMLElement>('[data-components-view]');
    if (viewButton) {
      const nextView = viewButton.dataset.componentsView === 'library' ? 'library' : 'page';
      if (nextView !== view) { view = nextView; render(); }
      return;
    }
    const scopeButton = target.closest<HTMLElement>('[data-library-scope-btn]');
    if (scopeButton) {
      const nextScope: HcComponentLibraryScope = scopeButton.dataset.libraryScopeBtn === 'user' ? 'user' : 'project';
      if (nextScope !== libraryScope) { libraryScope = nextScope; render(); }
      return;
    }
    if (target.closest('#refreshComponentLibraryBtn')) { libraryLoaded = false; libraryError = ''; void loadLibrary(); return; }
    if (target.closest('#importComponentLibraryBtn')) { mount.querySelector<HTMLInputElement>('#componentLibraryFileInput')?.click(); return; }
    if (target.closest('#generateComponentWithHadamardBtn')) { void openGenerateDialog(); return; }
    if (target.closest('#saveComponentLibraryBtn')) {
      const selected = deps.getSelectedIds();
      if (!selected.length) { deps.toast('Select an SVG block or frame first.', 'info'); return; }
      const page = deps.getPage();
      const block = page?.blocks?.find(item => item.id === selected[0]);
      openSaveDialog({ defaultName: block?.name || block?.type || 'Component' });
      return;
    }
    if (target.closest('#newComponentFolderBtn')) {
      const name = await deps.prompt('Folder name', 'New folder', 'Name');
      if (name && name.trim()) await createFolder(name.trim(), null);
      return;
    }
    if (target.closest('#addSvgComponentBtn')) { void deps.addSvg(); return; }
    if (target.closest('#importComponentPackPanelBtn')) {
      mount.querySelector<HTMLInputElement>('#componentPackPanelFileInput')?.click();
      return;
    }
    const draftAction = target.closest<HTMLElement>('[data-draft-action]');
    if (draftAction) {
      const actionName = draftAction.dataset.draftAction || '';
      const draftId = draftAction.dataset.draftId || '';
      const draft = draftEntries.find(item => item.id === draftId);
      if (!draft) return;
      const discardDraftRecord = async (): Promise<void> => {
        await deps.request('/api/component-library/drafts/' + encodeURIComponent(draft.id) + '/discard', { method: 'POST' });
        draftEntries = draftEntries.filter(item => item.id !== draft.id);
        render();
      };
      const saveDraftToLibrary = async (): Promise<void> => {
        const result = await deps.request<{ entry: HcComponentLibraryEntry }>('/api/component-library/drafts/' + encodeURIComponent(draft.id) + '/save', { method: 'POST', body: JSON.stringify({ scope: libraryScope }) });
        upsertLibraryEntry(libraryScope, result.entry);
        draftEntries = draftEntries.filter(item => item.id !== draft.id);
        deps.toast('Saved AI draft to component library', 'success');
        render();
      };
      const insertDraft = async (values?: Record<string, Record<string, string>>): Promise<void> => {
        const inserted = await deps.importPack(draft.pack, values);
        if (inserted === false) throw new Error('Could not insert the AI draft into the canvas.');
        await discardDraftRecord();
      };
      try {
        if (actionName === 'preview') {
          openComponentPackPreview(draft.pack, {
            title: 'AI component draft preview',
            actions: [
              { id: 'save', label: 'Save to library', primary: true, onClick: async () => { await saveDraftToLibrary(); } },
              { id: 'insert', label: 'Insert into canvas', onClick: async (_pack, values) => { await insertDraft(values); } },
            ],
          });
        } else if (actionName === 'save') {
          await saveDraftToLibrary();
        } else if (actionName === 'insert') {
          await insertDraft();
        } else if (actionName === 'discard') {
          if (!(await deps.confirm('Discard AI component draft "' + draft.pack.name + '"?'))) return;
          await discardDraftRecord();
          deps.toast('AI component draft discarded', 'info');
        }
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      return;
    }
    const libraryAction = target.closest<HTMLElement>('[data-library-action]');
    if (libraryAction) {
      const actionName = libraryAction.dataset.libraryAction || '';
      const entryId = libraryAction.dataset.libraryEntryId || '';
      const scope: HcComponentLibraryScope = libraryAction.dataset.libraryScope === 'user' ? 'user' : 'project';
      const entry = libraryEntryFor(scope, entryId);
      if (!entry) return;
      const pack = activeLibraryPack(entry);
      if (!pack) return;
      try {
        if (actionName === 'preview') {
          openComponentPackPreview(pack, {
            title: 'Component pack preview',
            actions: [
              { id: 'insert', label: 'Insert into canvas', primary: true, onClick: async (_pack, values) => { await deps.importPack(pack, values); } },
              { id: 'export', label: 'Export .hcanvas-pack', onClick: async () => { downloadComponentPack(pack, pack.id.replace(/^@/u, '').replace(/[^a-zA-Z0-9._-]+/gu, '-') + '.hcanvas-pack'); } },
            ],
          });
        } else if (actionName === 'insert') {
          await deps.importPack(pack);
        } else if (actionName === 'export') {
          const resolved = await deps.request<{ pack: HcComponentPack; filename?: string }>('/api/component-library/pack?scope=' + scope + '&id=' + encodeURIComponent(entry.id) + '&version=' + encodeURIComponent(entry.activeVersion));
          downloadComponentPack(resolved.pack, resolved.filename);
          deps.toast('Component pack exported', 'success');
        } else if (actionName === 'rename') {
          const next = await deps.prompt('Rename component pack', entry.name, 'Name');
          if (!next || !next.trim() || next.trim() === entry.name) return;
          const result = await deps.request<{ entry: HcComponentLibraryEntry }>('/api/component-library/entry', { method: 'PATCH', body: JSON.stringify({ scope, id: entry.id, name: next.trim() }) });
          upsertLibraryEntry(scope, result.entry);
          render();
          deps.toast('Component pack renamed', 'success');
        } else if (actionName === 'delete') {
          if (!(await deps.confirm('Delete component pack "' + entry.name + '" and all of its versions? Components already inserted on the canvas are not affected.'))) return;
          await deps.request('/api/component-library/entry?scope=' + scope + '&id=' + encodeURIComponent(entry.id), { method: 'DELETE' });
          libraryEntries[scope] = libraryEntries[scope].filter(item => item.id !== entry.id);
          render();
          deps.toast('Component pack deleted', 'success');
        }
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      return;
    }
    const folderAction = target.closest<HTMLElement>('[data-folder-action]');
    if (folderAction) {
      const folderId = folderAction.dataset.folderId || '';
      const { folders } = pageState();
      const folder = folders.find(item => item.id === folderId);
      if (!folder) return;
      switch (folderAction.dataset.folderAction) {
        case 'toggle': toggleFolder(folderId); break;
        case 'save-folder': openSaveDialog({ folderId, defaultName: folder.name }); break;
        case 'export-folder': await deps.exportFolder(folderId); break;
        case 'new-subfolder': {
          const name = await deps.prompt('New subfolder name', 'New folder', 'Name');
          if (name && name.trim()) await createFolder(name.trim(), folderId);
          break;
        }
        case 'rename-folder': {
          const next = await deps.prompt('Rename folder', folder.name, 'Name');
          if (next && next.trim() && next.trim() !== folder.name) await renameFolder(folderId, next.trim());
          break;
        }
        case 'delete-folder':
          if (await deps.confirm('Delete folder "' + folder.name + '" and its subfolders? Components inside will stay in the component list.')) await deleteFolder(folderId);
          break;
      }
      return;
    }
    const action = target.closest<HTMLElement>('[data-component-action]');
    if (!action) return;
    const id = action.dataset.componentId || '';
    const page = deps.getPage();
    const block = page?.blocks?.find(item => item.id === id);
    if (!block) return;
    switch (action.dataset.componentAction) {
      case 'select': deps.select(id); break;
      case 'duplicate': void deps.duplicate(id); break;
      case 'move': openMoveMenu(action, block); break;
      case 'export': void deps.export(id); break;
      case 'delete':
        if (window.confirm('Delete "' + (block.name || block.type) + '"' + (block.shape === 'frame' ? ' and all of its children?' : '?'))) void deps.remove(id);
        break;
      case 'rename': {
        const next = window.prompt('Rename component', block.name || block.type);
        if (next && next.trim() && next.trim() !== block.name) void deps.rename(id, next.trim());
        break;
      }
    }
  });
  mount.addEventListener('dragstart', event => {
    const target = event.target as HTMLElement;
    const row = target.closest<HTMLElement>('.component-row');
    const folderRow = row ? null : target.closest<HTMLElement>('.component-folder-row');
    const id = row?.dataset.componentId || folderRow?.dataset.folderId || '';
    if (!id) return;
    dragPayload = { kind: row ? 'component' : 'folder', id };
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
    (row || folderRow)!.classList.add('dragging');
  });
  mount.addEventListener('dragover', event => {
    if (!dragPayload) return;
    const target = event.target as HTMLElement;
    const folderRow = target.closest<HTMLElement>('.component-folder-row');
    const row = folderRow ? null : target.closest<HTMLElement>('.component-row');
    const root = target.closest<HTMLElement>('.component-folder-root');
    const list = target.closest<HTMLElement>('.components-list');
    if (!list) return;
    if (folderRow && dragPayload.kind === 'folder') {
      const targetId = folderRow.dataset.folderId || '';
      if (targetId === dragPayload.id) return;
      const { folders } = pageState();
      if (componentFolderDescendantIds(folders, dragPayload.id).has(targetId)) return;
    }
    if (row && dragPayload.kind === 'component' && row.dataset.componentId === dragPayload.id) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    clearDropTargets();
    (folderRow || row || root || list)?.classList.add('drop-target');
  });
  mount.addEventListener('drop', event => {
    const payload = dragPayload;
    if (!payload) return;
    event.preventDefault();
    const target = event.target as HTMLElement;
    const folderRow = target.closest<HTMLElement>('.component-folder-row');
    const row = folderRow ? null : target.closest<HTMLElement>('.component-row');
    const { membership } = pageState();
    let targetFolderId: string | null = null;
    if (folderRow?.dataset.folderId) targetFolderId = folderRow.dataset.folderId;
    else if (row?.dataset.componentId) {
      if (payload.kind === 'component' && row.dataset.componentId === payload.id) { clearDragUi(); dragPayload = null; return; }
      targetFolderId = membership.get(row.dataset.componentId) || null;
    }
    clearDragUi();
    dragPayload = null;
    if (payload.kind === 'component') void moveComponentToFolder(payload.id, targetFolderId);
    else void moveFolderToParent(payload.id, targetFolderId);
  });
  mount.addEventListener('dragend', () => {
    dragPayload = null;
    clearDragUi();
  });
  mount.addEventListener('change', async event => {
    const input = event.target as HTMLInputElement;
    if (input instanceof HTMLSelectElement && input.dataset.libraryVersion) {
      const entryId = input.dataset.libraryVersion;
      const scope = libraryScope;
      const entry = libraryEntryFor(scope, entryId);
      if (!entry) return;
      try {
        const result = await deps.request<{ entry: HcComponentLibraryEntry }>('/api/component-library/entry', { method: 'PATCH', body: JSON.stringify({ scope, id: entry.id, activeVersion: input.value }) });
        upsertLibraryEntry(scope, result.entry);
        render();
        deps.toast('Component pack version selected', 'success');
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); render(); }
      return;
    }
    if (input.id === 'componentLibraryFileInput') {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const pack = JSON.parse(await file.text());
        const result = await deps.request<{ entry: HcComponentLibraryEntry }>('/api/component-library/install', { method: 'POST', body: JSON.stringify({ scope: libraryScope, pack }) });
        upsertLibraryEntry(libraryScope, result.entry);
        render();
        deps.toast('Installed in component library', 'success');
      } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
      finally { input.value = ''; }
      return;
    }
    if (input.id !== 'componentPackPanelFileInput') return;
    const file = input.files?.[0];
    if (!file) return;
    try { await deps.importPack(JSON.parse(await file.text())); }
    catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    finally { input.value = ''; }
  });
  document.addEventListener('pointerdown', event => {
    if (!moveMenu) return;
    if (moveMenu.contains(event.target as Node)) return;
    closeMoveMenu();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !moveMenu) return;
    closeMoveMenu();
    event.stopPropagation();
  }, true);
  document.addEventListener('hcanvas:canvas-selection-changed', () => {
    const selected = new Set(deps.getSelectedIds());
    mount.querySelectorAll<HTMLElement>('.component-row').forEach(row => row.classList.toggle('active', selected.has(row.dataset.componentId || '')));
  });
  if (isHcanvasAgentUiEnabled()) {
    window.setInterval(() => { if (view === 'library') void refreshDrafts(true); }, 4000);
  }

  return { render };
}
