import { createRequire } from 'node:module';
import type { BrowserWindow as ElectronBrowserWindow } from 'electron';

// Electron's ESM entry does not expose the runtime API as named exports;
// require it through Node's CJS interop so ESM main also works in packaged apps.
const requireElectron = createRequire(import.meta.url);
const electron = requireElectron('electron') as typeof import('electron');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = electron;
import { spawn } from 'node:child_process';
import { cp, mkdir, readdir, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { hcanvasSettingsPath, readHcanvasSettingsSync, resolveDataRootSync, writeDataRootSetting } from './dataRoot.js';
import { installDesktopUpdates } from './desktopUpdateBridge.js';
import { HCANVAS_VERSION } from './version.js';
import type { HcUpdaterLike } from './desktopUpdates.js';

import { startHcanvasServer, type HcServer } from './server.js';
import { initWorkspace, projectWorkspaceDir } from './workspace.js';
import { listProjects, registerProject, removeProject, touchProject } from './projectRegistry.js';
import { deleteRegisteredProject } from './projectDeletion.js';
import { resolveRevealTarget } from './revealTarget.js';
import { readLivePeer } from '../integrations/peers.js';
import { detectHadamardWindows, HADAMARD_WINDOWS_APP } from '../integrations/windowsApps.js';
import { desktopCliNoticeCopy, markDesktopCliNoticeSeen, provisionDesktopCli, unprovisionDesktopCli, type DesktopCliProvisionResult } from './desktopCli.js';

async function agentTestOptions(): Promise<{ agentProvider?: import('../providers-v2/index.js').ModelProvider; agentProviderModel?: string }> {
  if (process.env.HCANVAS_AGENT_FAKE !== '1') return {};
  const { FakeHcanvasProvider } = await import('./agent/fakeProvider.js');
  return { agentProvider: new FakeHcanvasProvider(), agentProviderModel: 'fake-model' };
}

const here = path.dirname(fileURLToPath(import.meta.url));

function argValue(argv: string[], name: string): string | undefined {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : undefined;
}

const configuredDataRoot = resolveDataRootSync();
if (!process.env.HCANVAS_HOME) process.env.HCANVAS_HOME = configuredDataRoot;
const initialProjectArg = argValue(process.argv, '--project') || process.env.HCANVAS_PROJECT;
const initialProject = initialProjectArg ? path.resolve(initialProjectArg) : null;
const initialWorkspace = initialProject
  ? projectWorkspaceDir(initialProject)
  : path.resolve(argValue(process.argv, '--workspace') || process.env.HCANVAS_WORKSPACE || configuredDataRoot);
const requestedPort = Number(argValue(process.argv, '--port') || process.env.HCANVAS_PORT || 4319);
const explicitWorkspace = Boolean(argValue(process.argv, '--workspace') || process.env.HCANVAS_WORKSPACE);
const openProjectHubOnStart = !initialProject && !explicitWorkspace;
const staticDir = path.resolve(here, '..', '..', 'hcanvas');

interface ProjectWindow {
  window: ElectronBrowserWindow;
  server: HcServer;
  workspace: string;
  project: string | null;
  ownsServer: boolean;
}

app.setName('Hadamard Canvas');
app.setAppUserModelId('com.hadamard.canvas');
const cliProvisionOnly = process.argv.includes('--provision-cli');
const cliUnprovisionOnly = process.argv.includes('--unprovision-cli');
// Portable builds re-extract to a temp dir on every launch; they must not write permanent PATH shims.
const desktopCliPortableRuntime = Boolean(process.env.PORTABLE_EXECUTABLE_FILE || process.env.PORTABLE_EXECUTABLE_DIR);
const assetDir = path.resolve(here, '..', '..', '..', 'assets');
const appIcon = process.platform === 'win32' ? path.join(assetDir, 'hcanvas-icon.ico') : path.join(assetDir, 'hcanvas-icon.png');
const gotLock = cliProvisionOnly || cliUnprovisionOnly ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
const projectWindows = new Map<string, ProjectWindow>();
let homeEntry: ProjectWindow | null = null;
let firstWindow: ElectronBrowserWindow | null = null;
const focusedWindow = (): ElectronBrowserWindow | null => {
  const focused = BrowserWindow.getFocusedWindow();
  if (focused) return focused;
  // Prefer the home (project-hub) window over a project window when none is focused.
  if (homeEntry && !homeEntry.window.isDestroyed()) return homeEntry.window;
  return firstWindow ?? [...projectWindows.values()][0]?.window ?? null;
};
  app.on('second-instance', (_event, argv) => {
    const projectArg = argValue(argv, '--project') || process.env.HCANVAS_PROJECT;
    if (projectArg) {
      void openProjectWindow(path.resolve(projectArg)).catch(() => undefined);
      return;
    }
    // Reopening the app icon with no project arg restores the home window if it exists.
    const target = (homeEntry && !homeEntry.window.isDestroyed() ? homeEntry.window : null) ?? focusedWindow();
    if (!target || target.isDestroyed()) return;
    if (target.isMinimized()) target.restore();
    target.show();
    target.focus();
  });
  const getUpdater = (): HcUpdaterLike | null => { try { return (requireElectron('electron-updater') as { autoUpdater: HcUpdaterLike }).autoUpdater; } catch { return null; } };
  installDesktopUpdates({ app, ipcMain, shell, version: HCANVAS_VERSION, getUpdater, getWindows: () => [...projectWindows.values()].map(entry => entry.window), readSettings: readHcanvasSettingsSync });
  const desktopCliOptions = () => ({ appPath: app.getAppPath(), executablePath: process.execPath, version: HCANVAS_VERSION });
  const showDesktopCliSwitchNotice = async (result: DesktopCliProvisionResult): Promise<void> => {
    if (!result.noticePending || !result.notice || result.pathWarning) return;
    const language = readHcanvasSettingsSync().language === 'zh' ? 'zh' : 'en';
    const copy = desktopCliNoticeCopy(language, result.notice);
    const options = { type: 'info' as const, title: copy.title, message: copy.message, detail: copy.detail, buttons: [copy.button], noLink: true };
    try {
      const parent = focusedWindow();
      if (parent && !parent.isDestroyed()) await dialog.showMessageBox(parent, options);
      else await dialog.showMessageBox(options);
    } finally {
      await markDesktopCliNoticeSeen({}).catch(() => undefined);
    }
  };

  const openProjectWindow = async (projectPath: string, port = 0): Promise<ProjectWindow> => {
    const project = path.resolve(projectPath);
    const workspace = projectWorkspaceDir(project);
    const existing = projectWindows.get(workspace);
    if (existing) {
      if (existing.window.isMinimized()) existing.window.restore();
      existing.window.focus();
      return existing;
    }
    await initWorkspace(workspace, project);
    await registerProject(project);
    await touchProject(project);
    const server = await startHcanvasServer({ workspace, host: '127.0.0.1', port, staticDir, ...(await agentTestOptions()) });
    const window = new BrowserWindow({
      width: 1500,
      height: 940,
      minWidth: 1024,
      minHeight: 680,
      title: 'Hadamard Canvas — ' + path.basename(project),
      backgroundColor: '#f1efe9',
      icon: appIcon,
      show: false,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(here, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Chromium's built-in PDF viewer is exposed as a plugin. Enabling it
        // gives PDF files the native continuous-scroll/zoom/search experience.
        plugins: true,
      },
    });
    const entry: ProjectWindow = { window, server, workspace, project, ownsServer: true };
    projectWindows.set(workspace, entry);
    if (!firstWindow) firstWindow = window;
    window.once('ready-to-show', () => window.show());
    window.on('closed', () => {
      projectWindows.delete(workspace);
      if (firstWindow === window) firstWindow = [...projectWindows.values()][0]?.window ?? null;
      if (homeEntry?.server === server) homeEntry.ownsServer = true;
      else void server.close().catch(() => undefined);
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      void shell.openExternal(url);
      return { action: 'deny' };
    });
    await window.loadURL(server.url);
    return entry;
  };

  const openHomeWindow = async (showHub: boolean, port = 0): Promise<ProjectWindow> => {
    if (showHub && homeEntry && !homeEntry.window.isDestroyed()) {
      if (homeEntry.window.isMinimized()) homeEntry.window.restore();
      homeEntry.window.focus();
      return homeEntry;
    }
    const workspace = showHub ? configuredDataRoot : initialWorkspace;
    await initWorkspace(workspace);
    const shared = projectWindows.get(workspace);
    const server = shared?.server || await startHcanvasServer({ workspace, host: '127.0.0.1', port, staticDir, ...(await agentTestOptions()) });
    const window = new BrowserWindow({
      width: 1500,
      height: 940,
      minWidth: 1024,
      minHeight: 680,
      title: showHub ? 'Hadamard Canvas — Projects' : 'Hadamard Canvas',
      backgroundColor: '#f1efe9',
      icon: appIcon,
      show: false,
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true },
    });
    const entry: ProjectWindow = { window, server, workspace, project: null, ownsServer: !shared };
    if (showHub) homeEntry = entry;
    else projectWindows.set(workspace, entry);
    if (!firstWindow) firstWindow = window;
    window.once('ready-to-show', () => window.show());
    window.on('closed', () => {
      if (homeEntry === entry) homeEntry = null;
      if (!showHub) projectWindows.delete(workspace);
      if (firstWindow === window) firstWindow = [...projectWindows.values()][0]?.window ?? null;
      if (entry.ownsServer) void server.close().catch(() => undefined);
    });
    window.webContents.setWindowOpenHandler(({ url }) => { void shell.openExternal(url); return { action: 'deny' }; });
    await window.loadURL(server.url + (showHub ? '?hub=1' : ''));
    return entry;
  };

  const chooseProject = async (): Promise<string | null> => {
    const parent = focusedWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, { title: 'Open hCanvas project', buttonLabel: 'Open project', properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ title: 'Open hCanvas project', buttonLabel: 'Open project', properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    const selected = path.resolve(result.filePaths[0]);
    return path.basename(selected) === '.hcanvas' ? path.dirname(selected) : selected;
  };

  ipcMain.handle('hcanvas:open-project', async (_event, projectPath?: string) => {
    const selected = typeof projectPath === 'string' && projectPath.trim() ? projectPath : await chooseProject();
    if (!selected) return null;
    const entry = await openProjectWindow(selected);
    return { id: entry.project ? path.basename(entry.project) : entry.workspace, projectPath: entry.project, workspace: entry.workspace };
  });

  ipcMain.handle('hcanvas:open-project-hub', async () => {
    const entry = await openHomeWindow(true);
    return { ok: true, workspace: entry.workspace };
  });

  const hadamardIntegrationStatus = async () => {
    const peer = await readLivePeer('hadamard', { removeWhenDead: true }).catch(() => null);
    const detected = detectHadamardWindows();
    return {
      supported: detected.supported,
      installed: detected.installed || Boolean(peer),
      running: Boolean(peer),
      ...(detected.path ? { path: detected.path } : {}),
      ...(peer?.appVersion ? { version: peer.appVersion } : {}),
      ...(peer?.workspace ? { workspace: peer.workspace } : {}),
      downloadUrl: HADAMARD_WINDOWS_APP.downloadUrl,
    };
  };

  ipcMain.handle('hcanvas:integration-status', () => hadamardIntegrationStatus());

  ipcMain.handle('hcanvas:integration-open-hadammand', async () => {
    const status = await hadamardIntegrationStatus();
    if (!status.installed) return { ok: false, ...status };
    try {
      await shell.openExternal('hadamard://agent');
      return { ok: true, ...status };
    } catch {
      if (status.path) {
        try {
          const child = spawn(status.path, [], { detached: true, stdio: 'ignore', windowsHide: false });
          child.unref();
          return { ok: true, ...status };
        } catch (error) {
          return { ok: false, ...status, error: error instanceof Error ? error.message : String(error) };
        }
      }
      return { ok: false, ...status, error: 'Hadamard is installed but could not be launched.' };
    }
  });

  ipcMain.handle('hcanvas:integration-open-external', async (_event, url: unknown) => {
    if (typeof url !== 'string' || !/^https?:\/\//iu.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('hcanvas:choose-project', async () => {
    const selected = await chooseProject();
    if (!selected) return null;
    const entry = await openProjectWindow(selected);
    return { projectPath: entry.project, workspace: entry.workspace };
  });

  ipcMain.handle('hcanvas:list-projects', async () => listProjects());

  ipcMain.handle('hcanvas:delete-project', async (_event, payload?: unknown) => {
    const value = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
    if (typeof value.projectPath !== 'string' || typeof value.confirmName !== 'string') throw new Error('projectPath and confirmName are required.');
    return await deleteRegisteredProject(value.projectPath, value.confirmName, {
      listProjects,
      removeProject,
      homeDir: app.getPath('home'),
      dataRoot: resolveDataRootSync(),
      closeProjectWindows: async projectPath => {
        for (const [workspace, entry] of [...projectWindows.entries()]) {
          if (!entry.project || path.resolve(entry.project) !== path.resolve(projectPath)) continue;
          projectWindows.delete(workspace);
          if (firstWindow === entry.window) firstWindow = [...projectWindows.values()][0]?.window ?? null;
          await entry.server.close().catch(() => undefined);
          if (!entry.window.isDestroyed()) entry.window.destroy();
        }
      },
    });
  });

  ipcMain.handle('hcanvas:get-data-root', () => ({ dataRoot: resolveDataRootSync(), settingsPath: hcanvasSettingsPath() }));

  ipcMain.handle('hcanvas:choose-data-root', async () => {
    const parent = focusedWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, { title: 'Choose Hcanvas data location', buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory'] })
      : await dialog.showOpenDialog({ title: 'Choose Hcanvas data location', buttonLabel: 'Use this folder', properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    const selected = path.resolve(result.filePaths[0]);
    const current = resolveDataRootSync();
    if (selected === current) return { dataRoot: current, migrated: false, existingData: true, restartRequired: false };
    await mkdir(selected, { recursive: true });
    const entries = await readdir(selected).catch(() => [] as string[]);
    const existingData = entries.includes('projects.json') || entries.includes('docs');
    let migrated = false;
    if (!existingData) {
      const currentEntries = await readdir(current).catch(() => [] as string[]);
      for (const name of currentEntries) {
        try {
          await cp(path.join(current, name), path.join(selected, name), { recursive: true, force: false, errorOnExist: false });
          migrated = true;
        } catch { /* a single unreadable entry must not block the location change */ }
      }
    }
    await writeDataRootSetting(selected);
    return { dataRoot: selected, migrated, existingData, restartRequired: true };
  });

  ipcMain.handle('hcanvas:restart-app', () => {
    app.relaunch();
    app.exit(0);
    return true;
  });

  ipcMain.handle('hcanvas:choose-runtime-path', async (_event, kind: unknown) => {
    const label = kind === 'python' ? 'Python interpreter' : kind === 'octave' ? 'GNU Octave executable' : kind === 'cpp' ? 'C++ compiler executable' : 'Runtime executable';
    const parent = focusedWindow();
    const options = { title: 'Choose ' + label, buttonLabel: 'Use this file', properties: ['openFile'] as Array<'openFile'> };
    const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
    if (result.canceled || !result.filePaths[0]) return null;
    return path.resolve(result.filePaths[0]);
  });

  ipcMain.handle('hcanvas:choose-directory', async () => {
    const parent = focusedWindow();
    const result = parent
      ? await dialog.showOpenDialog(parent, { title: 'Add folder to workspace', properties: ['openDirectory'] })
      : await dialog.showOpenDialog({ title: 'Add folder to workspace', properties: ['openDirectory'] });
    return result.canceled || !result.filePaths[0] ? null : result.filePaths[0];
  });

  ipcMain.handle('hcanvas:reveal-in-folder', async (_event, rootId: unknown, filePath: unknown) => {
    if (typeof rootId !== 'string' || typeof filePath !== 'string') throw new Error('rootId and filePath are required.');
    const focused = focusedWindow();
    const entry = [...projectWindows.values()].find(item => item.window === focused) || homeEntry;
    const root = entry?.server.files.listRoots().find(item => item.id === rootId);
    if (!root) throw new Error('Unknown workspace folder: ' + rootId);
    const fullPath = resolveRevealTarget(root.path, filePath);
    if (!existsSync(fullPath)) throw new Error('File or folder not found: ' + fullPath);
    const info = await stat(fullPath);
    if (info.isDirectory()) {
      const error = await shell.openPath(fullPath);
      if (error) throw new Error(error);
    } else shell.showItemInFolder(fullPath);
    return { ok: true, path: fullPath };
  });

  app.whenReady().then(async () => {
    if (cliProvisionOnly || cliUnprovisionOnly) {
      let exitCode = 1;
      try {
        if (cliProvisionOnly) {
          const result = await provisionDesktopCli(desktopCliOptions());
          if (result.error) console.error('Hcanvas CLI provisioning failed: ' + result.error);
          if (result.pathWarning) console.error('Hcanvas CLI PATH provisioning warning: ' + result.pathWarning);
          if (result.skillWarning) console.error('Hcanvas skill provisioning warning: ' + result.skillWarning);
          exitCode = result.ok ? 0 : 1;
        } else {
          const result = await unprovisionDesktopCli(desktopCliOptions());
          if (result.pathWarning) console.error('Hcanvas CLI PATH cleanup warning: ' + result.pathWarning);
          exitCode = result.ok ? 0 : 1;
        }
      } catch (error) {
        console.error('Hcanvas CLI maintenance failed: ' + (error instanceof Error ? error.stack || error.message : String(error)));
      }
      app.exit(exitCode);
      return;
    }
    Menu.setApplicationMenu(null);
    try {
      let desktopCli: DesktopCliProvisionResult | null = null;
      if (app.isPackaged && process.platform === 'win32' && !desktopCliPortableRuntime) {
        try { desktopCli = await provisionDesktopCli(desktopCliOptions()); }
        catch (error) { console.error('Hcanvas CLI provisioning failed: ' + (error instanceof Error ? error.stack || error.message : String(error))); }
      }
      if (initialProject) await openProjectWindow(initialProject, Number.isFinite(requestedPort) ? requestedPort : 4319);
      else await openHomeWindow(openProjectHubOnStart, Number.isFinite(requestedPort) ? requestedPort : 4319);
      if (desktopCli) await showDesktopCliSwitchNotice(desktopCli);
    } catch (error) {
      dialog.showErrorBox('Hadamard Canvas', error instanceof Error ? error.stack ?? error.message : String(error));
      app.quit();
    }
  });

  app.on('activate', () => {
    // On macOS, clicking the dock icon when no windows are open should show
    // the home (project-hub) window if it was the last one, or reopen the initial project.
    if (BrowserWindow.getAllWindows().length === 0) {
      if (homeEntry && !homeEntry.window.isDestroyed()) {
        homeEntry.window.show();
        return;
      }
      if (firstWindow === null && initialProject) {
        void openProjectWindow(initialProject).catch(() => undefined);
      }
    }
  });

  app.on('window-all-closed', () => {
    if (homeEntry) void homeEntry.server.close().catch(() => undefined);
    for (const entry of projectWindows.values()) void entry.server.close().catch(() => undefined);
    app.quit();
  });
}
