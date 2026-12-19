import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const outDir = path.join(root, 'plan', 'rich-blocks-acceptance');
const port = Number(process.env.HCANVAS_RICH_BLOCKS_PORT || 4397);
let browser;
let server;
let workspace;
const checks = [];
function assert(name, condition, detail = '') {
  checks.push({ name, passed: Boolean(condition), detail });
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}
async function main() {
  await mkdir(outDir, { recursive: true });
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-rich-blocks-'));
  const configDir = path.join(workspace, '.config');
  await mkdir(configDir, { recursive: true });
  await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
  await writeFile(path.join(workspace, 'notebook.hnb.md'), ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Notebook rich blocks', '', ''].join('\n'));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  const info = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Hcanvas server did not start: ' + output.slice(-1500))), 30_000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try { const value = JSON.parse(line); if (value?.url && value?.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ }
      }
    });
    server.stderr.on('data', chunk => { output += String(chunk); });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas exited ' + code + ': ' + output.slice(-1500))); });
  });
  const base = info.url.replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
  const api = async (pathname, init = {}) => {
    const response = await fetch(base + pathname, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    const payload = await response.json();
    if (!response.ok) throw new Error(pathname + ' ' + response.status + ' ' + JSON.stringify(payload));
    return payload;
  };
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '富文本块验收', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#ffffff', markdown: '# 富文本块验收\n\n逐项验证可编辑内容。\n' } }) });
  const docId = created.doc.id;
  const target = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '子文档目标', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#ffffff', markdown: '# 子文档目标\n' } }) });
  await api('/api/context/activate', { method: 'POST', body: JSON.stringify({ docId, pageId: created.doc.pages[0].id }) });

  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const recording = await createE2EPage(browser, { viewport: { width: 1500, height: 1000 } });
  globalThis.saveHcanvasVideo = recording.saveVideo;
  const page = recording.page;
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const answers = [];
  page.on('dialog', async dialog => {
    const answer = answers.length ? answers.shift() : '';
    await dialog.accept(answer);
  });
  const queue = (...values) => { answers.push(...values); };
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1400);
  const help = page.locator('.markdown-help-popover');
  if (await help.isVisible().catch(() => false)) await page.locator('[data-help-dismiss]').click().catch(() => undefined);
  const frame = page.frameLocator('.html-page-surface iframe');

  async function respondQueued(host = frame) {
    while (answers.length) {
      const value = answers.shift();
      const dialog = host.locator('.hc-rich-dialog');
      await dialog.waitFor();
      await dialog.locator('input[type="text"]').fill(value);
      await dialog.locator('button.primary').click();
      await page.waitForTimeout(120);
    }
  }
  async function slash(command, label) {
    await frame.locator('body').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/' + command);
    const menu = frame.locator('.hc-slash-menu');
    await menu.waitFor();
    await menu.locator('.hc-slash-item').filter({ hasText: label }).first().click();
    await respondQueued();
    await page.waitForTimeout(400);
  }
  async function savedDoc() { return (await api('/api/docs/' + docId)).doc; }
  async function waitSaved(fragment) {
    await page.waitForFunction(async () => true);
    const started = Date.now();
    while (Date.now() - started < 6000) {
      const doc = await savedDoc();
      if (doc.pages[0].markdown?.includes(fragment)) return doc;
      await page.waitForTimeout(180);
    }
    throw new Error('Markdown did not save expected fragment: ' + fragment);
  }

  await frame.locator('body').click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  const allMenu = frame.locator('.hc-slash-menu');
  await allMenu.waitFor();
  await page.screenshot({ path: path.join(outDir, 'slash-menu.png'), fullPage: true });
  const menuText = await allMenu.innerText();
  for (const label of ['任务列表', '链接', '图片', '分栏', '按钮', '模板', '子文档', '文件', '同步块']) {
    assert('Slash menu exposes ' + label, menuText.includes(label));
  }
  await page.keyboard.press('Escape');

  await slash('task', '任务列表');
  const checkbox = frame.locator('li[data-checked] input[type=checkbox]').last();
  assert('Task block inserted with checkbox', await checkbox.count() === 1);
  await checkbox.check();
  await waitSaved('[x]');
  assert('Task checked state persists as Markdown [x]', (await savedDoc()).pages[0].markdown.includes('[x]'));
  await checkbox.uncheck();
  await waitSaved('[ ]');
  assert('Task unchecked state persists as Markdown [ ]', (await savedDoc()).pages[0].markdown.includes('[ ]'));
  await checkbox.check();

  queue('设计规范', 'https://example.com/spec');
  await slash('link', '链接');
  const link = frame.locator('p a[href="https://example.com/spec"]').last();
  assert('Link inserted with text and URL', await link.count() === 1 && (await link.innerText()) === '设计规范');
  queue('https://example.com/spec-v2', '设计规范 v2');
  await link.click({ button: 'right' });
  await respondQueued();
  await page.waitForTimeout(350);
  const editedLink = frame.locator('p a[href="https://example.com/spec-v2"]').last();
  assert('Link can be edited after insertion', await editedLink.count() === 1 && (await editedLink.innerText()) === '设计规范 v2');

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aFioAAAAASUVORK5CYII=';
  queue(png, '验收图片');
  await slash('image', '图片');
  const figure = frame.locator('.hc-image-block').last();
  assert('Image block inserted with caption', await figure.locator('img').count() === 1 && (await figure.locator('figcaption').innerText()) === '验收图片');
  await waitSaved('hc-image-block');

  queue('3');
  await slash('columns', '分栏');
  const columns = frame.locator('.hc-columns').last();
  assert('Three editable columns inserted', await columns.locator('.hc-column').count() === 3);
  await columns.locator('.hc-column').first().click();
  await page.keyboard.type('第一栏内容');
  await waitSaved('第一栏内容');

  queue('查看文档', 'https://example.com/docs');
  await slash('button', '按钮');
  const button = frame.locator('a.hc-button').last();
  assert('Button inserted with action URL', await button.count() === 1 && (await button.getAttribute('href')) === 'https://example.com/docs');
  await waitSaved('hc-button');

  queue('2');
  await slash('template', '模板');
  const template = frame.locator('.hc-template').last();
  assert('Project plan template inserted with editable sections', await template.getAttribute('data-template') === 'project-plan' && (await template.innerText()).includes('目标与验收标准'));

  queue(target.doc.id, '研究子文档');
  await slash('subdoc', '子文档');
  const subdoc = frame.locator('a.hc-subdoc').last();
  assert('Sub-document link points to target document', await subdoc.getAttribute('data-hc-doc') === target.doc.id && (await subdoc.innerText()).includes('研究子文档'));
  await waitSaved('hc://doc/' + target.doc.id);

  queue('https://example.com/results.pdf', '实验结果.pdf');
  await slash('file', '文件');
  const file = frame.locator('.hc-file').last();
  assert('File block inserted with download link', await file.locator('a').getAttribute('href') === 'https://example.com/results.pdf' && (await file.locator('a').getAttribute('download')) !== null);

  queue('acceptance-sync');
  await slash('sync', '同步块');
  await frame.locator('.hc-sync-block[data-sync-id="acceptance-sync"]').first().waitFor();
  await waitSaved('acceptance-sync');
  queue('acceptance-sync');
  await slash('sync', '同步块');
  const syncBodies = frame.locator('.hc-sync-block[data-sync-id="acceptance-sync"] .hc-sync-body');
  await syncBodies.nth(1).waitFor();
  assert('Two sync blocks in one group inserted', await syncBodies.count() === 2);
  await syncBodies.first().evaluate(body => {
    body.innerHTML = '<p>跨块同步内容</p>';
    body.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(500);
  assert('Editing one sync block updates the other', (await syncBodies.nth(1).innerText()).includes('跨块同步内容'));

  await page.waitForTimeout(700);
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView?.scrollTo(0, 0));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'markdown-rich-blocks-top.png'), fullPage: true });
  await frame.locator('body').evaluate(body => body.ownerDocument.defaultView?.scrollTo(0, body.scrollHeight));
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, 'markdown-rich-blocks.png'), fullPage: true });
  await subdoc.click();
  await page.waitForFunction(title => document.querySelector('#docTitle')?.value === title, '子文档目标');
  assert('Clicking a sub-document opens the target document', true);

  // Notebook + menu uses the same shared block implementation.
  await page.locator('[data-sidebar-target="files"]').click();
  await page.locator('#refreshFilesBtn').click();
  const rootName = page.locator('.file-tree-root-name').first();
  const children = page.locator('.file-tree-children').first();
  if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
  await page.locator('.file-tree-node', { hasText: 'notebook.hnb.md' }).first().click();
  await page.locator('.notebook-view').waitFor();
  const view = page.locator('[data-nb-markdown-view]').first();
  await view.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  const emptyBlock = view.locator(':scope > div').last();
  await emptyBlock.hover();
  const plus = page.locator('.nb-block-insert-plus');
  await plus.waitFor({ state: 'visible' });
  await plus.click();
  const insertMenu = page.locator('.nb-block-insert-menu');
  await insertMenu.waitFor({ state: 'visible' });
  assert('Notebook plus menu exposes rich blocks', (await insertMenu.innerText()).includes('分栏') && (await insertMenu.innerText()).includes('同步块'));
  queue('2');
  await insertMenu.locator('[data-insert-block="columns"]').click();
  await respondQueued(page);
  await page.waitForTimeout(500);
  assert('Notebook plus menu inserts real columns', await view.locator('.hc-columns .hc-column').count() === 2);
  await page.screenshot({ path: path.join(outDir, 'notebook-rich-blocks.png'), fullPage: true });

  assert('No browser page errors', errors.length === 0, errors.join('; '));
  await writeFile(path.join(outDir, 'checks.json'), JSON.stringify({ passed: checks.length, checks }, null, 2));
  console.log('Rich blocks E2E passed: ' + checks.length + ' checks');
}

try { await main(); } catch (error) {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
} finally {
  await globalThis.saveHcanvasVideo?.('rich-blocks');
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
