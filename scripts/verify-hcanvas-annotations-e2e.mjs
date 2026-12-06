
import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47037;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-annotations-'));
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
    for (const line of output.split(/\r?\n/)) { try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {} }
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
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Annotations', preset: { id: 'infinite', title: 'Main page', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const secondPage = 'page_annotation_second';
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [{ op: 'add_page', page: { id: secondPage, name: 'Second page', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }] }) });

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
await tab.waitForTimeout(450);
await tab.locator('[data-tab="annotations"]').click();
await tab.waitForTimeout(300);
await tab.locator('[data-annotation-text]').fill('Please tighten the whole document wording.');
await tab.locator('[data-annotation-add]').click();
await tab.waitForTimeout(500);
assert('whole-document annotation appears in the panel', await tab.locator('.annotation-card').getByText('Please tighten the whole document wording.').count() === 1 && await tab.locator('.annotation-card .annotation-target').getByText('Whole document').count() === 1);
const afterFirst = (await api('/api/docs/' + doc.id)).body.doc;
assert('annotation is persisted in the document', afterFirst.annotations?.length === 1 && afterFirst.annotations[0].target.kind === 'document');
await tab.locator('[data-annotation-text]').fill('Use the second page for the summary.');
await tab.locator('[data-annotation-target]').selectOption(secondPage);
await tab.locator('[data-annotation-add]').click();
await tab.waitForTimeout(500);
const afterSecond = (await api('/api/docs/' + doc.id)).body.doc;
assert('page-target annotation stores its page', afterSecond.annotations?.length === 2 && afterSecond.annotations.some(item => item.target.kind === 'page' && item.target.pageId === secondPage), JSON.stringify(afterSecond.annotations));
assert('annotation badge counts open notes', await tab.locator('#annotationCount').innerText() === '2');
const outline = spawnSync(process.execPath, ['bin/hcanvas.js', 'read', doc.id, '--format', 'outline', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
assert('Agent CLI outline exposes open annotations', outline.status === 0 && String(outline.stdout).includes('## Open annotations') && String(outline.stdout).includes('Please tighten the whole document wording.'), String(outline.stderr || outline.stdout).slice(-500));
const firstId = afterSecond.annotations[0].id;
await tab.locator('[data-annotation-resolve="' + firstId + '"]').click();
await tab.waitForTimeout(500);
const afterResolve = (await api('/api/docs/' + doc.id)).body.doc;
assert('annotation can be resolved', afterResolve.annotations.find(item => item.id === firstId)?.status === 'resolved' && await tab.locator('#annotationCount').innerText() === '1');
await tab.locator('[data-annotation-toggle-resolved]').click();
await tab.waitForTimeout(200);
assert('resolved annotations remain reviewable', await tab.locator('.annotation-card.is-resolved').count() === 1);
assert('no browser page errors in annotations flow', pageErrors.length === 0, pageErrors.join('; '));
console.log('Hcanvas annotations E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
