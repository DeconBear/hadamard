import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';

const root = process.cwd();
const temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-component-library-e2e-'));
const previousConfig = process.env.HCANVAS_CONFIG_HOME;
process.env.HCANVAS_CONFIG_HOME = path.join(temp, 'user-config');
const workspace = path.join(temp, 'workspace');
const outDir = path.join(root, 'plan', 'acceptance', 'hcanvas');
await mkdir(outDir, { recursive: true });
let browser;
let server;
try {
  server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
  const base = server.url.replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
  const state = await (await fetch(base + '/api/state', { headers })).json();
  const docId = state.active.docId;
  const current = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const pageId = current.pages.find(page => page.mode === 'infinite').id;
  const blocks = [
    { id: 'frame_root', type: 'shape', shape: 'frame', name: 'Panel group', x: 100, y: 100, w: 300, h: 220, z: 0, frameId: null, style: { fill: 'transparent', frameChrome: 'hidden' } },
    {
      id: 'svg_label', type: 'svg', name: 'Label', x: 130, y: 140, w: 160, h: 60, z: 10, frameId: 'frame_root',
      data: { title: 'Label', background: 'transparent', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 60"><rect data-field="fill" data-field-label="Fill" data-field-kind="color" data-field-attr="fill" width="160" height="60" fill="#e8eefc"/><text data-field="label" data-field-label="Label" data-field-kind="text" x="12" y="36" fill="#111111">Alpha</text></svg>' },
    },
  ];
  await (await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: current.revision, actor: 'e2e', ops: blocks.map(block => ({ op: 'add_block', pageId, block })) }) })).json();
  await fetch(base + '/api/context/activate', { method: 'POST', headers, body: JSON.stringify({ docId, pageId }) });
  const readDoc = async () => (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const readLibrary = async () => (await (await fetch(base + '/api/component-library', { headers })).json());

  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(candidates.find(candidate => existsSync(candidate)) ? { executablePath: candidates.find(candidate => existsSync(candidate)) } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?token=' + encodeURIComponent(server.token), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  await page.locator('#componentsTab').click();
  await page.locator('.component-row[data-component-id="frame_root"] .component-main').click();
  await page.locator('#componentsTab').click();
  await page.locator('#saveComponentLibraryBtn').click();
  await page.locator('#librarySaveName').fill('Library Panel');
  await page.locator('#librarySaveConfirm').click();
  await page.locator('#componentLibrarySaveForm').waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  let library = await readLibrary();
  if (library.project.length !== 1 || library.project[0].name !== 'Library Panel') throw new Error('Saving selection to project library failed: ' + JSON.stringify(library));
  const entryId = library.project[0].id;

  await page.locator('[data-components-view="library"]').click();
  await page.locator('.component-library-entry').first().waitFor();
  if (await page.locator('#generateComponentWithHadamardBtn').count() !== 0) throw new Error('Hadamard AI entry should stay hidden unless HCANVAS_AGENT_UI=1');
  await page.locator('.component-library-entry .component-library-main').click();
  await page.locator('.pack-preview-modal').waitFor();
  const previewStage = page.locator('.pack-preview-stage').first();
  if (!(await previewStage.innerHTML()).includes('Alpha')) throw new Error('Pack preview did not render default SVG text');
  const trialInput = page.locator('[data-preview-param="label"]').first();
  await trialInput.fill('Trial Label');
  await trialInput.dispatchEvent('change');
  await page.waitForTimeout(150);
  if (!(await previewStage.innerHTML()).includes('Trial Label')) throw new Error('Parameter trial did not update preview');
  await page.screenshot({ path: path.join(outDir, 'component-preview.png') });
  await page.locator('[data-preview-reset]').click();
  await page.waitForTimeout(120);
  if ((await trialInput.inputValue()) !== 'Alpha' || !(await previewStage.innerHTML()).includes('Alpha')) throw new Error('Preview reset did not restore defaults');
  await trialInput.fill('Trial Label');
  await trialInput.dispatchEvent('change');
  await page.locator('[data-preview-action="insert"]').click();
  await page.locator('.pack-preview-modal').waitFor({ state: 'detached' });
  await page.waitForTimeout(700);
  let doc = await readDoc();
  let pageData = doc.pages.find(page => page.id === pageId);
  const importedRoot = pageData.blocks.find(block => block.data?.component && block.id !== 'frame_root');
  if (!importedRoot) throw new Error('Preview insert did not add a component instance');
  if (importedRoot.data.component.values?.label !== 'Trial Label') throw new Error('Preview insert did not apply trial values: ' + JSON.stringify(importedRoot.data.component));
  if (!pageData.blocks.some(block => block.type === 'svg' && String(block.data?.svg || '').includes('Trial Label'))) throw new Error('Preview insert did not update bound SVG source');

  if (errors.length) throw new Error('Page errors after insert: ' + errors.join('; '));
  await page.locator('#inspectorTab').click();
  await page.locator('.component-instance-section').waitFor({ timeout: 8000 });
  const paramInput = page.locator('.component-instance-section [data-component-param="label"]');
  await paramInput.fill('Inspector Changed');
  await paramInput.dispatchEvent('change');
  await page.waitForTimeout(700);
  doc = await readDoc();
  pageData = doc.pages.find(page => page.id === pageId);
  const refreshedRoot = pageData.blocks.find(block => block.id === importedRoot.id);
  if (refreshedRoot?.data?.component?.values?.label !== 'Inspector Changed') throw new Error('Inspector parameter edit did not update instance values');
  if (!pageData.blocks.some(block => block.type === 'svg' && String(block.data?.svg || '').includes('Inspector Changed'))) throw new Error('Inspector parameter edit did not update bound SVG');

  await page.locator('#componentsTab').click();
  await page.locator('[data-components-view="page"]').click();
  await page.locator('.component-row[data-component-id="' + importedRoot.id + '"] .component-main').click();
  await page.locator('#componentsTab').click();
  await page.locator('#saveComponentLibraryBtn').click();
  await page.locator('#librarySaveName').fill('Library Panel');
  await page.locator('#librarySaveConfirm').click();
  await page.locator('#componentLibrarySaveForm').waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  await page.locator('[data-components-view="library"]').click();
  await page.locator('.component-library-entry').first().waitFor();
  const versionSelect = page.locator('select[data-library-version]').first();
  if (await versionSelect.locator('option').count() !== 2) throw new Error('Saving again did not create a second version variant');
  library = await readLibrary();
  if (library.project[0].activeVersion !== '1.0.1') throw new Error('New saved version was not activated');
  await versionSelect.selectOption('1.0.0');
  await page.waitForTimeout(450);
  library = await readLibrary();
  if (library.project[0].activeVersion !== '1.0.0') throw new Error('Version switch did not persist');

  await page.locator('.component-library-entry [data-library-action="rename"]').first().click();
  await page.locator('#promptDialogInput').fill('Renamed Library Panel');
  await page.locator('#promptOk').click();
  await page.waitForTimeout(450);
  library = await readLibrary();
  if (library.project[0].name !== 'Renamed Library Panel') throw new Error('Library rename failed');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('.component-library-entry [data-library-action="export"]').first().click();
  const download = await downloadPromise;
  const packPath = path.join(outDir, 'library-entry.hcanvas-pack');
  await download.saveAs(packPath);
  const exportedPack = JSON.parse(await readFile(packPath, 'utf8'));
  if (exportedPack.name !== 'Renamed Library Panel' || exportedPack.version !== '1.0.0') throw new Error('Library export did not respect rename/active version');

  await page.locator('[data-library-scope-btn="user"]').click();
  await page.waitForTimeout(350);
  await page.locator('#importComponentLibraryBtn').click();
  await page.locator('#componentLibraryFileInput').setInputFiles(packPath);
  await page.waitForTimeout(600);
  library = await readLibrary();
  if (library.user.length !== 1 || library.user[0].name !== 'Renamed Library Panel') throw new Error('Installing pack into user library failed');
  if (library.project.length !== 1) throw new Error('Project library changed when installing to user library');
  await page.screenshot({ path: path.join(outDir, 'component-library.png') });

  await page.locator('[data-library-scope-btn="project"]').click();
  await page.waitForTimeout(350);
  await page.locator('.component-library-entry [data-library-action="delete"]').first().click();
  await page.locator('#confirmOk').click();
  await page.waitForTimeout(450);
  library = await readLibrary();
  if (library.project.length !== 0 || library.user.length !== 1) throw new Error('Library delete did not remove only the selected project entry');
  if (errors.length) throw new Error(errors.join('; '));
  console.log(JSON.stringify({ ok: true, packPath, entryId, versions: exportedPack.version }));
} finally {
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
  if (previousConfig === undefined) delete process.env.HCANVAS_CONFIG_HOME;
  else process.env.HCANVAS_CONFIG_HOME = previousConfig;
  await rm(temp, { recursive: true, force: true }).catch(() => undefined);
}
