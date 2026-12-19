
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47031;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-format-'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
  server.stdout.on('data', chunk => {
    output += String(chunk);
    for (const line of output.split(/\r?\n/)) {
      try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {}
    }
  });
  server.stderr.on('data', chunk => { output += String(chunk); });
  server.once('error', reject);
});
const base = info.url.replace(/\/$/, '');
const api = async (pathname, init = {}) => {
  const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  return { status: response.status, body: await response.json() };
};
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + ': ' + detail);
};
const source = '# Formatting\n\n**第一步：简正模展开。**\n\n```markdown\n**Fenced step。**\n```\n\n$$\nE = mc^2\n$$\n\nBold target\n\nItalic target\n';
await api('/api/files/create', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'formatting.hnb.md', kind: 'file' }) });
await api('/api/files/write', { method: 'POST', body: JSON.stringify({ root: 'root_default', path: 'formatting.hnb.md', content: source }) });
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const pageErrors = [];
tab.on('pageerror', error => pageErrors.push(error.message));
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1000);
await tab.locator('[data-sidebar-target="files"]').click();
await tab.waitForTimeout(300);
const rootHead = tab.locator('.file-tree-root-head').first();
const disclosure = rootHead.locator('.file-tree-disclosure');
if (await disclosure.textContent() === '▸') await disclosure.click();
await tab.waitForTimeout(500);
await tab.locator('.file-tree-node', { hasText: 'formatting.hnb.md' }).first().click();
await tab.locator('.notebook-view').waitFor();
const view = tab.locator('[data-nb-markdown-view]').first();
await view.waitFor();
const selectText = async (needle) => {
  await tab.locator('[data-nb-markdown-view]').evaluateAll((elements, value) => {
    for (const element of elements) {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.textContent?.includes(value)) continue;
        const range = document.createRange();
        range.setStart(node, node.textContent.indexOf(value));
        range.setEnd(node, node.textContent.indexOf(value) + value.length);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        element.focus();
        return;
      }
    }
  }, needle);
};
const initialBold = await view.locator('strong, b').filter({ hasText: '第一步：简正模展开。' }).count();
const fencedBold = await tab.locator('[data-nb-markdown-view] strong, [data-nb-markdown-view] b').filter({ hasText: 'Fenced step。' }).count();
const literalBold = (await tab.locator('.nb-markdown-body').allInnerTexts()).join('\n').includes('**');
assert('Agent-authored **bold** Markdown renders as bold without literal asterisks', initialBold === 1 && fencedBold === 1 && literalBold === false, JSON.stringify({ initialBold, fencedBold, literalBold }));
const formulaLayout = await tab.evaluate(() => {
  const block = document.querySelector('.nb-markdown-body .hc-math-block');
  const view = block?.closest('.nb-markdown-body');
  if (!block || !view) return null;
  const b = block.getBoundingClientRect();
  const v = view.getBoundingClientRect();
  const style = getComputedStyle(view);
  const contentLeft = v.left + parseFloat(style.paddingLeft || '0');
  const contentRight = v.right - parseFloat(style.paddingRight || '0');
  return { left: b.left - contentLeft, right: contentRight - b.right, width: b.width, contentWidth: contentRight - contentLeft };
});
assert('display formula is centered in the Markdown body', Boolean(formulaLayout) && Math.abs(formulaLayout.left - formulaLayout.right) < 4 && formulaLayout.width < formulaLayout.contentWidth, JSON.stringify(formulaLayout));
await selectText('Bold target');
await tab.keyboard.press('Control+B');
await tab.waitForTimeout(300);
const boldCount = await view.locator('strong, b').filter({ hasText: 'Bold target' }).count();
assert('Ctrl+B makes the selected Notebook text bold', boldCount === 1, String(boldCount));
await tab.locator('.nb-title strong').click().catch(() => tab.locator('h1').first().click());
await tab.waitForTimeout(1000);
let file = (await api('/api/files/read?root=root_default&path=formatting.hnb.md')).body.file.content;
assert('bold is saved as Markdown **...**', file.includes('**Bold target**'), file);
await selectText('Italic target');
await tab.keyboard.press('Control+I');
await tab.waitForTimeout(300);
const italicCount = await view.locator('em, i').filter({ hasText: 'Italic target' }).count();
assert('Ctrl+I makes the selected Notebook text italic', italicCount === 1, String(italicCount));
await tab.locator('.nb-title strong').click().catch(() => tab.locator('h1').first().click());
await tab.waitForTimeout(1000);
file = (await api('/api/files/read?root=root_default&path=formatting.hnb.md')).body.file.content;
assert('italic is saved as Markdown *...*', file.includes('*Italic target*'), file);

const lastView = tab.locator('[data-nb-markdown-view]').last();
await lastView.click();
await tab.keyboard.press('Control+End');
await tab.keyboard.press('Enter');
await tab.keyboard.insertText('Typed **blur bold**');
await tab.keyboard.press('Escape');
await tab.waitForTimeout(900);
const blurBold = await lastView.locator('strong, b').filter({ hasText: 'blur bold' }).count();
const blurLiteral = (await lastView.innerText()).includes('**Typed');
assert('typed Markdown becomes bold when the cell loses focus', blurBold === 1 && blurLiteral === false, JSON.stringify({ blurBold, blurLiteral }));
file = (await api('/api/files/read?root=root_default&path=formatting.hnb.md')).body.file.content;
assert('typed bold persists as Markdown source', file.includes('**blur bold**'), file);
assert('no browser page errors', pageErrors.length === 0, pageErrors.join('; '));
console.log('Hcanvas Notebook bold/italic E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
