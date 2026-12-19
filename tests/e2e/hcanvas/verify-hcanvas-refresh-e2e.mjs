
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47029;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-refresh-'));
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
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Refresh target', preset: { id: 'infinite', title: 'A', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const pageAId = doc.pages[0].id;
const pageB = { id: 'page_refresh_b', name: 'B', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] };
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [{ op: 'add_page', page: pageB }] }) });
await api('/api/files/create', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'refresh-me.md', kind: 'file' }) });
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'refresh-me.md', content: '# Refresh me\n\nold body\n' }) });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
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
await tab.locator('.artboard').waitFor();

// External page rename must be visible after the top Refresh button.
let current = (await api('/api/docs/' + doc.id)).body.doc;
let result = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: current.revision, actor: 'refresh-test', ops: [{ op: 'update_page', pageId: pageAId, patch: { name: 'A refreshed' } }] }) });
assert('external page rename applies', result.status === 200, JSON.stringify(result.body).slice(0, 300));
await tab.locator('#refreshWorkspaceBtn').click();
await tab.waitForTimeout(1000);
assert('canvas refresh shows the external page rename', await tab.locator('.page-item[data-page-id="' + pageAId + '"]').innerText().then(text => text.includes('A refreshed')) && await tab.locator('.workspace-tab.active').innerText().then(text => text.includes('A refreshed')));

// External deletion of the active page must be reflected by Refresh.
current = (await api('/api/docs/' + doc.id)).body.doc;
result = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: current.revision, actor: 'refresh-test', ops: [{ op: 'delete_page', pageId: pageAId }] }) });
assert('external page delete applies', result.status === 200, JSON.stringify(result.body).slice(0, 300));
await tab.locator('#refreshWorkspaceBtn').click();
await tab.waitForTimeout(1000);
const afterPageDelete = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  activePage: document.querySelector('.page-item.active')?.getAttribute('data-page-id') || null,
  pages: Array.from(document.querySelectorAll('.page-item')).map(n => n.getAttribute('data-page-id')),
}));
assert('canvas refresh removes the deleted active page and selects B', afterPageDelete.activePage === 'page_refresh_b' && afterPageDelete.tabs.length === 1 && afterPageDelete.tabs[0]?.includes('B'), JSON.stringify(afterPageDelete));

// File tab refresh must pick up external content without losing the active tab.
await tab.locator('[data-sidebar-target="files"]').click();
await tab.waitForTimeout(300);
const rootHead = tab.locator('.file-tree-root-head').first();
const disclosure = rootHead.locator('.file-tree-disclosure');
if (await disclosure.textContent() === '▸') await disclosure.click();
await tab.waitForTimeout(500);
await tab.locator('.file-tree-node', { hasText: 'refresh-me.md' }).first().click();
await tab.locator('.file-markdown-view, .file-surface').first().waitFor();
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'refresh-me.md', content: '# Refresh me\n\nnew body\n' }) });
await tab.locator('#refreshWorkspaceBtn').click();
await tab.waitForTimeout(1000);
const afterFileRefresh = await tab.evaluate(() => {
  const surface = document.querySelector('.file-surface');
  const frame = surface?.querySelector('iframe');
  const frameText = frame?.contentDocument?.body?.innerText || '';
  return {
    tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
    activeTab: document.querySelector('.workspace-tab.active')?.textContent?.trim() || null,
    text: document.body.innerText,
    surfaceText: surface?.textContent || '',
    frameText,
  };
});
assert('file refresh keeps the tab and reloads the external body', afterFileRefresh.activeTab?.includes('refresh-me.md') === true && (afterFileRefresh.text.includes('new body') || afterFileRefresh.frameText.includes('new body') || afterFileRefresh.surfaceText.includes('new body')), JSON.stringify({ activeTab: afterFileRefresh.activeTab, hasNew: afterFileRefresh.text.includes('new body'), frameHasNew: afterFileRefresh.frameText.includes('new body'), surfaceHasNew: afterFileRefresh.surfaceText.includes('new body') }));

// External file deletion must close the clean file tab during Refresh.
const del = await api('/api/files/delete', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'refresh-me.md' }) });
assert('external file delete succeeds', del.status === 200, JSON.stringify(del.body));
await tab.locator('#refreshWorkspaceBtn').click();
await tab.waitForFunction(() => !document.querySelector('#refreshWorkspaceBtn')?.disabled && !Array.from(document.querySelectorAll('.workspace-tab')).some(node => node.textContent?.includes('refresh-me.md')), null, { timeout: 15000 });
const afterFileDelete = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  activeTab: document.querySelector('.workspace-tab.active')?.textContent?.trim() || null,
}));
assert('file refresh closes the deleted clean tab', !afterFileDelete.tabs.some(text => text?.includes('refresh-me.md')) && afterFileDelete.activeTab?.includes('B') === true, JSON.stringify(afterFileDelete));

assert('no browser page errors during refresh flow', pageErrors.length === 0 && consoleErrors.length === 0, pageErrors.concat(consoleErrors).join('; '));
console.log('Hcanvas document refresh E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
