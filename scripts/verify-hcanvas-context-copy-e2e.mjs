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
    const cellTarget = await page.evaluate(() => JSON.parse(window.__copiedContexts.at(-1)));
    assert('Notebook right-click copies exact cell content and all targeting metadata', cellTarget.document.title === 'Context copy' && cellTarget.page.id === 'page_intro' && cellTarget.cell.id === 'nbcell_code' && cellTarget.content.items.length === 1 && cellTarget.content.items[0].source === 'print("actual code")' && cellTarget.windowSessionId.startsWith('session_') && !cellTarget.selection && !('token' in cellTarget), JSON.stringify(cellTarget));

    await page.locator('[data-nb-cell="nbcell_intro"]').evaluate(element => { element.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); });
    assert('Notebook range selection includes both cells before copying', await page.locator('[data-nb-cell][aria-selected="true"]').count() === 2, await page.locator('[data-nb-cell][aria-selected="true"]').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell).join(',')));
    await page.locator('[data-nb-cell="nbcell_intro"]').click({ button: 'right', position: { x: 12, y: 12 } });
    await page.locator('[data-context-copy]').click();
    const multiTarget = await page.evaluate(() => JSON.parse(window.__copiedContexts.at(-1)));
    assert('Notebook multi-selection copies all and only selected cells', multiTarget.content.items.length === 2 && multiTarget.content.items.map(item => item.id).join(',') === 'nbcell_intro,nbcell_code', JSON.stringify(multiTarget.content));

    await page.evaluate(pageId => window.hcanvasAgent.runCode('await hc.ui.click("page:' + pageId + '")'), doc.pages[0].id);
    await page.locator('.block-wrap[data-block-id="block_one"] .block-hit').click();
    await page.locator('.block-wrap[data-block-id="block_two"] .block-hit').click({ modifiers: ['Control'] });
    await page.locator('.block-wrap[data-block-id="block_two"] .block-hit').click({ button: 'right' });
    await page.locator('[data-hc-action="copy-context"]').click();
    const canvasTarget = await page.evaluate(() => JSON.parse(window.__copiedContexts.at(-1)));
    assert('Canvas right-click copies selected blocks with concrete data', canvasTarget.content.items.length === 2 && canvasTarget.content.items[0].block.id === 'block_one' && canvasTarget.content.items[1].block.id === 'block_two' && canvasTarget.content.items[0].block.text === 'First shape' && !canvasTarget.selection, JSON.stringify(canvasTarget.content));

    await page.locator('.page-item[data-page-id="page_intro"]').click({ button: 'right' });
    await page.locator('.page-context-menu').getByText('Copy context', { exact: true }).click();
    const pageTarget = await page.evaluate(() => JSON.parse(window.__copiedContexts.at(-1)));
    assert('page right-click copies the whole page only when explicitly chosen', pageTarget.content.kind === 'page' && pageTarget.content.items.length === 2 && pageTarget.content.items[0].source === '# Actual explanation' && pageTarget.page.id === 'page_intro', JSON.stringify(pageTarget.content));

    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_intro")'));
    const targetFile = path.join(workspace, 'context.json');
    await writeFile(targetFile, JSON.stringify(multiTarget), 'utf8');
    const script = path.join(workspace, 'read-context.js');
    await writeFile(script, 'const selection = await hc.selection.get(); return { selectionId: selection.selectionId, source: selection.source, items: selection.items.map(item => ({ id: item.id, source: item.source })) };', 'utf8');
    const run = await runCli(base, info.token, ['run', '--file', script, '--target', targetFile]);
    assert('copied context works inline without creating a temporary selection', run.code === 0 && run.payload.result.selectionId.startsWith('sel_inline_') && run.payload.result.items.length === 2 && run.payload.result.items[1].source === 'print("actual code")' && run.payload.audit.some(entry => entry.action === 'selection.get' && entry.ok), run.stderr || run.stdout);
    assert('inline selection retains native page source and revision', run.payload.result.source.docId === doc.id && run.payload.result.source.pageId === 'page_intro' && run.payload.target.stale === false, run.stdout);
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas right-click context and inline CLI E2E passed');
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
