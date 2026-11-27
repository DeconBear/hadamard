#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_STRESS_E2E_PORT || 46970);
const headingCount = Number(process.env.HCANVAS_STRESS_HEADINGS || 80);
const codeCellCount = Number(process.env.HCANVAS_STRESS_CODE_CELLS || 12);
const referenceCount = Number(process.env.HCANVAS_STRESS_REFERENCES || 60);
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

function referenceBlock(index, docId, pageId) {
  return {
    id: 'block_stress_' + index, type: 'notebook-ref', x: 80 + (index % 6) * 340, y: 80 + Math.floor(index / 6) * 220, w: 300, h: 180, z: index,
    data: { notebookReference: { version: 1, source: { kind: 'page', docId, pageId }, cellId: 'cell_stress', view: 'output' } },
  };
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-notebook-stress-'));
  const report = { headingCount, codeCellCount, referenceCount, metrics: {} };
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
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Notebook stress', preset: { id: 'infinite', title: 'Reference wall', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] } }) });
    assert('stress document created', created.status === 201, JSON.stringify(created.body));
    const doc = created.body.doc;
    const canvasPageId = doc.pages[0].id;
    const notebookPageId = 'page_stress_notebook';
    doc.pages[0].blocks = Array.from({ length: referenceCount }, (_, index) => referenceBlock(index, doc.id, notebookPageId));
    const headings = Array.from({ length: headingCount }, (_, index) => '#'.repeat(index % 6 + 1) + ' Section ' + index).join('\n\n');
    const cells = [{ id: 'markdown_stress', kind: 'markdown', source: headings }, {
      id: 'cell_stress', kind: 'code', source: 'print("stress-v1")', kernelId: 'python', language: 'python', executable: true, executionCount: 1,
      outputs: [{ id: 'out_initial', kind: 'text', text: 'stress-v1' }],
    }];
    for (let index = 1; index < codeCellCount; index += 1) cells.push({ id: 'cell_' + index, kind: 'code', source: 'print(' + index + ')', kernelId: 'python', language: 'python', executable: true, outputs: [] });
    const added = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({
      baseRevision: 0,
      ops: [
        { op: 'add_page', page: { id: notebookPageId, name: 'Stress source', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells } } } },
        ...Array.from({ length: referenceCount }, (_, index) => ({ op: 'add_block', pageId: canvasPageId, block: referenceBlock(index, doc.id, notebookPageId) })),
      ],
    }) });
    assert('stress document seeds headings, code and references', added.status === 200, JSON.stringify(added.body));

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const canvasPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const sourcePage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    canvasPage.on('pageerror', error => errors.push('canvas: ' + error.message));
    sourcePage.on('pageerror', error => errors.push('source: ' + error.message));
    let referenceDocReads = 0;
    canvasPage.on('request', request => { if (new URL(request.url()).pathname === '/api/docs/' + doc.id) referenceDocReads += 1; });
    const canvasStart = Date.now();
    await canvasPage.goto(base, { waitUntil: 'domcontentloaded' });
    await canvasPage.locator('.notebook-reference').first().waitFor();
    await canvasPage.waitForFunction(expected => document.querySelectorAll('.notebook-reference').length === expected, referenceCount);
    await canvasPage.waitForFunction(expected => {
      const outputs = [...document.querySelectorAll('.notebook-ref-output')];
      return outputs.length === expected && outputs.every(node => node.textContent?.includes('stress-v1'));
    }, referenceCount);
    report.metrics.firstCanvasMs = Date.now() - canvasStart;
    report.metrics.initialReferenceDocReads = referenceDocReads;
    assert('same-source references render with bounded document reads', referenceDocReads <= 4, 'reads=' + referenceDocReads);

    await sourcePage.goto(base, { waitUntil: 'domcontentloaded' });
    await sourcePage.locator('.page-open[data-page-id="' + notebookPageId + '"]').click();
    const sourceCell = sourcePage.locator('.nb-code[data-nb-cell="cell_stress"]');
    await sourceCell.waitFor();
    await sourcePage.locator('[data-nb-outline-toggle]').click();
    assert('large Notebook outline contains every heading', await sourcePage.locator('[data-nb-heading]').count() === headingCount);
    await sourcePage.locator('[data-nb-heading="' + (headingCount - 1) + '"]').click();
    await sourcePage.waitForFunction(expected => [...document.querySelectorAll('.nb-markdown-body h1,.nb-markdown-body h2,.nb-markdown-body h3,.nb-markdown-body h4,.nb-markdown-body h5,.nb-markdown-body h6')].some(node => node.textContent === expected && node.classList.contains('nb-heading-target')), 'Section ' + (headingCount - 1));
    assert('large outline navigates to the last heading', true);

    const editor = sourceCell.locator('.cm-content');
    for (let version = 2; version <= 4; version += 1) {
      await editor.click();
      await editor.press('Control+A');
      await editor.type('print("stress-v' + version + '")');
      const propagationStart = Date.now();
      await sourceCell.locator('[data-nb-run]').click();
      await sourceCell.locator('.nb-output').getByText('stress-v' + version).waitFor();
      await canvasPage.waitForFunction(expected => {
        const outputs = [...document.querySelectorAll('.notebook-ref-output')];
        return outputs.length === expected.count && outputs.every(node => node.textContent?.includes(expected.text));
      }, { text: 'stress-v' + version, count: referenceCount }, { timeout: 30_000 });
      const metric = 'propagationV' + version + 'Ms';
      report.metrics[metric] = Date.now() - propagationStart;
      console.log('PASS multi-window propagation to all references — v' + version);
    }

    await canvasPage.reload({ waitUntil: 'domcontentloaded' });
    const reopenStart = Date.now();
    await canvasPage.waitForFunction(expected => {
      const outputs = [...document.querySelectorAll('.notebook-ref-output')];
      return outputs.length === expected && outputs.every(node => node.textContent?.includes('stress-v4'));
    }, referenceCount);
    report.metrics.reopenMs = Date.now() - reopenStart;
    assert('all references restore the latest result after reopening', await canvasPage.locator('.notebook-reference').count() === referenceCount);
    report.metrics.totalReferenceDocReads = referenceDocReads;
    assert('multi-window runs keep document reads bounded', referenceDocReads <= 12, 'total reads=' + referenceDocReads);
    assert('no browser page errors in either window', errors.length === 0, errors.join('; '));
    const runtime = await api('/api/runtime');
    const pids = (runtime.body.kernels || []).map(session => session.pid).filter(Number.isFinite);
    for (const session of runtime.body.kernels || []) await api('/api/kernels/' + encodeURIComponent(session.sessionId), { method: 'DELETE' });
    await canvasPage.waitForTimeout(1000);
    const live = pids.filter(pid => { try { process.kill(pid, 0); return true; } catch { return false; } });
    report.metrics.orphanProcesses = live.length;
    assert('stress run leaves no orphan kernel processes', live.length === 0, live.join(','));
    report.ok = true;
    const outDir = path.join(root, 'build-artifacts');
    await mkdir(outDir, { recursive: true });
    const outFile = path.join(outDir, 'hcanvas-notebook-stress.json');
    await writeFile(outFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({ ok: true, file: outFile, metrics: report.metrics }, null, 2));
    console.log('Notebook multi-window stress E2E passed');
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
