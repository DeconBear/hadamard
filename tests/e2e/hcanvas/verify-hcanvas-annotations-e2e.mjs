import { spawn, spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';

const root = process.cwd();
const outDir = path.join(root, 'plan', 'annotation-acceptance');
const port = 47037;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-annotations-'));
const configDir = path.join(workspace, '.config');
await mkdir(configDir, { recursive: true });
await mkdir(outDir, { recursive: true });
await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
await writeFile(path.join(workspace, 'annotations.hnb.md'), ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Notebook 选区注释', '', '在 Notebook 正文中选择这段文字添加注释。', '', ''].join('\n'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let browser;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + ': ' + detail);
};
try {
  let output = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) { try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ } }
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
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '选区注释验收', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#fff', markdown: '# 选区注释验收\n\n选择这段文字，添加一条笔记和一条待办。\n\n第二条文字用于验证完成后的折叠归档。\n' } }) });
  const doc = created.doc;
  await api('/api/context/activate', { method: 'POST', body: JSON.stringify({ docId: doc.id, pageId: doc.pages[0].id }) });

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const recording = await createE2EPage(browser, { viewport: { width: 1500, height: 1000 } });
  globalThis.saveHcanvasVideo = recording.saveVideo;
  const tab = recording.page;
  tab.setDefaultTimeout(20000);
  const pageErrors = [];
  tab.on('pageerror', error => pageErrors.push(error.message));
  await tab.goto(base, { waitUntil: 'domcontentloaded' });
  await tab.waitForTimeout(1300);
  const help = tab.locator('.markdown-help-popover');
  if (await help.isVisible().catch(() => false)) await tab.locator('[data-help-dismiss]').click().catch(() => undefined);
  const frame = tab.frameLocator('.html-page-surface iframe');

  async function selectFirstParagraph() {
    await frame.locator('p').first().selectText();
    await frame.locator('.hc-annotation-selection-button').waitFor();
  }
  async function addMarkdownAnnotation(kind, text) {
    await selectFirstParagraph();
    await frame.locator('.hc-annotation-selection-button').click();
    const composer = frame.locator('.hc-annotation-composer');
    await composer.waitFor();
    await composer.locator('[data-kind="' + kind + '"]').click();
    await composer.locator('textarea').fill(text);
    if (kind === 'todo') await tab.screenshot({ path: path.join(outDir, 'annotations-selection-composer.png') });
    await composer.locator('button.primary').click();
    await tab.locator('.annotation-card', { hasText: text }).waitFor();
  }

  await addMarkdownAnnotation('note', '这段文字需要补充背景说明。');
  await addMarkdownAnnotation('todo', '检查电路约束并完成验收。');
  const afterAdd = (await api('/api/docs/' + doc.id)).doc;
  assert('Selection creates one note and one todo', afterAdd.annotations.length === 2 && afterAdd.annotations.filter(item => item.kind === 'note').length === 1 && afterAdd.annotations.filter(item => item.kind === 'todo').length === 1);
  assert('Selection target stores selected text and page', afterAdd.annotations.every(item => item.target.kind === 'selection' && item.target.text.includes('选择这段文字') && item.target.pageId === doc.pages[0].id));
  assert('Annotation panel no longer uses a blank compose box', await tab.locator('[data-annotation-text], [data-annotation-add]').count() === 0);
  await tab.screenshot({ path: path.join(outDir, 'annotations-open.png') });

  const noteId = afterAdd.annotations.find(item => item.kind === 'note').id;
  const todoId = afterAdd.annotations.find(item => item.kind === 'todo').id;
  const noteEditor = tab.locator('[data-annotation-edit="' + noteId + '"]');
  await noteEditor.fill('这段文字需要补充背景说明，并记录设计依据。');
  await tab.locator('[data-annotation-save="' + noteId + '"]').click();
  await tab.waitForTimeout(500);
  const afterEdit = (await api('/api/docs/' + doc.id)).doc;
  assert('Existing annotation can be edited', afterEdit.annotations.find(item => item.id === noteId)?.text.includes('设计依据'));
  assert('Edit records update metadata', afterEdit.annotations.find(item => item.id === noteId)?.updatedBy === 'human' && Boolean(afterEdit.annotations.find(item => item.id === noteId)?.updatedAt));

  await tab.locator('[data-annotation-complete="' + todoId + '"]').click();
  await tab.waitForTimeout(500);
  const afterComplete = (await api('/api/docs/' + doc.id)).doc;
  assert('Todo completion persists as resolved', afterComplete.annotations.find(item => item.id === todoId)?.status === 'resolved');
  assert('Completed todo moves out of the open list', await tab.locator('.annotation-card.is-resolved').count() === 0);
  await tab.locator('[data-annotation-toggle-resolved]').click();
  await tab.locator('.annotation-card.is-resolved').waitFor();
  assert('Completed section can be expanded for review', await tab.locator('.annotation-card.is-resolved').count() === 1);
  await tab.screenshot({ path: path.join(outDir, 'annotations-completed.png') });

  const cliAdd = spawnSync(process.execPath, ['bin/hcanvas.js', 'annotations', 'add', doc.id, '--kind', 'todo', '--text', 'Agent 新增的待办', '--selection', 'Agent 选区', '--actor', 'hadamard-agent', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Agent CLI can add a todo annotation', cliAdd.status === 0 && JSON.parse(cliAdd.stdout).annotation.kind === 'todo', String(cliAdd.stderr || cliAdd.stdout).slice(-500));
  const cliId = JSON.parse(cliAdd.stdout).annotation.id;
  const cliEdit = spawnSync(process.execPath, ['bin/hcanvas.js', 'annotations', 'edit', doc.id, cliId, '--text', 'Agent 已编辑的待办', '--kind', 'todo', '--actor', 'hadamard-agent', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Agent CLI can edit an annotation', cliEdit.status === 0 && JSON.parse(cliEdit.stdout).annotation.text === 'Agent 已编辑的待办', String(cliEdit.stderr || cliEdit.stdout).slice(-500));
  const cliComplete = spawnSync(process.execPath, ['bin/hcanvas.js', 'annotations', 'complete', doc.id, cliId, '--actor', 'hadamard-agent', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Agent CLI can complete an annotation', cliComplete.status === 0 && JSON.parse(cliComplete.stdout).annotation.status === 'resolved', String(cliComplete.stderr || cliComplete.stdout).slice(-500));
  const cliReopen = spawnSync(process.execPath, ['bin/hcanvas.js', 'annotations', 'reopen', doc.id, cliId, '--actor', 'hadamard-agent', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Agent CLI can reopen an annotation', cliReopen.status === 0 && JSON.parse(cliReopen.stdout).annotation.status === 'open');
  const outline = spawnSync(process.execPath, ['bin/hcanvas.js', 'read', doc.id, '--format', 'outline', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Agent outline exposes note/todo and selection target', outline.status === 0 && outline.stdout.includes('note') && outline.stdout.includes('todo') && outline.stdout.includes('selection'), String(outline.stderr || outline.stdout).slice(-500));

  // Notebook selections use the same composer in the top-level document.
  await tab.locator('[data-sidebar-target="files"]').click();
  await tab.locator('#refreshFilesBtn').click();
  const rootName = tab.locator('.file-tree-root-name').first();
  const children = tab.locator('.file-tree-children').first();
  if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
  await tab.locator('.file-tree-node', { hasText: 'annotations.hnb.md' }).first().click();
  await tab.locator('[data-nb-markdown-view] h1').first().waitFor();
  await tab.locator('[data-nb-markdown-view] h1').first().selectText();
  await tab.locator('.hc-annotation-selection-button').waitFor();
  await tab.locator('.hc-annotation-selection-button').click();
  await tab.locator('.hc-annotation-composer textarea').fill('Notebook 中的选区笔记');
  await tab.locator('.hc-annotation-composer button.primary').click();
  await tab.waitForTimeout(600);
  const afterNotebook = (await api('/api/docs/' + doc.id)).doc;
  assert('Notebook text selection creates an annotation', afterNotebook.annotations.some(item => item.text === 'Notebook 中的选区笔记' && item.target.kind === 'selection'));
  await tab.screenshot({ path: path.join(outDir, 'annotations-notebook.png') });
  assert('No browser page errors in annotations flow', pageErrors.length === 0, pageErrors.join('; '));
  console.log('Hcanvas selection annotations E2E passed');
} finally {
  await globalThis.saveHcanvasVideo?.('annotations');
  await browser?.close().catch(() => undefined);
  server.kill();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
