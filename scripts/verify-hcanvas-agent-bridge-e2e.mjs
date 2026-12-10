#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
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

async function runCli(base, token, args, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/hcanvas.js', 'agent', ...args, '--url', base, '--token', token], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      reject(new Error('CLI timed out: agent ' + args.join(' ')));
    }, timeoutMs);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => { clearTimeout(timer); if (!settled) { settled = true; reject(error); } });
    child.once('close', code => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      const raw = (code === 0 ? stdout : stderr).trim();
      let payload = null;
      try { payload = JSON.parse(raw); } catch { /* The assertion includes the raw process output. */ }
      resolve({ code, stdout, stderr, payload });
    });
  });
}

async function waitForValue(read, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for asynchronous Agent state');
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
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Agent Bridge E2E', preset: { id: 'infinite', title: 'Agent canvas', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [{ id: 'block_agent_selection', type: 'text', name: 'Selected canvas text', text: 'Only this block is shared', x: 200, y: 200, w: 240, h: 100, z: 1 }] } }) });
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

    await page.waitForFunction(() => window.hcanvasAgent.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_agent_source'));
    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_agent_source")'));
    await page.locator('[data-nb-cell="cell_agent"]').waitFor();
    const capturedSelection = await page.evaluate(({ docId }) => window.hcanvasAgent.selections.capture({
      source: { kind: 'page', docId, pageId: 'page_agent_source' },
      revision: 1,
      items: [{ id: 'cell_agent', type: 'codeCell', view: 'codeAndOutput', label: 'print("before-agent")', language: 'python', source: 'print("before-agent")', outputs: [] }],
    }), { docId: doc.id });
    assert('selection snapshot contains only the selected cell', capturedSelection.items.length === 1 && capturedSelection.items[0].id === 'cell_agent');
    const selectionId = capturedSelection.selectionId;
    const nativeRun = await page.evaluate(id => window.hcanvasAgent.runCode('const selection = await hc.selection.get(); return { selectionId: selection.selectionId, items: selection.items.map(item => ({ id: item.id, type: item.type, source: item.source })) };', { selectionId: id }), selectionId);
    const nativeResult = nativeRun.result;
    assert('native Worker reads the bound selection with an audit entry', nativeResult.selectionId === selectionId && nativeResult.items.length === 1 && nativeResult.items[0].type === 'codeCell' && nativeRun.audit.some(entry => entry.action === 'selection.get' && entry.ok), JSON.stringify(nativeResult));
    const restored = await page.evaluate(id => window.hcanvasAgent.selections.get(id), selectionId);
    assert('selection ID restores immutable source and revision metadata', restored.items[0].source === 'print("before-agent")' && restored.revision === 1 && restored.source.pageId === 'page_agent_source', JSON.stringify(restored));
    const editedRun = await page.evaluate(id => window.hcanvasAgent.runCode('const selection = await hc.selection.get(); return { editedCode: true, source: selection.items[0].source };', { selectionId: id }), selectionId);
    assert('user can run edited code against the same selection', editedRun.result.editedCode === true && editedRun.result.source === 'print("before-agent")', JSON.stringify(editedRun.result));

    await page.evaluate(pageId => window.hcanvasAgent.runCode('await hc.ui.click("page:' + pageId + '"); await hc.ui.click("block:block_agent_selection")'), doc.pages[0].id);
    await page.locator('#sendSelectionToAgentCode').click();
    await page.locator('#agentHandoffTitle').waitFor();
    const canvasSelection = await page.evaluate(() => window.hcanvasAgent.selections.get());
    assert('canvas handoff contains the selected block, not the whole document', canvasSelection.items.length === 1 && canvasSelection.items[0].id === 'block_agent_selection' && canvasSelection.items[0].type === 'canvasBlock' && canvasSelection.items[0].view === 'canvas', JSON.stringify(canvasSelection));
    await page.locator('#agentCodeInput').fill('await hc.ui.waitFor({ ref: "cell:never", timeoutMs: 10000 })');
    await page.locator('[data-agent-run]').click();
    await page.locator('[data-agent-cancel]').click();
    await page.waitForFunction(() => document.querySelector('[data-agent-status]')?.textContent?.toLowerCase().includes('cancel'));
    assert('native handoff cancels an active Worker run', true);
    await page.locator('[data-agent-close]').click();
    const missingSelection = await page.evaluate(async () => {
      try { await window.hcanvasAgent.runCode('return hc.selection.get()', { selectionId: 'sel_missing' }); return ''; } catch (error) { return String(error.message || error); }
    });
    assert('Worker reports an unknown selection without exposing other snapshots', missingSelection.includes('Selection not found'), missingSelection);
    const expiredSelection = await page.evaluate(async id => {
      window.hcanvasAgent.selections.entries.get(id).expiresAt = new Date(0).toISOString();
      try { await window.hcanvasAgent.runCode('return hc.selection.get()', { selectionId: id }); return ''; } catch (error) { return String(error.message || error); }
    }, selectionId);
    assert('Worker diagnoses expired selection snapshots', expiredSelection.includes('Selection expired'), expiredSelection);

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

    const firstSession = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(item => item.startsWith('hcanvas:window-session:'));
      return key ? sessionStorage.getItem(key) : '';
    });
    const second = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    second.on('pageerror', error => errors.push(error.message));
    await second.goto(base, { waitUntil: 'domcontentloaded' });
    await second.waitForFunction(() => Boolean(window.hcanvasAgent));
    const secondSession = await second.evaluate(() => {
      const key = Object.keys(sessionStorage).find(item => item.startsWith('hcanvas:window-session:'));
      return key ? sessionStorage.getItem(key) : '';
    });
    await waitForValue(async () => (await api('/api/agent/windows')).body.windows?.length === 2);
    assert('two Hcanvas windows register independent Agent sessions', Boolean(firstSession) && Boolean(secondSession) && firstSession !== secondSession, firstSession + ' / ' + secondSession);
    const windowList = await runCli(base, info.token, ['windows', '--pretty']);
    assert('CLI lists connected windows as JSON', windowList.code === 0 && windowList.payload.windows.length === 2, windowList.stderr);
    const ambiguous = await runCli(base, info.token, ['tree']);
    assert('CLI requires a window when the target is ambiguous', ambiguous.code !== 0 && ambiguous.payload.code === 'session_required' && ambiguous.payload.status === 409 && ambiguous.payload.payload.availableSessions.length === 2, ambiguous.stderr);
    const cliTree = await runCli(base, info.token, ['tree', '--session', firstSession, '--role', 'page', '--limit', '10', '--pretty']);
    assert('CLI tree returns the specified window semantic snapshot', cliTree.code === 0 && cliTree.payload.session === firstSession && cliTree.payload.result.nodes.some(node => node.pageId === 'page_agent_source'), cliTree.stderr || cliTree.stdout);

    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_agent_source")'));
    await page.locator('[data-nb-cell="cell_agent"]').waitFor();
    const currentDoc = (await api('/api/docs/' + doc.id)).body.doc;
    const cliCaptured = await page.evaluate(({ docId, revision }) => window.hcanvasAgent.selections.capture({
      source: { kind: 'page', docId, pageId: 'page_agent_source' },
      revision,
      items: [{ id: 'cell_agent', type: 'codeCell', view: 'codeAndOutput', label: 'print("agent-bridge-ok")', language: 'python', source: 'print("agent-bridge-ok")', outputs: [] }],
    }), { docId: doc.id, revision: currentDoc.revision });
    const cliSelectionId = cliCaptured.selectionId;
    const selectionScript = path.join(workspace, 'read-selection.js');
    await writeFile(selectionScript, 'const selection = await hc.selection.get(); return { selectionId: selection.selectionId, item: selection.items[0], process: typeof process, fetch: typeof fetch };', 'utf8');
    const cliSelection = await runCli(base, info.token, ['run', '--file', selectionScript, '--session', firstSession, '--selection', cliSelectionId, '--timeout', '10000', '--pretty']);
    assert('CLI run reads the chosen selection in the specified window Worker', cliSelection.code === 0 && cliSelection.payload.session === firstSession && cliSelection.payload.result.selectionId === cliSelectionId && cliSelection.payload.result.item.id === 'cell_agent' && cliSelection.payload.result.item.source === 'print("agent-bridge-ok")' && cliSelection.payload.audit[0].action === 'selection.get', cliSelection.stderr || cliSelection.stdout);
    assert('CLI code never executes in the Hcanvas server or with network globals', cliSelection.payload.result.process === 'undefined' && cliSelection.payload.result.fetch === 'undefined', cliSelection.stdout);
    const otherWindowSelection = await runCli(base, info.token, ['run', '--file', selectionScript, '--session', secondSession, '--selection', cliSelectionId]);
    assert('selection snapshots cannot be read across windows', otherWindowSelection.code !== 0 && otherWindowSelection.payload.code === 'selection_not_found', otherWindowSelection.stderr);
    const noSelection = await runCli(base, info.token, ['run', '--file', selectionScript, '--session', secondSession]);
    assert('CLI diagnoses a window with no shared selection', noSelection.code !== 0 && noSelection.payload.code === 'selection_missing', noSelection.stderr);
    const missingRemote = await runCli(base, info.token, ['run', '--file', selectionScript, '--session', firstSession, '--selection', 'sel_missing']);
    assert('CLI returns structured missing-selection errors', missingRemote.code !== 0 && missingRemote.payload.status === 404 && missingRemote.payload.code === 'selection_not_found' && missingRemote.payload.payload.audit[0].ok === false, missingRemote.stderr);
    await page.evaluate(id => { window.hcanvasAgent.selections.entries.get(id).expiresAt = new Date(0).toISOString(); }, cliSelectionId);
    const expiredRemote = await runCli(base, info.token, ['run', '--file', selectionScript, '--session', firstSession, '--selection', cliSelectionId]);
    assert('CLI returns structured expired-selection errors', expiredRemote.code !== 0 && expiredRemote.payload.status === 410 && expiredRemote.payload.code === 'selection_expired', expiredRemote.stderr);

    const waitScript = path.join(workspace, 'wait.js');
    await writeFile(waitScript, 'await hc.ui.waitFor({ ref: "cell:never", timeoutMs: 10000 })', 'utf8');
    const cancelling = runCli(base, info.token, ['run', '--file', waitScript, '--session', firstSession, '--timeout', '10000']);
    const pendingCancel = await waitForValue(async () => (await api('/api/agent/requests')).body.requests?.find(item => item.session === firstSession));
    const cancelResult = await api('/api/agent/requests/' + pendingCancel.requestId, { method: 'DELETE', body: JSON.stringify({ session: firstSession }) });
    const cancelledCli = await cancelling;
    assert('service cancellation aborts the pending CLI and Worker request', cancelResult.status === 200 && cancelResult.body.cancelled && cancelledCli.code !== 0 && cancelledCli.payload.code === 'agent_cancelled', cancelledCli.stderr);
    const loopScript = path.join(workspace, 'loop.js');
    await writeFile(loopScript, 'while (true) {}', 'utf8');
    const timedOutCli = await runCli(base, info.token, ['run', '--file', loopScript, '--session', firstSession, '--timeout', '250']);
    assert('CLI timeout terminates runaway Worker code', timedOutCli.code !== 0 && timedOutCli.payload.code === 'agent_timeout' && timedOutCli.payload.status === 504, timedOutCli.stderr);
    const networkScript = path.join(workspace, 'network.js');
    await writeFile(networkScript, 'return import("https://example.com/module.js")', 'utf8');
    const rejectedNetwork = await runCli(base, info.token, ['run', '--file', networkScript, '--session', firstSession]);
    assert('CLI cannot bypass Worker network restrictions', rejectedNetwork.code !== 0 && rejectedNetwork.payload.code === 'agent_execution_failed' && rejectedNetwork.payload.error.includes('not allowed'), rejectedNetwork.stderr);

    const disconnecting = runCli(base, info.token, ['run', '--file', waitScript, '--session', secondSession, '--timeout', '10000']);
    await waitForValue(async () => (await api('/api/agent/requests')).body.requests?.find(item => item.session === secondSession));
    await second.close();
    const disconnectedCli = await disconnecting;
    assert('closing the target window rejects its pending CLI request', disconnectedCli.code !== 0 && disconnectedCli.payload.code === 'window_disconnected' && disconnectedCli.payload.status === 503, disconnectedCli.stderr);
    await waitForValue(async () => (await api('/api/agent/windows')).body.windows?.length === 1);
    const remainingTree = await runCli(base, info.token, ['tree', '--limit', '5']);
    assert('remaining window accepts new work after cancellation timeout and disconnect', remainingTree.code === 0 && remainingTree.payload.session === firstSession, remainingTree.stderr || remainingTree.stdout);
    const unauthenticated = await fetch(base + '/api/agent/windows');
    assert('Agent window routes require the local service token', unauthenticated.status === 401);
    assert('no MCP or external Agent runtime is used', requests.every(url => !/mcp|claude|codex/i.test(url)));
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas native and CLI Agent Bridge E2E passed');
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
