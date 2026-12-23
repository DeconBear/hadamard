#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const mainPath = path.join(root, 'dist', 'src', 'hadamard', 'harness', 'desktop', 'electronMain.js');
const debugPort = Number(process.env.HARNESS_DESKTOP_DEBUG_PORT || 9224);
let electronProcess;
let browser;
let workspace;
let dataDir;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function main() {
  if (!existsSync(electronExe) || !existsSync(mainPath)) {
    throw new Error('Harness desktop build is missing. Run npm run build and node node_modules/electron/install.js first.');
  }
  workspace = await mkdtemp(path.join(os.tmpdir(), 'harness-desktop-'));
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'harness-desktop-data-'));
  const profileDir = path.join(workspace, '.electron-profile');
  const env = {
    ...process.env,
    HADAMARD_HARNESS_FAKE_PROVIDER: '1',
    HADAMARD_HARNESS_STATIC_DIR: path.join(root, 'dist', 'harness'),
    HADAMARD_HARNESS_LOG: path.join(workspace, 'desktop.log'),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    electronProcess = spawn(electronExe, [
      mainPath,
      '--workdir', workspace,
      '--data-dir', dataDir,
      '--remote-debugging-port=' + debugPort,
      '--user-data-dir=' + profileDir,
      '--no-sandbox',
    ], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stderr = '';
    electronProcess.stderr.on('data', chunk => { stderr += String(chunk); });
    const deadline = Date.now() + 35_000;
    let ready = false;
    while (Date.now() < deadline) {
      try {
        const response = await fetch('http://127.0.0.1:' + debugPort + '/json/version');
        if (response.ok) { ready = true; break; }
      } catch { /* Electron is still starting. */ }
      if (electronProcess.exitCode !== null) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!ready) throw new Error('Electron debug port did not open: ' + stderr);
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + debugPort);
    const pages = browser.contexts().flatMap(context => context.pages());
    const page = pages.find(item => item.url().startsWith('http://127.0.0.1')) || pages[0];
    if (!page) throw new Error('Harness desktop window did not expose a page: ' + stderr);
    page.setDefaultTimeout(25_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.waitForLoadState('domcontentloaded');
    assert('Harness Electron window loads with its own brand', (await page.title()).includes('Hadamard Harness'));
    assert('Desktop uses the requested --workdir', (await page.locator('#workspacePath').innerText()).includes(path.basename(workspace)));
    await page.locator('#composerInput').fill('[write] create the desktop marker');
    await page.locator('#sendBtn').click();
    await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Needs approval'));
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
    assert('Desktop approval writes through the real local server', (await readFile(path.join(workspace, 'e2e.txt'), 'utf8')).trim() === 'e2e');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#taskList button').first().click();
    await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
    assert('Desktop task survives a window reload', true);
    assert('No desktop browser page errors', errors.length === 0, errors.join('; '));
    console.log('Harness desktop E2E passed');
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (electronProcess?.pid) {
      await new Promise(resolve => {
        const killer = spawn(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/pid', String(electronProcess.pid), '/T', '/F'] : ['-TERM', String(electronProcess.pid)], { stdio: 'ignore', windowsHide: true });
        killer.once('exit', () => resolve());
        killer.once('error', () => resolve());
        setTimeout(resolve, 3000);
      });
    }
    if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    if (dataDir) await rm(dataDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack ?? error.message : error);
  process.exitCode = 1;
});
