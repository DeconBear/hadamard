import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';

const root = process.cwd();
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-components-panel-'));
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
    { id: 'block_label', type: 'svg', name: '606 nm', x: 150, y: 180, w: 80, h: 60, z: 10, frameId: 'frame_root', data: { title: '606 nm', background: 'transparent', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><rect width="80" height="60" fill="#ffffff" stroke="#111111" stroke-width="2"/><text data-field="label" data-field-label="Text" data-field-kind="text" x="8" y="32" fill="#111111">606 nm</text></svg>' } },
  ];
  const applyResponse = await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: current.revision, actor: 'e2e', ops: blocks.map(block => ({ op: 'add_block', pageId, block })) }) });
  await applyResponse.json();
  await fetch(base + '/api/context/activate', { method: 'POST', headers, body: JSON.stringify({ docId, pageId }) });

  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?token=' + encodeURIComponent(server.token), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);

  // The right inspector no longer duplicates the toolbar's SVG component library or pack import.
  await page.locator('#inspectorTab').click();
  if (await page.locator('#inspectorPanel .svg-preset-section').count() !== 0) throw new Error('Right inspector still shows the SVG component library');
  if (await page.locator('#inspectorPanel #componentPackImportBtn').count() !== 0) throw new Error('Right inspector still shows the offline component pack import');
  if (await page.locator('#inspectorPanel [data-component-add]').count() !== 0) throw new Error('Right inspector still shows the plugin component picker');

  // The vertical tool rail exposes SVG components directly, with the flyout anchored beside the button.
  const svgButton = page.locator('#toolRail [data-block="svg"]');
  if (await svgButton.count() !== 1) throw new Error('SVG component button is not directly in the vertical tool rail');
  if (await page.locator('#insertTools [data-block="svg"]').count() !== 0) throw new Error('SVG component entry was left in the Insert menu');
  await svgButton.click();
  await page.locator('.svg-preset-flyout').waitFor();
  const flyoutBox = await page.locator('.svg-preset-flyout').boundingBox();
  const buttonBox = await svgButton.boundingBox();
  if (!flyoutBox || !buttonBox || flyoutBox.x < buttonBox.x + buttonBox.width) throw new Error('SVG component flyout is not anchored beside the tool rail button');
  if (await svgButton.getAttribute('aria-expanded') !== 'true') throw new Error('SVG component button did not expose its open state');
  await page.screenshot({ path: path.join(outDir, 'components-preset-flyout.png') });
  await page.locator('.svg-preset-flyout [data-svg-preset-source="builtin"][data-svg-preset-id="arrow"]').click();
  await page.waitForFunction(() => document.querySelectorAll('.block-wrap.type-svg').length >= 2);
  if (await page.locator('.svg-preset-flyout').count() !== 0) throw new Error('SVG component flyout stayed open after insertion');
  if (await svgButton.getAttribute('aria-expanded') !== 'false') throw new Error('SVG component button did not reset its open state');
  await svgButton.click();
  await page.locator('.svg-preset-flyout').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.svg-preset-flyout'));
  if (await svgButton.getAttribute('aria-expanded') !== 'false') throw new Error('Escape did not close the SVG component flyout');
  const inserted = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc.pages.find(page => page.id === pageId).blocks.find(block => block.name === 'Arrow');
  if (!inserted?.data?.svg?.includes('<svg')) throw new Error('Inserted SVG preset has no SVG source');

  await page.locator('#componentsTab').click();
  await page.locator('.components-filter').fill('Optical');
  if (await page.locator('.component-row:visible').count() !== 1) throw new Error('Component filter did not narrow to the optical group');
  await page.locator('.components-filter').fill('');
  const newRow = page.locator('.component-row[data-component-id="' + inserted.id + '"]');
  page.once('dialog', dialog => { void dialog.accept('My SVG'); });
  await newRow.locator('[data-component-action="rename"]').click();
  await page.waitForTimeout(500);
  const renamed = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc.pages.find(page => page.id === pageId).blocks.find(block => block.name === 'My SVG');
  if (!renamed) throw new Error('Component rename failed');

  await page.locator('.component-row', { hasText: 'My SVG' }).locator('[data-component-action="duplicate"]').click();
  await page.waitForTimeout(600);
  const duplicated = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc.pages.find(page => page.id === pageId).blocks.filter(block => block.name === 'My SVG');
  if (duplicated.length !== 2) throw new Error('Component duplicate failed');
  const duplicateId = duplicated.find(block => block.id !== renamed.id)?.id;
  page.once('dialog', dialog => { void dialog.accept(); });
  await page.locator('.component-row[data-component-id="' + duplicateId + '"] [data-component-action="delete"]').click();
  await page.waitForTimeout(600);
  const afterDelete = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc.pages.find(page => page.id === pageId).blocks.filter(block => block.name === 'My SVG');
  if (afterDelete.length !== 1 || afterDelete[0].id !== renamed.id) throw new Error('Component delete removed the wrong instance');

  // Folder-style classification: create, drag into folder, move menu, nested folder, rename, collapse, filter and delete.
  const readPage = async () => (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc.pages.find(item => item.id === pageId);
  const myRow = page.locator('.component-row[data-component-id="' + renamed.id + '"]');
  await page.locator('#newComponentFolderBtn').click();
  await page.locator('#promptDialogInput').fill('Optical components');
  await page.locator('#promptOk').click();
  await page.waitForTimeout(500);
  const rootFolderRow = page.locator('.component-folder-row[data-folder-id]').first();
  await rootFolderRow.waitFor();
  if (!(await readPage()).componentFolders?.some(folder => folder.name === 'Optical components')) throw new Error('Folder create failed');
  await myRow.dragTo(rootFolderRow);
  await page.waitForTimeout(600);
  if (!(await readPage()).componentFolders?.some(folder => folder.name === 'Optical components' && folder.blockIds?.includes(renamed.id))) throw new Error('Drag into folder failed');
  await myRow.locator('[data-component-action="move"]').click();
  await page.locator('.component-move-menu').waitFor();
  await page.locator('.component-move-menu [data-move-folder=""]').click();
  await page.waitForTimeout(500);
  if ((await readPage()).componentFolders?.some(folder => folder.blockIds?.includes(renamed.id))) throw new Error('Move to Uncategorized failed');
  await myRow.dragTo(page.locator('.component-folder-row[data-folder-id]').first());
  await page.waitForTimeout(500);
  await page.locator('.component-folder-row[data-folder-id] > .component-folder-actions [data-folder-action="new-subfolder"]').first().click();
  await page.locator('#promptDialogInput').fill('Labels');
  await page.locator('#promptOk').click();
  await page.waitForTimeout(500);
  await page.locator('.component-folder-row[data-folder-id] > .component-folder-actions [data-folder-action="rename-folder"]').first().click();
  await page.locator('#promptDialogInput').fill('Optical assets');
  await page.locator('#promptOk').click();
  await page.waitForTimeout(500);
  const organized = await readPage();
  const parentFolder = organized.componentFolders?.find(folder => folder.name === 'Optical assets');
  const childFolder = organized.componentFolders?.find(folder => folder.name === 'Labels');
  if (!parentFolder?.blockIds?.includes(renamed.id) || childFolder?.parentId !== parentFolder.id) throw new Error('Nested folder or rename failed');
  const rootToggle = page.locator('.component-folder > .component-folder-row > .component-folder-toggle').first();
  await rootToggle.click();
  if (!(await page.locator('.component-folder').first().evaluate(node => node.classList.contains('collapsed')))) throw new Error('Folder collapse failed');
  if (await myRow.isVisible()) throw new Error('Collapsed folder still shows its components');
  await page.locator('.components-filter').fill('My SVG');
  if (await page.locator('.component-row:visible').count() !== 1) throw new Error('Filter did not reveal a component inside a collapsed folder');
  await page.locator('.components-filter').fill('');
  if (await myRow.isVisible()) throw new Error('Collapsed folder reopened while filtering');
  await rootToggle.click();
  if (!(await myRow.isVisible())) throw new Error('Folder expand did not reveal its components');
  const folderExportButton = page.locator('.component-folder-row[data-folder-id] > .component-folder-actions [data-folder-action="export-folder"]').first();
  const folderDownloadPromise = page.waitForEvent('download');
  await folderExportButton.click();
  const folderDownload = await folderDownloadPromise;
  const folderPackPath = path.join(outDir, 'component-folder-pack.hcanvas-pack');
  await folderDownload.saveAs(folderPackPath);
  const folderPack = JSON.parse(await readFile(folderPackPath, 'utf8'));
  if (folderPack.components?.length !== 1 || folderPack.components[0]?.name !== 'My SVG') throw new Error('Folder export did not include the folder component');
  if (folderPack.folders?.length !== 2 || folderPack.folders[0]?.name !== 'Optical assets' || folderPack.folders[1]?.name !== 'Labels') throw new Error('Folder export did not preserve folder hierarchy');
  if (!folderPack.folders[0]?.componentIds?.includes(folderPack.components[0].id)) throw new Error('Folder export did not link the component to its folder');

  const exportButton = page.locator('.component-row', { hasText: 'Optical arrow group' }).locator('[data-component-action="export"]');
  await exportButton.click();
  await page.waitForTimeout(1000);
  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const download = await downloadPromise;
  const packPath = path.join(outDir, 'component-panel-group.hcanvas-pack');
  await download.saveAs(packPath);
  const pack = JSON.parse(await readFile(packPath, 'utf8'));
  if (pack.components[0].kind !== 'group') throw new Error('Panel export did not produce a group');

  await page.locator('#importComponentPackPanelBtn').click();
  await page.locator('#componentPackPanelFileInput').setInputFiles(packPath);
  await page.waitForTimeout(800);
  const afterImport = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const groupCount = afterImport.pages.find(page => page.id === pageId).blocks.filter(block => block.name === 'Optical arrow group').length;
  if (groupCount !== 2) throw new Error('Panel import did not create a second group instance');
  await page.screenshot({ path: path.join(outDir, 'components-panel.png') });
  await page.locator('.component-folder-row[data-folder-id] > .component-folder-actions [data-folder-action="delete-folder"]').first().click();
  await page.locator('#confirmOk').click();
  await page.waitForTimeout(500);
  const afterFolderDelete = await readPage();
  if ((afterFolderDelete.componentFolders || []).length !== 0) throw new Error('Folder delete did not remove nested folders');
  if (!afterFolderDelete.blocks.some(block => block.id === renamed.id)) throw new Error('Deleting a folder removed its component');
  if (await page.locator('.component-row[data-component-id="' + renamed.id + '"]').count() !== 1) throw new Error('Component did not return to Uncategorized after folder delete');
  if (errors.length) throw new Error(errors.join('; '));
  console.log(JSON.stringify({ ok: true, packPath, groupCount }));
} finally {
  await browser?.close().catch(() => undefined);
  await server.close().catch(() => undefined);
  await rm(workspace, { recursive: true, force: true });
}
