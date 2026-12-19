
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47027;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-delete-tab-'));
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
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Delete targets', preset: { id: 'page_a', title: 'A', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const pageAId = doc.pages[0].id;
console.log('doc pages:', JSON.stringify(doc.pages.map(p=>p.id)));
const pageB = { id: 'page_b', name: 'B', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [] };
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [{ op: 'add_page', page: pageB }] }) });
// Open file for file-tab deletion test.
await api('/api/files/create', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'open-me.md', kind: 'file' }) });
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'open-me.md', content: '# Open me\n\nfile body\n' }) });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(15000);
const pageErrors = [];
const consoleErrors = [];
tab.on('pageerror', error => pageErrors.push(error.message));
tab.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1200);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(250);
await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await tab.waitForTimeout(500);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="' + pageAId + '"] .page-open').click();
await tab.locator('.artboard.mode-canvas').waitFor();
console.log('initial tabs:', await tab.locator('.workspace-tab').allTextContents());

// Agent-like page deletion via the same API/ops path as the CLI apply command.
let current = (await api('/api/docs/' + doc.id)).body.doc;
let result = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: current.revision, actor: 'test-agent', source: 'agent', ops: [{ op: 'delete_page', pageId: pageAId }] }) });
console.log('delete page status:', result.status, JSON.stringify(result.body).slice(0, 300));
await tab.waitForTimeout(1200);
const afterPage = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  pages: Array.from(document.querySelectorAll('.page-item')).map(n => ({ id: n.getAttribute('data-page-id'), text: n.textContent?.trim() })),
  activePage: document.querySelector('.page-item.active')?.getAttribute('data-page-id') || null,
  artboard: Boolean(document.querySelector('.artboard')),
  toast: Array.from(document.querySelectorAll('.toast')).map(n => n.textContent?.trim()),
  body: document.body.innerText.slice(0, 200),
}));
console.log('after page delete:', JSON.stringify(afterPage));
assert('deleting the open page removes its stale tab and selects the remaining page', afterPage.tabs.length === 1 && afterPage.tabs[0]?.includes('B') && afterPage.activePage === 'page_b', JSON.stringify(afterPage));
console.log('page errors after page delete:', pageErrors);
console.log('console errors after page delete:', consoleErrors.slice(-10));

// File tab: open via direct file tree path.
await tab.locator('[data-sidebar-target="files"]').click();
await tab.waitForTimeout(300);
// Expand default root and click file.
const rootHead = tab.locator('.file-tree-root-head').first();
if (await rootHead.count()) {
  const disclosure = rootHead.locator('.file-tree-disclosure');
  if (await disclosure.textContent() === '▸') await disclosure.click();
  await tab.waitForTimeout(500);
  const fileNode = tab.locator('.file-tree-node', { hasText: 'open-me.md' }).first();
  if (await fileNode.count()) {
    await fileNode.click();
    await tab.locator('.workspace-tab.file-tab.active').waitFor();
    console.log('file tabs before delete:', await tab.locator('.workspace-tab').allTextContents());
    const del = await api('/api/files/delete', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'open-me.md' }) });
    console.log('delete file status:', del.status, JSON.stringify(del.body));
    await tab.waitForTimeout(800);
    // Trigger focus refresh / files refresh through the actual Refresh button.
    await tab.locator('#refreshWorkspaceBtn').click();
    await tab.waitForFunction(() => !Array.from(document.querySelectorAll('.workspace-tab')).some(node => node.textContent?.includes('open-me.md')), null, { timeout: 15000 });
    const afterFile = await tab.evaluate(() => ({
      tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
      activeTab: document.querySelector('.workspace-tab.active')?.textContent?.trim() || null,
      fileSurface: Boolean(document.querySelector('.file-surface')),
      empty: document.querySelector('.workspace-no-tabs')?.classList.contains('hidden') === false,
      toast: Array.from(document.querySelectorAll('.toast')).map(n => n.textContent?.trim()),
      text: document.body.innerText.slice(0, 300),
    }));
    console.log('after file delete:', JSON.stringify(afterFile));
assert('deleting an open file closes its tab without a 404 loop', !afterFile.tabs.some(text => text?.includes('open-me.md')) && afterFile.activeTab?.includes('B') === true, JSON.stringify(afterFile));
    await tab.waitForFunction(() => !document.querySelector('#refreshWorkspaceBtn')?.disabled, null, { timeout: 15000 });
    console.log('page errors after file delete:', pageErrors);
    console.log('console errors after file delete:', consoleErrors.slice(-10));
  } else console.log('file node not found');
}

// Delete the doc while its page tab is open.
current = (await api('/api/docs/' + doc.id)).body.doc;
const docDel = await api('/api/docs/' + doc.id, { method: 'DELETE' });
console.log('delete doc status:', docDel.status, JSON.stringify(docDel.body));
await tab.waitForTimeout(1200);
const afterDoc = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  activeTab: document.querySelector('.workspace-tab.active')?.textContent?.trim() || null,
  empty: document.querySelector('.workspace-no-tabs')?.classList.contains('hidden') === false,
  toast: Array.from(document.querySelectorAll('.toast')).map(n => n.textContent?.trim()),
  text: document.body.innerText.slice(0, 300),
}));
console.log('after doc delete:', JSON.stringify(afterDoc));
assert('deleting the active document closes its tabs and opens another document', afterDoc.tabs.length === 1 && afterDoc.tabs[0]?.includes('Welcome') && !afterDoc.tabs.some(text => text?.includes('A') || text?.includes('B')), JSON.stringify(afterDoc));
assert('no browser page errors during deletion', pageErrors.length === 0 && consoleErrors.length === 0, pageErrors.concat(consoleErrors).join('; '));
console.log('page errors after doc delete:', pageErrors);
console.log('console errors after doc delete:', consoleErrors.slice(-15));
const health = await fetch(base + '/api/health').then(r => r.status).catch(e => String(e));
console.log('server health after deletes:', health);
console.log('server stderr tail:', output.slice(-1000));
await tab.screenshot({ path: 'plan/HCANVAS_FIXES_05Dec2026/delete-open-tab.png' });
console.log('Hcanvas delete open tabs E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
