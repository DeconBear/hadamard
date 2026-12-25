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

async function runCli(base, token, args, command = 'agent') {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/hcanvas.js', command, ...args, '--url', base, '--token', token, '--pretty'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Target CLI timed out: ' + args.join(' '))); }, 20000);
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
    const windowSessionId = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(item => item.startsWith('hcanvas:window-session:'));
      return key ? sessionStorage.getItem(key) || '' : '';
    });
    assert('Inspector keeps Agent details collapsed until requested', await page.locator('.agent-target-disclosure').getAttribute('open') === null);
    await page.locator('.agent-target-disclosure > summary').click();
    await page.locator('#copyAgentDocCliBtn').click();
    const inspectorDocCli = await page.evaluate(() => window.__copiedTargets.at(-1));
    assert('Inspector copies a document CLI command', inspectorDocCli.startsWith('hcanvas read "' + doc.id + '"') && inspectorDocCli.includes('--workspace') && inspectorDocCli.includes('--format outline') && !inspectorDocCli.includes('--page') && !inspectorDocCli.includes(info.token), inspectorDocCli);
    await page.locator('#copyAgentPageCliBtn').click();
    const inspectorPageCli = await page.evaluate(() => window.__copiedTargets.at(-1));
    assert('Inspector copies a page CLI command', inspectorPageCli.startsWith('hcanvas read "' + doc.id + '"') && inspectorPageCli.includes('--page "' + doc.pages[0].id + '"') && inspectorPageCli.includes('--format page') && !inspectorPageCli.includes(info.token), inspectorPageCli);

    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_intro")'));
    await page.locator('[data-nb-cell="nbcell_code"]').waitFor();
    assert('Inspector follows page navigation with readable names', (await page.locator('.agent-target-disclosure > summary').textContent()).includes('Introduction'));
    const capturedSelection = await page.evaluate(({ docId }) => window.hcanvasAgent.selections.capture({
      source: { kind: 'page', docId, pageId: 'page_intro' },
      revision: 1,
      items: [{ id: 'nbcell_code', type: 'codeCell', view: 'codeAndOutput', label: 'print("target")', language: 'python', source: 'print("target")', outputs: [] }],
    }), { docId: doc.id });
    const selectionId = capturedSelection.selectionId;
    const selectionTarget = {
      version: 1,
      document: { id: doc.id, title: 'CV Notebook' },
      page: { id: 'page_intro', title: 'Introduction' },
      cell: { id: 'nbcell_code', type: 'codeCell' },
      source: { kind: 'page', docId: doc.id, pageId: 'page_intro' },
      revision: 1,
      windowSessionId,
      selection: { id: selectionId, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    };
    assert('selection snapshot is available for CLI targeting', Boolean(windowSessionId.startsWith('session_')) && selectionId.startsWith('sel_') && capturedSelection.items[0].id === 'nbcell_code');
    const targetFile = path.join(workspace, 'target.json');
    await writeFile(targetFile, JSON.stringify(selectionTarget, null, 2), 'utf8');
    const script = path.join(workspace, 'read-target.js');
    await writeFile(script, 'const selection = await hc.selection.get(); return { selectionId: selection.selectionId, cell: selection.items[0].id, process: typeof process };', 'utf8');
    const tree = await runCli(base, info.token, ['tree', '--target', targetFile]);
    assert('CLI tree resolves target file and filters the exact cell', tree.code === 0 && tree.payload.target.page.id === 'page_intro' && tree.payload.target.cell.id === 'nbcell_code' && tree.payload.result.nodes.every(node => node.cellId === 'nbcell_code') && !tree.payload.target.stale, tree.stderr || tree.stdout);
    const run = await runCli(base, info.token, ['run', '--file', script, '--target', targetFile]);
    assert('CLI run executes against the resolved target and returns it', run.code === 0 && run.payload.result.selectionId === selectionId && run.payload.result.cell === 'nbcell_code' && run.payload.result.process === 'undefined' && run.payload.target.windowSessionId === selectionTarget.windowSessionId, run.stderr || run.stdout);
    const inline = await runCli(base, info.token, ['tree', '--target', JSON.stringify(selectionTarget)]);
    const atFile = await runCli(base, info.token, ['tree', '--target', '@' + targetFile]);
    assert('CLI accepts inline JSON and @target file forms', inline.code === 0 && atFile.code === 0, inline.stderr + atFile.stderr);
    const staleTarget = { ...selectionTarget, revision: 0 };
    const staleFile = path.join(workspace, 'stale-target.json');
    await writeFile(staleFile, JSON.stringify(staleTarget), 'utf8');
    const stale = await runCli(base, info.token, ['tree', '--target', staleFile]);
    assert('revision changes are reported as stale instead of a wrong page', stale.code === 0 && stale.payload.target.stale === true && stale.payload.target.baseRevision === 0 && stale.payload.target.revision === 1, stale.stderr || stale.stdout);
    const wrongPage = { ...selectionTarget, page: { id: 'page_missing', title: 'Missing demo' } };
    const wrongPageResult = await runCli(base, info.token, ['tree', '--target', JSON.stringify(wrongPage)]);
    assert('missing page returns readable candidates', wrongPageResult.code !== 0 && wrongPageResult.payload.code === 'target_page_not_found' && wrongPageResult.payload.payload.availablePages.some(page => page.title === 'Figures') && wrongPageResult.payload.payload.availablePages.some(page => page.title === 'Introduction'), wrongPageResult.stderr);
    const inactivePage = { ...selectionTarget, page: { id: doc.pages[0].id, title: 'Figures' } };
    const inactiveResult = await runCli(base, info.token, ['tree', '--target', JSON.stringify(inactivePage)]);
    assert('inactive page names the page that must be opened', inactiveResult.code !== 0 && inactiveResult.payload.code === 'target_page_not_active' && inactiveResult.payload.error.includes('Figures') && inactiveResult.payload.payload.availablePages.some(page => page.title === 'Introduction'), inactiveResult.stderr);
    const wrongWindow = await runCli(base, info.token, ['tree', '--target', JSON.stringify({ ...selectionTarget, windowSessionId: 'session_other' })]);
    assert('unknown target window is rejected with available sessions', wrongWindow.code !== 0 && wrongWindow.payload.code === 'window_not_connected' && wrongWindow.payload.payload.availableSessions.includes(selectionTarget.windowSessionId), wrongWindow.stderr);
    const rebound = await runCli(base, info.token, ['tree', '--target', JSON.stringify({ ...selectionTarget, windowSessionId: 'session_other' }), '--activate']);
    assert('activation rebinds a stale window when only one window is available', rebound.code === 0 && rebound.payload.session === selectionTarget.windowSessionId && rebound.payload.target.cell.id === 'nbcell_code', rebound.stderr || rebound.stdout);

    await page.evaluate(pageId => window.hcanvasAgent.runCode('await hc.ui.click("page:' + pageId + '")'), doc.pages[0].id);
    const pageActivated = await runCli(base, info.token, ['tree', '--target', targetFile, '--activate']);
    assert('activation opens the target page before resolving the cell', pageActivated.code === 0 && pageActivated.payload.target.page.id === 'page_intro' && pageActivated.payload.result.nodes.every(node => node.cellId === 'nbcell_code'), pageActivated.stderr || pageActivated.stdout);
    await page.evaluate(pageId => window.hcanvasAgent.runCode('await hc.ui.click("page:' + pageId + '")'), doc.pages[0].id);
    const runActivated = await runCli(base, info.token, ['run', '--file', script, '--target', targetFile, '--activate']);
    assert('run activation navigates before executing against the bound selection', runActivated.code === 0 && runActivated.payload.result.selectionId === selectionId && runActivated.payload.result.cell === 'nbcell_code' && runActivated.payload.target.page.id === 'page_intro', runActivated.stderr || runActivated.stdout);

    const otherCreated = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Other active document', preset: { id: 'infinite', title: 'Other page', mode: 'infinite', width: 800, height: 600, background: '#fff', blocks: [] } }) });
    const otherDoc = otherCreated.body.doc;
    await page.locator('[data-sidebar-target="canvases"]').click();
    await page.locator('#docsList .doc-item[data-doc-id="' + otherDoc.id + '"]').click();
    await page.waitForFunction(pageId => window.hcanvasAgent.snapshot({ limit: 100 }).nodes.some(node => node.ref === 'page:' + pageId), otherDoc.pages[0].id);
    const documentActivated = await runCli(base, info.token, ['tree', '--target', targetFile, '--activate']);
    assert('activation opens a different target document and page', documentActivated.code === 0 && documentActivated.payload.target.document.id === doc.id && documentActivated.payload.target.page.id === 'page_intro' && documentActivated.payload.result.nodes.every(node => node.cellId === 'nbcell_code'), documentActivated.stderr || documentActivated.stdout);

    const missingDocument = await runCli(base, info.token, ['tree', '--target', JSON.stringify({ ...selectionTarget, document: { id: 'doc_missing', title: 'Missing document' } }), '--activate']);
    assert('missing activation document returns available workspace documents', missingDocument.code !== 0 && missingDocument.payload.code === 'target_document_not_found' && missingDocument.payload.payload.availableDocuments.some(item => item.id === doc.id) && missingDocument.payload.payload.availableDocuments.some(item => item.id === otherDoc.id), missingDocument.stderr || missingDocument.stdout);
    const reopened = await runCli(base, info.token, ['CV Notebook', '--page', 'page_intro', '--session', windowSessionId], 'open');
    assert('open CLI activates a document by title and returns the opened target', reopened.code === 0 && reopened.payload.opened.docId === doc.id && reopened.payload.opened.pageId === 'page_intro' && reopened.payload.opened.session === windowSessionId, reopened.stderr || reopened.stdout);
    await page.waitForFunction(() => document.querySelector('#docTitle')?.value === 'CV Notebook' && document.querySelector('.notebook-host')?.textContent?.includes('Introduction'));
    assert('open CLI switches the real window to the requested document and page', (await page.locator('#docTitle').inputValue()) === 'CV Notebook');
    const openMissing = await runCli(base, info.token, [doc.id, '--page', 'page_missing'], 'open');
    assert('open CLI reports missing pages with available candidates', openMissing.code !== 0 && openMissing.payload.code === 'page_not_found' && openMissing.payload.payload.availablePages.some(page => page.id === 'page_intro'), openMissing.stderr);

    const missingSelection = await runCli(base, info.token, ['run', '--file', script, '--target', JSON.stringify({ ...selectionTarget, selection: { id: 'sel_missing', expiresAt: selectionTarget.selection.expiresAt } })]);
    assert('target-driven missing selection keeps its structured error', missingSelection.code !== 0 && missingSelection.payload.code === 'selection_not_found', missingSelection.stderr);
    const oldTree = await runCli(base, info.token, ['tree', '--session', selectionTarget.windowSessionId, '--page', 'page_intro']);
    const oldRun = await runCli(base, info.token, ['run', '--file', script, '--session', selectionTarget.windowSessionId, '--selection', selectionId]);
    assert('legacy session selection and page flags remain compatible', oldTree.code === 0 && oldTree.payload.target.page.id === 'page_intro' && oldRun.code === 0 && oldRun.payload.result.selectionId === selectionId, oldTree.stderr + oldRun.stderr);
    await page.evaluate(id => { window.hcanvasAgent.selections.entries.get(id).expiresAt = new Date(0).toISOString(); }, selectionId);
    const expired = await runCli(base, info.token, ['run', '--file', script, '--target', targetFile]);
    assert('target-driven expired selection returns a structured error', expired.code !== 0 && expired.payload.code === 'selection_expired' && expired.payload.status === 410, expired.stderr);

    await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'target-file.hnb.md', content: '# File target\n\n```python hc-cell=cell_file exec\nprint("file")\n```\n' }) });
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'target-file.hnb.md' }).first().click();
    const fileSurface = page.locator('.workspace-view-surface.notebook-host');
    await fileSurface.locator('[data-nb-cell="cell_file"]').waitFor();
    const fileCaptured = await page.evaluate(() => window.hcanvasAgent.selections.capture({
      source: { kind: 'file', rootId: 'root_default', path: 'target-file.hnb.md' },
      revision: 0,
      items: [{ id: 'cell_file', type: 'codeCell', view: 'codeAndOutput', label: 'print("file")', language: 'python', source: 'print("file")', outputs: [] }],
    }));
    const fileSelectionId = fileCaptured.selectionId;
    const fileTarget = {
      version: 1,
      document: { id: 'root_default', title: 'target-file.hnb.md' },
      page: { id: 'target-file.hnb.md', title: 'target-file.hnb.md' },
      cell: { id: 'cell_file', type: 'codeCell' },
      source: { kind: 'file', rootId: 'root_default', path: 'target-file.hnb.md' },
      revision: 0,
      windowSessionId,
      selection: { id: fileSelectionId, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    };
    assert('file Notebook target uses root and path as its source', fileTarget.source.kind === 'file' && fileTarget.source.rootId === 'root_default' && fileTarget.source.path === 'target-file.hnb.md' && fileTarget.cell.id === 'cell_file' && fileTarget.selection.id === fileSelectionId, JSON.stringify(fileTarget));
    const fileTargetPath = path.join(workspace, 'file-target.json');
    await writeFile(fileTargetPath, JSON.stringify(fileTarget), 'utf8');
    const fileTree = await runCli(base, info.token, ['tree', '--target', fileTargetPath]);
    assert('file Notebook target resolves in the topmost file view', fileTree.code === 0 && fileTree.payload.target.source.kind === 'file' && fileTree.payload.target.page.id === 'target-file.hnb.md' && fileTree.payload.result.nodes.every(node => node.cellId === 'cell_file'), fileTree.stderr || fileTree.stdout);
    const fileRun = await runCli(base, info.token, ['run', '--file', script, '--target', fileTargetPath]);
    assert('file Notebook target runs with its own selection snapshot', fileRun.code === 0 && fileRun.payload.result.selectionId === fileSelectionId && fileRun.payload.result.cell === 'cell_file', fileRun.stderr || fileRun.stdout);
    await page.locator('[data-sidebar-target="canvases"]').click();
    await page.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
    await page.waitForFunction(pageId => window.hcanvasAgent.snapshot({ limit: 100 }).nodes.some(node => node.ref === 'page:' + pageId), doc.pages[0].id);
    const fileActivated = await runCli(base, info.token, ['tree', '--target', fileTargetPath, '--activate']);
    assert('activation reopens a file Notebook after switching back to a canvas', fileActivated.code === 0 && fileActivated.payload.target.source.kind === 'file' && fileActivated.payload.target.page.id === 'target-file.hnb.md' && fileActivated.payload.result.nodes.every(node => node.cellId === 'cell_file'), fileActivated.stderr || fileActivated.stdout);
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Agent Target UI and CLI E2E passed');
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
