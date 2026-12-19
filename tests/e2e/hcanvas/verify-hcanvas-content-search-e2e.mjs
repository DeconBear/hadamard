import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_CONTENT_E2E_PORT || 4394);
let browser;
let server;
let workspace;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};
const now = '2026-12-04T00:00:00.000Z';
const main = { schema: 'hadamard-canvas/1', id: 'doc_main', title: '量子分析', revision: 1, createdAt: now, updatedAt: now, proposals: [], history: [], pages: [{ id: 'page_lab', name: '实验室', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [
  { id: 'nbcell_intro', kind: 'markdown', source: '# 量子干涉\n\n<figure class="nb-figure" data-figure-id="fig_visibility" data-figure-kind="svg" data-notebook-cell="nbcell_intro"><figcaption>Visibility curve</figcaption></figure>' },
  { id: 'nbcell_code', kind: 'code', source: 'print("干涉")', language: 'python', executable: true },
] } } }] };
const notes = { schema: 'hadamard-canvas/1', id: 'doc_notes', title: '研究笔记', revision: 1, createdAt: now, updatedAt: '2026-12-04T01:00:00.000Z', proposals: [], history: [], pages: [{ id: 'page_summary', name: '总结', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [
  { id: 'block_result', type: 'text', x: 50, y: 50, w: 300, h: 100, z: 0, text: '[结果](hc://cell/doc_main/page_lab/nbcell_code)' },
  { id: 'block_figure', type: 'markdown', x: 400, y: 50, w: 400, h: 160, z: 1, markdown: '[可见度](hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro)' },
] }] };

try {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-content-e2e-'));
  await mkdir(path.join(workspace, 'docs'), { recursive: true });
  await mkdir(path.join(workspace, 'research'), { recursive: true });
  await writeFile(path.join(workspace, 'docs', 'doc_main.json'), JSON.stringify(main, null, 2));
  await writeFile(path.join(workspace, 'docs', 'doc_notes.json'), JSON.stringify(notes, null, 2));
  await writeFile(path.join(workspace, 'research', 'trial.hnb.md'), ['---', 'hcanvas: notebook', 'title: 实验记录', '---', '', '```python hc-cell=nbcell_trial exec', 'print("文件量子干涉")', '```', ''].join('\n'));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const info = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Server start timeout: ' + output)), 30000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { }
      }
    });
    server.once('error', reject);
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited ' + code + ': ' + output)); });
  });
  const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
  await fetch(info.url + 'api/workspace/trust', { method: 'POST', headers, body: JSON.stringify({ trust: 'trusted' }) });
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], executablePath: candidates.find(candidate => existsSync(candidate)) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.stack || error.message); });
  await page.addInitScript(() => {
    window.__copiedLinks = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { window.__copiedLinks.push(String(text)); }, readText: async () => window.__copiedLinks.at(-1) || '' } });
  });
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  let shortcutTyped = false;
  const openSearch = async query => {
    if (!(await page.locator('.content-search-modal').count())) {
      await page.keyboard.press('Control+k');
      await page.locator('.content-search-modal').waitFor();
      assert('Ctrl/Cmd+K opens project search with the query field focused', await page.evaluate(() => document.activeElement?.id === 'contentSearchInput'));
      if (!shortcutTyped) {
        shortcutTyped = true;
        await page.keyboard.insertText(query);
        assert('Ctrl/Cmd+K accepts a query without clicking the field', (await page.locator('#contentSearchInput').inputValue()) === query);
      } else {
        await page.locator('#contentSearchInput').fill(query);
      }
    } else {
      await page.locator('#contentSearchInput').fill(query);
    }
    await page.waitForTimeout(450);
  };
  await openSearch('量子干涉');
  await page.locator('#contentSearchKind').selectOption('cell');
  await page.waitForTimeout(350);
  const cellTargets = await page.locator('.content-result-open').evaluateAll(nodes => nodes.map(node => node.textContent));
  assert('Global search finds native and file Notebook cells', await page.locator('.content-result').count() === 2 && cellTargets.some(text => text.includes('量子干涉')), JSON.stringify(cellTargets));

  await openSearch('Visibility');
  await page.locator('#contentSearchKind').selectOption('figure');
  await page.waitForTimeout(350);
  assert('Figure captions are independently searchable', await page.locator('.content-result').count() === 1 && (await page.locator('.content-result').innerText()).includes('Visibility curve'));
  await page.locator('[data-content-copy="0"]').click();
  const copied = await page.evaluate(() => window.__copiedLinks.at(-1));
  assert('Copy link creates a Markdown Figure reference', copied === '[Visibility curve](hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro)', copied);
  await page.locator('[data-content-open="0"]').click();
  await page.locator('.notebook-page-host').waitFor();
  await page.locator('.nb-figure[data-figure-id="fig_visibility"]').waitFor();
  assert('Opening a Figure result navigates to its Notebook', await page.locator('#docTitle').inputValue() === '量子分析');

  await openSearch('Visibility');
  await page.locator('#contentSearchKind').selectOption('figure');
  await page.waitForFunction(() => document.querySelectorAll('.content-result').length === 1 && document.querySelector('.content-result')?.textContent?.includes('Visibility curve'));
  await page.locator('[data-content-backlinks="0"]').click();
  await page.waitForFunction(() => document.querySelector('.content-result')?.textContent?.includes('研究笔记'));
  const backlinkTexts = await page.locator('.content-result').allInnerTexts();
  assert('Figure backlinks find the referencing canvas block', backlinkTexts.some(text => text.includes('研究笔记')), JSON.stringify(backlinkTexts));
  await page.locator('[data-content-open="0"]').click();
  await page.locator('.artboard.mode-canvas').waitFor();
  assert('Backlink navigation selects the exact canvas block', await page.locator('.block-wrap.selected').getAttribute('data-block-id') === 'block_figure');
  await page.locator('.block-wrap[data-block-id="block_figure"] a[href^="hc://"]').click({ force: true, modifiers: ['Control'] });
  await page.locator('.nb-figure[data-figure-id="fig_visibility"]').waitFor();
  assert('Rendered Markdown internal links open the linked Figure', true);

  await openSearch('文件量子干涉');
  await page.locator('#contentSearchKind').selectOption('cell');
  await page.waitForTimeout(350);
  await page.locator('[data-content-open="0"]').click();
  await page.waitForFunction(() => document.querySelector('.workspace-tab.active')?.textContent?.includes('trial.hnb.md'));
  await page.waitForFunction(() => document.querySelector('.workspace-view-surface .nb-code-input')?.textContent?.includes('文件量子干涉'));
  assert('File Notebook search opens the exact file and cell', true);
  assert('Content search flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas content search and backlinks E2E passed');
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
