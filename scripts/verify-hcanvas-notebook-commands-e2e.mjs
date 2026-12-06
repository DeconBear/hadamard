
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47024;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-commands-'));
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
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Commands', preset: { id: 'infinite', title: 'Figures', mode: 'infinite', width: 1200, height: 800, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const cells = [{ id: 'md_commands', kind: 'markdown', source: '# Commands\n\nStart paragraph.' }];
const pageData = { id: 'page_commands', name: 'Commands', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells } } };
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page: pageData }] }) });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const errors = [];
tab.on('pageerror', error => errors.push(error.message));
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1200);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(250);
await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await tab.waitForTimeout(600);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="page_commands"] .page-open').click();
await tab.locator('[data-nb-cell="md_commands"]').waitFor();
const view = tab.locator('[data-nb-markdown-view]').first();
const appendBlank = async () => {
  await view.evaluate(element => { const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); element.appendChild(paragraph); element.dispatchEvent(new Event('input', { bubbles: true })); });
  return view.locator('p').last();
};
const openPlus = async () => {
  const blank = await appendBlank();
  await blank.hover();
  await tab.locator('.nb-block-insert-plus:visible').click();
  await tab.locator('.nb-block-insert-menu').waitFor();
};
await openPlus();
const plusBlocks = await tab.locator('[data-insert-block]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-insert-block')));
const plusFigures = await tab.locator('[data-insert-figure]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-insert-figure')));
assert('plus menu exposes the full block command set', ['h3', 'divider', 'link', 'highlight', 'formula', 'note', 'table', 'task'].every(id => plusBlocks.includes(id)), plusBlocks.join(','));
assert('plus menu exposes SVG, HTML and Canvas figures', ['svg', 'html', 'canvas'].every(id => plusFigures.includes(id)), plusFigures.join(','));
await tab.keyboard.press('Escape');
const slashBlock = await appendBlank();
await slashBlock.click();
await tab.keyboard.type('/');
await tab.locator('.hc-slash-menu').waitFor();
const slashCommands = await tab.locator('[data-command]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-command')));
const slashBlocks = slashCommands.filter(id => !id.startsWith('figure:') && !id.startsWith('runnable:'));
const slashFigures = slashCommands.filter(id => id.startsWith('figure:')).map(id => id.slice('figure:'.length));
assert('slash menu and plus menu share every block command in the same order', JSON.stringify(plusBlocks) === JSON.stringify(slashBlocks), JSON.stringify({ plusBlocks, slashBlocks }));
assert('slash menu and plus menu share every Figure command', JSON.stringify(plusFigures) === JSON.stringify(slashFigures), JSON.stringify({ plusFigures, slashFigures }));
assert('slash menu includes Canvas drawing', slashCommands.includes('figure:canvas'), slashCommands.join(','));
await tab.keyboard.press('Escape');
await openPlus();
await tab.locator('[data-insert-block="h3"]').click();
await tab.keyboard.type('Plus heading');
await view.locator('h3', { hasText: 'Plus heading' }).waitFor();
assert('plus H3 inserts a heading', true);
await openPlus();
await tab.locator('[data-insert-block="formula"]').click();
await tab.locator('.nb-formula-popover').waitFor();
assert('plus Formula opens the shared formula editor', true);
await tab.keyboard.press('Escape');
const slashCanvasBlock = await appendBlank();
await slashCanvasBlock.click();
await tab.keyboard.type('/canvas');
await tab.locator('.hc-slash-menu').waitFor();
assert('typing /canvas filters to the Canvas drawing command', await tab.locator('.hc-slash-item.active').getAttribute('data-command') === 'figure:canvas');
await tab.keyboard.press('Enter');
await tab.locator('.canvas-figure-draft').waitFor();
assert('slash Canvas drawing starts the same Notebook canvas handoff', true);
await tab.locator('[data-canvas-figure-cancel]').click();
await tab.locator('.canvas-figure-draft').waitFor({ state: 'detached' });
await tab.locator('[data-nb-markdown-view]').first().waitFor();
assert('no browser page errors', errors.length === 0, errors.join('; '));
console.log('Hcanvas unified Notebook command E2E passed');
await browser.close();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
server.kill();
