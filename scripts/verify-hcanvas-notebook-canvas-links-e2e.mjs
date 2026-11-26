#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_LINKS_E2E_PORT || 46950);
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

const fence = String.fromCharCode(96).repeat(3);
const initialNotebook = [
  '---', 'hcanvas: notebook', 'title: Linked experiment', 'kernel: python', '---', '',
  '# Linked experiment', '',
  fence + 'python hc-cell=cell_main exec', 'print("version-1")', fence, '',
  fence + 'python hc-cell=cell_other exec', 'print("other")', fence, '',
].join('\n');

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-notebook-links-'));
  try {
    await mkdir(path.join(workspace, 'extensions'), { recursive: true });
    await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
    await writeFile(path.join(workspace, 'linked.hnb.md'), initialNotebook, 'utf8');
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root,
      env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let output = '';
    const info = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 20_000);
      server.stdout.on('data', chunk => {
        output += String(chunk);
        for (const line of output.split(/\r?\n/)) {
          try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* startup output */ }
        }
      });
      server.stderr.on('data', chunk => { output += String(chunk); });
      server.once('error', reject);
      server.once('exit', code => reject(new Error('server exited ' + code + ': ' + output)));
    });
    const base = String(info.url).replace(/\/$/, '');
    const api = async (pathname, init = {}) => {
      const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
      return { status: response.status, body: await response.json() };
    };
    await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trust: 'trusted' }) });
    await api('/api/extensions/trust', { method: 'POST', body: JSON.stringify({ id: 'com.hadamard.examples.python-kernel', trusted: true }) });

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(30_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(700);
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'linked.hnb.md' }).first().click();
    await page.locator('.nb-code').first().waitFor();

    const firstCell = page.locator('.nb-code[data-nb-cell="cell_main"]');
    await firstCell.locator('[data-nb-run]').click();
    await firstCell.locator('.nb-output').getByText('version-1').waitFor();
    await firstCell.hover();
    await firstCell.locator('[data-nb-add-canvas]').click();
    await page.locator('.notebook-reference-picker').waitFor();
    const targetValue = await page.locator('#notebookRefTarget option').evaluateAll(options => {
      const option = options.find(item => item.textContent?.includes('Infinite'));
      return option?.value || '';
    });
    const targetPageId = targetValue.split(':').pop() || '';
    assert('target picker lists an Infinite canvas', Boolean(targetPageId));
    await page.locator('#notebookRefView').selectOption('output');
    await page.locator('#notebookRefTarget').selectOption(targetValue);
    await page.locator('#notebookRefCreate').click();
    const reference = page.locator('.notebook-reference[data-notebook-ref-cell="cell_main"]');
    await reference.waitFor();
    await reference.getByText('version-1').waitFor();
    assert('output reference renders the source result', await reference.locator('.notebook-ref-output').count() === 1);

    await page.locator('body').click({ position: { x: 20, y: 20 } });
    await page.keyboard.press('Control+Z');
    await page.waitForFunction(() => !document.querySelector('.notebook-reference[data-notebook-ref-cell="cell_main"]'));
    assert('canvas undo removes the reference', true);
    await page.keyboard.press('Control+Shift+Z');
    await reference.waitFor();
    await reference.getByText('version-1').waitFor();
    assert('canvas redo restores the same reference', true);

    await page.waitForTimeout(250);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await reference.waitFor();
    await reference.getByText('version-1').waitFor();
    assert('reference survives a full browser reload', true);

    await reference.locator('[data-notebook-ref-open]').click();
    await page.locator('.nb-code[data-nb-cell="cell_main"].nb-cell-active').waitFor();
    assert('open source focuses the referenced file cell', true);
    const editor = firstCell.locator('.cm-content');
    await editor.click();
    await editor.press('Control+A');
    await editor.type('print("version-2")');
    await firstCell.locator('[data-nb-run]').click();
    await firstCell.locator('.nb-output').getByText('version-2').waitFor();
    await page.locator('.workspace-tab.canvas-tab[data-tab-id$=":' + targetPageId + '"]').click();
    await reference.getByText('version-2').waitFor();
    assert('reference resolves the updated result after re-running the source', true);

    await reference.locator('.block-hit').count().then(async count => {
      if (count) return;
      await page.locator('.block-wrap:has(.notebook-reference) .block-hit').click();
    });
    await page.locator('#blockNotebookRefView').waitFor();
    await page.locator('#blockNotebookRefView').selectOption('source');
    await page.locator('.notebook-reference .notebook-ref-source').getByText('print("version-2")').waitFor();
    assert('Inspector switches a reference to read-only source view', await page.locator('.notebook-reference .notebook-ref-output').count() === 0);
    await page.locator('#blockNotebookRefView').selectOption('output');
    await reference.getByText('version-2').waitFor();

    const remainingNotebook = [
      '---', 'hcanvas: notebook', 'title: Linked experiment', 'kernel: python', '---', '',
      '# Linked experiment', '',
      fence + 'python hc-cell=cell_other exec', 'print("other")', fence, '',
    ].join('\n');
    await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'linked.hnb.md', content: remainingNotebook }) });
    await reference.locator('[data-notebook-ref-refresh]').click();
    await page.locator('[data-notebook-ref-error="cell-missing"]').waitFor();
    assert('missing source cell preserves a diagnostic reference', (await reference.innerText()).includes('cell_main'));

    await api('/api/files/delete', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'linked.hnb.md' }) });
    await reference.locator('[data-notebook-ref-refresh]').click();
    await page.locator('[data-notebook-ref-error="source-missing"]').waitFor();
    assert('missing source file has a distinct recoverable state', true);

    const activeState = await api('/api/state');
    const docId = activeState.body.active.docId;
    const nativePage = {
      id: 'page_native_notebook', name: 'Native linked notebook', mode: 'extension', width: 1280, height: 820, background: '#fff',
      extension: { format: 'hadamard-notebook', data: {
        version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false,
        cells: [{ id: 'native_cell', kind: 'code', source: 'print("native-1")', language: 'python', kernelId: 'python', executable: true, outputs: [] }],
      } },
    };
    let sourceDoc = await api('/api/docs/' + docId);
    const addNative = await api('/api/docs/' + docId + '/apply', { method: 'POST', body: JSON.stringify({ ops: [{ op: 'add_page', page: nativePage }], baseRevision: sourceDoc.body.doc.revision }) });
    assert('native Notebook page is created', addNative.status === 200, JSON.stringify(addNative.body));
    await page.locator('[data-sidebar-target="pages"]').click();
    await page.locator('.page-open[data-page-id="page_native_notebook"]').waitFor();
    await page.locator('.page-open[data-page-id="page_native_notebook"]').click();
    const nativeCell = page.locator('.nb-code[data-nb-cell="native_cell"]');
    await nativeCell.waitFor();
    await nativeCell.locator('[data-nb-run]').click();
    await nativeCell.locator('.nb-output').getByText('native-1').waitFor();
    await nativeCell.hover();
    await nativeCell.locator('[data-nb-add-canvas]').click();
    await page.locator('#notebookRefView').selectOption('output');
    const newInfiniteTarget = await page.locator('#notebookRefTarget option').evaluateAll(options => options.find(option => option.textContent === 'New Infinite canvas')?.value || '');
    await page.locator('#notebookRefTarget').selectOption(newInfiniteTarget);
    await page.locator('#notebookRefCreate').click();
    const nativeReference = page.locator('.notebook-reference[data-notebook-ref-cell="native_cell"]');
    await nativeReference.waitFor();
    await nativeReference.getByText('native-1').waitFor();
    const nativeCanvasTabId = await page.locator('.workspace-tab.canvas-tab.active').getAttribute('data-tab-id');
    const nativeCanvasPageId = nativeCanvasTabId?.split(':').pop() || '';
    sourceDoc = await api('/api/docs/' + docId);
    assert('new destination is a real Infinite page', sourceDoc.body.doc.pages.some(item => item.id === nativeCanvasPageId && item.mode === 'infinite'));
    const nativeCanvasTab = page.locator('.workspace-tab.canvas-tab[data-tab-id="' + nativeCanvasTabId + '"]');

    await page.waitForTimeout(250);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await nativeReference.waitFor();
    await nativeReference.getByText('native-1').waitFor();
    assert('native page output reference survives a full reload', true);
    await nativeReference.locator('[data-notebook-ref-open]').click();
    await page.locator('.nb-code[data-nb-cell="native_cell"].nb-cell-active').waitFor();
    assert('open source focuses a native Notebook page cell', true);
    const nativeEditor = nativeCell.locator('.cm-content');
    await nativeEditor.click();
    await nativeEditor.press('Control+A');
    await nativeEditor.type('print("native-2")');
    await nativeCell.locator('[data-nb-run]').click();
    await nativeCell.locator('.nb-output').getByText('native-2').waitFor();
    await nativeCanvasTab.click();
    await nativeReference.getByText('native-2').waitFor();
    assert('native page re-run updates the referenced result', true);

    await nativeReference.locator('[data-notebook-ref-open]').click();
    await nativeCell.waitFor();
    await nativeCell.locator('[data-nb-clear]').click();
    await nativeCanvasTab.click();
    await nativeReference.getByText('No output yet. Run the source cell to update this reference.').waitFor();
    assert('clearing native output produces an explicit empty reference', true);

    sourceDoc = await api('/api/docs/' + docId);
    const invalidBlock = { id: 'block_invalid_ref', type: 'notebook-ref', x: 40, y: 40, w: 420, h: 220, z: 100, data: { notebookReference: { version: 1, view: 'cell' } } };
    const addInvalid = await api('/api/docs/' + docId + '/apply', { method: 'POST', body: JSON.stringify({ ops: [{ op: 'add_block', pageId: nativeCanvasPageId, block: invalidBlock }], baseRevision: sourceDoc.body.doc.revision }) });
    assert('invalid reference fixture is accepted as non-executable data', addInvalid.status === 200, JSON.stringify(addInvalid.body));
    await page.waitForTimeout(300);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-notebook-ref-error="invalid-reference"]').waitFor();
    assert('malformed reference is isolated without breaking the canvas', true);

    const secondDocument = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Second linked document', preset: { id: 'infinite', title: 'Cross-document results', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] } }) });
    assert('second canvas document is created', secondDocument.status === 201, JSON.stringify(secondDocument.body));
    const secondDocId = secondDocument.body.doc.id;
    const secondPageId = secondDocument.body.doc.pages[0].id;
    await nativeReference.locator('[data-notebook-ref-open]').click();
    await nativeCell.waitFor();
    await nativeCell.locator('[data-nb-run]').click();
    await nativeCell.locator('.nb-output').getByText('native-2').waitFor();
    await nativeCell.hover();
    await nativeCell.locator('[data-nb-add-canvas]').click();
    await page.locator('#notebookRefView').selectOption('output');
    await page.locator('#notebookRefTarget').selectOption('page:' + secondDocId + ':' + secondPageId);
    await page.locator('#notebookRefCreate').click();
    const crossDocumentReference = page.locator('.notebook-reference[data-notebook-ref-cell="native_cell"]');
    await crossDocumentReference.waitFor();
    await crossDocumentReference.getByText('native-2').waitFor();
    const crossDocState = await api('/api/state');
    assert('reference targets a specific page in another document', crossDocState.body.active.docId === secondDocId && crossDocState.body.active.pageId === secondPageId, JSON.stringify(crossDocState.body.active));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await crossDocumentReference.getByText('native-2').waitFor();
    assert('cross-document reference survives a full reload', true);
    const crossCanvasTabId = await page.locator('.workspace-tab.canvas-tab.active').getAttribute('data-tab-id');
    const crossCanvasTab = page.locator('.workspace-tab.canvas-tab[data-tab-id="' + crossCanvasTabId + '"]');
    await crossDocumentReference.locator('[data-notebook-ref-open]').click();
    await nativeCell.waitFor();
    await nativeEditor.click();
    await nativeEditor.press('Control+A');
    await nativeEditor.type('print("native-3")');
    await crossCanvasTab.click();
    await crossDocumentReference.getByText('Outdated').waitFor();
    await crossDocumentReference.locator('[data-notebook-ref-run]').click();
    await crossDocumentReference.getByText('native-3').waitFor();
    const directRunState = await api('/api/state');
    assert('canvas Run executes the source without leaving the destination document', directRunState.body.active.docId === secondDocId && directRunState.body.active.pageId === secondPageId, JSON.stringify(directRunState.body.active));
    await page.reload({ waitUntil: 'domcontentloaded' });
    await crossDocumentReference.getByText('native-3').waitFor();
    assert('canvas-run output is persisted in the native source Notebook', true);
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Notebook canvas links E2E passed');
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) server.kill();
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
