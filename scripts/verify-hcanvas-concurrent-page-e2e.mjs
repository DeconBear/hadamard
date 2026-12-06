
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const root = process.cwd();
const port = 47040;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-concurrency-'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
  cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let out = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('timeout ' + out)), 20000);
  server.stdout.on('data', chunk => { out += String(chunk); for (const line of out.split(String.fromCharCode(10))) { try { const value = JSON.parse(line.trim()); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {} } });
  server.stderr.on('data', chunk => { out += String(chunk); });
  server.once('error', reject);
});
const base = info.url.replace(/\/$/, '');
const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
const api = async (route, init = {}) => { const response = await fetch(base + route, { ...init, headers: { ...headers, ...(init.headers || {}) } }); return { status: response.status, body: await response.json() }; };
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Concurrency', preset: { id: 'blank', title: 'Blank', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const nb = (text) => ({ version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [{ id: 'cell_md', kind: 'markdown', source: text }] });
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [
  { op: 'add_page', page: { id: 'page_nb', name: 'Notebook', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: nb('# ORIGINAL') } } },
  { op: 'add_page', page: { id: 'page_other', name: 'Other', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } },
] }) });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.goto(base, { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(700);
await page.locator('[data-sidebar-target="canvases"]').click();
await page.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await page.waitForTimeout(500);
await page.locator('[data-sidebar-target="pages"]').click();
await page.locator('.page-item[data-page-id="page_nb"] .page-open').click();
await page.locator('[data-nb-cell="cell_md"]').waitFor();
await page.waitForTimeout(500);
const file = path.join(workspace, 'docs', doc.id + '.json');
const raw = JSON.parse(await readFile(file, 'utf8'));
const stored = raw.pages.find(p => p.id === 'page_nb');
stored.extension.data = nb('# EXTERNAL');
await writeFile(file, JSON.stringify(raw, null, 2), 'utf8');
await page.locator('.page-item[data-page-id="page_other"] .page-open').click();
await page.waitForTimeout(800);
const after = (await api('/api/docs/' + doc.id)).body.doc;
const source = after.pages.find(p => p.id === 'page_nb').extension.data.cells[0].source;
console.log(JSON.stringify({ source, revision: after.revision, errors }));
if (source !== '# EXTERNAL') throw new Error('stale Notebook save overwrote the direct file write');
console.log('Hcanvas concurrent page E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
