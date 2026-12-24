import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';

const root = process.cwd();
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-pack-e2e-'));
const outDir = path.join(root, 'plan', 'acceptance', 'hcanvas');
await mkdir(outDir, { recursive: true });
const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
const base = server.url.replace(/\/$/, '');
const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
let browser;
try {
  const state = await (await fetch(base + '/api/state', { headers })).json();
  const docId = state.active.docId;
  const current = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const pageId = current.pages.find(page => page.mode === 'infinite').id;
  const blocks = [
    { id: 'frame_root', type: 'shape', shape: 'frame', name: 'Optical arrow group', x: 100, y: 100, w: 300, h: 320, z: 0, frameId: null, style: { fill: 'transparent', frameChrome: 'hidden' } },
    { id: 'frame_nested', type: 'shape', shape: 'frame', name: 'Arrow module', x: 120, y: 140, w: 300, h: 320, z: 1, frameId: 'frame_root', style: { fill: 'transparent', frameChrome: 'hidden' } },
    { id: 'block_label', type: 'svg', name: '606 nm', x: 150, y: 180, w: 80, h: 60, z: 10, frameId: 'frame_nested', data: { title: '606 nm', background: 'transparent', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60" fill="#ffffff" stroke="#111111" stroke-width="2"/><text data-field="label" data-field-label="Text" data-field-kind="text" x="8" y="32" fill="#111111">606 nm</text></svg>' } },
  ];
  const applyResponse = await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: current.revision, actor: 'e2e', ops: blocks.map(block => ({ op: 'add_block', pageId, block })) }) });
  const applied = await applyResponse.json();
  await fetch(base + '/api/context/activate', { method: 'POST', headers, body: JSON.stringify({ docId, pageId }) });

  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?token=' + encodeURIComponent(server.token), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  await page.locator('#layersTab').click();
  await page.locator('[data-layer-block="frame_root"]').click();
  await page.locator('#inspectorTab').click();
  await page.waitForTimeout(300);
  await page.locator('#componentPackExportBtn').waitFor();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#componentPackExportBtn').click();
  const download = await downloadPromise;
  const packPath = path.join(outDir, 'exported-group.hcanvas-pack');
  await download.saveAs(packPath);
  const pack = JSON.parse(await readFile(packPath, 'utf8'));
  if (pack.components[0].kind !== 'group') throw new Error('Expected group export');
  if (pack.components[0].children.length !== 2) throw new Error('Expected nested frame and SVG child');
  if (pack.components[0].children[0].frameId !== 'frame_root') throw new Error('Nested frame link lost on export');

  await page.keyboard.press('Escape');
  await page.locator('#componentsTab').click();
  await page.locator('#importComponentPackPanelBtn').click();
  await page.locator('#componentPackPanelFileInput').setInputFiles(packPath);
  await page.waitForFunction(() => document.querySelector('.block-wrap.selected .block-frame-label')?.textContent?.includes('Optical arrow group'), null, { timeout: 10000 });
  const afterImport = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const frames = afterImport.pages.find(page => page.id === pageId).blocks.filter(block => block.shape === 'frame' && block.name === 'Optical arrow group');
  if (frames.length !== 2) throw new Error('Expected a second independent component instance, got ' + frames.length);
  const importedRoot = frames.find(frame => frame.id !== 'frame_root');
  if (!importedRoot?.data?.component?.version) throw new Error('Imported component metadata missing');
  await page.screenshot({ path: path.join(outDir, 'component-pack-imported.png') });

  await page.keyboard.press('Escape');
  await page.locator('#toolRail [data-block="svg"]').click();
  await page.locator('.svg-preset-flyout').waitFor();
  const presetDownloadPromise = page.waitForEvent('download');
  await page.locator('[data-svg-preset-export="builtin:arrow"]').click();
  const presetDownload = await presetDownloadPromise;
  const presetPath = path.join(outDir, 'builtin-arrow.hcanvas-pack');
  await presetDownload.saveAs(presetPath);
  const presetPack = JSON.parse(await readFile(presetPath, 'utf8'));
  if (presetPack.id !== 'builtin/arrow') throw new Error('Preset migration did not produce builtin/arrow');
  if (errors.length) throw new Error(errors.join('; '));
  console.log(JSON.stringify({ ok: true, packPath, presetPath, importedRoot: importedRoot.id, frameCount: frames.length }));
} finally {
  await browser?.close().catch(() => undefined);
  await server.close().catch(() => undefined);
  await rm(workspace, { recursive: true, force: true });
}
