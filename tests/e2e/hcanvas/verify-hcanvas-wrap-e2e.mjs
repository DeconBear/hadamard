import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';
const root = process.cwd();
const outDir = path.join(root, 'plan', 'wrap-acceptance');
await mkdir(outDir, { recursive: true });
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-wrap-'));
const configDir = path.join(workspace, '.config');
await mkdir(configDir, { recursive: true });
await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
const longText = 'P1-C0,P1_5V,47uF,C1210,C54916868,Extended Part,' + '输入 bulk 47uF/25V 1210 X5R; TVS 钳位 24.4V; '.repeat(14);
await writeFile(path.join(workspace, 'power_bom.csv'), 'Designator,Page,Value,Footprint,LCSC,Note\n' + longText + '\n' + longText + '\n');
const longCode = 'const payload = {"designator":"P1-C0","value":"47uF","note":"' + 'long-code-line-'.repeat(30) + '"};';
await writeFile(path.join(workspace, 'wrap.hnb.md'), ['---','hcanvas: notebook','kernel: python','---','','# Notebook 换行验收','','```python','value = "' + 'notebook-long-code-'.repeat(30) + '"','```','','```text',longCode,'```',''].join('\n'));
const server = spawn(process.execPath, ['bin/hcanvas.js','serve','--workspace',workspace,'--port','4399'], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace,'.home'), HADAMARD_HOME: path.join(workspace,'.home') }, stdio: ['ignore','pipe','pipe'], windowsHide: true });
let browser;
const assert = (name, condition, detail = '') => { console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); if (!condition) throw new Error(name + (detail ? ': ' + detail : '')); };
const isWrapped = value => value === 'pre-wrap' || value === 'break-spaces';
try {
  let output = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ }
      }
    });
    server.stderr.on('data', chunk => { output += String(chunk); });
    server.once('error', reject);
  });
  const base = info.url.replace(/\/$/, '');
  const api = async (pathname, init = {}) => {
    const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    const body = await response.json();
    if (!response.ok) throw new Error(pathname + ' ' + response.status + ' ' + JSON.stringify(body));
    return body;
  };
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Markdown 换行验收', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#fff', markdown: '# Markdown 换行验收\n\n```javascript\n' + longCode + '\n```\n' } }) });
  const docId = created.doc.id;
  await api('/api/context/activate', { method: 'POST', body: JSON.stringify({ docId, pageId: created.doc.pages[0].id }) });
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const recording = await createE2EPage(browser, { viewport: { width: 1500, height: 1000 } });
  globalThis.saveHcanvasVideo = recording.saveVideo;
  const page = recording.page;
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1300);
  async function openWorkspaceFile(name) {
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    const rootName = page.locator('.file-tree-root-name').first();
    const children = page.locator('.file-tree-children').first();
    if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
    await page.locator('.file-tree-node', { hasText: name }).first().click();
  }
  await openWorkspaceFile('power_bom.csv');
  const fileWrap = page.locator('[data-file-action="wrap"]');
  await fileWrap.waitFor();
  assert('CSV toolbar shows an icon-only wrap button', (await fileWrap.innerText()).trim() === '↵');
  const initialWrap = await page.locator('.cm-content').evaluate(element => getComputedStyle(element).whiteSpace);
  await fileWrap.click();
  const noWrap = await page.locator('.cm-content').evaluate(element => getComputedStyle(element).whiteSpace);
  assert('CSV toggle disables wrapping', isWrapped(initialWrap) && noWrap === 'pre', initialWrap + ' -> ' + noWrap);
  assert('CSV preference is stored', await page.evaluate(() => Object.keys(localStorage).some(key => key.startsWith('hc-wrap:file:') && localStorage.getItem(key) === 'false')));
  await page.screenshot({ path: path.join(outDir, 'csv-wrap-off.png') });
  await fileWrap.click();
  assert('CSV toggle restores wrapping', isWrapped(await page.locator('.cm-content').evaluate(element => getComputedStyle(element).whiteSpace)));
  await page.screenshot({ path: path.join(outDir, 'csv-wrap-on.png') });
  await page.locator('[data-file-action="close"]').click();
  await page.waitForTimeout(500);
  const frame = page.frameLocator('.html-page-surface iframe');
  const pre = frame.locator('pre').first();
  await pre.waitFor();
  const preWrapButton = pre.locator('[data-code-wrap]');
  assert('Markdown code block has an icon-only wrap button', (await preWrapButton.innerText()).trim() === '↵');
  const beforeHeight = await pre.evaluate(element => element.scrollHeight);
  await preWrapButton.click();
  assert('Markdown code block enables wrapping', await pre.getAttribute('data-wrap') === 'true' && isWrapped(await pre.locator('code').evaluate(element => getComputedStyle(element).whiteSpace)));
  const afterHeight = await pre.evaluate(element => element.scrollHeight);
  assert('Markdown wrapped code uses more vertical lines', afterHeight > beforeHeight, beforeHeight + ' -> ' + afterHeight);
  await page.waitForTimeout(1400);
  const savedMarkdown = (await api('/api/docs/' + docId)).doc.pages[0].markdown || '';
  assert('Markdown wrap state persists without serializing the button', savedMarkdown.includes('<pre data-wrap="true">') && !savedMarkdown.includes('data-code-wrap'));
  await pre.screenshot({ path: path.join(outDir, 'markdown-code-wrap.png') });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  assert('Markdown code wrap survives reload', await frame.locator('pre').first().getAttribute('data-wrap') === 'true');
  await openWorkspaceFile('wrap.hnb.md');
  const cellWrap = page.locator('[data-nb-wrap-code]').first();
  await cellWrap.waitFor();
  assert('Notebook code cell has an icon-only wrap button', (await cellWrap.innerText()).trim() === '↵');
  await cellWrap.click();
  assert('Notebook code cell disables wrapping', await cellWrap.getAttribute('aria-pressed') === 'false' && await page.locator('.nb-code .cm-content').first().evaluate(element => getComputedStyle(element).whiteSpace) === 'pre');
  await cellWrap.click();
  assert('Notebook code cell restores wrapping', isWrapped(await page.locator('.nb-code .cm-content').first().evaluate(element => getComputedStyle(element).whiteSpace)));
  const notebookMarkdown = page.locator('.nb-markdown-body').first();
  if (await notebookMarkdown.locator('pre').count() === 0) {
    await notebookMarkdown.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/code');
    await page.locator('.hc-slash-menu .hc-slash-item', { hasText: '代码块' }).first().click();
  }
  const notebookPre = notebookMarkdown.locator('pre').first();
  await notebookPre.locator('[data-code-wrap]').waitFor();
  await notebookPre.locator('[data-code-wrap]').click();
  assert('Notebook Markdown code block also supports wrapping', await notebookPre.getAttribute('data-wrap') === 'true');
  await page.locator('.nb-code').first().screenshot({ path: path.join(outDir, 'notebook-code-wrap.png') });
  assert('No browser page errors in wrap flows', errors.length === 0, errors.join('; '));
  console.log('Hcanvas word-wrap E2E passed');
} finally {
  await globalThis.saveHcanvasVideo?.('word-wrap');
  await browser?.close().catch(() => undefined);
  server.kill();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}