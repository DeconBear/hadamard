#!/usr/bin/env node
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const appDir = path.join(root, 'build-artifacts', 'agent-desktop-app');
const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const port = Number(process.env.HCANVAS_AGENT_DESKTOP_E2E_PORT || 47130);
const debugPort = Number(process.env.HCANVAS_AGENT_DESKTOP_DEBUG_PORT || 9224);
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-desktop-'));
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
  await writeFile(path.join(appDir, 'package.json'), JSON.stringify({ name: 'hadamard-agent-desktop-smoke', version, type: 'module', main: 'dist/src/hcanvas/electronMain.js' }, null, 2));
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
async function token(page) { return page.evaluate(() => JSON.parse(document.getElementById('hc-boot')?.textContent || '{}').token); }
async function docs(page) {
  const value = await token(page);
  return page.evaluate(async token => (await fetch('/api/state', { headers: { 'x-hcanvas-token': token } })).json(), value);
}
async function openAgent(mainPage) {
  await mainPage.locator('.page-item').first().waitFor();
  await mainPage.locator('#agentBtn').click();
  let page;
  for (let attempt = 0; attempt < 120; attempt += 1) {
    page = browser.contexts().flatMap(context => context.pages()).find(item => new URL(item.url()).pathname === '/agent');
    if (page) break;
    await sleep(250);
  }
  if (!page) throw new Error('Independent Agent BrowserWindow did not open');
  page.setDefaultTimeout(30000);
  await page.locator('[data-agent-scope]').waitFor();
  return page;
}

try {
  if (!existsSync(electronExe)) throw new Error('Electron binary is missing: ' + electronExe);
  await assemble();
  const first = await launch();
  const firstAgent = await openAgent(first);
  await firstAgent.locator('[data-agent-scope]').selectOption('document');
  await firstAgent.locator('[data-agent-input]').fill('[write] add page');
  await firstAgent.locator('[data-agent-send]').click();
  await firstAgent.locator('[data-approval]').waitFor();
  const state = await docs(first);
  const task = await first.evaluate(async token => (await fetch('/api/agent/tasks', { headers: { 'x-hcanvas-token': token } })).json(), await token(first));
  const taskId = task.tasks[0].id;
  const docId = state.active.docId;
  const docBefore = await first.evaluate(async ({ token, docId }) => (await fetch('/api/docs/' + docId, { headers: { 'x-hcanvas-token': token } })).json(), { token: await token(first), docId });
  assert('Electron reaches a pending write approval without changing the document', docBefore.doc.revision === 0);
  await kill();

  const second = await launch();
  const secondAgent = await openAgent(second);
  await secondAgent.locator('.agent-task-menu > summary').click();
  await secondAgent.locator('.ac-task-row[data-task-id="' + taskId + '"]').click();
  await secondAgent.locator('[data-approval]').waitFor();
  assert('Real Electron restart restores the same approval in the independent window', true);
  await secondAgent.locator('[data-agent-approve]').click();
  await secondAgent.waitForFunction(() => document.querySelector('[data-agent-state]')?.textContent?.includes('review') || document.querySelector('[data-agent-state]')?.textContent?.includes('待'));
  const docAfter = await second.evaluate(async ({ token, docId }) => (await fetch('/api/docs/' + docId, { headers: { 'x-hcanvas-token': token } })).json(), { token: await token(second), docId });
  assert('Recovered approval writes exactly one page and one revision', docAfter.doc.revision === 1 && docAfter.doc.pages.filter(page => page.id === 'page_fake_agent').length === 1);
  const audit = await second.evaluate(async token => (await fetch('/api/audit/operations?source=agent&action=document.apply', { headers: { 'x-hcanvas-token': token } })).json(), await token(second));
  assert('Recovered write has one successful Agent apply audit', audit.operations.filter(operation => operation.status === 'succeeded').length === 1, JSON.stringify(audit.operations));
  console.log('Hcanvas managed Agent desktop recovery E2E passed');
} finally {
  await kill();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
