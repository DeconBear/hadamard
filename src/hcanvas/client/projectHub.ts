import { getLanguage, setLanguage, translatePhrase } from './i18n.js';
import { openSettingsDialog, type DesktopUpdateState } from './settingsDialog.js';
import { esc } from './utils.js';

interface ProjectEntry {
  id: string;
  name: string;
  projectPath: string;
  workspacePath: string;
  runningUrl: string | null;
  workspaceExists: boolean;
  lastOpenedAt: string;
  favorite?: boolean;
}

export interface ProjectHubDesktopBridge {
  openProject?(projectPath?: string): Promise<unknown>;
  chooseProject?(): Promise<unknown>;
  listProjects?(): Promise<ProjectEntry[]>;
  getDataRoot?(): Promise<{ dataRoot: string; settingsPath: string }>;
  chooseDataRoot?(): Promise<{ dataRoot: string; migrated: boolean; existingData: boolean; restartRequired: boolean } | null>;
  chooseRuntimePath?(kind: 'python' | 'octave' | 'cpp'): Promise<string | null>;
  getUpdateState?(): Promise<DesktopUpdateState>;
  checkForUpdates?(): Promise<DesktopUpdateState>;
  downloadUpdate?(): Promise<DesktopUpdateState>;
  installUpdate?(): Promise<boolean>;
  openUpdateRelease?(url: string): Promise<boolean>;
  onUpdateState?(callback: (state: DesktopUpdateState) => void): () => void;
  restartApp?(): Promise<boolean>;
}

export interface ProjectHubDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  openModal(html: string): void;
  closeModal(): void;
  copyText(text: string, successMessage?: string): Promise<void>;
  renderAll(): void;
  desktop(): ProjectHubDesktopBridge | undefined;
}

export interface ProjectHubController {
  openProjectHub(): Promise<void>;
  closeProjectHub(): void;
  renderProjectHub(): Promise<void>;
  revealProjectFolder(projectPath?: string, kind?: 'project' | 'workspace' | 'documents'): Promise<void>;
  openSettings(): Promise<void>;
  openWorkspaceModal(): Promise<void>;
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error('Missing element #' + id);
  return element as T;
}

function qs<T extends Element>(selector: string): T | null {
  return document.querySelector<T>(selector);
}

/** Project hub / workspace modal (extracted from main.ts). */
export function createProjectHub(deps: ProjectHubDeps): ProjectHubController {
  let filter: 'all' | 'favorites' | 'recent' = 'all';
  let search = '';
  let searchTimer: ReturnType<typeof setTimeout> | undefined;

  const closeProjectHub = (): void => {
    byId('projectHub').classList.add('hidden');
  };

  const revealProjectFolder = async (projectPath?: string, kind: 'project' | 'workspace' | 'documents' = 'project'): Promise<void> => {
    try {
      const result = await deps.request<{ ok: boolean; path: string }>('/api/projects/reveal', { method: 'POST', body: JSON.stringify({ projectPath: projectPath || '', kind }) });
      deps.toast('Opened folder: ' + result.path, 'success');
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const renderProjectHub = async (): Promise<void> => {
    const grid = byId<HTMLElement>('hubProjectGrid');
    const zh = getLanguage() === 'zh';
    const desktop = deps.desktop();
    const footNote = document.getElementById('hubFootNote');
    if (footNote) footNote.textContent = zh
      ? '运行中：项目服务正在运行；已关闭：项目已登记但当前没有运行。语言和数据位置在 Settings 中设置。'
      : 'Running: project server is active. Closed: project is registered but not running. Language and data location are configured in Settings.';
    document.querySelectorAll<HTMLButtonElement>('[data-hub-project-filter]').forEach(button => {
      const selected = button.dataset.hubProjectFilter === filter;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    const searchInput = document.getElementById('hubProjectSearch') as HTMLInputElement | null;
    if (searchInput && searchInput.value !== search) searchInput.value = search;
    const current = await deps.request<{ current: { workspace: string; project?: string | null }; projects: ProjectEntry[] }>('/api/projects').catch(() => null);
    if (!current) { grid.innerHTML = '<p class="empty-state">Could not read the project registry.</p>'; return; }
    let projects = current.projects;
    if (desktop) {
      try {
        const nativeProjects = await desktop.listProjects?.();
        if (nativeProjects?.length) projects = nativeProjects;
      } catch { /* use server registry */ }
    }
    byId('hubCurrentWorkspace').textContent = translatePhrase('Current workspace:') + ' ' + current.current.workspace;
    if (!projects.length) {
      grid.innerHTML = '<div class="hub-empty"><h2>No projects yet</h2><p>Create a project from a folder. hcanvas will initialize <code>.hcanvas/</code> inside it and keep all data there.</p><button id="hubEmptyNewBtn" class="btn primary">Choose a project folder…</button></div>';
      qs<HTMLButtonElement>('#hubEmptyNewBtn')?.addEventListener('click', () => { if (deps.desktop()) void deps.desktop()?.chooseProject?.(); else deps.toast('Hcanvas desktop is required to create projects.', 'info'); });
      return;
    }
    let visible = projects.filter(project => filter !== 'favorites' || project.favorite);
    if (filter === 'recent') visible = [...visible].sort((left, right) => right.lastOpenedAt.localeCompare(left.lastOpenedAt)).slice(0, 5);
    const needle = search.trim().toLocaleLowerCase();
    if (needle) visible = visible.filter(project => (project.name + ' ' + project.projectPath).toLocaleLowerCase().includes(needle));
    if (!visible.length) {
      grid.innerHTML = '<div class="hub-empty"><h2>No matching projects</h2><p>Clear the search or choose another project filter.</p><button id="hubClearProjectFilters" class="btn">Show all projects</button></div>';
      document.getElementById('hubClearProjectFilters')?.addEventListener('click', () => { filter = 'all'; search = ''; void renderProjectHub(); });
      return;
    }
    grid.innerHTML = visible.map(project => {
      const active = current.current.project === project.projectPath;
      const running = Boolean(project.runningUrl);
      const action = active ? 'Return to this canvas →' : desktop ? 'Open in new window ↗' : 'Desktop app required';
      const badgeLabel = active ? (zh ? '当前' : 'current') : running ? (zh ? '运行中' : 'running') : (zh ? '已关闭' : 'closed');
      const badgeTitle = active ? (zh ? '当前窗口正在显示此项目' : 'This project is open in the current window') : running ? (zh ? '此项目的本地服务正在运行' : 'The project server is running') : (zh ? '项目已登记，但当前没有运行' : 'Project is registered but not running');
      const favoriteLabel = project.favorite ? 'Remove from favorites' : 'Add to favorites';
      const opened = project.lastOpenedAt ? new Date(project.lastOpenedAt).toLocaleString() : '';
      return '<article class="hub-card' + (active ? ' current' : '') + '" role="button" tabindex="0" data-hub-project="' + esc(project.projectPath) + '">' +
        '<div class="hub-card-top"><strong data-no-i18n>' + esc(project.name) + '</strong><div class="hub-card-badges"><button type="button" class="hub-favorite-btn" data-hub-favorite="' + esc(project.projectPath) + '" aria-pressed="' + String(Boolean(project.favorite)) + '" aria-label="' + esc(favoriteLabel + ': ' + project.name) + '" title="' + esc(favoriteLabel) + '">' + (project.favorite ? '★' : '☆') + '</button><span class="hub-badge ' + (active ? 'current' : running ? 'running' : 'idle') + '" title="' + esc(badgeTitle) + '">' + esc(badgeLabel) + '</span></div></div>' +
        '<small class="hub-card-path" data-no-i18n>' + esc(project.projectPath) + '</small>' +
        '<small class="hub-card-workspace" data-no-i18n>' + esc(project.workspacePath) + '</small>' +
        (opened ? '<small class="hub-card-last">' + esc(translatePhrase('Last opened') + ' · ' + opened) + '</small>' : '') +
        '<div class="hub-card-actions"><span class="hub-card-action">' + action + '</span><button type="button" class="hub-folder-btn" data-hub-folder="' + esc(project.projectPath) + '" title="Open project folder">📁 Open folder</button></div></article>';
    }).join('');
    grid.querySelectorAll<HTMLElement>('[data-hub-project]').forEach(card => {
      const openProject = (): void => {
        const projectPath = card.dataset.hubProject!;
        if (current.current.project === projectPath) { closeProjectHub(); return; }
        if (deps.desktop()) { void deps.desktop()?.openProject?.(projectPath); return; }
        deps.toast('Open projects from Hcanvas desktop.', 'info');
      };
      card.addEventListener('click', openProject);
      card.addEventListener('keydown', event => { if (event.target === card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openProject(); } });
    });
    grid.querySelectorAll<HTMLButtonElement>('[data-hub-folder]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      void revealProjectFolder(button.dataset.hubFolder!);
    }));
    grid.querySelectorAll<HTMLButtonElement>('[data-hub-favorite]').forEach(button => button.addEventListener('click', async event => {
      event.stopPropagation();
      const project = projects.find(item => item.projectPath === button.dataset.hubFavorite);
      if (!project) return;
      button.disabled = true;
      try {
        await deps.request('/api/projects/favorite', { method: 'POST', body: JSON.stringify({ projectPath: project.projectPath, favorite: !project.favorite }) });
        await renderProjectHub();
      } catch (error) { button.disabled = false; deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }));
  };

  const openProjectHub = async (): Promise<void> => {
    const settingsButton = document.getElementById('hubSettingsBtn');
    if (settingsButton) settingsButton.onclick = () => { void openSettings(); };
    document.querySelectorAll<HTMLButtonElement>('[data-hub-project-filter]').forEach(button => { button.onclick = () => { filter = button.dataset.hubProjectFilter as typeof filter; void renderProjectHub(); }; });
    const searchInput = document.getElementById('hubProjectSearch') as HTMLInputElement | null;
    if (searchInput) searchInput.oninput = () => {
      search = searchInput.value;
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { void renderProjectHub(); }, 150);
    };
    byId('projectHub').classList.remove('hidden');
    await renderProjectHub();
  };

  const openSettings = async (): Promise<void> => {
    await openSettingsDialog({
      request: deps.request,
      toast: deps.toast,
      openModal: deps.openModal,
      closeModal: deps.closeModal,
      desktop: deps.desktop,
      applyLanguage: language => { setLanguage(language); deps.renderAll(); },
    });
  };

  const openWorkspaceModal = async (): Promise<void> => {
    try {
      const info = await deps.request<{ workspace: string; project?: string | null; guidePath: string; guide: string }>('/api/workspace');
      const canOpen = Boolean(deps.desktop());
      const html = '<div class="modal"><div class="modal-head"><div><strong>Workspace</strong><small>All hcanvas content lives in this directory.</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body">' +
        '<div class="field"><span>Workspace</span><input readonly value="' + esc(info.workspace) + '"></div>' +
        (info.project ? '<div class="field"><span>Project</span><input readonly value="' + esc(info.project) + '"></div>' : '') +
        '<div class="field"><span>CLI guide</span><input readonly value="' + esc(info.guidePath) + '"></div>' +
        '<div class="hint-card">Open another project from Hcanvas desktop:<br><br><code>hcanvas desktop --project /path/to/project</code><br><br>The project gets a <code>.hcanvas/</code> directory with docs, state, masters, exports and CLI.md.</div>' +
        '<div class="workspace-guide">' + esc(info.guide) + '</div>' +
        '</div><div class="modal-foot"><button id="revealWorkspaceFolderBtn" class="btn">Open project folder</button>' + (canOpen ? '<button id="workspaceOpenProjectBtn" class="btn">Open Project…</button>' : '') + '<button id="copyWorkspaceGuideBtn" class="btn">Copy CLI guide</button><button class="btn" data-close>Close</button></div></div>';
      deps.openModal(html);
      qs<HTMLButtonElement>('#copyWorkspaceGuideBtn')?.addEventListener('click', () => { void deps.copyText(info.guide); });
      qs<HTMLButtonElement>('#revealWorkspaceFolderBtn')?.addEventListener('click', () => { void revealProjectFolder(info.project || undefined); });
      qs<HTMLButtonElement>('#workspaceOpenProjectBtn')?.addEventListener('click', () => { if (deps.desktop()) void deps.desktop()?.chooseProject?.(); });
    } catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };

  return { openProjectHub, closeProjectHub, renderProjectHub, revealProjectFolder, openSettings, openWorkspaceModal };
}
