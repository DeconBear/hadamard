#!/usr/bin/env node
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const appDir = path.join(root, 'build-artifacts', 'agent-window-app');
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const port = Number(process.env.HCANVAS_AGENT_WINDOW_PORT || 47140);
const debugPort = Number(process.env.HCANVAS_AGENT_WINDOW_DEBUG_PORT || 9226);
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-window-'));
let electronProcess;
let browser;
const assert = (name, condition, detail = '') => { console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); if (!condition) throw new Error(name + (detail ? ': ' + detail : '')); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function assemble() {
  await rm(appDir, { recursive: true, force: true });
  await mkdir(appDir, { recursive: true });
  await cp(path.join(root, 'dist'), path.join(appDir, 'dist'), { recursive: true });
  await mkdir(path.join(appDir, 'assets'), { recursive: true });
  for (const icon of ['hcanvas-icon.ico', 'hcanvas-icon.png']) await cp(path.join(root, 'assets', icon), path.join(appDir, 'assets', icon)).catch(() => undefined);
  await cp(path.join(root, 'hcanvas.version.json'), path.join(appDir, 'hcanvas.version.json'));
  const version = JSON.parse(await readFile(path.join(root, 'hcanvas.version.json'), 'utf8')).version;
  await writeFile(path.join(appDir, 'package.json'), JSON.stringify({ name: 'hadamard-agent-window-smoke', version, type: 'module', main: 'dist/src/hcanvas/electronMain.js' }, null, 2));
  await mkdir(path.join(appDir, 'node_modules'), { recursive: true });
  for (const entry of await readdir(path.join(root, 'node_modules'), { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'electron' || entry.name === '.bin') continue;
    await symlink(path.join(root, 'node_modules', entry.name), path.join(appDir, 'node_modules', entry.name), 'junction').catch(() => undefined);
  }
}
async function launch() {
  const env = { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home'), HCANVAS_AGENT_FAKE: '1' };
  delete env.ELECTRON_RUN_AS_NODE;
  electronProcess = spawn(electronExe, [appDir, '--no-sandbox', '--workspace', workspace, '--port', String(port), '--remote-debugging-port=' + debugPort, '--user-data-dir=' + path.join(workspace, '.electron-profile')], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let errors = '';
  electronProcess.stderr.on('data', chunk => { errors += String(chunk); });
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try { if ((await fetch('http://127.0.0.1:' + debugPort + '/json/version')).ok) break; } catch { /* retry */ }
    await sleep(250);
  }
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + debugPort);
  let page;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    page = browser.contexts().flatMap(context => context.pages()).find(item => item.url().startsWith('http://127.0.0.1'));
    if (page) break;
    await sleep(250);
  }
  if (!page) throw new Error('Electron Agent window did not open: ' + errors);
  page.setDefaultTimeout(30000);
  await page.waitForLoadState('domcontentloaded');
  await page.locator('#agentBtn').waitFor();
  return page;
}
async function kill() {
  if (browser) await browser.close().catch(() => undefined);
  browser = undefined;
  if (!electronProcess?.pid) return;
  const pid = electronProcess.pid;
  electronProcess = undefined;
  await new Promise(resolve => {
    const killer = spawn(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/pid', String(pid), '/T', '/F'] : ['-TERM', String(pid)], { stdio: 'ignore', windowsHide: true });
    killer.once('exit', resolve);
    killer.once('error', resolve);
    setTimeout(resolve, 3000);
  });
}

try {
  if (!existsSync(electronExe)) throw new Error('Electron binary is missing: ' + electronExe);
  await assemble();
  const main = await launch();
  main.on('console', message => console.log('Electron console:', message.type(), message.text()));
  console.log('Desktop bridge:', await main.evaluate(() => ({ desktop: typeof window.hcanvasDesktop, openAgent: typeof window.hcanvasDesktop?.openAgent })));
  console.log('openAgent result:', await main.evaluate(async () => await window.hcanvasDesktop.openAgent()));
  await main.locator('#agentBtn').click();
  let agent;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    agent = browser.contexts().flatMap(context => context.pages()).find(item => item.url().includes('agentWindow=1'));
    if (agent) break;
    await sleep(250);
  }
  assert('Agent opens a separate native BrowserWindow', Boolean(agent));
  assert('Main window does not force a right-side panel', !(await main.locator('#hcanvasAgentPanel').isVisible()));
  await agent.locator('#hcanvasAgentPanel').waitFor();
  await agent.evaluate(() => { window.moveTo(140, 90); window.resizeTo(640, 720); });
  await agent.locator('[data-agent-pin]').click();
  await sleep(900);
  const settings = JSON.parse(await readFile(path.join(workspace, '.config', 'hcanvas-settings.json'), 'utf8'));
  assert('Native window persists moved and resized bounds', settings.agentWindow?.bounds?.width === 640 && settings.agentWindow?.bounds?.height >= 720 && settings.agentWindow?.bounds?.x === 140 && settings.agentWindow?.bounds?.y === 90, JSON.stringify(settings.agentWindow));
  assert('Native window supports always-on-top', settings.agentWindow?.alwaysOnTop === true, JSON.stringify(settings.agentWindow));
  console.log('Hcanvas independent Agent BrowserWindow E2E passed');
} finally {
  await kill();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
