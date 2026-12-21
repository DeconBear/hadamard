#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_FIGURE_E2E_PORT || 46994);
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

const sliderHtml = `<input id="range" type="range" min="0" max="10" value="4"><output id="value">4</output><div id="status">starting</div>
<script>
const range = document.querySelector('#range');
const value = document.querySelector('#value');
const status = document.querySelector('#status');
range.addEventListener('input', () => { value.textContent = range.value; });
const states = [];
try { parent.document; states.push('parent-ok'); } catch { states.push('parent-denied'); }
fetch('https://example.com/figure-network').then(() => states.push('network-ok')).catch(() => states.push('offline')).finally(() => { status.textContent = states.join(' '); });
</script>`;

const unsafeSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="240" viewBox="0 0 640 240" onload="alert(1)">
<script>alert(2)</script><rect x="20" y="20" width="600" height="180" rx="18" fill="#6651b8"/>
<image href="https://example.com/tracker.png"/><text x="50" y="125" fill="#fff" font-size="30">Principle diagram</text>
</svg>`;

async function runCli(base, token, script, session, selection) {
  return new Promise((resolve, reject) => {
    const args = ['bin/hcanvas.js', 'agent', 'run', '--file', script, '--session', session, '--selection', selection, '--url', base, '--token', token, '--pretty'];
    const child = spawn(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Figure CLI timed out')); }, 20000);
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
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-notebook-figures-'));
  try {
    await mkdir(path.join(workspace, 'extensions'), { recursive: true });
    await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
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
    await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trust: 'trusted' }) });
    await api('/api/extensions/trust', { method: 'POST', body: JSON.stringify({ id: 'com.hadamard.examples.python-kernel', trusted: true }) });
    const svgUrl = 'data:image/svg+xml;base64,' + Buffer.from(unsafeSvg).toString('base64');
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Notebook Figures E2E', preset: { id: 'infinite', title: 'Canvas', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1', blocks: [] } }) });
    const doc = created.body.doc;
    const cells = [
      { id: 'markdown_figure', kind: 'markdown', source: '# Figure laboratory\n\nGenerated figures stay in this Markdown segment.' },
      { id: 'cell_svg', kind: 'code', source: 'print("svg-output")', language: 'python', kernelId: 'python', executable: true, outputs: [{ id: 'output_svg', kind: 'image', mime: 'image/svg+xml', url: svgUrl, alt: 'Unsafe source SVG' }] },
      { id: 'cell_html', kind: 'code', source: 'print("html-output")', language: 'python', kernelId: 'python', executable: true, outputs: [{ id: 'output_html', kind: 'html', html: sliderHtml }] },
      { id: 'cell_plain', kind: 'code', source: 'print("ordinary-run")', language: 'python', kernelId: 'python', executable: true, outputs: [] },
    ];
    const added = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page: { id: 'page_figures', name: 'Figures', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells } } } }] }) });
    assert('Figure Notebook fixture is ready', added.status === 200, JSON.stringify(added.body));

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors = [];
    const requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.hcanvasAgent?.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_figures'));
    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_figures")'));
    await page.locator('[data-nb-cell="cell_svg"]').waitFor();
    const figureCaptured = await page.evaluate(({ docId }) => window.hcanvasAgent.selections.capture({
      source: { kind: 'page', docId, pageId: 'page_figures' },
      revision: 1,
      items: [{ id: 'cell_svg', type: 'codeCell', view: 'codeAndOutput', label: 'print("svg-output")', language: 'python', source: 'print("svg-output")', outputs: [] }],
    }), { docId: doc.id });
    const selectionId = figureCaptured.selectionId;
    const session = await page.evaluate(() => {
      const key = Object.keys(sessionStorage).find(item => item.startsWith('hcanvas:window-session:'));
      return key ? sessionStorage.getItem(key) : '';
    });
    const agentScript = path.join(workspace, 'insert-svg.js');
    await writeFile(agentScript, `const selection = await hc.selection.get();
return hc.notebook.insertFigure({ kind: 'svg', targetCellId: selection.items[0].id, caption: 'Safe principle', svg: ${JSON.stringify(unsafeSvg)} });`, 'utf8');
    const inserted = await runCli(base, info.token, agentScript, session, selectionId);
    assert('CLI Agent inserts SVG into the selected Notebook', inserted.code === 0 && inserted.payload.result.targetCellId === 'markdown_figure' && inserted.payload.result.kind === 'svg' && inserted.payload.audit.some(entry => entry.action === 'notebook.insertFigure' && entry.ok), inserted.stderr || inserted.stdout);
    const figureId = inserted.payload.result.figureId;
    await page.locator('[data-figure-id="' + figureId + '"] img').waitFor();
    const savedSvg = await page.evaluate(async src => (await fetch(src)).text(), inserted.payload.result.src);
    assert('SVG sanitizer removes scripts, events and external resources', !savedSvg.includes('<script') && !savedSvg.includes('onload') && !savedSvg.includes('example.com') && savedSvg.includes('Principle diagram'), savedSvg);
    assert('Figure remains inside the existing Markdown segment', await page.locator('[data-nb-cell]').count() === 4 && await page.locator('[data-nb-cell="markdown_figure"] [data-figure-id="' + figureId + '"]').count() === 1);
    let firstPersistedSource = '';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      firstPersistedSource = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
      if (firstPersistedSource.includes(figureId)) break;
      await page.waitForTimeout(250);
    }
    assert('first Figure is persisted before any later action', firstPersistedSource.includes(figureId), firstPersistedSource);

    const outside = await page.evaluate(async ({ selectionId }) => {
      try { await window.hcanvasAgent.runCode('return hc.notebook.insertFigure({ kind: "svg", targetCellId: "cell_html", svg: "<svg/>" })', { selectionId }); return ''; } catch (error) { return String(error.message || error); }
    }, { selectionId });
    assert('Agent cannot insert outside the shared selection', outside.includes('outside the shared selection'), outside);

    const htmlInserted = await page.evaluate(async ({ selectionId, html }) => window.hcanvasAgent.runCode(`return hc.notebook.insertFigure({ kind: 'html', targetCellId: 'cell_svg', caption: 'Interactive principle', html: ${JSON.stringify(html)} })`, { selectionId }), { selectionId, html: sliderHtml });
    const htmlId = htmlInserted.result.figureId;
    await page.locator('[data-figure-id="' + htmlId + '"] iframe').waitFor();
    const htmlFrameElement = await page.locator('[data-figure-id="' + htmlId + '"] iframe').elementHandle();
    const htmlFrame = await htmlFrameElement.contentFrame();
    await htmlFrame.locator('#range').evaluate(element => { element.value = '7'; element.dispatchEvent(new Event('input', { bubbles: true })); });
    assert('interactive HTML Figure runs local controls', await htmlFrame.locator('#value').textContent() === '7');
    await page.waitForFunction(() => {
      const frame = document.querySelector('[data-figure-kind="html"] iframe');
      return frame?.getAttribute('sandbox') === 'allow-scripts';
    });
    await htmlFrame.locator('#status').waitFor();
    await page.waitForTimeout(200);
    const status = await htmlFrame.locator('#status').textContent();
    assert('HTML Figure is offline and cannot access parent DOM', status.includes('offline') && status.includes('parent-denied'), status);
    assert('HTML Figure emits no external network request', requests.every(url => !url.startsWith('https://example.com')), requests.join('\n'));
    await page.waitForTimeout(1000);
    const htmlPersistedSource = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('consecutive SVG and HTML inserts share one Markdown history', htmlPersistedSource.includes(figureId) && htmlPersistedSource.includes(htmlId), htmlPersistedSource);

    await page.locator('[data-nb-cell="cell_svg"] [data-nb-insert-figure]').click();
    await page.waitForFunction(id => document.querySelectorAll('[data-nb-cell="markdown_figure"] .nb-figure-svg').length === 2, figureId);
    assert('code output can be explicitly promoted without adding a cell', await page.locator('[data-nb-cell]').count() === 4 && await page.locator('[data-nb-cell="markdown_figure"] .nb-figure-svg').count() === 2);
    await page.waitForTimeout(1000);
    const outputFigureId = await page.locator('.nb-figure-svg').nth(1).getAttribute('data-figure-id');
    const beforeOrdinary = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('third consecutive Figure is persisted before running cells', beforeOrdinary.includes(figureId) && beforeOrdinary.includes(htmlId) && beforeOrdinary.includes(outputFigureId), beforeOrdinary);
    await page.locator('[data-nb-run="cell_plain"]').click();
    await page.locator('[data-nb-cell="cell_plain"] .nb-output').getByText('ordinary-run').waitFor({ timeout: 15000 });
    const afterOrdinary = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('ordinary code execution never rewrites Markdown figures', beforeOrdinary === afterOrdinary);

    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.hcanvasAgent?.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_figures'));
    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_figures")'));
    await page.waitForTimeout(1200);
    const reloadDebug = await page.evaluate(() => ({ figures: document.querySelectorAll('.nb-figure').length, cells: document.querySelectorAll('[data-nb-cell]').length, text: document.querySelector('.nb-cells')?.textContent?.slice(0, 500) }));
    const debugSource = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('reload preserves SVG DOM figures', reloadDebug.figures >= 2, JSON.stringify({ reloadDebug, source: debugSource }));
    await page.locator('[data-figure-kind="html"] iframe').waitFor();
    assert('SVG and HTML Figures persist after full reload', await page.locator('.nb-figure').count() === 3);
    const persisted = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('autosave preserves source figures without runtime iframes', persisted.includes('data-figure-id="' + figureId + '"') && persisted.includes('data-figure-id="' + htmlId + '"') && !persisted.includes('<iframe'));

    await page.locator('.nb-figure-svg').first().click();
    const pngDownload = page.waitForEvent('download');
    await page.locator('[data-figure-action="png"]').click();
    const png = await pngDownload;
    assert('Figure exports a real PNG download', png.suggestedFilename().endsWith('.png'));
    const exportDownload = page.waitForEvent('download');
    await page.locator('[data-nb-export]').click();
    const exported = await exportDownload;
    const exportedPath = await exported.path();
    const exportedHtml = await readFile(exportedPath, 'utf8');
    assert('offline HTML embeds SVG assets and sandboxed interactive figures', exportedHtml.includes('data:image/svg+xml;base64,') && exportedHtml.includes('sandbox="allow-scripts"') && exportedHtml.includes('range'));
    const offlineContext = await browser.newContext({ offline: true, viewport: { width: 1200, height: 900 } });
    const offlinePage = await offlineContext.newPage();
    const offlineRequests = [];
    offlinePage.on('request', request => { if (/^https?:/u.test(request.url())) offlineRequests.push(request.url()); });
    await offlinePage.goto('data:text/html;charset=utf-8,' + encodeURIComponent(exportedHtml), { waitUntil: 'load' });
    await offlinePage.waitForTimeout(400);
    const offlineImages = await offlinePage.locator('.nb-figure-image').evaluateAll(images => images.map(image => ({ complete: image.complete, width: image.naturalWidth })));
    assert('offline export renders every SVG snapshot', offlineImages.length === 2 && offlineImages.every(image => image.complete && image.width > 0), JSON.stringify(offlineImages));
    const offlineFrameElement = await offlinePage.locator('.nb-figure-html iframe').elementHandle();
    const offlineFrame = await offlineFrameElement.contentFrame();
    await offlineFrame.locator('#range').evaluate(element => { element.value = '9'; element.dispatchEvent(new Event('input', { bubbles: true })); });
    assert('offline export keeps interactive controls self-contained', await offlineFrame.locator('#value').textContent() === '9' && offlineRequests.length === 0, offlineRequests.join('\n'));
    await offlineContext.close();

    assert('legacy Figure composer is removed', await page.locator('.nb-figure-composer-backdrop').count() === 0);
    const figureMarkdown = () => page.locator('[data-nb-cell="markdown_figure"] [data-nb-markdown-view]');
    const appendFigureParagraph = async (afterText = '') => {
      const view = figureMarkdown();
      const index = await view.evaluate((element, text) => {
        const paragraph = document.createElement('p');
        paragraph.appendChild(document.createElement('br'));
        element.appendChild(paragraph);
        if (text) { const after = document.createElement('p'); after.textContent = text; element.appendChild(after); }
        element.dispatchEvent(new Event('input', { bubbles: true }));
        return Array.from(element.children).indexOf(paragraph);
      }, afterText);
      return view.locator(':scope > *').nth(index);
    };
    const figurePrecedesText = async (figure, text, beforeText = '') => {
      const id = await figure.getAttribute('data-figure-id');
      return figureMarkdown().evaluate((view, expected) => {
        const children = Array.from(view.children);
        const figureIndex = children.findIndex(child => child instanceof HTMLElement && child.dataset.figureId === expected.id);
        const textIndex = children.findIndex(child => child.textContent?.includes(expected.text));
        const beforeIndex = expected.beforeText ? children.findIndex(child => child.textContent?.includes(expected.beforeText)) : -1;
        return figureIndex >= 0 && textIndex > figureIndex && (!expected.beforeText || beforeIndex >= 0 && beforeIndex < figureIndex);
      }, { id, text, beforeText });
    };

    const toolbarParagraph = await appendFigureParagraph('SVG block after marker');
    await toolbarParagraph.hover();
    await page.locator('.nb-block-insert-plus:visible').click();
    const toolbarSvgCount = await page.locator('.nb-figure-svg').count();
    await page.locator('[data-insert-figure="svg"]').click();
    await page.waitForFunction(count => document.querySelectorAll('.nb-figure-svg').length === count + 1, toolbarSvgCount);
    const toolbarFigure = page.locator('.nb-figure-svg').last();
    await toolbarFigure.locator('.nb-figure-image').waitFor();
    assert('toolbar SVG button is removed', await page.locator('[data-nb-diagram]').count() === 0);
    assert('plus menu inserts SVG at the active blank-line position', await figurePrecedesText(toolbarFigure, 'SVG block after marker'));
    assert('new SVG Figure defaults to Preview', await toolbarFigure.locator('.nb-figure-source-editor').count() === 0 && await toolbarFigure.locator('[data-figure-tab="preview"]').getAttribute('aria-selected') === 'true');
    await toolbarFigure.locator('[data-figure-tab="source"]').click();
    await toolbarFigure.locator('.nb-figure-source-editor').waitFor();
    const toolbarFigureId = await toolbarFigure.getAttribute('data-figure-id');
    const toolbarOriginalSrc = await toolbarFigure.getAttribute('data-figure-src');
    const toolbarOriginalRevision = Number(await toolbarFigure.getAttribute('data-figure-revision'));
    const directSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="120" viewBox="0 0 320 120"><rect x="10" y="10" width="300" height="100" rx="14" fill="#eee8f8"/><text x="160" y="68" text-anchor="middle" fill="#6651b8" font-size="20">Edited SVG block</text></svg>';
    await toolbarFigure.locator('.nb-figure-source-editor').fill(directSvg);
    await toolbarFigure.locator('[data-figure-save]').click();
    await toolbarFigure.locator('.nb-figure-image').waitFor();
    await page.waitForFunction(({ id, src }) => document.querySelector('[data-figure-id="' + id + '"]')?.getAttribute('data-figure-src') !== src, { id: toolbarFigureId, src: toolbarOriginalSrc });
    const toolbarSavedSrc = await toolbarFigure.getAttribute('data-figure-src');
    assert('plus menu inserts an editable SVG block and saves the same Figure', await page.locator('[data-nb-cell]').count() === 4 && await toolbarFigure.getAttribute('data-figure-id') === toolbarFigureId && Number(await toolbarFigure.getAttribute('data-figure-revision')) === toolbarOriginalRevision + 1 && toolbarSavedSrc !== toolbarOriginalSrc);
    await page.waitForTimeout(1000);
    const toolbarPersisted = (await api('/api/docs/' + doc.id)).body.doc.pages.find(item => item.id === 'page_figures').extension.data.cells.find(cell => cell.id === 'markdown_figure').source;
    assert('Figure source editor stays runtime-only and the new preview persists', toolbarPersisted.includes(toolbarFigureId) && toolbarPersisted.includes(toolbarSavedSrc) && !toolbarPersisted.includes('<textarea') && !toolbarPersisted.includes('nb-figure-runtime') && !toolbarPersisted.includes('<svg'), toolbarPersisted);

    await toolbarFigure.locator('[data-figure-tab="source"]').click();
    await toolbarFigure.locator('.nb-figure-source-editor').fill('<svg xmlns="http://www.w3.org/2000/svg"><text x="10" y="20">Cancelled</text></svg>');
    await toolbarFigure.locator('[data-figure-cancel]').click();
    await toolbarFigure.locator('.nb-figure-image').waitFor();
    assert('Cancel discards source edits without replacing the Figure', await toolbarFigure.getAttribute('data-figure-src') === toolbarSavedSrc && await toolbarFigure.locator('.nb-figure-source-editor').count() === 0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.hcanvasAgent?.snapshot({ limit: 500 }).nodes.some(node => node.ref === 'page:page_figures'));
    await page.evaluate(() => window.hcanvasAgent.runCode('await hc.ui.click("page:page_figures")'));
    await page.locator('[data-figure-id="' + toolbarFigureId + '"] .nb-figure-image').waitFor();
    assert('edited SVG survives reload with the same ID, asset and exact position', await page.locator('[data-figure-id="' + toolbarFigureId + '"]').getAttribute('data-figure-src') === toolbarSavedSrc && await page.locator('[data-figure-id="' + toolbarFigureId + '"] .nb-figure-source-editor').count() === 0 && await figurePrecedesText(page.locator('[data-figure-id="' + toolbarFigureId + '"]'), 'SVG block after marker'));

    let blankParagraph = await appendFigureParagraph('Plus HTML after marker');
    await blankParagraph.hover();
    await page.locator('.nb-block-insert-plus:visible').click();
    const htmlFigureCount = await page.locator('.nb-figure-html').count();
    await page.locator('[data-insert-figure="html"]').click();
    await page.waitForFunction(count => document.querySelectorAll('.nb-figure-html').length === count + 1, htmlFigureCount);
    const plusHtml = page.locator('.nb-figure-html').last();
    await plusHtml.locator('iframe').waitFor();
    assert('plus menu inserts HTML at the chosen blank line', await figurePrecedesText(plusHtml, 'Plus HTML after marker'));
    const plusHtmlId = await plusHtml.getAttribute('data-figure-id');
    const exampleFrame = plusHtml.locator('iframe').contentFrame();
    await exampleFrame.locator('#x').evaluate(element => { element.value = '5'; element.dispatchEvent(new Event('input', { bubbles: true })); });
    assert('plus menu inserts a self-contained interactive HTML block', await exampleFrame.locator('#y').textContent() === '25');
    const plusHtmlOriginalSrc = await plusHtml.getAttribute('data-figure-src');
    await plusHtml.locator('[data-figure-tab="source"]').click();
    const htmlEditor = plusHtml.locator('.nb-figure-source-editor');
    await htmlEditor.waitFor();
    await htmlEditor.fill((await htmlEditor.inputValue()).replace('self-contained and offline', 'edited offline block'));
    await plusHtml.locator('[data-figure-save]').click();
    await plusHtml.locator('iframe').waitFor();
    await exampleFrame.locator('#x').evaluate(element => { element.value = '6'; element.dispatchEvent(new Event('input', { bubbles: true })); });
    const htmlSaveState = { id: await plusHtml.getAttribute('data-figure-id'), expectedId: plusHtmlId, src: await plusHtml.getAttribute('data-figure-src'), originalSrc: plusHtmlOriginalSrc, value: await exampleFrame.locator('#y').textContent(), caption: await exampleFrame.locator('small').textContent() };
    assert('HTML Source saves into the same sandboxed interactive block', htmlSaveState.id === plusHtmlId && htmlSaveState.src !== plusHtmlOriginalSrc && htmlSaveState.value === '36' && htmlSaveState.caption.includes('edited offline block'), JSON.stringify(htmlSaveState));

    blankParagraph = await appendFigureParagraph('Slash SVG after marker');
    await blankParagraph.click();
    await page.keyboard.type('Slash SVG host /svg');
    const slashSvgCount = await page.locator('.nb-figure-svg').count();
    await page.locator('[data-command="figure:svg"]').click();
    await page.waitForFunction(count => document.querySelectorAll('.nb-figure-svg').length === count + 1, slashSvgCount);
    const slashSvg = page.locator('.nb-figure-svg').last();
    await slashSvg.locator('.nb-figure-image').waitFor();
    assert('slash SVG follows its non-empty host paragraph and preserves the text', await slashSvg.locator('.nb-figure-source-editor').count() === 0 && await figurePrecedesText(slashSvg, 'Slash SVG after marker', 'Slash SVG host'));
    await slashSvg.locator('[data-figure-tab="source"]').click();
    await slashSvg.locator('.nb-figure-source-editor').waitFor();
    await slashSvg.locator('.nb-figure-source-editor').fill('<svg xmlns="http://www.w3.org/2000/svg" width="180" height="70"><text x="10" y="40">Slash SVG</text></svg>');
    await slashSvg.locator('[data-figure-save]').click();
    await slashSvg.locator('.nb-figure-image').waitFor();
    assert('slash SVG command inserts a source-ready Figure block', (await slashSvg.getAttribute('data-figure-id'))?.startsWith('fig_'));

    blankParagraph = await appendFigureParagraph('Slash HTML after marker');
    await blankParagraph.click();
    await page.keyboard.type('/html');
    await page.locator('[data-command="figure:html"]').click();
    await page.waitForFunction(count => document.querySelectorAll('.nb-figure-html').length === count + 2, htmlFigureCount);
    const slashHtml = page.locator('.nb-figure-html').last();
    await slashHtml.locator('iframe').waitFor();
    const slashFrame = slashHtml.locator('iframe').contentFrame();
    await slashFrame.locator('#x').evaluate(element => { element.value = '8'; element.dispatchEvent(new Event('input', { bubbles: true })); });
    assert('slash HTML inserts a working preview at the slash command position', await slashFrame.locator('#y').textContent() === '64' && await figurePrecedesText(slashHtml, 'Slash HTML after marker') && await page.locator('.nb-figure-composer-backdrop').count() === 0);

    blankParagraph = await appendFigureParagraph('Canvas after marker');
    await blankParagraph.hover();
    await page.locator('.nb-block-insert-plus:visible').click();
    await page.locator('[data-insert-figure="canvas"]').click();
    await page.locator('.canvas-figure-draft').waitFor();
    await page.locator('#drawTools > summary').click();
    await page.locator('[data-tool="pen"]').click();
    await page.mouse.move(500, 340);
    await page.mouse.down();
    await page.mouse.move(620, 430, { steps: 16 });
    await page.mouse.up();
    await page.locator('.block-wrap .block-hit').first().waitFor();
    await page.mouse.move(540, 470);
    await page.mouse.down();
    await page.mouse.move(660, 520, { steps: 12 });
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('.block-wrap').length >= 2);
    assert('Notebook opens the real canvas for manual drawing', await page.locator('.canvas-figure-draft').textContent().then(text => text.includes('2 blocks') && text.includes('all blocks included')));
    await page.locator('[data-canvas-figure-save]').click();
    await page.locator('.nb-figure-canvas').waitFor();
    assert('Canvas drawing returns to the original blank-line position', await figurePrecedesText(page.locator('.nb-figure-canvas'), 'Canvas after marker'));
    const canvasFigureId = await page.locator('.nb-figure-canvas').getAttribute('data-figure-id');
    const firstCanvasSrc = await page.locator('.nb-figure-canvas').getAttribute('data-figure-src');
    const firstRevision = Number(await page.locator('.nb-figure-canvas').getAttribute('data-figure-revision'));
    const firstCanvasSvg = await page.evaluate(async src => (await fetch(src)).text(), firstCanvasSrc);
    assert('manual drawing returns as a static Canvas Figure', Boolean(canvasFigureId) && firstCanvasSrc.includes('/api/assets/raw/') && await page.locator('.nb-figure-canvas iframe').count() === 0);
    assert('all drawn strokes are captured without manual selection', (firstCanvasSvg.match(/<path/gu) || []).length >= 2, firstCanvasSvg.slice(0, 400));

    await page.locator('.nb-figure-canvas').dblclick();
    await page.locator('.canvas-figure-draft').waitFor();
    await page.locator('[data-block="text"]').click();
    await page.locator('#viewport').click({ position: { x: 710, y: 350 } });
    await page.locator('.block-wrap').nth(1).waitFor();
    await page.locator('.block-wrap').first().locator('.block-hit').click({ modifiers: ['Control'] });
    await page.waitForFunction(() => document.querySelector('.canvas-figure-draft')?.textContent?.includes('2 blocks'), undefined, { timeout: 10_000 });
    assert('canvas edit can update multiple selected source blocks', await page.locator('.canvas-figure-draft').textContent().then(text => text.includes('2 blocks')));
    await page.locator('[data-canvas-figure-save]').click();
    await page.locator('.nb-figure-canvas').waitFor();
    const updatedCanvasSrc = await page.locator('.nb-figure-canvas').getAttribute('data-figure-src');
    const updatedRevision = Number(await page.locator('.nb-figure-canvas').getAttribute('data-figure-revision'));
    assert('editing refreshes the same Figure and revision without duplication', await page.locator('.nb-figure-canvas').count() === 1 && await page.locator('.nb-figure-canvas').getAttribute('data-figure-id') === canvasFigureId && updatedCanvasSrc !== firstCanvasSrc && updatedRevision > firstRevision, JSON.stringify({ firstCanvasSrc, updatedCanvasSrc, firstRevision, updatedRevision }));
    const updatedSvg = await page.evaluate(async src => (await fetch(src)).text(), updatedCanvasSrc);
    assert('updated snapshot contains static vector and text markup', updatedSvg.includes('<path') && updatedSvg.includes('<text') && !updatedSvg.includes('<script'));

    const latestDoc = (await api('/api/docs/' + doc.id)).body.doc;
    const sourcePageId = await page.locator('.nb-figure-canvas').getAttribute('data-figure-page');
    await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: latestDoc.revision, ops: [{ op: 'delete_page', pageId: sourcePageId }] }) });
    await page.waitForTimeout(400);
    await page.locator('.nb-figure-canvas').dblclick();
    await page.waitForFunction(() => document.querySelector('#toastRoot')?.textContent?.includes('source Canvas page is missing'));
    assert('missing Canvas source preserves the saved snapshot and reports a diagnostic', await page.locator('.nb-figure-canvas img').isVisible());

    const fileNotebook = '# File figure\n\n```python hc-cell=cell_file_code exec\nprint("file")\n```\n';
    await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'figures.hnb.md', content: fileNotebook }) });
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'figures.hnb.md' }).first().click();
    const fileSurface = page.locator('.workspace-view-surface.notebook-host');
    await fileSurface.locator('[data-nb-cell="cell_file_code"]').waitFor();
    const fileView = fileSurface.locator('[data-nb-markdown-view]');
    const fileBlankIndex = await fileView.evaluate(element => {
      const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); element.appendChild(paragraph);
      const after = document.createElement('p'); after.textContent = 'File Canvas after marker'; element.appendChild(after);
      element.dispatchEvent(new Event('input', { bubbles: true }));
      return Array.from(element.children).indexOf(paragraph);
    });
    await fileView.locator(':scope > *').nth(fileBlankIndex).hover();
    await page.locator('.nb-block-insert-plus:visible').click();
    await page.locator('[data-insert-figure="canvas"]').click();
    await page.locator('.canvas-figure-draft').waitFor();
    await page.locator('#drawTools > summary').click();
    await page.locator('[data-tool="pen"]').click();
    await page.mouse.move(480, 340);
    await page.mouse.down();
    await page.mouse.move(570, 410, { steps: 12 });
    await page.mouse.up();
    await page.locator('.block-wrap .block-hit').first().waitFor();
    await page.locator('[data-canvas-figure-save]').click();
    await fileSurface.locator('.nb-figure-canvas').waitFor();
    const fileFigureId = await fileSurface.locator('.nb-figure-canvas').getAttribute('data-figure-id');
    const fileContent = (await api('/api/files/read?root=root_default&path=figures.hnb.md')).body.file.content;
    const storedNotebookPath = /data-notebook-path="([^"]*)"/u.exec(fileContent)?.[1] || '';
    assert('Canvas Figure persists at the same position in the original .hnb.md file', fileContent.includes('data-figure-kind="canvas"') && fileContent.includes(fileFigureId) && storedNotebookPath.endsWith('figures.hnb.md') && !storedNotebookPath.includes('\\') && fileContent.indexOf(fileFigureId) < fileContent.indexOf('File Canvas after marker'), fileContent);

    // Saving the canvas figure navigates back asynchronously; the Agent bridge requires the
    // target Notebook view to be mounted again before it can insert into it.
    await fileSurface.locator('[data-nb-cell="cell_file_code"]').waitFor({ state: 'visible' });
    const fileFigurePage = await fileSurface.locator('.nb-figure-canvas').getAttribute('data-figure-page');
    const fileFigureBlocks = (await fileSurface.locator('.nb-figure-canvas').getAttribute('data-figure-blocks')).split(',');
    const storedRoot = /data-notebook-root="([^"]*)"/u.exec(fileContent)?.[1] || 'root_default';
    let agentCanvas;
    try {
      agentCanvas = await page.evaluate(async ({ docId, fileFigurePage, fileFigureBlocks, notebookRoot, notebookPath }) => window.hcanvasAgent.runCode(`return hc.notebook.insertFigure({ kind: 'canvas', docId: ${JSON.stringify(docId)}, pageId: ${JSON.stringify(fileFigurePage)}, blockIds: ${JSON.stringify(fileFigureBlocks)}, notebook: { kind: 'file', rootId: ${JSON.stringify(notebookRoot)}, path: ${JSON.stringify(notebookPath)} }, targetCellId: 'cell_file_code', caption: 'Agent Canvas figure' })`), { docId: doc.id, fileFigurePage, fileFigureBlocks, notebookRoot: storedRoot, notebookPath: storedNotebookPath });
    } catch (error) {
      console.error('AGENT FIGURE DEBUG', JSON.stringify({ storedRoot, storedNotebookPath, fileFigureId, fileFigurePage, fileFigureBlocks }));
      throw error;
    }
    assert('Agent can insert a typed Canvas Figure through the Worker', agentCanvas.result.kind === 'canvas' && agentCanvas.audit.some(entry => entry.action === 'notebook.insertFigure' && entry.ok), JSON.stringify(agentCanvas));
    await page.waitForTimeout(1000);
    const agentFileContent = (await api('/api/files/read?root=root_default&path=figures.hnb.md')).body.file.content;
    assert('manual and Agent Canvas figures coexist in the Markdown file', (agentFileContent.match(/data-figure-kind="canvas"/gu) || []).length === 2 && agentFileContent.includes('Agent Canvas figure'), agentFileContent);

    await page.locator('.workspace-tab.view-tab', { hasText: 'figures.hnb.md' }).click();
    await fileSurface.locator('[data-nb-cell="cell_file_code"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(400);
    const figureCountBeforeDelete = (agentFileContent.match(/data-figure-kind="canvas"/gu) || []).length;
    await fileSurface.locator('.nb-figure-canvas').first().locator('[data-figure-delete]').click();
    await page.waitForTimeout(1400);
    const afterFirstDelete = (await api('/api/files/read?root=root_default&path=figures.hnb.md')).body.file.content;
    assert('Figure delete button removes one figure from the Markdown source', (afterFirstDelete.match(/data-figure-kind="canvas"/gu) || []).length === figureCountBeforeDelete - 1, afterFirstDelete.slice(-700));
    await page.locator('.workspace-tab.view-tab', { hasText: 'figures.hnb.md' }).click();
    await fileSurface.locator('.nb-figure-canvas').first().waitFor();
    await fileSurface.locator('.nb-figure-canvas').first().click({ button: 'right' });
    await page.locator('.nb-figure-menu [data-figure-action="delete"]').click();
    await page.waitForTimeout(1400);
    const afterFigureDelete = (await api('/api/files/read?root=root_default&path=figures.hnb.md')).body.file.content;
    assert('right-click Figure delete removes the remaining figure and Markdown source', !afterFigureDelete.includes('data-figure-kind="canvas"'), afterFigureDelete.slice(-300));
    await page.locator('.workspace-tab.view-tab', { hasText: 'figures.hnb.md' }).click();
    await fileSurface.locator('[data-nb-cell="cell_file_code"]').click({ button: 'right', position: { x: 12, y: 12 } });
    await page.locator('.context-copy-menu [data-context-delete]').click();
    let afterCellDelete = '';
    for (let attempt = 0; attempt < 40; attempt += 1) {
      afterCellDelete = (await api('/api/files/read?root=root_default&path=figures.hnb.md')).body.file.content;
      if (!afterCellDelete.includes('cell_file_code')) break;
      await page.waitForTimeout(300);
    }
    assert('Notebook cell right-click delete removes the cell', !afterCellDelete.includes('cell_file_code'), afterCellDelete);
    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Notebook Figure SVG/HTML/Canvas/Agent/offline E2E passed');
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
