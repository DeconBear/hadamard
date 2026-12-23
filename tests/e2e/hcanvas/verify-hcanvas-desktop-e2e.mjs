#!/usr/bin/env node
/**
 * Windows desktop-shell smoke E2E using the local Electron binary and a
 * locally assembled unpacked app directory (no electron-builder download).
 * Verifies the real Electron main process, window, trust flow and a Notebook
 * cell execution/reopen. The signed installer artifact remains a separate
 * release step.
 */
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = process.cwd();
const appDir = path.join(root, 'build-artifacts', 'desktop-app');
const packagedExe = process.env.HCANVAS_DESKTOP_EXE ? path.resolve(process.env.HCANVAS_DESKTOP_EXE) : undefined;
const electronExe = packagedExe || path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
const port = Number(process.env.HCANVAS_DESKTOP_E2E_PORT || 47120);
const debugPort = Number(process.env.HCANVAS_DESKTOP_DEBUG_PORT || 9223);
let electronProcess;
let browser;
let workspace;
let watchdog;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function assembleApp() {
  await rm(appDir, { recursive: true, force: true });
  await mkdir(appDir, { recursive: true });
  await cp(path.join(root, 'dist'), path.join(appDir, 'dist'), { recursive: true });
  await mkdir(path.join(appDir, 'assets'), { recursive: true });
  for (const icon of ['hcanvas-icon.ico', 'hcanvas-icon.png']) {
    await cp(path.join(root, 'assets', icon), path.join(appDir, 'assets', icon)).catch(() => undefined);
  }
  await cp(path.join(root, 'hcanvas.version.json'), path.join(appDir, 'hcanvas.version.json'));
  const version = JSON.parse(await readFile(path.join(root, 'hcanvas.version.json'), 'utf8')).version;
  await writeFile(path.join(appDir, 'package.json'), JSON.stringify({ name: 'hadamard-canvas-desktop-smoke', version, type: 'module', main: 'dist/hcanvas-node/hcanvas/electronMain.js' }, null, 2));
  await mkdir(path.join(appDir, 'node_modules'), { recursive: true });
  const modules = await readdir(path.join(root, 'node_modules'), { withFileTypes: true });
  for (const entry of modules) {
    if (!entry.isDirectory() || entry.name === 'electron' || entry.name === '.bin') continue;
    await symlink(path.join(root, 'node_modules', entry.name), path.join(appDir, 'node_modules', entry.name), 'junction').catch(() => undefined);
  }
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-desktop-'));
  watchdog = setTimeout(() => {
    console.error('Desktop E2E exceeded its 9 minute hard limit.');
    process.exit(1);
  }, 9 * 60 * 1000);
  try {
    if (!existsSync(electronExe)) throw new Error('Electron binary is missing: ' + electronExe + '. Run `node node_modules/electron/install.js` before the desktop E2E.');
    if (!packagedExe) await assembleApp();
    const fence = String.fromCharCode(96).repeat(3);
    await writeFile(path.join(workspace, 'desktop.hnb.md'), ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Desktop notebook', '', fence + 'python exec', 'print("desktop-e2e")', fence, ''].join('\n'), 'utf8');
    await writeFile(path.join(workspace, 'sample.pdf'), ['%PDF-1.4', '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj', '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj', '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj', 'trailer<</Root 1 0 R/Size 4>>', '%%EOF', ''].join('\n'), 'utf8');
    const childEnv = { ...process.env, HCANVAS_AGENT_UI: '1', HADAMARD_DISABLE_APP_DETECTION: '1', HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') };
    delete childEnv.ELECTRON_RUN_AS_NODE;
    const profileDir = path.join(workspace, '.electron-profile');
    const commonArgs = ['--workspace', workspace, '--port', String(port), '--remote-debugging-port=' + debugPort, '--user-data-dir=' + profileDir];
    const launchArgs = packagedExe ? commonArgs : [appDir, '--no-sandbox', ...commonArgs];
    electronProcess = spawn(electronExe, launchArgs, {
      cwd: root,
      env: childEnv,
      // Electron can log heavily at startup; an unread stdout pipe can fill and
      // deadlock CI. Only consume stderr, which we surface in launch errors.
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
    });
    let launchError = '';
    electronProcess.stderr.on('data', chunk => { launchError += String(chunk); });
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try { const response = await fetch('http://127.0.0.1:' + debugPort + '/json/version'); if (response.ok) break; } catch { /* wait */ }
      await new Promise(resolve => setTimeout(resolve, 300));
    }
    let cdpReady = false;
    try { cdpReady = (await fetch('http://127.0.0.1:' + debugPort + '/json/version')).ok; } catch { cdpReady = false; }
    if (!cdpReady) throw new Error('Electron debug port did not open: ' + launchError);
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + debugPort);
    let page;
    const pageDeadline = Date.now() + 20000;
    while (!page && Date.now() < pageDeadline) {
      const pages = browser.contexts().flatMap(context => context.pages());
      page = pages.find(item => item.url().startsWith('http://127.0.0.1')) || pages[0];
      if (!page) await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (!page) throw new Error('Electron desktop window did not expose a page: ' + launchError);
    page.setDefaultTimeout(60_000);
    const settleVideo = () => page.waitForTimeout(Number(process.env.HCANVAS_DESKTOP_VIDEO_DELAY || 0));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => { if (message.type() === 'error') errors.push('console: ' + message.text()); });
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(800);
    assert('Electron desktop window loads', await page.locator('body').count() === 1);
    const outDir = path.join(root, 'plan', 'project-window-acceptance');
    await mkdir(outDir, { recursive: true });
    const integrationStatus = () => Promise.race([
      page.evaluate(() => window.hcanvasDesktop?.integrationStatus?.()),
      new Promise((_, reject) => setTimeout(() => reject(new Error('integrationStatus IPC timed out after 15s')), 15000)),
    ]);
    const integration = await integrationStatus();
    assert('Desktop exposes Hadamard integration status', integration?.supported === true && integration?.installed === false && String(integration?.downloadUrl).includes('github.com'), JSON.stringify(integration));
    const reveal = await page.evaluate(async () => {
      try { return { root: await window.hcanvasDesktop?.revealInFolder('root_default', '') }; }
      catch (error) { return { error: String(error?.message || error) }; }
    });
    assert('Reveal in folder resolves the real workspace root', Boolean(reveal.root?.ok) && !reveal.error && typeof reveal.root?.path === 'string', JSON.stringify(reveal));
    const revealMissing = await page.evaluate(async () => {
      try { await window.hcanvasDesktop?.revealInFolder('root_default', 'definitely-missing-file.txt'); return null; }
      catch (error) { return String(error?.message || error); }
    });
    assert('Reveal in folder reports missing paths', Boolean(revealMissing?.includes('not found')));
    await page.locator('#agentBtn').click();
    await page.getByText('Hadamard is not installed').waitFor();
    assert('Desktop Agent button shows the Hadamard install prompt', await page.getByText('Hadamard is not installed').isVisible());
    await page.locator('.modal [data-close]').first().click();
    await page.locator('.modal').waitFor({ state: 'detached' });
    const health = createServer((request, response) => {
      if (request.url === '/api/integration/v1/health') {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ ok: true, app: 'hadamard', integrationApi: 1 }));
        return;
      }
      response.writeHead(404).end();
    });
    await new Promise(resolve => health.listen(0, '127.0.0.1', resolve));
    const address = health.address();
    const healthPort = typeof address === 'object' && address ? address.port : 0;
    const peersDir = path.join(workspace, '.home', 'integration', 'peers');
    await mkdir(peersDir, { recursive: true });
    await writeFile(path.join(peersDir, 'hadamard-' + process.pid + '.json'), JSON.stringify({
      schemaVersion: 1,
      app: 'hadamard',
      appVersion: '0.5.0',
      integrationApi: 1,
      url: 'http://127.0.0.1:' + healthPort + '/',
      token: 'd'.repeat(32),
      tokenHeader: 'x-hadamard-token',
      workspace,
      pid: process.pid,
      startedAt: new Date().toISOString(),
    }), 'utf8');
    const connected = await integrationStatus();
    await new Promise(resolve => health.close(resolve));
    assert('Desktop detects a running Hadamard peer automatically', connected?.running === true && connected?.version === '0.5.0', JSON.stringify(connected));
    await page.waitForTimeout(500);
    const boot = await page.evaluate(() => JSON.parse(document.getElementById('hc-boot')?.textContent || '{}'));
    const apiStatus = await page.evaluate(async (token) => {
      const post = (route, body) => fetch(route, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hcanvas-token': token }, body: JSON.stringify(body) }).then(response => response.status);
      const trust = await post('/api/workspace/trust', { trust: 'trusted' });
      const enabled = await post('/api/extensions/toggle', { id: 'com.hadamard.kernel-python', enabled: true });
      const trusted = await post('/api/extensions/trust', { id: 'com.hadamard.kernel-python', trusted: true });
      return { trust, enabled, trusted };
    }, boot.token);
    assert('desktop API trusts workspace and enables the bundled Python kernel', apiStatus.trust === 200 && apiStatus.enabled === 200 && apiStatus.trusted === 200, JSON.stringify(apiStatus));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(800);
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'desktop.hnb.md' }).first().click();
    await page.waitForSelector('.nb-code');
    assert('desktop opens the .hnb.md notebook', await page.locator('.nb-markdown-body').count() > 0);
    await settleVideo();
    await page.locator('.nb-code').first().locator('[data-nb-run]').click();
    try {
      await page.waitForFunction(() => Array.from(document.querySelectorAll('.nb-output')).some(output => output.textContent?.includes('desktop-e2e')), undefined, { timeout: 60_000 });
    } catch (error) {
      const catalog = await page.evaluate(async (token) => (await fetch('/api/extensions', { headers: { 'x-hcanvas-token': token } })).json(), boot.token);
      const kernel = catalog.extensions?.find(entry => entry.id === 'com.hadamard.kernel-python');
      throw new Error('Notebook output timeout: outputs=' + JSON.stringify(await page.locator('.nb-output').allInnerTexts()) + ' statuses=' + JSON.stringify(await page.locator('[data-nb-cell-status]').allInnerTexts()) + ' kernel=' + JSON.stringify(kernel && { enabled: kernel.enabled, trusted: kernel.trusted, diagnostics: kernel.diagnostics }) + ' errors=' + JSON.stringify(errors));
    }
    assert('desktop Notebook executes a Python cell', true);
    await settleVideo();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'desktop.hnb.md' }).first().click();
    await page.waitForSelector('.nb-code');
    assert('desktop Notebook reopens after reload', await page.locator('.nb-markdown-body').count() > 0);
    await settleVideo();
    await page.locator('.file-tree-node', { hasText: 'sample.pdf' }).first().click();
    await page.waitForSelector('.pdf-native-frame', { timeout: 15_000 });
    const pdfState = await page.evaluate(() => ({ viewer: navigator.pdfViewerEnabled, plugins: Array.from(navigator.plugins || []).map(plugin => plugin.name) }));
    assert('desktop PDF opens in the native viewer', pdfState.viewer === true && await page.locator('.pdf-native-fallback').count() === 0, JSON.stringify(pdfState));
    const pdfSrcBefore = await page.locator('.pdf-native-frame').getAttribute('src');
    await page.locator('[data-pdf-fit]').click();
    await page.waitForFunction(() => [...document.querySelectorAll('#toastRoot .toast')].some(node => (node.textContent || '').includes('PDF fitted to page width')), undefined, { timeout: 10_000 });
    const pdfSrcAfter = await page.locator('.pdf-native-frame').getAttribute('src');
    assert('PDF Fit width restores page-width zoom with visible feedback', pdfSrcBefore?.includes('zoom=page-width') && pdfSrcAfter?.includes('zoom=page-width&t=') && pdfSrcAfter !== pdfSrcBefore, String(pdfSrcAfter));
    await page.screenshot({ path: path.join(outDir, 'pdf-fit-feedback.png') });
    const originalUrl = page.url();
    await page.locator('#projectMenuBtn').click();
    let hubPage;
    const hubDeadline = Date.now() + 20000;
    while (!hubPage && Date.now() < hubDeadline) {
      hubPage = browser.contexts().flatMap(context => context.pages()).find(candidate => candidate !== page && candidate.url().includes('hub=1'));
      if (!hubPage) await page.waitForTimeout(250);
    }
    assert('Canvas Project button opens a separate project window', Boolean(hubPage));
    await hubPage.waitForLoadState('domcontentloaded');
    await hubPage.locator('#projectHub').waitFor();
    assert('Project window has no Return to canvas button', await hubPage.locator('#hubCloseBtn').count() === 0);
    assert('Opening project manager does not navigate or close the canvas', page.url() === originalUrl && await page.locator('body').count() === 1);
    await hubPage.screenshot({ path: path.join(outDir, 'project-window.png') });
    await page.screenshot({ path: path.join(outDir, 'canvas-window.png') });
    await hubPage.close();
    assert('Closing the project window leaves the canvas window usable', await page.locator('#projectMenuBtn').isVisible());
    await settleVideo();
    console.log('Windows desktop-shell Notebook + PDF E2E passed');
  } finally {
    clearTimeout(watchdog);
    if (browser) {
      await Promise.race([
        browser.close().catch(() => undefined),
        new Promise(resolve => setTimeout(resolve, 5000)),
      ]);
    }
    if (electronProcess?.pid) {
      await new Promise(resolve => {
        const killer = spawn(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/pid', String(electronProcess.pid), '/T', '/F'] : ['-TERM', String(electronProcess.pid)], { stdio: 'ignore', windowsHide: true });
        killer.once('exit', () => resolve());
        killer.once('error', () => resolve());
        setTimeout(resolve, 3000);
      });
    }
    if (packagedExe) {
      await new Promise(resolve => {
        const killer = spawn(process.platform === 'win32' ? 'taskkill' : 'kill', process.platform === 'win32' ? ['/IM', path.basename(electronExe), '/T', '/F'] : ['-TERM', String(electronProcess?.pid)], { stdio: 'ignore', windowsHide: true });
        killer.once('exit', () => resolve());
        killer.once('error', () => resolve());
        setTimeout(resolve, 3000);
      });
    }
    if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    // A surviving Electron helper can keep an inherited stderr pipe open even
    // after taskkill returns. Release the handles so the Node test can exit.
    try { electronProcess?.stderr?.destroy(); electronProcess?.stdout?.destroy(); electronProcess?.unref(); } catch { /* already gone */ }
  }
}

main().then(() => {
  process.exit(process.exitCode ?? 0);
}).catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
