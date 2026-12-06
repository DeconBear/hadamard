
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const root = process.cwd();
const port = 47028;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-delete-kernel-'));
await mkdir(path.join(workspace, 'extensions'), { recursive: true });
await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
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
await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trust: 'trusted' }) });
await api('/api/extensions/trust', { method: 'POST', body: JSON.stringify({ id: 'com.hadamard.examples.python-kernel', trusted: true }) });
const fence = String.fromCharCode(96, 96, 96);
const content = [
  '---',
  'hcanvas: notebook',
  'version: 1',
  'title: Kernel delete',
  'kernel: python',
  '---',
  '',
  '# Kernel delete',
  '',
  fence + 'python hc-cell=nbcell_kernel_delete exec',
  'print("kernel-delete-ready")',
  fence,
  '',
].join('\n');
await api('/api/files/create', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'delete-kernel.hnb.md', kind: 'file' }) });
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'delete-kernel.hnb.md', content }) });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const pageErrors = [];
tab.on('pageerror', error => pageErrors.push(error.message));
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1000);
await tab.locator('[data-sidebar-target="files"]').click();
await tab.waitForTimeout(300);
const rootHead = tab.locator('.file-tree-root-head').first();
const disclosure = rootHead.locator('.file-tree-disclosure');
if (await disclosure.textContent() === '▸') await disclosure.click();
await tab.waitForTimeout(500);
await tab.locator('.file-tree-node', { hasText: 'delete-kernel.hnb.md' }).first().click();
await tab.locator('.notebook-view').waitFor({ timeout: 15000 });
await tab.waitForTimeout(2500);
const runtimeBefore = await api('/api/runtime');
const kernelsBefore = runtimeBefore.body.kernels || [];
console.log('kernel before delete:', JSON.stringify(kernelsBefore.map(k => ({ id: k.sessionId, state: k.state, scope: k.scope }))));
assert('Notebook file prewarms a kernel session', kernelsBefore.length > 0);
const del = await api('/api/files/delete', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'delete-kernel.hnb.md' }) });
assert('Agent-style file delete succeeds', del.status === 200, JSON.stringify(del.body));
await tab.waitForTimeout(6500);
const after = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  view: Boolean(document.querySelector('.notebook-host, .notebook-view')),
  toast: Array.from(document.querySelectorAll('.toast')).map(n => n.textContent?.trim()),
}));
console.log('after file delete:', JSON.stringify(after));
const runtimeAfter = await api('/api/runtime');
const kernelsAfter = runtimeAfter.body.kernels || [];
console.log('kernel after delete:', JSON.stringify(kernelsAfter.map(k => ({ id: k.sessionId, state: k.state }))));
assert('deleted Notebook tab is closed', !after.tabs.some(text => text?.includes('delete-kernel')));
assert('deleting a Notebook file stops its kernel', kernelsAfter.length === 0, JSON.stringify(kernelsAfter));
assert('no browser page errors', pageErrors.length === 0, pageErrors.join('; '));

// --- Notebook page deletion ---
const pageDocCreated = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Kernel page delete', preset: { id: 'infinite', title: 'Fallback', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const pageDoc = pageDocCreated.body.doc;
const notebookPage = {
  id: 'page_nb_delete', name: 'Kernel page', mode: 'extension', width: 1280, height: 820, background: '#fff',
  extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [{ id: 'nbcell_page_delete', kind: 'code', source: 'print("page-ready")', language: 'python', kernelId: 'python', executable: true, outputs: [] }] } },
};
let pageDocCurrent = (await api('/api/docs/' + pageDoc.id)).body.doc;
const added = await api('/api/docs/' + pageDoc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: pageDocCurrent.revision, ops: [{ op: 'add_page', page: notebookPage }] }) });
assert('Notebook page fixture is ready', added.status === 200, JSON.stringify(added.body).slice(0, 300));
await tab.locator('#refreshWorkspaceBtn').click();
await tab.waitForTimeout(600);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(300);
await tab.locator('#docsList .doc-item[data-doc-id="' + pageDoc.id + '"]').waitFor({ timeout: 5000 });
await tab.locator('#docsList .doc-item[data-doc-id="' + pageDoc.id + '"]').click();
await tab.waitForTimeout(500);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(300);
await tab.locator('.page-item[data-page-id="page_nb_delete"] .page-open').click();
await tab.locator('.notebook-view').waitFor({ timeout: 15000 });
await tab.waitForTimeout(2500);
const pageRuntimeBefore = await api('/api/runtime');
const pageKernelsBefore = pageRuntimeBefore.body.kernels || [];
console.log('page kernel before delete:', JSON.stringify(pageKernelsBefore.map(k => ({ id: k.sessionId, scope: k.scope }))));
assert('Notebook page prewarms a kernel session', pageKernelsBefore.length > 0);
pageDocCurrent = (await api('/api/docs/' + pageDoc.id)).body.doc;
const pageDelete = await api('/api/docs/' + pageDoc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: pageDocCurrent.revision, ops: [{ op: 'delete_page', pageId: 'page_nb_delete' }] }) });
assert('Agent-style page delete succeeds', pageDelete.status === 200, JSON.stringify(pageDelete.body).slice(0, 300));
await tab.waitForTimeout(2500);
const pageAfter = await tab.evaluate(() => ({
  tabs: Array.from(document.querySelectorAll('.workspace-tab')).map(n => n.textContent?.trim()),
  activePage: document.querySelector('.page-item.active')?.getAttribute('data-page-id') || null,
  view: Boolean(document.querySelector('.notebook-host, .notebook-view')),
}));
console.log('after page delete:', JSON.stringify(pageAfter));
const pageRuntimeAfter = await api('/api/runtime');
const pageKernelsAfter = pageRuntimeAfter.body.kernels || [];
console.log('page kernel after delete:', JSON.stringify(pageKernelsAfter.map(k => ({ id: k.sessionId, scope: k.scope }))));
assert('deleted Notebook page tab is closed', !pageAfter.tabs.some(text => text?.includes('Kernel page')) && pageAfter.view === false);
assert('deleting a Notebook page stops its kernel', pageKernelsAfter.length === 0, JSON.stringify(pageKernelsAfter));

console.log('Notebook deletion kernel cleanup E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
