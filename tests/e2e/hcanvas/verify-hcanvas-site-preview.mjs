import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { listHcSiteDaemons, stopHcSiteDaemon } from '../../../dist/hcanvas-node/hcanvas/siteDaemon.js';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const runId = 'site-preview-proof';
const evidence = path.join(root, 'plan', 'verify-hcanvas', runId);
const checks = [];
const browserErrors = [];
let workspace;
let configHome;
let serverProcess;
let browser;
let siteUrl = '';
let beforeRevision = 0;
let afterRevision = 0;
let siteId = '';
let activePage;
let result = { feature: 'site-preview', passed: false, checks, browserErrors };
const originalConfigHome = process.env.HCANVAS_CONFIG_HOME;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (name, condition) => {
  checks.push({ name, passed: Boolean(condition) });
  console.log((condition ? 'PASS ' : 'FAIL ') + name);
  if (!condition) throw new Error(name);
};
async function until(predicate, timeout = 15000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() >= deadline) throw new Error('Timed out waiting for application state');
    await pause(120);
  }
}
async function screenshot(page, name) {
  await page.screenshot({ path: path.join(evidence, name), fullPage: true });
}
async function stopOwnedSites() {
  if (!configHome) return;
  process.env.HCANVAS_CONFIG_HOME = configHome;
  for (const site of await listHcSiteDaemons().catch(() => [])) await stopHcSiteDaemon({ id: site.id }, { force: true }).catch(() => undefined);
}

try {
  await mkdir(evidence, { recursive: true });
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-site-preview-ui-'));
  configHome = path.join(workspace, '.config');
  await mkdir(configHome, { recursive: true });
  await writeFile(path.join(configHome, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh', appearance: 'warm' }));
  serverProcess = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--project', workspace, '--port', '0'], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: configHome, HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home'), HCANVAS_AGENT_UI: '0', GIT_CONFIG_GLOBAL: path.join(workspace, 'gitconfig') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let output = '';
  serverProcess.stdout.on('data', chunk => { output += String(chunk); });
  serverProcess.stderr.on('data', chunk => { output += String(chunk); });
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Hcanvas server startup timed out')), 30000);
    serverProcess.stdout.on('data', chunk => {
      for (const line of String(chunk).split(/\r?\n/)) {
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {}
      }
    });
    serverProcess.once('error', reject);
    serverProcess.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas server exited before startup: ' + code)); });
  });
  const base = info.url.replace(/\/$/, '');
  const api = async (method, pathname, body) => {
    const response = await fetch(base + pathname, { method, headers: { 'x-hcanvas-token': info.token, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return response.json();
  };
  const state = await api('GET', '/api/state');
  const docId = state.active.docId;
  const status = async () => (await api('GET', '/api/site-preview?docId=' + encodeURIComponent(docId))).site;
  beforeRevision = (await api('GET', '/api/docs/' + docId)).doc.revision;
  console.log('STEP initial revision: ' + beforeRevision);

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const page = await context.newPage();
  activePage = page;
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('#exportBtn').waitFor({ state: 'visible' });
  const docItem = page.locator('#docsList .doc-item').first();
  if (await docItem.isVisible()) await docItem.click();
  const openPreview = async () => {
    await page.locator('#exportBtn').click();
    await page.locator('#sitePreviewBtn').click();
    await page.locator('.site-preview-modal').waitFor({ state: 'visible' });
    await page.locator('#sitePreviewOptions').waitFor({ state: 'visible' });
  };
  const startPreview = async () => {
    await page.locator('#sitePreviewStart').click();
    await page.locator('#sitePreviewRunning').waitFor({ state: 'visible', timeout: 20000 });
    siteUrl = await page.locator('#sitePreviewUrls a').first().getAttribute('href');
    const started = await status();
    assert('Assigned port is reflected in the dialog', Number(await page.locator('#sitePreviewPort').inputValue()) === started.port);
    assert('Authentication state is reflected in the dialog', await page.locator('#sitePreviewAuth').isChecked() === started.auth);
    if (await page.locator('#sitePreviewError').isVisible()) console.log('SITE ERROR: ' + await page.locator('#sitePreviewError').innerText());
    assert('Website dialog has no start errors', !(await page.locator('#sitePreviewError').isVisible()));
  };
  const openSite = async (waitForData = true) => {
    const [sitePage] = await Promise.all([context.waitForEvent('page'), page.locator('#sitePreviewUrls a').first().click()]);
    sitePage.on('pageerror', error => browserErrors.push(error.message));
    await sitePage.waitForLoadState('domcontentloaded');
    if (waitForData) await sitePage.waitForFunction(() => Array.isArray(window.__HC_SITE__?.pages));
    return sitePage;
  };
  const stopPreview = async () => {
    await page.locator('#sitePreviewStop').click();
    await page.locator('#sitePreviewStart').waitFor({ state: 'visible', timeout: 15000 });
  };

  await openPreview();
  await page.locator('#sitePreviewAccess').selectOption('local');
  await page.locator('#sitePreviewPort').fill('0');
  await startPreview();
  assert('Export menu opens the website preview dialog', await page.locator('.site-preview-modal').count() === 1);
  assert('Default service listens on loopback', (await status()).host === '127.0.0.1');
  assert('Default service does not require a password', (await status()).auth === false);
  assert('Website URL is available in the dialog', /^http:\/\/127\.0\.0\.1:\d+\/$/.test(siteUrl));
  siteId = (await status()).id;
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: info.url });
  await page.locator('[data-copy-url]').first().click();
  assert('Copy URL writes the website address to the clipboard', await page.evaluate(() => navigator.clipboard.readText()) === siteUrl);
  const firstSite = await openSite();
  const initialSiteRevision = await firstSite.evaluate(() => window.__HC_SITE__.revision);
  await screenshot(firstSite, '01b-static-website.png');
  await firstSite.close();
  await screenshot(page, '01-local-running.png');

  await page.locator('.site-preview-modal .modal-head [data-close]').click();
  await page.locator('#docTitle').fill('网站预览修订版');
  await page.locator('#docTitle').press('Tab');
  console.log('STEP title after blur: ' + await page.locator('#docTitle').inputValue() + ', revision: ' + (await api('GET', '/api/docs/' + docId)).doc.revision);
  await page.locator('#addPageMini').click();
  await page.locator('[data-preset="canvas-16-9"]').click();
  console.log('STEP content page added');
  await until(async () => (await api('GET', '/api/docs/' + docId)).doc.revision > beforeRevision);
  afterRevision = (await api('GET', '/api/docs/' + docId)).doc.revision;
  await openPreview();
  console.log('STEP update button visible: ' + await page.locator('#sitePreviewUpdate').isVisible());
  const updateResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/site-preview' && response.request().method() === 'POST');
  await page.locator('#sitePreviewUpdate').click();
  assert('Content update reuses the running instance through the UI', (await updateResponse).status() === 200 && (await (await updateResponse).json()).alreadyRunning === true);
  await until(async () => !(await page.locator('#sitePreviewUpdate').isDisabled()));
  console.log('STEP update complete');
  const secondSite = await openSite();
  assert('Update reuses the background website process', (await status()).id === siteId);
  assert('Updated website contains the new document revision', await secondSite.evaluate(() => window.__HC_SITE__.revision) > initialSiteRevision);
  assert('Updated website contains the edited title', await secondSite.evaluate(() => window.__HC_SITE__.title) === '网站预览修订版');
  await secondSite.close();
  await screenshot(page, '02-content-updated.png');
  await stopPreview();
  assert('Stop changes the managed service state', (await status()).status === 'stopped' && !(await status()).alive);
  let stopped = false;
  try { await fetch(siteUrl); } catch { stopped = true; }
  assert('Stopped website is no longer reachable', stopped);
  await screenshot(page, '03-service-stopped.png');
  await page.locator('.site-preview-modal .modal-head [data-close]').click();

  await openPreview();
  await page.locator('#sitePreviewAccess').selectOption('lan');
  await page.locator('#sitePreviewPort').fill('0');
  await page.locator('#sitePreviewAuth').check();
  await page.locator('#sitePreviewPassword').fill('UiPreviewPass123');
  await startPreview();
  assert('LAN preview enables all-interface listening', (await status()).host === '0.0.0.0');
  assert('Password protection is enabled', (await status()).auth === true);
  assert('Password is cleared from the dialog after startup', await page.locator('#sitePreviewPassword').inputValue() === '');
  const protectedSite = await status();
  assert('Dialog includes loopback and network URLs', protectedSite.urls.length > 0 && protectedSite.urls.includes(protectedSite.url));
  const unauthorized = await fetch(siteUrl, { redirect: 'manual' });
  assert('Protected website redirects to its login page', unauthorized.status === 303 && (unauthorized.headers.get('location') || '').includes('/login'));
  const loginPage = await openSite(false);
  await loginPage.locator('#password').waitFor({ state: 'visible' });
  await loginPage.locator('#password').fill('UiPreviewPass123');
  await Promise.all([loginPage.waitForNavigation({ waitUntil: 'domcontentloaded' }), loginPage.locator('button[type="submit"]').click()]);
  await loginPage.waitForFunction(() => Array.isArray(window.__HC_SITE__?.pages));
  assert('Password login opens the static website', await loginPage.evaluate(() => window.__HC_SITE__.title) === '网站预览修订版');
  assert('Authenticated viewer offers logout', await loginPage.locator('#siteLogoutBtn').isVisible());
  await screenshot(loginPage, '04b-authenticated-website.png');
  await loginPage.close();
  const protectedUpdateResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/site-preview' && response.request().method() === 'POST');
  await page.locator('#sitePreviewUpdate').click();
  assert('Password-protected update reuses the instance without a password', (await protectedUpdateResponse).status() === 200 && (await (await protectedUpdateResponse).json()).alreadyRunning === true);
  await until(async () => !(await page.locator('#sitePreviewUpdate').isDisabled()));
  assert('Password-protected website updates without re-entering the password', (await status()).id === protectedSite.id && (await status()).healthy);
  if (await page.locator('#sitePreviewError').isVisible()) console.log('UPDATE ERROR', await page.locator('#sitePreviewError').innerText(), JSON.stringify(await page.evaluate(() => ({ access: document.getElementById('sitePreviewAccess').value, port: document.getElementById('sitePreviewPort').value, auth: document.getElementById('sitePreviewAuth').checked, secure: document.getElementById('sitePreviewSecure').checked }))));
  assert('Website dialog has no update errors', !(await page.locator('#sitePreviewError').isVisible()));
  await screenshot(page, '04-password-protected.png');
  await stopPreview();
  assert('Password-protected service stops cleanly', (await status()).status === 'stopped');
  assert('Browser flow has no page errors', browserErrors.length === 0);
  result.passed = true;
  result.beforeRevision = beforeRevision;
  result.afterRevision = afterRevision;
  result.siteId = siteId;
} catch (error) {
  result.error = error instanceof Error ? error.message : String(error);
  console.error(result.error);
} finally {
  result.passed = result.passed === true && browserErrors.length === 0;
  if (!result.passed && activePage) await screenshot(activePage, '99-error.png').catch(() => undefined);
  if (browser) await browser.close().catch(() => undefined);
  await stopOwnedSites();
  if (serverProcess) serverProcess.kill();
  await pause(400);
  if (originalConfigHome === undefined) delete process.env.HCANVAS_CONFIG_HOME; else process.env.HCANVAS_CONFIG_HOME = originalConfigHome;
  await mkdir(evidence, { recursive: true });
  if (workspace) {
    try {
      const log = await readFile(path.join(workspace, '.hcanvas', 'daemon.json'), 'utf8');
      result.workspaceDaemon = JSON.parse(log);
      delete result.workspaceDaemon.token;
    } catch {}
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
  await writeFile(path.join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify({ passed: result.passed, checks: checks.length, browserErrors, error: result.error, evidence }));
  if (!result.passed) process.exitCode = 1;
}
