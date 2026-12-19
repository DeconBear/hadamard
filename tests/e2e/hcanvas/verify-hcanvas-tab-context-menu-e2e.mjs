
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47032;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-tab-menu-'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
  server.stdout.on('data', chunk => {
    output += String(chunk);
    for (const line of output.split(/\r?\n/)) {
      try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {}
    }
  });
  server.stderr.on('data', chunk => { output += String(chunk); });
  server.once('error', reject);
});
const base = info.url.replace(/\/$/, '');
const api = async (pathname, init = {}) => {
  const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  return { status: response.status, body: await response.json() };
};
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + ': ' + detail);
};
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Tab menu', preset: { id: 'infinite', title: 'Menu A', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const pageA = doc.pages[0].id;
const pageB = 'page_tab_menu_b';
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [{ op: 'add_page', page: { id: pageB, name: 'Menu B', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }] }) });
await api('/api/files/create', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'menu.md', kind: 'file' }) });
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'menu.md', content: '# Tab menu file\n' }) });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const pageErrors = [];
tab.on('pageerror', error => pageErrors.push(error.message));
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1000);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(250);
await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await tab.waitForTimeout(400);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="' + pageA + '"] .page-open').click();
await tab.locator('.artboard').waitFor();
await tab.locator('.page-item[data-page-id="' + pageB + '"] .page-open').click();
await tab.waitForTimeout(350);
const tabTexts = async () => tab.locator('.workspace-tab').evaluateAll(nodes => nodes.map(node => node.textContent?.trim()));
assert('two canvas tabs are open', (await tabTexts()).length === 2, JSON.stringify(await tabTexts()));

await tab.locator('.workspace-tab', { hasText: 'Menu A' }).click({ button: 'right' });
await tab.locator('.hc-context-menu').waitFor();
assert('tab context menu shows all close actions', await tab.locator('.hc-context-menu [data-tab-action]').count() === 3);
await tab.locator('.hc-context-menu [data-tab-action="close-others"]').click();
await tab.waitForTimeout(500);
const afterOthers = await tab.locator('.workspace-tab').evaluateAll(nodes => nodes.map(node => ({ text: node.textContent?.trim(), active: node.classList.contains('active') })));
assert('close other tabs keeps the right-clicked tab', afterOthers.length === 1 && afterOthers[0]?.text?.includes('Menu A') && afterOthers[0]?.active === true, JSON.stringify(afterOthers));

await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="' + pageB + '"] .page-open').click();
await tab.waitForTimeout(350);
await tab.locator('.workspace-tab', { hasText: 'Menu A' }).click({ button: 'right' });
await tab.locator('.hc-context-menu [data-tab-action="close-current"]').click();
await tab.waitForTimeout(500);
const afterCurrent = await tabTexts();
assert('close current tab closes the right-clicked tab', afterCurrent.length === 1 && afterCurrent[0]?.includes('Menu B'), JSON.stringify(afterCurrent));

await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="' + pageA + '"] .page-open').click();
await tab.waitForTimeout(350);
await tab.locator('[data-sidebar-target="files"]').click();
await tab.waitForTimeout(300);
const rootHead = tab.locator('.file-tree-root-head').first();
const disclosure = rootHead.locator('.file-tree-disclosure');
if (await disclosure.textContent() === '▸') await disclosure.click();
await tab.waitForTimeout(500);
await tab.locator('.file-tree-node', { hasText: 'menu.md' }).first().click();
await tab.locator('.file-surface').first().waitFor();
const beforeAll = await tabTexts();
assert('canvas and file tabs coexist before close all', beforeAll.length === 3, JSON.stringify(beforeAll));
await tab.locator('.workspace-tab.file-tab', { hasText: 'menu.md' }).click({ button: 'right' });
await tab.locator('.hc-context-menu [data-tab-action="close-all"]').click();
await tab.waitForTimeout(700);
const afterAll = await tabTexts();
const emptyVisible = await tab.locator('.workspace-no-tabs:not(.hidden)').count();
assert('close all tabs closes every tab and shows the empty workspace', afterAll.length === 0 && emptyVisible === 1, JSON.stringify({ afterAll, emptyVisible }));
assert('no browser page errors during tab context actions', pageErrors.length === 0, pageErrors.join('; '));
console.log('Hcanvas tab context menu E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
