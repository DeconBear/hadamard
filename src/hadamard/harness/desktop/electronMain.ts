import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startHarnessServer, type HarnessServerHandle } from '../server.js';
import { createFakeHarnessProvider } from '../fakeProvider.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const staticDir = process.env.HADAMARD_HARNESS_STATIC_DIR
  ? path.resolve(process.env.HADAMARD_HARNESS_STATIC_DIR)
  : path.resolve(here, '..', '..', '..', 'harness');

interface DesktopArgs {
  workdir: string;
  workdirExplicit: boolean;
  port: number;
  dataDir?: string;
  permissionMode?: string;
}

function parseArgs(argv: readonly string[]): DesktopArgs {
  const args: DesktopArgs = { workdir: process.cwd(), workdirExplicit: false, port: 0 };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = (): string => argv[++index] ?? '';
    if (arg === '--workdir' || arg === '-w') { args.workdir = path.resolve(next()); args.workdirExplicit = true; }
    else if (arg === '--port' || arg === '-p') args.port = Number(next()) || 0;
    else if (arg === '--data-dir') args.dataDir = path.resolve(next());
    else if (arg === '--permission-mode') args.permissionMode = next();
    else if (arg === '--remote-debugging-port' || arg === '--user-data-dir') next();
    else if (arg?.startsWith('--remote-debugging-port=') || arg?.startsWith('--user-data-dir=') || arg === '--no-sandbox') continue;
    else if (arg && !arg.startsWith('-') && !args.workdirExplicit) {
      args.workdir = path.resolve(arg);
      args.workdirExplicit = true;
    } else throw new Error('Unknown argument: ' + String(arg));
  }
  return args;
}

let server: HarnessServerHandle | null = null;
let mainWindow: BrowserWindow | null = null;
const singleInstance = app.requestSingleInstanceLock();
if (process.platform === 'win32') app.setAppUserModelId('com.hadamard.harness');
if (!singleInstance) app.quit();

ipcMain.handle('harness:pick-workspace', async () => {
  const options = {
    title: 'Open a Harness workspace',
    properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>,
  };
  const result = mainWindow
    ? await dialog.showOpenDialog(mainWindow, options)
    : await dialog.showOpenDialog(options);
  return result.canceled ? null : result.filePaths[0] ?? null;
});

function log(message: string): void {
  const target = process.env.HADAMARD_HARNESS_LOG?.trim() || path.join(os.tmpdir(), 'hadamard-harness-desktop.log');
  try { appendFileSync(target, new Date().toISOString() + ' ' + message + '\n', 'utf8'); } catch { /* best effort */ }
}

async function createWindow(): Promise<void> {
  log('createWindow start argv=' + process.argv.slice(1).join(' '));
  const args = parseArgs(process.argv.slice(2));
  log('starting server workspace=' + args.workdir + ' port=' + args.port);
  server = await startHarnessServer({
    workspace: args.workdir,
    port: args.port,
    staticDir,
    preferRecentWorkspace: !args.workdirExplicit,
    ...(process.env.HADAMARD_HARNESS_FAKE_PROVIDER === '1'
      ? { provider: createFakeHarnessProvider(), providerModel: 'fake-model', providerModels: ['fake-model', 'fake-model-alt'] }
      : {}),
    ...(args.dataDir ? { dataDir: args.dataDir } : {}),
    ...(args.permissionMode === 'default' || args.permissionMode === 'acceptEdits' || args.permissionMode === 'bypassPermissions'
      ? { permissionMode: args.permissionMode }
      : {}),
  });
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 620,
    title: 'Hadamard Harness',
    backgroundColor: '#0f1115',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(staticDir, 'preload.cjs'),
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  log('server ready url=' + server.url + ' staticDir=' + staticDir);
  await mainWindow.loadURL(server.url + '?token=' + encodeURIComponent(server.token));
  log('window loaded');
}

app.on('window-all-closed', () => {
  const current = server;
  server = null;
  void (current ? current.close() : Promise.resolve()).catch(() => undefined).finally(() => app.quit());
});

app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
});

app.on('activate', () => {
  if (!mainWindow) void createWindow().catch(showStartupError);
});

function showStartupError(error: unknown): void {
  const message = error instanceof Error ? error.stack ?? error.message : String(error);
  log('startup error: ' + message);
  process.stderr.write('hadamard-harness desktop: ' + message + '\n');
  dialog.showErrorBox('Hadamard Harness could not start', message);
  app.quit();
}

if (singleInstance) app.whenReady().then(createWindow).catch(showStartupError);
