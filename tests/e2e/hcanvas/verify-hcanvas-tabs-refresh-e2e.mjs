/**
 * Hcanvas refresh/tab E2E:
 *  - the top refresh reloads the active file and viewer from disk;
 *  - workspace tabs return to the canvas when the last tab closes;
 *  - notebook scroll position survives refresh and tab switches;
 *  - a formula popover close does not jump the document to the top;
 *  - collapsible :::note blocks persist their folded state;
 *  - large HTML files preview without the 4 MB editor limit and PDFs use the
 *    native browser viewer.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_TABS_E2E_PORT || 4381);
let browser;
let server;
let workspace;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function startServer(ws) {
  const child = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', ws, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(ws, '.e2e-config'), HCANVAS_HOME: path.join(ws, '.home'), HADAMARD_HOME: path.join(ws, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Hcanvas server did not start: ' + stderr.slice(-2000))), 30_000);
    child.stdout.on('data', chunk => {
      buffer += String(chunk);
      for (const line of buffer.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const value = JSON.parse(line);
          if (value?.url && value?.token) { clearTimeout(timer); resolve(value); return; }
        } catch { /* wait */ }
      }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas exited ' + code)); });
  });
  return { child, info };
}

function notebookSource() {
  const paragraphs = Array.from({ length: 18 }, (_, index) => 'Paragraph ' + (index + 1) + ': electric flux through a closed surface is proportional to the enclosed charge. '.repeat(3)).join('\n\n');
  return ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Long notebook', '', paragraphs, '', '## Formula section', '', 'Inline $E=mc^2$ formula.', '', '$$\nabla \cdot E = \frac{\rho}{\varepsilon_0}$$', '', '## Notes', '', ':::note Field notes', '- Keep the derivation short', '- Link the flux form', ':::', '', 'Tail paragraph.'].join('\n');
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-tabs-e2e-'));
  await writeFile(path.join(workspace, 'refresh.txt'), 'one\n', 'utf8');
  await writeFile(path.join(workspace, 'long.hnb.md'), notebookSource(), 'utf8');
  await writeFile(path.join(workspace, 'big.html'), '<!doctype html><html><head><meta charset="utf-8"><title>Big HTML</title></head><body><h1>Big HTML</h1><!--' + 'x'.repeat(5 * 1024 * 1024) + '--><p id="end">BIG-HTML-END</p></body></html>', 'utf8');
  await writeFile(path.join(workspace, 'sample.pdf'), ['%PDF-1.4', '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj', '2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj', '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj', 'trailer<</Root 1 0 R/Size 4>>', '%%EOF', ''].join('\n'), 'utf8');
  const started = await startServer(workspace);
  server = started.child;
  const base = started.info.url.replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': started.info.token, 'content-type': 'application/json' };
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe'),
  ].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  const openFile = async name => {
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.waitForTimeout(250);
    const rootName = page.locator('.file-tree-root-name').first();
    const children = page.locator('.file-tree-children').first();
    if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
    await page.locator('.file-tree-node', { hasText: name }).first().click();
  };
  const notebookScroll = () => page.locator('.notebook-view').evaluate(element => element.scrollTop);

  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  await page.locator('[data-sidebar-target="files"]').click();
  await page.locator('#refreshFilesBtn').click();
  await page.locator('.file-tree-root-name').first().click();
  await page.locator('.file-tree-node', { hasText: 'refresh.txt' }).first().click();
  await page.locator('.file-surface').waitFor();
  assert('File tab opens and shows disk content', (await page.locator('.file-surface').innerText()).includes('one'));

  await fetch(base + '/api/files/write', { method: 'POST', headers, body: JSON.stringify({ root: 'root_default', path: 'refresh.txt', content: 'two from disk\n' }) });
  await page.locator('#refreshWorkspaceBtn').click();
  await page.waitForFunction(() => document.querySelector('.file-surface')?.textContent?.includes('two from disk'), null, { timeout: 10_000 });
  assert('Refresh reloads the active file from disk', (await page.locator('.file-surface').innerText()).includes('two from disk'));

  assert('One file tab is open alongside the canvas tab', await page.locator('.workspace-tab.file-tab').count() === 1 && await page.locator('.workspace-tab.canvas-tab').count() === 1);
  await page.locator('.workspace-tab.file-tab .tab-close').click();
  await page.waitForFunction(() => document.querySelectorAll('.file-surface').length === 0, null, { timeout: 5_000 });
  assert('Closing the last file tab returns to the canvas', await page.evaluate(() => !document.body.classList.contains('file-browser-mode')) && await page.locator('.workspace-tab.canvas-tab').count() === 1);
  await page.locator('.workspace-tab.canvas-tab .tab-close').click();
  await page.waitForFunction(() => document.querySelectorAll('.workspace-tab').length === 0 && !document.querySelector('.workspace-no-tabs')?.classList.contains('hidden'), null, { timeout: 5_000 });
  assert('Closing the last canvas tab shows the empty workspace', await page.locator('.workspace-no-tabs').isVisible());

  // Re-open the canvas page so tab switching has both a canvas and a viewer tab.
  // Closing every tab keeps the active document in state, so selecting the same
  // doc row is a no-op; opening a page re-creates the canvas tab.
  await page.locator('[data-sidebar-target="pages"]').click();
  await page.waitForTimeout(300);
  await page.locator('.page-item .page-open').first().click();
  await page.waitForTimeout(800);
  assert('Canvas tab can be reopened from the page list', await page.locator('.workspace-tab.canvas-tab').count() === 1);
  await openFile('long.hnb.md');
  await page.locator('.notebook-view').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(800);
  assert('Notebook opens in a viewer tab', await page.locator('.workspace-tab.view-tab.active').count() === 1 && await page.locator('.nb-markdown-body .hc-note').count() === 1);
  const notebookBackground = await page.locator('.workspace-view-surface.notebook-host').evaluate(element => ({ image: getComputedStyle(element).backgroundImage, color: getComputedStyle(element).backgroundColor }));
  assert('Notebook background is solid, not a canvas dot grid', notebookBackground.image === 'none', JSON.stringify(notebookBackground));

  // --- Formula popover keeps the reading position ---
  const formula = page.locator('.nb-markdown-body .hc-math-block').last();
  await formula.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  const beforePopover = await notebookScroll();
  await formula.click();
  await page.waitForTimeout(300);
  assert('Single click selects a formula without opening the editor', await page.locator('.nb-formula-popover').count() === 0 && await page.locator('.nb-markdown-body .hc-math-selected').count() === 1);
  await formula.dblclick();
  await page.locator('.nb-formula-popover').waitFor({ timeout: 5_000 });
  assert('Double-click opens the formula editor', await page.locator('.nb-formula-popover').count() === 1);
  await page.locator('[data-formula-save]').click();
  await page.waitForTimeout(700);
  const afterDone = await notebookScroll();
  assert('Closing the formula editor does not jump to the top', Math.abs(afterDone - beforePopover) <= 2, beforePopover + ' -> ' + afterDone);
  await formula.dblclick();
  await page.locator('.nb-formula-popover').waitFor({ timeout: 5_000 });
  const viewBox = await page.locator('.notebook-view').boundingBox();
  await page.mouse.click(viewBox.x + viewBox.width - 8, viewBox.y + viewBox.height / 2);
  await page.waitForTimeout(600);
  assert('Clicking blank space closes the editor without scrolling', await page.locator('.nb-formula-popover').count() === 0 && Math.abs((await notebookScroll()) - beforePopover) <= 2);

  // --- Tab switch restores the reading position ---
  await page.locator('.notebook-view').evaluate(element => { element.scrollTop = Math.min(1500, element.scrollHeight - element.clientHeight); });
  await page.waitForTimeout(200);
  const beforeSwitch = await notebookScroll();
  await page.locator('.workspace-tab.canvas-tab').click();
  await page.waitForTimeout(500);
  await page.locator('.workspace-tab.view-tab').click();
  await page.locator('.notebook-view').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(800);
  assert('Tab round-trip restores the notebook scroll position', Math.abs((await notebookScroll()) - beforeSwitch) <= 3, beforeSwitch + ' -> ' + (await notebookScroll()));

  // --- Top refresh reloads the viewer from disk without switching tabs ---
  await writeFile(path.join(workspace, 'long.hnb.md'), (await readFile(path.join(workspace, 'long.hnb.md'), 'utf8')) + '\n\nREFRESHED-NOTEBOOK-MARKER\n', 'utf8');
  await page.locator('#refreshWorkspaceBtn').click();
  await page.waitForFunction(() => document.body.textContent?.includes('REFRESHED-NOTEBOOK-MARKER'), null, { timeout: 15_000 });
  await page.waitForTimeout(700);
  assert('Refresh reloads the notebook viewer in place', await page.locator('.workspace-tab.view-tab.active').count() === 1 && await page.locator('.notebook-view').count() === 1);
  assert('Refresh keeps the notebook reading position', Math.abs((await notebookScroll()) - beforeSwitch) <= 40, beforeSwitch + ' -> ' + (await notebookScroll()));

  // --- Collapsible note state round-trips through the file ---
  const note = page.locator('.nb-markdown-body .hc-note').first();
  await note.scrollIntoViewIfNeeded();
  assert('Note block renders expanded by default', await note.evaluate(element => element.hasAttribute('open')));
  await note.locator('.hc-note-summary').click();
  await page.waitForTimeout(1100);
  assert('Clicking a note summary collapses it', !(await note.evaluate(element => element.hasAttribute('open'))));
  const collapsedSource = await readFile(path.join(workspace, 'long.hnb.md'), 'utf8');
  assert('Collapsed state persists as :::note collapsed', /:::note collapsed Field notes/.test(collapsedSource), collapsedSource.slice(-320));
  await note.locator('.hc-note-summary').click();
  await page.waitForTimeout(1100);
  assert('Clicking again expands and persists the note', await note.evaluate(element => element.hasAttribute('open')) && /:::note Field notes/.test(await readFile(path.join(workspace, 'long.hnb.md'), 'utf8')));

  // --- Large HTML preview ---
  await openFile('big.html');
  await page.locator('.file-surface').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1200);
  const bigFrame = await page.locator('.file-surface iframe').first().getAttribute('src');
  assert('HTML larger than 4 MB opens as a streamed preview', Boolean(bigFrame?.includes('big.html')), String(bigFrame));
  assert('Oversized HTML is labelled preview-only', (await page.locator('.file-save-status').first().innerText()).includes('Preview only'));
  assert('Oversized HTML does not report a size error', await page.locator('.toast', { hasText: 'too large' }).count() === 0);

  // --- Native PDF viewer ---
  await openFile('sample.pdf');
  await page.locator('.pdf-native-preview').waitFor({ timeout: 20_000 });
  const pdfFrame = page.locator('.pdf-native-frame');
  if (await pdfFrame.count()) {
    const pdfSrc = await pdfFrame.getAttribute('src');
    assert('PDF opens in the native viewer', Boolean(pdfSrc?.includes('sample.pdf#zoom=page-width')), String(pdfSrc));
  } else {
    const fallback = page.locator('.pdf-native-fallback');
    await fallback.waitFor({ timeout: 5_000 });
    assert('PDF preview explains when the native viewer is unavailable', (await fallback.innerText()).includes('cannot render PDFs inline') && await page.locator('[data-pdf-open]').getAttribute('href').then(href => Boolean(href?.includes('sample.pdf'))));
  }

  // --- Tab cache: switching tabs keeps the live viewer/PDF DOM; only 3 inactive hours reload it ---
  const activePdf = page.locator('.file-surface:not(.hidden) .pdf-native-preview');
  await activePdf.evaluate(element => { element.dataset.cacheMarker = 'pdf-fresh'; });
  await page.locator('.workspace-tab.canvas-tab').first().click();
  await page.waitForTimeout(250);
  await page.locator('.workspace-tab.file-tab', { hasText: 'sample.pdf' }).click();
  await activePdf.waitFor({ timeout: 10_000 });
  assert('Switching tabs keeps the live PDF viewer (no reload)', await activePdf.getAttribute('data-cache-marker') === 'pdf-fresh');
  await page.locator('.workspace-tab.canvas-tab').first().click();
  await page.waitForTimeout(250);
  await page.evaluate(() => {
    window.__originalDateNow = Date.now;
    Date.now = () => window.__originalDateNow() + 3 * 60 * 60 * 1000 + 60_000;
  });
  await page.locator('.workspace-tab.file-tab', { hasText: 'sample.pdf' }).click();
  await activePdf.waitFor({ timeout: 10_000 });
  await page.waitForFunction(() => {
    const marker = document.querySelector('.file-surface:not(.hidden) .pdf-native-preview');
    return marker && !marker.hasAttribute('data-cache-marker');
  }, null, { timeout: 10_000 });
  assert('A tab inactive for more than three hours reloads on return', await activePdf.getAttribute('data-cache-marker') === null);
  await page.evaluate(() => {
    if (window.__originalDateNow) Date.now = window.__originalDateNow;
    delete window.__originalDateNow;
  });

  // --- Porcelain notebook background is pure white ---
  const savedAppearance = await fetch(base + '/api/settings', { method: 'PUT', headers, body: JSON.stringify({ appearance: 'porcelain' }) });
  assert('Porcelain appearance applies', savedAppearance.status === 200);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  await openFile('long.hnb.md');
  await page.locator('.notebook-view').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(700);
  const porcelainBackground = await page.locator('.workspace-view-surface.notebook-host').evaluate(element => ({ image: getComputedStyle(element).backgroundImage, color: getComputedStyle(element).backgroundColor }));
  assert('Porcelain notebook background is pure white', porcelainBackground.image === 'none' && porcelainBackground.color === 'rgb(255, 255, 255)', JSON.stringify(porcelainBackground));

  // --- Notebook page title is editable inline ---
  const titleDocResponse = await fetch(base + '/api/docs', { method: 'POST', headers, body: JSON.stringify({ title: 'Notebook title test' }) });
  const titleDoc = (await titleDocResponse.json()).doc;
  const titlePage = {
    id: 'page_title_test', name: 'Original notebook title', mode: 'extension', width: 1280, height: 820, background: '#ffffff',
    extension: { format: 'hadamard-notebook', data: { version: 1, cells: [{ id: 'nbcell_title_test', kind: 'markdown', source: '# Title test' }] } },
  };
  const titleSeed = await fetch(base + '/api/docs/' + titleDoc.id + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: titleDoc.revision, ops: [{ op: 'add_page', page: titlePage }] }) });
  assert('Notebook page title fixture created', titleSeed.status === 200);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  await page.locator('[data-sidebar-target="canvases"]').click();
  await page.waitForTimeout(300);
  await page.locator('.doc-item').filter({ hasText: 'Notebook title test' }).first().click();
  await page.waitForTimeout(700);
  await page.locator('[data-sidebar-target="pages"]').click();
  await page.waitForTimeout(300);
  await page.locator('.page-item[data-page-id="page_title_test"] .page-open').click();
  await page.waitForSelector('.notebook-page-host .notebook-view', { timeout: 10_000 });
  await page.waitForTimeout(700);
  const notebookTitle = page.locator('[data-nb-title]');
  assert('Notebook page title is inline-editable', await notebookTitle.getAttribute('contenteditable') === 'true');
  assert('Notebook page omits the duplicate Inspector Name field', await page.locator('#pageName').count() === 0);
  await page.locator('.page-item[data-page-id="page_title_test"] .page-open').focus();
  await page.keyboard.press('F2');
  await page.waitForTimeout(250);
  assert('F2 focuses the inline Notebook title', await notebookTitle.evaluate(element => document.activeElement === element));
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Renamed notebook title');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(1800);
  const renamedDoc = await (await fetch(base + '/api/docs/' + titleDoc.id, { headers })).json();
  const renamedPage = renamedDoc.doc.pages.find(item => item.id === 'page_title_test');
  assert('Editing the notebook title renames the page', renamedPage?.name === 'Renamed notebook title', JSON.stringify(renamedPage?.name));
  await page.waitForTimeout(400);
  assert('Renamed title updates the page list and tab', (await page.locator('.page-item[data-page-id="page_title_test"] strong').innerText()) === 'Renamed notebook title' && (await page.locator('.workspace-tab.active .tab-name').innerText()) === 'Renamed notebook title');
  await notebookTitle.click();
  await page.keyboard.type('Discarded title');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const afterEscape = await (await fetch(base + '/api/docs/' + titleDoc.id, { headers })).json();
  assert('Escape cancels inline title editing', (await notebookTitle.innerText()) === 'Renamed notebook title' && afterEscape.doc.pages.find(item => item.id === 'page_title_test')?.name === 'Renamed notebook title');

  assert('No browser page errors', errors.length === 0, errors.join('; '));
  console.log('Refresh/tab/doc UX E2E passed');
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
