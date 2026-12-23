#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, BrowserWindow, dialog, Menu, nativeImage, safeStorage, shell } from 'electron';
import electronUpdater from 'electron-updater';

import {
  parseHadamardGuiArgs,
  startHadamardGuiServer,
  type HadamardGuiServer,
} from './hadamardGui.js';
import { resolveGuiIconPath } from './guiAssets.js';
import { readPackageVersion } from '../cli/version.js';
import {
  getDefaultHadamardSettingsPath,
  persistHadamardSettingsStore,
} from '../config/hadamardSettingsStore.js';
import { resolveHadamardHome } from '../config/hadamardHome.js';
import { ElectronSecretStore } from '../../keyway/electronSecretStore.js';
import {
  createAppUpdateController,
  createUnsupportedAppUpdateController,
  canUseNativeDesktopAutoUpdater,
  type AppUpdateController,
} from '../update/appUpdateService.js';

let guiServer: HadamardGuiServer | null = null;
let mainWindow: BrowserWindow | null = null;
let cleanupInProgress = false;
let quittingAfterCleanup = false;
const { autoUpdater } = electronUpdater;
function resolveWindowsAppUserModelId(): string {
  const configured = process.env.HADAMARD_GUI_APP_USER_MODEL_ID?.trim();
  if (configured) return configured;
  if (process.env.HADAMARD_GUI_DEVELOPMENT === '1') return 'com.hadamard.desktop.dev';
  if (!app.isPackaged) {
    // Unpackaged launches (including raw electron.exe) share Explorer's
    // taskbar cache keyed by AppUserModelId. Include the generated icon's
    // fingerprint so a stale Electron atom icon can never stick after an
    // icon update, matching the branded dev launcher's identity.
    const iconPath = resolveGuiIconPath();
    if (iconPath) {
      try {
        const fingerprint = createHash('sha256').update(readFileSync(iconPath)).digest('hex').slice(0, 12);
        return `com.hadamard.desktop.dev.${fingerprint}`;
      } catch {
        // fall through to the stable development identity
      }
    }
    return 'com.hadamard.desktop.dev';
  }
  return 'com.hadamard.desktop';
}
const windowsAppUserModelId = resolveWindowsAppUserModelId();

function quoteWindowsCommandArgument(value: string): string {
  return `"${value.replaceAll('"', '\\"')}"`;
}

function getWindowsRelaunchCommand(): string {
  const developmentNode = process.env.HADAMARD_GUI_NODE;
  const guiRoot = process.env.HADAMARD_GUI_ROOT;
  if (process.env.HADAMARD_GUI_DEVELOPMENT === '1' && developmentNode && guiRoot) {
    return [developmentNode, path.join(guiRoot, 'bin', 'hadamard-gui.js')]
      .map(quoteWindowsCommandArgument)
      .join(' ');
  }
  return quoteWindowsCommandArgument(process.execPath);
}

if (process.platform === 'win32') {
  // Keep development windows out of an installed shortcut's taskbar group. Otherwise
  // Windows can reuse the icon cached for an older installed Hadamard executable.
  app.setAppUserModelId(windowsAppUserModelId);
}

function focusMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

const primaryInstance = app.requestSingleInstanceLock();
if (!primaryInstance) {
  app.quit();
} else {
  app.on('second-instance', () => {
    focusMainWindow();
  });
  app.on('open-url', (event, url) => {
    if (!url.startsWith('hadamard://')) return;
    event.preventDefault();
    focusMainWindow();
  });
}

function executeInFocusedWindow(script: string): void {
  const focusedWindow = BrowserWindow.getFocusedWindow();
  if (!focusedWindow) return;
  void focusedWindow.webContents.executeJavaScript(script);
}

function installApplicationMenu(): void {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        { label: '新对话', click: () => executeInFocusedWindow("document.getElementById('detailNewConversationBtn')?.click()") },
        { type: 'separator' },
        { role: 'quit', label: '退出' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新载入' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: 'Hadamard GUI', click: () => executeInFocusedWindow("const input=document.getElementById('promptInput');if(input){input.value='/help';document.getElementById('composer')?.requestSubmit();}") },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getUserArgs(): string[] {
  const mainPath = path.resolve(fileURLToPath(import.meta.url));
  const mainIndex = process.argv.findIndex(arg => {
    try {
      return path.resolve(arg) === mainPath;
    } catch {
      return false;
    }
  });
  return mainIndex >= 0 ? process.argv.slice(mainIndex + 1) : process.argv.slice(2);
}

function loadWindowIcon(): { iconPath?: string; iconImage?: Electron.NativeImage } {
  const iconPath = resolveGuiIconPath();
  if (!iconPath || !existsSync(iconPath)) {
    process.stderr.write('[hadamard-gui] warning: app icon not found — run npm run generate:icon\n');
    return {};
  }
  const iconImage = nativeImage.createFromPath(iconPath);
  if (iconImage.isEmpty()) {
    process.stderr.write(`[hadamard-gui] warning: could not decode icon at ${iconPath}\n`);
    return { iconPath };
  }
  return { iconPath, iconImage };
}

/**
 * First-launch init: ensure the Hadamard data root and a minimal `settings.json` exist
 * so the app boots (and the dir is present even if the user hasn't configured
 * a key yet). Idempotent — never overwrites an existing settings file, so a
 * user who already has an npm-installed `~/.hadamard` is left untouched.
 */
async function ensureHadamardHomeInit(args: { homeDir?: string; configPath?: string }): Promise<void> {
  const homeDir = resolveHadamardHome(args.homeDir);
  const configPath = args.configPath ?? getDefaultHadamardSettingsPath(homeDir);
  if (existsSync(configPath)) return;
  try {
    await persistHadamardSettingsStore(configPath, {});
  } catch {
    // best-effort — a failed init must not block app start.
  }
}

function createDesktopAppUpdater(): AppUpdateController {
  // Always prefer package.json — branded/dev Electron reports app.getVersion() as 1.0.0.
  const currentVersion = readPackageVersion(import.meta.url);
  const nativeAutoUpdate = canUseNativeDesktopAutoUpdater({
    isPackaged: app.isPackaged,
    resourcesPath: process.resourcesPath,
    hasUpdateMetadata: resourcesPath => existsSync(path.join(resourcesPath, 'app-update.yml')),
  });
  if (!nativeAutoUpdate) {
    return createUnsupportedAppUpdateController(
      currentVersion,
      'Development builds are not replaced automatically. Install a packaged Hadamard release to use Upgrade.',
    );
  }
  if (process.arch !== 'x64') {
    return createUnsupportedAppUpdateController(
      currentVersion,
      `Automatic updates are not published for ${process.arch} yet. Download the matching installer from the release page.`,
    );
  }
  if (process.platform !== 'win32' && process.platform !== 'linux') {
    return createUnsupportedAppUpdateController(
      currentVersion,
      'Automatic updates currently support Windows x64 and Linux x64 packaged builds.',
    );
  }
  if (process.platform === 'linux' && !process.env.APPIMAGE) {
    return createUnsupportedAppUpdateController(
      currentVersion,
      'Linux automatic updates require running the installed AppImage.',
    );
  }
  return createAppUpdateController({
    updater: autoUpdater,
    currentVersion,
    installDownloaded: async () => {
      if (guiServer) {
        await guiServer.close();
        guiServer = null;
      }
      quittingAfterCleanup = true;
      autoUpdater.quitAndInstall(true, true);
    },
  });
}

async function createWindow(): Promise<void> {
  const args = parseHadamardGuiArgs(getUserArgs());
  if (args.version) {
    process.stdout.write(`${readPackageVersion(import.meta.url)}\n`);
    app.quit();
    return;
  }
  if (args.help) {
    process.stdout.write([
      'hadamard-gui - Clean SDK Electron desktop UI',
      '',
      'Usage: hadamard-gui [work-dir] [options]',
      '',
      'Options:',
      '  --host <host>              Internal host to bind (default: 127.0.0.1)',
      '  --port <port>              Internal port to bind (default: 4174)',
      '  --config <path>            Load a specific Hadamard settings JSON file',
      '  --permission-mode <mode>   default | acceptEdits | plan | bypassPermissions (default)',
      '  --model <model>            Override the configured model',
      '  --surface <mode>           full | harness | canvas (default: full or HADAMARD_GUI_SURFACE)',
      '  --resume <session-id>      Resume a stored Clean SDK session',
      '  --continue                 Resume the most recent stored session',
      '  -v, --version              Show package version',
      '  -h, --help                 Show this help',
      '',
    ].join('\n'));
    app.quit();
    return;
  }

  await ensureHadamardHomeInit(args);
  guiServer = await startHadamardGuiServer({
    ...args,
    appUpdater: createDesktopAppUpdater(),
    keywaySecretStore: new ElectronSecretStore({
      filePath: path.join(resolveHadamardHome(args.homeDir), 'keyway', 'secrets.safe-storage.json'),
      safeStorage,
    }),
  });
  installApplicationMenu();
  const { iconPath, iconImage } = loadWindowIcon();
  const hasIcon = Boolean(iconPath && iconImage && !iconImage.isEmpty());
  const window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 860,
    minHeight: 620,
    title: args.surface === 'canvas' ? 'Hadamard Canvas' : args.surface === 'harness' ? 'Hadamard Harness' : 'Hadamard',
    backgroundColor: '#f3f3f3',
    // Apply the Windows AppUserModelID before the taskbar button is created.
    // Showing the window here lets Explorer group it with an installed shortcut
    // before setAppDetails() runs, which can resurrect that shortcut's stale icon.
    show: false,
    ...(process.platform === 'win32' ? { skipTaskbar: true } : {}),
    ...(hasIcon ? { icon: iconPath } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });
  mainWindow = window;
  if (process.platform === 'win32') {
    window.setAppDetails({
      appId: windowsAppUserModelId,
      // Use the generated ICO for the running window's taskbar identity too.
      // Pointing this at electron.exe (or a packaged exe with stale resources)
      // makes Windows show the Electron atom/default icon instead of Hadamard.
      appIconPath: hasIcon && iconPath ? iconPath : process.execPath,
      appIconIndex: 0,
      relaunchCommand: getWindowsRelaunchCommand(),
      relaunchDisplayName: 'Hadamard',
    });
  }
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });
  window.setMenuBarVisibility(true);
  if (hasIcon && iconPath) {
    window.setIcon(iconPath);
  }
  window.once('ready-to-show', () => {
    if (process.platform === 'win32') window.setSkipTaskbar(false);
    window.show();
    if (hasIcon && iconPath) window.setIcon(iconPath);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  await window.loadURL(guiServer.url);
  if (!window.isVisible()) {
    if (process.platform === 'win32') window.setSkipTaskbar(false);
    window.show();
  }
}

if (primaryInstance) app.whenReady().then(() => {
  void createWindow().catch((error) => {
    process.stderr.write(`Fatal: ${(error as Error).stack ?? (error as Error).message}\n`);
    app.quit();
  });
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    void createWindow();
  }
});

app.on('before-quit', (event) => {
  if (!guiServer || quittingAfterCleanup) return;
  event.preventDefault();
  if (cleanupInProgress) return;
  cleanupInProgress = true;
  const server = guiServer;
  void server.close().then(() => {
    guiServer = null;
    cleanupInProgress = false;
    quittingAfterCleanup = true;
    app.quit();
  }).catch((error) => {
    cleanupInProgress = false;
    const message =
      `Managed runtime cleanup failed: ${error instanceof Error ? error.message : String(error)}. ` +
      'An E2B sandbox or Playwright session may still be active; check it manually before ' +
      'assuming billing has stopped.';
    process.stderr.write(`[hadamard-gui] ERROR: ${message}\n`);
    dialog.showErrorBox('Hadamard cleanup failed', message);
    app.exit(1);
  });
});

app.on('window-all-closed', () => {
  app.quit();
});
