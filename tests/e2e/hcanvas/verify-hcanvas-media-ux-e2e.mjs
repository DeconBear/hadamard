
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47023;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-media-ux-'));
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
const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
const api = async (pathname, init = {}) => {
  const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  return { status: response.status, body: await response.json() };
};
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + ': ' + detail);
};
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><rect width="320" height="180" fill="#dbeafe"/><text x="30" y="95" font-size="24" fill="#1e3a8a">SVG figure</text></svg>';
const svgAsset = (await api('/api/assets', { method: 'POST', body: JSON.stringify({ name: 'diagram.svg', mime: 'image/svg+xml', data: Buffer.from(svg).toString('base64') }) })).body.asset;
const outputSvg = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
const SAMPLE_VIDEO_BASE64 = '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';
const videoData = 'data:video/mp4;base64,' + SAMPLE_VIDEO_BASE64;
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Media UX', preset: { id: 'infinite', title: 'Figures', mode: 'infinite', width: 1200, height: 800, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const cells = [
  { id: 'md_media', kind: 'markdown', source: '# Media\n\n![Diagram](' + svgAsset.url + ')\n\nText after the diagram.' },
  { id: 'out_media', kind: 'code', source: 'print("media")', language: 'python', kernelId: 'python', executable: true, outputs: [
    { id: 'out_image', kind: 'image', mime: 'image/svg+xml', url: outputSvg, alt: 'Generated image' },
    { id: 'out_video', kind: 'video', mime: 'video/mp4', url: videoData, alt: 'Generated video' },
  ] },
];
const pageData = { id: 'page_media', name: 'Media', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells } } };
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
await tab.locator('.page-item[data-page-id="page_media"] .page-open').click();
await tab.locator('[data-nb-cell="md_media"]').waitFor();
const image = tab.locator('[data-nb-cell="md_media"] img').first();
await image.hover();
const sourceButton = tab.locator('.nb-media-source-btn');
await sourceButton.waitFor({ state: 'visible' });
assert('SVG image exposes a top-right source button', await sourceButton.isVisible());
await sourceButton.click();
const panel = tab.locator('.nb-media-source-panel');
await panel.waitFor();
await tab.waitForFunction(() => document.querySelector('.nb-media-source-panel textarea')?.value.includes('<svg'), undefined, { timeout: 10000 });
assert('SVG source panel shows source without the image URL popover', (await panel.locator('textarea').inputValue()).includes('<svg') && await tab.locator('.nb-image-popover').count() === 0);
await panel.locator('textarea').fill(svg.replace('SVG figure', 'SVG figure edited'));
const oldSrc = await image.getAttribute('src');
await panel.locator('[data-media-source-save]').click();
await panel.waitFor({ state: 'detached' });
await tab.waitForFunction(src => document.querySelector('[data-nb-cell="md_media"] img')?.getAttribute('src') !== src, oldSrc);
const newSrc = await image.getAttribute('src');
const editedSvg = await (await fetch(new URL(newSrc, base))).text();
assert('SVG source save replaces the image asset', editedSvg.includes('SVG figure edited') && newSrc !== oldSrc);

await image.hover();
const handle = tab.locator('.nb-media-resize');
await handle.waitFor({ state: 'visible' });
const box = await handle.boundingBox();
await tab.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await tab.mouse.down();
await tab.mouse.move(box.x + box.width / 2 + 70, box.y + box.height / 2, { steps: 5 });
await tab.mouse.up();
const imageWidth = await image.getAttribute('width');
assert('SVG image can be resized by dragging', Number(imageWidth) > 100, String(imageWidth));
await tab.waitForTimeout(1000);
const savedMarkdown = (await api('/api/docs/' + doc.id)).body.doc.pages.find(page => page.id === 'page_media').extension.data.cells.find(cell => cell.id === 'md_media').source;
assert('SVG resize persists to Markdown width', savedMarkdown.includes('width="' + imageWidth + '"'), savedMarkdown);

const outputImage = tab.locator('.nb-output img.exec-out-image').first();
await outputImage.hover();
await handle.waitFor({ state: 'visible' });
const imageHandleBox = await handle.boundingBox();
await tab.mouse.move(imageHandleBox.x + imageHandleBox.width / 2, imageHandleBox.y + imageHandleBox.height / 2);
await tab.mouse.down();
await tab.mouse.move(imageHandleBox.x + imageHandleBox.width / 2 + 60, imageHandleBox.y + imageHandleBox.height / 2, { steps: 5 });
await tab.mouse.up();
const outputImageWidth = await outputImage.getAttribute('width');
assert('Python image output can be resized by dragging', Number(outputImageWidth) > 40, String(outputImageWidth));

const video = tab.locator('.nb-output video.exec-out-video').first();
await video.hover();
await handle.waitFor({ state: 'visible' });
const videoHandleBox = await handle.boundingBox();
await tab.mouse.move(videoHandleBox.x + videoHandleBox.width / 2, videoHandleBox.y + videoHandleBox.height / 2);
await tab.mouse.down();
await tab.mouse.move(videoHandleBox.x + videoHandleBox.width / 2 + 50, videoHandleBox.y + videoHandleBox.height / 2, { steps: 5 });
await tab.mouse.up();
const videoWidth = await video.getAttribute('width');
assert('Python video output can be resized by dragging', Number(videoWidth) > 40, String(videoWidth));
await tab.waitForTimeout(1000);
const savedOutputs = (await api('/api/docs/' + doc.id)).body.doc.pages.find(page => page.id === 'page_media').extension.data.cells.find(cell => cell.id === 'out_media').outputs;
assert('Output image and video sizes persist', Number(savedOutputs.find(output => output.id === 'out_image')?.width) > 40 && Number(savedOutputs.find(output => output.id === 'out_video')?.width) > 40, JSON.stringify(savedOutputs.map(output => ({ id: output.id, width: output.width }))));
assert('no browser page errors', errors.length === 0, errors.join('; '));
console.log('Hcanvas media chrome and SVG source E2E passed');
await browser.close();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
server.kill();
