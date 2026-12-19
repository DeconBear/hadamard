#!/usr/bin/env node
/**
 * Hcanvas copy-command E2E:
 *  - Inspector exposes exactly two commands: document CLI + page CLI;
 *  - page/canvas sidebar context menus use the same two commands;
 *  - Ctrl/Cmd multi-selection copies one command per selected page/canvas;
 *  - copied commands run from a plain shell and return the real document/page.
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_CONTEXT_E2E_PORT || 47000);
let browser;
let server;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function runCopiedCli(command) {
  return new Promise((resolve, reject) => {
    const launcher = '"' + process.execPath + '" "' + path.join(root, 'bin/hcanvas.js') + '" ';
    const fullCommand = command.replace(/^hcanvas\s+/u, launcher);
    const child = spawn(fullCommand, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Copied command timed out: ' + command)); }, 30000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      let payload;
      try { payload = JSON.parse(code === 0 ? stdout : stderr); } catch { payload = { raw: stdout || stderr }; }
      resolve({ code, payload, stdout, stderr });
    });
  });
}

function commands(command) {
  return String(command || '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
}

function assertDocumentCommand(command, docId) {
  assert('document command targets the document outline', command.startsWith('hcanvas read "' + docId + '"') && command.includes('--workspace') && command.includes('--format outline') && !command.includes(' --page '));
}

function assertPageCommand(command, docId, pageId) {
  assert('page command targets the page', command.startsWith('hcanvas read "' + docId + '"') && command.includes('--page "' + pageId + '"') && command.includes('--format page'));
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-context-copy-'));
  try {
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root, env: { ...process.env, HCANVAS_AGENT_UI: '1', HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let output = '';
    const info = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 20000);
      server.stdout.on('data', chunk => {
        output += String(chunk);
        for (const line of output.split(/\r?\n/)) {
          try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* startup */ }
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

    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Context copy', preset: { id: 'infinite', title: 'Figures', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [
      { id: 'block_one', type: 'text', text: 'First shape', x: 200, y: 200, w: 220, h: 90, z: 1 },
      { id: 'block_two', type: 'text', text: 'Second shape', x: 480, y: 200, w: 220, h: 90, z: 2 },
    ] } }) });
    const doc = created.body.doc;
    await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page: { id: 'page_intro', name: 'Introduction', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [
      { id: 'nbcell_intro', kind: 'markdown', source: '# Actual explanation' },
      { id: 'nbcell_code', kind: 'code', source: 'print("actual code")', language: 'python', kernelId: 'python', executable: true, outputs: [] },
    ] } } } }] }) });
    const second = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Second canvas', preset: { id: 'infinite', title: 'Second page', mode: 'infinite', width: 1200, height: 800, background: '#fff', blocks: [] } }) });
    const secondDoc = second.body.doc;

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(20_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__copiedContexts = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async text => { window.__copiedContexts.push(String(text)); },
        readText: async () => window.__copiedContexts[window.__copiedContexts.length - 1] || '',
      } });
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.hcanvasAgent));

    const copied = () => page.evaluate(() => window.__copiedContexts.at(-1));
    const openDoc = async id => {
      await page.locator('[data-sidebar-target="canvases"]').click();
      await page.waitForTimeout(200);
      await page.locator('#docsList .doc-item[data-doc-id="' + id + '"]').click();
      await page.waitForTimeout(500);
    };
    const openPage = async pageId => {
      await page.locator('[data-sidebar-target="pages"]').click();
      await page.waitForTimeout(200);
      await page.locator('.page-item[data-page-id="' + pageId + '"] .page-open').click();
      await page.waitForTimeout(500);
    };

    await openDoc(doc.id);
    await openPage('page_intro');
    await page.locator('[data-nb-cell="nbcell_code"]').waitFor();
    if (await page.locator('#app').evaluate(element => element.classList.contains('right-collapsed'))) await page.locator('#toggleRightSidebarBtn').click();
    const disclosure = page.locator('.agent-target-disclosure');
    if (!(await disclosure.getAttribute('open'))) await page.locator('.agent-target-disclosure > summary').click();

    await page.locator('#copyAgentDocCliBtn').click();
    const inspectorDoc = await copied();
    assertDocumentCommand(inspectorDoc, doc.id);
    const outline = await runCopiedCli(inspectorDoc);
    assert('copied document command runs in a plain shell', outline.code === 0 && outline.payload.format === 'outline' && String(outline.payload.content).includes('Introduction'), outline.stderr || outline.stdout);
    await page.locator('#copyAgentPageCliBtn').click();
    const inspectorPage = await copied();
    assertPageCommand(inspectorPage, doc.id, 'page_intro');
    const pageRead = await runCopiedCli(inspectorPage);
    assert('copied page command returns that page', pageRead.code === 0 && pageRead.payload.page?.id === 'page_intro' && pageRead.payload.page?.extension?.format === 'hadamard-notebook', pageRead.stderr || pageRead.stdout);

    // Notebook cell Agent draft and right-click CLI context.
    assert('Notebook exposes an Agent action for the selected cell', await page.locator('[data-nb-agent]').count() === 1);
    await page.locator('[data-nb-agent]').click();
    await page.getByText('Hadamard is not installed').waitFor();
    assert('Notebook Agent opens Hadamard instead of the removed built-in panel', await page.getByText('Hadamard is not installed').isVisible());
    await page.locator('.modal [data-close]').first().click();
    await page.locator('.modal').waitFor({ state: 'detached' });
    await page.locator('[data-nb-cell="nbcell_code"]').click({ button: 'right', position: { x: 12, y: 12 } });
    const cellMenu = page.locator('.context-copy-menu');
    await cellMenu.waitFor();
    assert('notebook cell menu exposes cell context plus document/page CLI', await cellMenu.getByText('Copy cell context CLI', { exact: true }).count() === 1 && await cellMenu.getByText('Copy document CLI', { exact: true }).count() === 1 && await cellMenu.getByText('Copy page CLI', { exact: true }).count() === 1 && await cellMenu.getByText('Copy context', { exact: true }).count() === 0);
    await cellMenu.getByText('Copy cell context CLI', { exact: true }).click();
    const cellContext = await copied();
    assert('copied cell context targets the selected Notebook cell', cellContext.includes('hcanvas agent tree') && cellContext.includes('nbcell_code') && cellContext.includes('--target'), cellContext);
    await page.locator('[data-nb-cell="nbcell_code"]').click({ button: 'right', position: { x: 12, y: 12 } });
    await page.locator('.context-copy-menu').waitFor();
    await page.locator('.context-copy-menu').getByText('Copy page CLI', { exact: true }).click();
    const cellCommand = await copied();
    assertPageCommand(cellCommand, doc.id, 'page_intro');
    const cellRead = await runCopiedCli(cellCommand);
    assert('copied notebook-cell page command returns the cell data', cellRead.code === 0 && cellRead.payload.page?.id === 'page_intro' && JSON.stringify(cellRead.payload.page).includes('nbcell_code'));

    await page.locator('[data-nb-cell="nbcell_intro"]').click({ position: { x: 8, y: 8 } });
    await page.locator('[data-nb-cell="nbcell_code"]').click({ position: { x: 8, y: 8 }, modifiers: ['Control'] });
    assert('Notebook multi-selection selects both cells before copying', await page.locator('[data-nb-cell][aria-selected="true"]').count() === 2);
    await page.locator('[data-nb-cell="nbcell_code"]').click({ button: 'right', position: { x: 12, y: 12 } });
    const selectionMenu = page.locator('.context-copy-menu');
    await selectionMenu.waitFor();
    assert('Notebook multi-selection menu keeps cell context and page commands', await selectionMenu.getByText('Copy cell context CLI', { exact: true }).count() === 1 && await selectionMenu.getByText('Copy document CLI', { exact: true }).count() === 1 && await selectionMenu.getByText('Copy page CLI', { exact: true }).count() === 1);
    await selectionMenu.getByText('Copy page CLI', { exact: true }).click();
    const selectionCommand = await copied();
    assertPageCommand(selectionCommand, doc.id, 'page_intro');
    assert('Notebook multi-selection copies one page command', commands(selectionCommand).length === 1);
    const selectionRead = await runCopiedCli(selectionCommand);
    assert('multi-selected Notebook context command returns both cells', selectionRead.code === 0 && JSON.stringify(selectionRead.payload.page).includes('nbcell_intro') && JSON.stringify(selectionRead.payload.page).includes('nbcell_code'));

    // Canvas block context menu: two CLI commands, no target JSON.
    await openPage(doc.pages[0].id);
    await page.locator('.block-wrap[data-block-id="block_one"] .block-hit').click();
    await page.locator('.block-wrap[data-block-id="block_one"] .block-hit').click({ button: 'right' });
    const blockMenu = page.locator('.hc-context-menu');
    await blockMenu.waitFor();
    assert('canvas block menu exposes the two CLI commands', await blockMenu.getByText('Copy document CLI', { exact: true }).count() === 1 && await blockMenu.getByText('Copy page CLI', { exact: true }).count() === 1 && await blockMenu.getByText('Copy context', { exact: true }).count() === 0);
    await blockMenu.getByText('Copy page CLI', { exact: true }).click();
    const blockCommand = await copied();
    assertPageCommand(blockCommand, doc.id, doc.pages[0].id);

    // Pages sidebar: multi-select two pages and copy both page commands at once.
    await page.locator('[data-sidebar-target="pages"]').click();
    await page.waitForTimeout(200);
    await page.locator('.page-item[data-page-id="page_intro"]').click();
    await page.locator('.page-item[data-page-id="' + doc.pages[0].id + '"]').click({ modifiers: ['Control'] });
    await page.locator('.page-item[data-page-id="page_intro"]').click({ button: 'right' });
    const pageMenu = page.locator('.page-context-menu').last();
    await pageMenu.waitFor();
    assert('page context menu uses readable duplicate wording', await pageMenu.getByText('Duplicate 2 pages', { exact: true }).count() === 1 || await pageMenu.getByText('创建 2 个页面副本', { exact: true }).count() === 1);
    await pageMenu.getByText('Copy page CLI (2)', { exact: true }).click();
    const multiPageCommand = await copied();
    const multiPageLines = commands(multiPageCommand);
    assert('page multi-selection copies one command per page', multiPageLines.length === 2 && multiPageLines.every(line => line.includes('--format page') && line.includes('--page "')), multiPageCommand);
    const multiPageRead = await runCopiedCli(multiPageLines[0]);
    assert('one of the multi-page commands runs', multiPageRead.code === 0 && multiPageRead.payload.page, multiPageRead.stderr || multiPageRead.stdout);

    // Canvases sidebar: multi-select two canvases and copy both document commands.
    await page.locator('[data-sidebar-target="canvases"]').click();
    await page.waitForTimeout(250);
    await page.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
    await page.locator('#docsList .doc-item[data-doc-id="' + secondDoc.id + '"]').click({ modifiers: ['Control'] });
    await page.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click({ button: 'right' });
    const canvasMenu = page.locator('.page-context-menu').last();
    await canvasMenu.waitFor();
    await canvasMenu.getByText('Copy document CLI (2)', { exact: true }).click();
    const multiDocCommand = await copied();
    const multiDocLines = commands(multiDocCommand);
    assert('canvas multi-selection copies one document command per canvas', multiDocLines.length === 2 && multiDocLines.every(line => line.includes('--format outline')), multiDocCommand);
    const multiDocRead = await runCopiedCli(multiDocLines[0]);
    assert('one of the multi-canvas commands runs', multiDocRead.code === 0 && multiDocRead.payload.format === 'outline', multiDocRead.stderr || multiDocRead.stdout);

    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas copy-command E2E passed');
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
