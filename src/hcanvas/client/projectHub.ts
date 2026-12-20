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
  deleteProject?(projectPath: string, confirmName: string): Promise<{ ok: boolean; name: string; deletedPath: string }>;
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
  showBrowserProjectHelp(project?: { projectPath: string; name?: string }): void;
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

  const showBrowserProjectHelp = (project?: { projectPath: string; name?: string }): void => {
    const zh = getLanguage() === 'zh';
    const command = project
      ? 'hcanvas serve --project "' + project.projectPath + '" --port 4319'
      : 'hcanvas serve --project <project-dir> --port 4319';
    const body = project
      ? (zh ? '浏览器/服务器模式下，每个 hcanvas serve 只服务一个工作区。请在服务器上为该目录启动另一个服务，然后打开它输出的 accessUrl：' : 'In browser/server mode each hcanvas serve serves one workspace. Start another server on the server machine for this folder, then open its accessUrl:')
      : (zh ? '浏览器模式不支持在页面里新建项目。请在服务器上启动一个项目服务：' : 'Browser mode cannot create a project from the page. Start a project server on the server machine:');
    deps.openModal('<div class="modal small hub-browser-help"><div class="modal-head"><div><strong>' + esc(zh ? '浏览器模式 · 项目切换' : 'Browser mode · project switching') + '</strong><small>' + esc(zh ? '当前页面只连接正在运行的服务及其工作区' : 'This page is attached to the running server workspace only') + '</small></div><button class="icon-btn" data-close>×</button></div><div class="modal-body"><p>' + esc(body) + '</p><pre style="white-space:pre-wrap;word-break:break-all;margin:12px 0;padding:10px 12px;border:1px solid #e4dfd4;border-radius:8px;background:#f6f3ec;font:12px/1.5 Consolas,monospace">' + esc(command) + '</pre>' + (project ? '' : '<p class="muted">' + esc(zh ? '该命令会自动初始化 .hcanvas/ 工作区，并输出新的 URL 与 token。' : 'This initializes a .hcanvas workspace and prints a fresh URL and token.') + '</p>') + '</div><div class="modal-foot"><button class="btn" data-close>' + esc(zh ? '关闭' : 'Close') + '</button><button class="btn primary" id="copyBrowserProjectCommand">' + esc(zh ? '复制命令' : 'Copy command') + '</button></div></div>');
    document.getElementById('copyBrowserProjectCommand')?.addEventListener('click', () => { void deps.copyText(command, zh ? '命令已复制' : 'Command copied'); });
  };

  const revealProjectFolder = async (projectPath?: string, kind: 'project' | 'workspace' | 'documents' = 'project'): Promise<void> => {
    if (!deps.desktop()) {
      try {
        const info = await deps.request<{ workspace: string; project?: string | null }>('/api/workspace');
        const target = projectPath || (kind === 'workspace' ? info.workspace : kind === 'documents' ? info.workspace.replace(/[\\/]+$/u, '') + '/docs' : info.project || info.workspace);
        await deps.copyText(target, (getLanguage() === 'zh' ? '服务器路径已复制：' : 'Server path copied: ') + target);
      } catch (error) {
        deps.toast(error instanceof Error ? error.message : String(error), 'error');
      }
      return;
    }
    try {
      const result = await deps.request<{ ok: boolean; path: string }>('/api/projects/reveal', { method: 'POST', body: JSON.stringify({ projectPath: projectPath || '', kind }) });
      deps.toast('Opened folder: ' + result.path, 'success');
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };

  const confirmDeleteProject = (project: ProjectEntry, desktop: ProjectHubDesktopBridge): void => {
    if (!desktop.deleteProject) return;
    const zh = getLanguage() === 'zh';
    deps.openModal('<div class="modal small hub-delete-modal"><div class="modal-head"><div><strong>' + (zh ? '永久删除项目' : 'Delete project permanently') + '</strong><small>' + (zh ? '此操作不可撤销' : 'This cannot be undone') + '</small></div><button type="button" class="icon-btn" data-close aria-label="Close">×</button></div>' +
      '<div class="modal-body"><p class="hub-delete-warning">' + (zh ? '这会永久删除项目文件夹内的所有文件（包括画布文档、历史、PDF、Markdown 和其他项目文件），无法恢复。' : 'This permanently deletes every file in the project folder (canvas documents, history, PDFs, Markdown and other project files). It cannot be undone.') + '</p>' +
      '<p class="hub-delete-path"><code data-no-i18n>' + esc(project.projectPath) + '</code></p>' +
      '<label class="field"><span>' + (zh ? '输入项目名称以确认' : 'Type the project name to confirm') + ': <strong data-no-i18n>' + esc(project.name) + '</strong></span><input id="hubDeleteNameInput" autocomplete="off" spellcheck="false" aria-label="' + esc(zh ? '项目名称' : 'Project name') + '"></label></div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-close>' + (zh ? '取消' : 'Cancel') + '</button><button type="button" class="btn danger" id="hubDeleteConfirm" disabled>' + (zh ? '永久删除' : 'Delete permanently') + '</button></div></div>');
    const input = document.getElementById('hubDeleteNameInput') as HTMLInputElement | null;
    const confirmButton = document.getElementById('hubDeleteConfirm') as HTMLButtonElement | null;
    if (!input || !confirmButton) return;
    const update = (): void => { confirmButton.disabled = input.value.trim() !== project.name; };
    input.addEventListener('input', update);
    confirmButton.addEventListener('click', async () => {
      if (input.value.trim() !== project.name) return;
      confirmButton.disabled = true;
      try {
        await desktop.deleteProject!(project.projectPath, input.value.trim());
        deps.closeModal();
        deps.toast(zh ? '项目已删除：' + project.name : 'Project deleted: ' + project.name, 'success');
        await renderProjectHub();
      } catch (error) {
        confirmButton.disabled = false;
        deps.toast(error instanceof Error ? error.message : String(error), 'error');
      }
    });
    setTimeout(() => input.focus(), 0);
  };

  const renderProjectHub = async (): Promise<void> => {
    const grid = byId<HTMLElement>('hubProjectGrid');
    const zh = getLanguage() === 'zh';
    const desktop = deps.desktop();
    const footNote = document.getElementById('hubFootNote');
    if (footNote) footNote.textContent = desktop ? (zh
      ? '语言和数据位置在 Settings 中设置。'
      : 'Language and data location are configured in Settings.') : (zh
      ? '浏览器/服务器模式：当前服务只挂载一个工作区；切换项目请在服务器运行 hcanvas serve --project <目录>。'
      : 'Browser/server mode: this server serves one workspace. Run hcanvas serve --project <dir> on the server to switch projects.');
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
      qs<HTMLButtonElement>('#hubEmptyNewBtn')?.addEventListener('click', () => { if (deps.desktop()) void deps.desktop()?.chooseProject?.(); else showBrowserProjectHelp(); });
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
      const action = desktop ? 'Open in new window ↗' : (zh ? '查看服务器启动命令' : 'Show server command');
      const badge = active ? '<span class="hub-badge current" title="' + esc(zh ? '当前窗口正在显示此项目' : 'This project is open in the current window') + '">' + (zh ? '当前' : 'current') + '</span>' : '';
      const favoriteLabel = project.favorite ? 'Remove from favorites' : 'Add to favorites';
      const opened = project.lastOpenedAt ? new Date(project.lastOpenedAt).toLocaleString() : '';
      return '<article class="hub-card' + (active ? ' current' : '') + '" role="button" tabindex="0" data-hub-project="' + esc(project.projectPath) + '">' +
        '<div class="hub-card-top"><strong data-no-i18n>' + esc(project.name) + '</strong><div class="hub-card-badges"><button type="button" class="hub-favorite-btn" data-hub-favorite="' + esc(project.projectPath) + '" aria-pressed="' + String(Boolean(project.favorite)) + '" aria-label="' + esc(favoriteLabel + ': ' + project.name) + '" title="' + esc(favoriteLabel) + '">' + (project.favorite ? '★' : '☆') + '</button>' + badge + '</div></div>' +
        '<small class="hub-card-path" data-no-i18n>' + esc(project.projectPath) + '</small>' +
        '<small class="hub-card-workspace" data-no-i18n>' + esc(project.workspacePath) + '</small>' +
        (opened ? '<small class="hub-card-last">' + esc(translatePhrase('Last opened') + ' · ' + opened) + '</small>' : '') +
        '<div class="hub-card-actions"><span class="hub-card-action">' + action + '</span><button type="button" class="hub-folder-btn" data-hub-folder="' + esc(project.projectPath) + '" title="Open project folder">📁 ' + (zh ? '打开文件夹' : 'Open folder') + '</button>' +
        (desktop?.deleteProject ? '<button type="button" class="hub-delete-btn" data-hub-delete="' + esc(project.projectPath) + '" title="' + esc(zh ? '永久删除项目及所有文件' : 'Delete project and all files permanently') + '">' + (zh ? '删除' : 'Delete') + '</button>' : '') + '</div></article>';
    }).join('');
    grid.querySelectorAll<HTMLElement>('[data-hub-project]').forEach(card => {
      const openProject = (): void => {
        const projectPath = card.dataset.hubProject!;
        if (deps.desktop()) { void deps.desktop()?.openProject?.(projectPath); return; }
        showBrowserProjectHelp(projects.find(item => item.projectPath === projectPath) || { projectPath });
      };
      card.addEventListener('click', openProject);
      card.addEventListener('keydown', event => { if (event.target === card && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); openProject(); } });
    });
    grid.querySelectorAll<HTMLButtonElement>('[data-hub-folder]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      void revealProjectFolder(button.dataset.hubFolder!);
    }));
    grid.querySelectorAll<HTMLButtonElement>('[data-hub-delete]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      const project = projects.find(item => item.projectPath === button.dataset.hubDelete);
      if (project) confirmDeleteProject(project, desktop || {});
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

  return { showBrowserProjectHelp, openProjectHub, closeProjectHub, renderProjectHub, revealProjectFolder, openSettings, openWorkspaceModal };
}
