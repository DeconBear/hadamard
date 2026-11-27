#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_AGENT_E2E_PORT || 46990);
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-bridge-'));
  try {
    await mkdir(path.join(workspace, 'extensions'), { recursive: true });
    await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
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
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Agent Bridge E2E', preset: { id: 'infinite', title: 'Agent canvas', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] } }) });
    const doc = created.body.doc;
    const added = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page: {
      id: 'page_agent_source', name: 'Agent source', mode: 'extension', width: 1280, height: 820, background: '#fff',
      extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [
        { id: 'markdown_agent', kind: 'markdown', source: '# Agent Notebook' },
        { id: 'cell_agent', kind: 'code', source: 'print("before-agent")', kernelId: 'python', language: 'python', executable: true, outputs: [] },
      ] } },
    } }] }) });
    assert('Agent test document and Notebook are ready', created.status === 201 && added.status === 200, JSON.stringify(added.body));

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.hcanvasAgent));
    const firstPage = await page.evaluate(() => window.hcanvasAgent.snapshot({ limit: 5 }));
    assert('semantic snapshots are bounded and paginated', firstPage.nodes.length <= 5 && firstPage.total > 5 && Boolean(firstPage.nextCursor), JSON.stringify(firstPage));
    const secondPage = await page.evaluate(cursor => window.hcanvasAgent.snapshot({ limit: 5, cursor }), firstPage.nextCursor);
    assert('semantic cursor returns the next slice without duplicate snapshot ids', secondPage.id !== firstPage.id && secondPage.nodes.length > 0);

    const code = `
      const initial = await hc.ui.tree({ limit: 500 });
      const source = hc.find(initial, { role: 'page', name: 'Agent source' })[0];
      if (!source) throw new Error('Source page missing');
      await hc.ui.click(source.ref);
      await hc.ui.waitFor({ ref: 'editor:cell_agent', timeoutMs: 5000 });
      await hc.ui.fill('editor:cell_agent', 'print("agent-bridge-ok")');
      await hc.ui.press('runCell:cell_agent', 'Enter');
      await hc.ui.waitFor({ ref: 'cell:cell_agent', output: 'agent-bridge-ok', state: { status: 'ok' }, timeoutMs: 15000 });
      await hc.ui.click('addCellToCanvas:cell_agent');
      await hc.ui.waitFor({ ref: 'dom:notebookRefTarget', timeoutMs: 5000 });
      const destinations = await hc.ui.tree({ limit: 500 });
      const canvas = hc.find(destinations, { role: 'page', name: 'Agent canvas' })[0];
      if (!canvas) throw new Error('Canvas destination missing');
      await hc.ui.fill('dom:notebookRefView', 'output');
      await hc.ui.fill('dom:notebookRefTarget', 'page:' + canvas.docId + ':' + canvas.pageId);
      await hc.ui.click('dom:notebookRefCreate');
      await hc.ui.waitFor({ role: 'notebookReference', text: 'agent-bridge-ok', timeoutMs: 10000 });
      const finalTree = await hc.ui.tree({ role: 'notebookReference', limit: 20 });
      return { references: finalTree.nodes.map(node => ({ ref: node.ref, cellId: node.cellId })), revision: finalTree.revision };
    `;
    const run = await page.evaluate(code => window.hcanvasAgent.runCode(code, { timeoutMs: 30000 }), code);
    assert('model code drives Notebook edit, run, wait and canvas reference creation', run.result.references.length === 1 && run.result.references[0].cellId === 'cell_agent', JSON.stringify(run));
    assert('semantic actions produce a successful audit trail', run.audit.length >= 8 && run.audit.every(entry => entry.ok), JSON.stringify(run.audit));
    await page.locator('.notebook-reference .notebook-ref-output').getByText('agent-bridge-ok').waitFor();
    assert('canvas displays the result produced by code', true);

    const safety = await page.evaluate(() => window.hcanvasAgent.runCode(`return {
      process: typeof process,
      require: typeof require,
      fetch: typeof fetch,
      websocket: typeof WebSocket,
      worker: typeof Worker,
      indexedDB: typeof indexedDB,
      parentDom: (() => { try { return String(parent.document); } catch { return 'denied'; } })()
    }`));
    assert('sandbox denies Node, network globals and parent DOM access', safety.result.process === 'undefined' && safety.result.require === 'undefined' && safety.result.fetch === 'undefined' && safety.result.websocket === 'undefined' && safety.result.worker === 'undefined' && safety.result.indexedDB === 'undefined' && safety.result.parentDom === 'denied', JSON.stringify(safety.result));
    const networkSyntax = await page.evaluate(async () => {
      try { await window.hcanvasAgent.runCode('return import("https://example.com/module.js")'); return ''; } catch (error) { return String(error.message || error); }
    });
    assert('dynamic module network access is blocked before execution', networkSyntax.includes('not allowed'), networkSyntax);
    const timeout = await page.evaluate(async () => {
      try { await window.hcanvasAgent.runCode('while (true) {}', { timeoutMs: 250 }); return ''; } catch (error) { return String(error.message || error); }
    });
    assert('infinite model code is terminated by timeout', timeout.includes('timed out'), timeout);
    const cancelled = await page.evaluate(async () => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(), 120);
      try { await window.hcanvasAgent.runCode('await hc.ui.waitFor({ ref: "cell:missing", timeoutMs: 10000 })', { signal: controller.signal, timeoutMs: 2000 }); return ''; } catch (error) { return String(error.message || error); }
    });
    assert('Agent code and pending wait can be cancelled', cancelled.toLowerCase().includes('cancel'), cancelled);
    assert('no MCP or external Agent runtime is used', requests.every(url => !/mcp|claude|codex/i.test(url)));
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas Agent Bridge E2E passed');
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
