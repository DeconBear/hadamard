#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_TARGET_E2E_PORT || 46998);
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-target-'));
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
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'CV Notebook', preset: { id: 'infinite', title: 'Figures', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [{ id: 'block_intro', type: 'text', text: 'Figure', x: 200, y: 200, w: 180, h: 90, z: 1 }] } }) });
    const doc = created.body.doc;
    await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page: { id: 'page_intro', name: 'Introduction', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [
      { id: 'nbcell_intro', kind: 'markdown', source: '# Introduction\n\nTargeted explanation.' },
      { id: 'nbcell_code', kind: 'code', source: 'print("target")', language: 'python', kernelId: 'python', executable: true, outputs: [] },
    ] } } } } ] }) });

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      window.__copiedTargets = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
        writeText: async text => { window.__copiedTargets.push(String(text)); },
        readText: async () => window.__copiedTargets[window.__copiedTargets.length - 1] || '',
      } });
    });
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.hcanvasAgent?.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_intro'));
    await page.locator('#copyAgentTargetBtn').click();
    const inspectorTarget = await page.evaluate(() => JSON.parse(window.__copiedTargets.at(-1)));
    assert('Inspector copies named document, page and window target', inspectorTarget.document.title === 'CV Notebook' && inspectorTarget.page.title === 'Figures' && inspectorTarget.windowSessionId.startsWith('session_') && inspectorTarget.source.docId === doc.id && !('token' in inspectorTarget), JSON.stringify(inspectorTarget));
    await page.locator('#copyAgentCliBtn').click();
    const inspectorCli = await page.evaluate(() => window.__copiedTargets.at(-1));
    assert('Inspector CLI command targets the active page and window', inspectorCli.includes('hcanvas agent tree') && inspectorCli.includes('--session "session_') && inspectorCli.includes('--page "' + doc.pages[0].id + '"') && !inspectorCli.includes(info.token), inspectorCli);

    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_intro")'));
    await page.locator('[data-nb-cell="nbcell_code"]').waitFor();
    assert('Inspector follows page navigation with readable names', (await page.locator('.agent-target-title').textContent()).includes('Introduction'));
    await page.locator('[data-nb-cell="nbcell_code"]').click({ position: { x: 8, y: 8 } });
    await page.locator('[data-nb-agent]').click();
    await page.locator('#agentHandoffTitle').waitFor();
    const selectionId = await page.locator('[data-agent-selection-id]').textContent();
    await page.locator('[data-agent-copy-target]').click();
    const selectionTarget = await page.evaluate(() => JSON.parse(window.__copiedTargets.at(-1)));
    assert('selection dialog copies exact cell target with temporary snapshot metadata', selectionTarget.page.id === 'page_intro' && selectionTarget.cell.id === 'nbcell_code' && selectionTarget.selection.id === selectionId && selectionTarget.revision === 1 && !('token' in selectionTarget), JSON.stringify(selectionTarget));
    await page.locator('[data-agent-copy-cli]').click();
    const selectionCli = await page.evaluate(() => window.__copiedTargets.at(-1));
    assert('selection CLI command includes run session and selection but no token', selectionCli.includes('agent run --file script.js') && selectionCli.includes('--session "' + selectionTarget.windowSessionId + '"') && selectionCli.includes('--selection "' + selectionId + '"') && !selectionCli.includes(info.token), selectionCli);
    await writeFile(path.join(workspace, 'target.json'), JSON.stringify(selectionTarget, null, 2), 'utf8');
    await page.locator('[data-agent-close]').click();
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Agent Target UI E2E passed');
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
