#!/usr/bin/env node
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
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function runCli(base, token, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/hcanvas.js', 'agent', ...args, '--url', base, '--token', token, '--pretty'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Context CLI timed out')); }, 20000);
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

function copiedTarget(command) {
  const marker = ' --target ';
  const targetStart = command.indexOf(marker);
  const suffix = ' --activate --pretty';
  if (!command.startsWith('hcanvas agent tree --workspace ') || targetStart < 0 || !command.endsWith(suffix)) throw new Error('Unexpected copied command: ' + command);
  return JSON.parse(JSON.parse(command.slice(targetStart + marker.length, -suffix.length)));
}

async function runCopiedCli(_base, _token, command) {
  return new Promise((resolve, reject) => {
    const launcher = '"' + process.execPath + '" "' + path.join(root, 'bin/hcanvas.js') + '" ';
    const fullCommand = command.replace(/^hcanvas\s+/u, launcher);
    const child = spawn(fullCommand, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Copied context command timed out')); }, 20000);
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

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-context-copy-'));
  try {
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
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
    ] } } } } ] }) });

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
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
    await page.waitForFunction(() => window.hcanvasAgent?.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_intro'));
    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_intro")'));
    await page.locator('[data-nb-cell="nbcell_code"]').waitFor();
    await page.locator('[data-nb-cell="nbcell_code"]').click({ button: 'right', position: { x: 12, y: 12 } });
    await page.locator('[data-context-copy]').click();
    const cellCommand = await page.evaluate(() => window.__copiedContexts.at(-1));
    const cellTarget = copiedTarget(cellCommand);
    assert('Notebook right-click copies a compact exact cell CLI target without content', cellTarget.document.title === 'Context copy' && cellTarget.page.id === 'page_intro' && cellTarget.cell.id === 'nbcell_code' && !cellTarget.content && cellTarget.windowSessionId.startsWith('session_') && !cellTarget.selection && !cellCommand.includes('print("actual code")') && !('token' in cellTarget) && cellCommand.length < 1200, cellCommand);

    await page.locator('[data-nb-cell="nbcell_intro"]').evaluate(element => { element.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); });
    assert('Notebook range selection includes both cells before copying', await page.locator('[data-nb-cell][aria-selected="true"]').count() === 2, await page.locator('[data-nb-cell][aria-selected="true"]').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell).join(',')));
    await page.locator('[data-nb-cell="nbcell_intro"]').click({ button: 'right', position: { x: 12, y: 12 } });
    await page.locator('[data-context-copy]').click();
    const multiCommand = await page.evaluate(() => window.__copiedContexts.at(-1));
    const multiTarget = copiedTarget(multiCommand);
    assert('Notebook multi-selection copies only the primary cell location', multiTarget.cell.id === 'nbcell_intro' && !multiTarget.content && !multiCommand.includes('Actual explanation') && !multiCommand.includes('actual code'), multiCommand);

    await page.evaluate(pageId => window.hcanvasAgent.runCode('await hc.ui.click("page:' + pageId + '")'), doc.pages[0].id);
    await page.locator('.block-wrap[data-block-id="block_one"] .block-hit').click();
    await page.locator('.block-wrap[data-block-id="block_two"] .block-hit').click({ modifiers: ['Control'] });
    await page.locator('.block-wrap[data-block-id="block_two"] .block-hit').click({ button: 'right' });
    await page.locator('[data-hc-action="copy-context"]').click();
    const canvasCommand = await page.evaluate(() => window.__copiedContexts.at(-1));
    const canvasTarget = copiedTarget(canvasCommand);
    assert('Canvas right-click copies the primary block location without block data', canvasTarget.block.id === 'block_one' && !canvasTarget.content && !canvasTarget.selection && !canvasCommand.includes('First shape') && !canvasCommand.includes('Second shape'), canvasCommand);
    const canvasRun = await runCopiedCli(base, info.token, canvasCommand);
    assert('copied Canvas command executes directly and resolves the exact block', canvasRun.code === 0 && canvasRun.payload.target.block.id === 'block_one' && canvasRun.payload.result.nodes.length > 0, canvasRun.stderr || canvasRun.stdout);

    await page.locator('.page-item[data-page-id="page_intro"]').click({ button: 'right' });
    await page.locator('.page-context-menu').getByText('Copy context', { exact: true }).click();
    const pageCommand = await page.evaluate(() => window.__copiedContexts.at(-1));
    const pageTarget = copiedTarget(pageCommand);
    assert('page right-click copies only page targeting metadata', !pageTarget.content && pageTarget.page.id === 'page_intro' && !pageCommand.includes('Actual explanation') && !pageCommand.includes('actual code'), pageCommand);

    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_intro")'));
    const targetFile = path.join(workspace, 'context.json');
    await writeFile(targetFile, JSON.stringify(multiTarget), 'utf8');
    const tree = await runCli(base, info.token, ['tree', '--target', targetFile]);
    assert('compact target file narrows the semantic tree to the primary cell', tree.code === 0 && tree.payload.target.cell.id === 'nbcell_intro' && tree.payload.result.nodes.every(node => node.cellId === 'nbcell_intro'), tree.stderr || tree.stdout);
    const direct = await runCopiedCli(base, info.token, cellCommand);
    assert('copied Notebook command executes directly in the system shell', direct.code === 0 && direct.payload.target.cell.id === 'nbcell_code' && direct.payload.result.nodes.every(node => node.cellId === 'nbcell_code'), direct.stderr || direct.stdout);
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas compact right-click CLI target E2E passed');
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
