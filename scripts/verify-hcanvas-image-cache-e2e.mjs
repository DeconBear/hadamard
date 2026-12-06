
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47035;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-image-cache-e2e-'));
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
const bytes = await readFile(path.join(root, 'assets', 'hcanvas-icon.png'));
const uploaded = await api('/api/assets', { method: 'POST', body: JSON.stringify({ name: 'cache.png', mime: 'image/png', data: bytes.toString('base64') }) });
const assetUrl = uploaded.body.asset.url;
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Image cache', preset: { id: 'infinite', title: 'Image A', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const pageA = doc.pages[0].id;
const pageB = 'page_image_cache_e2e_b';
await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, ops: [
  { op: 'add_page', page: { id: pageB, name: 'Image B', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } },
  { op: 'add_block', pageId: pageA, block: { id: 'block_image_cache_e2e', type: 'image', x: 100, y: 100, w: 400, h: 300, z: 1, src: assetUrl, alt: 'Cache image' } },
  { op: 'add_block', pageId: pageA, block: { id: 'block_markdown_image_cache_e2e', type: 'markdown', x: 100, y: 440, w: 400, h: 240, z: 2, markdown: '![Markdown cache](' + assetUrl + ')' } },
] }) });

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const pageErrors = [];
let assetRequests = 0;
tab.on('pageerror', error => pageErrors.push(error.message));
tab.on('request', request => { if (request.url().includes('/api/assets/raw/')) assetRequests += 1; });
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1000);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(250);
await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await tab.waitForTimeout(400);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(250);
await tab.locator('.page-item[data-page-id="' + pageA + '"] .page-open').click();
await tab.locator('.artboard img').first().waitFor();
await tab.waitForTimeout(1000);
const initial = await tab.locator('.artboard img').evaluateAll(images => images.map((img, index) => {
  img.dataset.cacheProbe = 'stable-image-element-' + index;
  return { src: img.src, complete: img.complete, width: img.naturalWidth };
}));
assert('image and Markdown images are loaded', initial.length === 2 && initial.every(image => image.complete && image.width === 1024), JSON.stringify(initial));
await tab.locator('.asset-row').evaluateAll(nodes => nodes.forEach(node => node.remove()));
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(150);
await tab.locator('.page-item[data-page-id="' + pageB + '"] .page-open').click();
await tab.waitForTimeout(450);
await tab.locator('[data-sidebar-target="pages"]').click();
await tab.waitForTimeout(150);
await tab.locator('.page-item[data-page-id="' + pageA + '"] .page-open').click();
await tab.waitForTimeout(450);
assetRequests = 0;
for (let index = 0; index < 3; index += 1) {
  await tab.locator('[data-sidebar-target="pages"]').click();
  await tab.waitForTimeout(150);
  await tab.locator('.page-item[data-page-id="' + pageB + '"] .page-open').click();
  await tab.waitForTimeout(450);
  await tab.locator('[data-sidebar-target="pages"]').click();
  await tab.waitForTimeout(150);
  await tab.locator('.page-item[data-page-id="' + pageA + '"] .page-open').click();
  await tab.waitForTimeout(450);
}
const after = await tab.locator('.artboard img').evaluateAll(images => images.map(img => ({ probe: img.dataset.cacheProbe || null, complete: img.complete, width: img.naturalWidth })));
assert('page switching does not refetch the image element', assetRequests === 0, String(assetRequests));
assert('decoded Image and Markdown image elements survive page switching', after.length === 2 && after.every((image, index) => image.probe === 'stable-image-element-' + index && image.complete && image.width === 1024), JSON.stringify(after));
assert('asset responses are declared immutable', await tab.evaluate(async url => {
  const response = await fetch(url, { cache: 'no-store' });
  return (response.headers.get('cache-control') || '').includes('immutable');
}, initial[0].src));
assert('no browser page errors during image page switches', pageErrors.length === 0, pageErrors.join('; '));
console.log('Hcanvas image page cache E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
