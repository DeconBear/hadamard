import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';

const root = process.cwd();
const outDir = path.join(root, 'plan', 'editor-continuation-acceptance');
await mkdir(outDir, { recursive: true });
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-editor-continuation-'));
const configDir = path.join(workspace, '.config');
await mkdir(configDir, { recursive: true });
await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
await writeFile(path.join(workspace, 'media.hnb.md'), ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Notebook 媒体上传', '', ''].join('\n'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', '4398'], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let browser;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};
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
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '上传与媒体验收', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#fff', markdown: '# 上传与媒体验收\n\n上传本地文件并验证刷新恢复。\n' } }) });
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
  const help = page.locator('.markdown-help-popover');
  if (await help.isVisible().catch(() => false)) await page.locator('[data-help-dismiss]').click().catch(() => undefined);
  const frame = page.frameLocator('.html-page-surface iframe');
  async function slash(command, label, waitForDialog = true) {
    const article = frame.locator('article.hc-markdown-page');
    if (await article.evaluate(element => element.lastElementChild?.tagName !== 'P')) {
      await article.evaluate(element => {
        const paragraph = element.ownerDocument.createElement('p');
        paragraph.appendChild(element.ownerDocument.createElement('br'));
        element.appendChild(paragraph);
      });
    }
    const lastParagraph = article.locator(':scope > p').last();
    await lastParagraph.evaluate(paragraph => {
      const doc = paragraph.ownerDocument;
      doc.body.focus();
      const range = doc.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(false);
      const selection = doc.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    });
    if ((await lastParagraph.innerText()).trim()) await page.keyboard.press('Enter');
    await page.keyboard.type('/' + command);
    const menu = frame.locator('.hc-slash-menu');
    await menu.waitFor();
    await menu.locator('.hc-slash-item').filter({ hasText: label }).first().click();
    if (waitForDialog) await frame.locator('.hc-rich-dialog').waitFor();
  }
  async function uploadAndContinue(file, caption) {
    const dialog = frame.locator('.hc-rich-dialog');
    await dialog.locator('input[type=file]').setInputFiles(file);
    await dialog.locator('.hc-rich-asset-status[data-uploaded="true"]').waitFor({ timeout: 8000 });
    await dialog.locator('button.primary').click();
    const captionDialog = frame.locator('.hc-rich-dialog');
    await captionDialog.waitFor();
    await captionDialog.locator('input').fill(caption);
    await captionDialog.locator('button.primary').click();
    await page.waitForTimeout(500);
  }
  const imageBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="150"><rect width="480" height="150" rx="18" fill="#e9e2fa"/><rect x="18" y="18" width="114" height="114" rx="14" fill="#6d5bd0"/><text x="158" y="70" font-family="Arial,sans-serif" font-size="25" font-weight="700" fill="#49368d">Hcanvas</text><text x="158" y="106" font-family="Arial,sans-serif" font-size="18" fill="#6b5d83">Local asset upload</text></svg>');
  await slash('image', '图片');
  await uploadAndContinue({ name: 'local-proof.svg', mimeType: 'image/svg+xml', buffer: imageBytes }, '本地上传图片');
  const image = frame.locator('.hc-image-block img').last();
  assert('Local image upload inserts an asset URL', (await image.getAttribute('src')).startsWith('/api/assets/raw/'));
  await slash('video', '视频');
  await uploadAndContinue({ name: 'local-proof.mp4', mimeType: 'video/mp4', buffer: Buffer.from('00000018667479706d703432000000006d70343269736f6d00000000', 'hex') }, '本地嵌入视频');
  const video = frame.locator('.hc-video-block video').last();
  assert('Video upload creates an embedded video element', await video.count() === 1 && (await video.getAttribute('src')).startsWith('/api/assets/raw/') && (await video.getAttribute('controls')) !== null);
  await slash('file', '文件');
  await uploadAndContinue({ name: 'local-proof.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n% local upload proof\n') }, '本地附件.pdf');
  const fileLink = frame.locator('.hc-file a').last();
  assert('File upload creates an asset download link', (await fileLink.getAttribute('href')).startsWith('/api/assets/raw/') && (await fileLink.innerText()) === '本地附件.pdf');
  await page.waitForTimeout(1800);
  const assets = (await api('/api/assets')).assets;
  assert('All three local files are persisted in the asset library', ['local-proof.svg', 'local-proof.mp4', 'local-proof.pdf'].every(name => assets.some(asset => asset.name === name)), assets.map(asset => asset.name).join(', '));
  const videoAsset = assets.find(asset => asset.name === 'local-proof.mp4');
  const raw = await fetch(base + videoAsset.url);
  assert('Uploaded video asset is readable with its original MIME', raw.ok && (raw.headers.get('content-type') || '').includes('video/mp4'), String(raw.status));
  await page.screenshot({ path: path.join(outDir, 'uploaded-media.png'), fullPage: true });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  if (await help.isVisible().catch(() => false)) await page.locator('[data-help-dismiss]').click().catch(() => undefined);
  assert('Uploaded image, video and file survive reload', await frame.locator('.hc-image-block img[src^="/api/assets/raw/"]').count() === 1 && await frame.locator('.hc-video-block video[src^="/api/assets/raw/"]').count() === 1 && await frame.locator('.hc-file a[href^="/api/assets/raw/"]').count() === 1);

  await slash('template', '模板');
  await frame.locator('.hc-rich-dialog input').fill('2');
  await frame.locator('.hc-rich-dialog button.primary').click();
  const presetTemplate = frame.locator('.hc-template').last();
  await presetTemplate.locator('[data-template-save]').click();
  await frame.locator('.hc-rich-dialog input').fill('硬件评审模板');
  await frame.locator('.hc-rich-dialog button.primary').click();
  await frame.locator('.hc-rich-notice', { hasText: '模板已保存' }).waitFor();
  await slash('template', '模板');
  const templateDialogText = await frame.locator('.hc-rich-dialog').innerText();
  assert('Template picker lists the saved custom template', templateDialogText.includes('硬件评审模板'));
  await frame.locator('.hc-rich-dialog input').fill('硬件评审模板');
  await frame.locator('.hc-rich-dialog button.primary').click();
  await page.waitForTimeout(600);
  const customTemplate = frame.locator('.hc-template[data-template="custom"]').last();
  assert('Saved custom template can be reinserted by name', await customTemplate.count() === 1 && (await customTemplate.innerText()).includes('项目计划'));
  const storedTemplates = await page.evaluate(() => JSON.parse(localStorage.getItem('hc-user-templates-v1') || '[]'));
  assert('Custom template is stored locally for later sessions', storedTemplates.some(item => item.name === '硬件评审模板' && item.html.includes('项目计划')));
  await page.waitForTimeout(1500);
  const savedMarkdown = (await api('/api/docs/' + docId)).doc.pages[0].markdown || '';
  assert('Template toolbar is not persisted into Markdown', !savedMarkdown.includes('hc-template-toolbar') && !savedMarkdown.includes('data-template-save'));
  await customTemplate.screenshot({ path: path.join(outDir, 'custom-templates.png') });

  await slash('table', '表格', false);
  const tableBlock = frame.locator('.hc-table-block').last();
  await tableBlock.waitFor();
  assert('Enhanced table starts with editable headers and rows', await tableBlock.locator('tbody tr').count() === 2 && await tableBlock.locator('th').count() === 3);
  await tableBlock.locator('[data-table-action="add-row"]').click();
  await tableBlock.locator('[data-table-action="add-column"]').click();
  assert('Table adds rows and columns', await tableBlock.locator('tbody tr').count() === 3 && await tableBlock.locator('th').count() === 4);
  const firstCells = tableBlock.locator('tbody tr td:first-child');
  for (const [index, value] of ['B任务', 'A任务', 'C任务'].entries()) await firstCells.nth(index).fill(value);
  await tableBlock.locator('[data-table-filter]').fill('A任务');
  assert('Table filter hides nonmatching rows', await tableBlock.locator('tbody tr:not([hidden])').count() === 1);
  await tableBlock.locator('[data-table-filter]').fill('');
  await tableBlock.locator('th').first().locator('[data-table-sort]').click();
  const sorted = await firstCells.allInnerTexts();
  assert('Table sorts rows by the selected column', JSON.stringify(sorted.map(text => text.trim())) === JSON.stringify(['A任务', 'B任务', 'C任务']), JSON.stringify(sorted));
  await tableBlock.screenshot({ path: path.join(outDir, 'enhanced-table.png') });
  await tableBlock.locator('[data-table-action="delete-row"]').click();
  await tableBlock.locator('[data-table-action="delete-column"]').click();
  assert('Table deletes the selected row and column', await tableBlock.locator('tbody tr').count() === 2 && await tableBlock.locator('th').count() === 3);
  await page.waitForTimeout(1500);
  const tableMarkdown = (await api('/api/docs/' + docId)).doc.pages[0].markdown || '';
  assert('Table controls stay out of persisted Markdown', !tableMarkdown.includes('hc-table-toolbar') && !tableMarkdown.includes('data-table-sort') && tableMarkdown.includes('hc-table-block'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  const restoredTable = frame.locator('.hc-table-block').last();
  assert('Enhanced table structure and controls survive reload', await restoredTable.locator('tbody tr').count() === 2 && await restoredTable.locator('th').count() === 3 && await restoredTable.locator('.hc-table-toolbar').count() === 1);

  await page.locator('[data-sidebar-target="files"]').click();
  await page.locator('#refreshFilesBtn').click();
  const rootName = page.locator('.file-tree-root-name').first();
  const children = page.locator('.file-tree-children').first();
  if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
  await page.locator('.file-tree-node', { hasText: 'media.hnb.md' }).first().click();
  const view = page.locator('[data-nb-markdown-view]').first();
  await view.locator('h1').waitFor();
  await view.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/image');
  const notebookMenu = page.locator('.hc-slash-menu');
  await notebookMenu.waitFor();
  await notebookMenu.locator('.hc-slash-item').filter({ hasText: '图片' }).first().click();
  const notebookDialog = page.locator('.hc-rich-dialog');
  await notebookDialog.waitFor();
  await notebookDialog.locator('input[type=file]').setInputFiles({ name: 'notebook-upload.svg', mimeType: 'image/svg+xml', buffer: imageBytes });
  await notebookDialog.locator('.hc-rich-asset-status[data-uploaded="true"]').waitFor();
  await notebookDialog.locator('button.primary').click();
  await notebookDialog.locator('input').fill('Notebook 上传图片');
  await notebookDialog.locator('button.primary').click();
  await page.waitForTimeout(700);
  assert('Notebook local upload inserts a persistent asset image', await view.locator('.hc-image-block img[src^="/api/assets/raw/"]').count() === 1);
  await page.screenshot({ path: path.join(outDir, 'notebook-upload.png'), fullPage: true });
  if (await view.evaluate(element => element.lastElementChild?.tagName !== 'P')) {
    await view.evaluate(element => {
      const paragraph = element.ownerDocument.createElement('p');
      paragraph.appendChild(element.ownerDocument.createElement('br'));
      element.appendChild(paragraph);
    });
  }
  const notebookParagraph = view.locator(':scope > p').last();
  await notebookParagraph.evaluate(paragraph => {
    const doc = paragraph.ownerDocument;
      const view = paragraph.closest('[data-nb-markdown-view]');
      if (view) view.focus();
      const range = doc.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(false);
      const selection = doc.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
  });
  if ((await notebookParagraph.innerText()).trim()) await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await notebookMenu.locator('.hc-slash-item').filter({ hasText: '表格' }).first().click();
  const notebookTable = view.locator('.hc-table-block').last();
  await notebookTable.waitFor();
  await notebookTable.locator('[data-table-action="add-row"]').click();
  assert('Notebook inserts and edits an enhanced table', await notebookTable.locator('tbody tr').count() === 3);
  await page.screenshot({ path: path.join(outDir, 'notebook-table.png'), fullPage: true });
  assert('No browser page errors during media uploads', errors.length === 0, errors.join('; '));
  console.log('Hcanvas editor continuation E2E passed: 20 checks');
} finally {
  await globalThis.saveHcanvasVideo?.('media-templates-tables');
  await browser?.close().catch(() => undefined);
  server.kill();
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
