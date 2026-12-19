import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';
const root = process.cwd();
const outDir = path.join(root, 'plan', 'background-jobs-acceptance');
await mkdir(outDir, { recursive: true });
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-jobs-e2e-'));
const configDir = path.join(workspace, '.config');
await mkdir(configDir, { recursive: true });
await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
await writeFile(path.join(workspace, 'jobs.hnb.md'), ['---','hcanvas: notebook','kernel: python','---','','# 后台任务验收',''].join('\n'));
let version = 1;
const source = createServer((req, res) => {
  if (req.url?.startsWith('/api/news')) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ data: { message: '网站公告：版本 ' + version } }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<html><body><script>ignore()</script><h1>网站公告：版本 ' + version + '</h1></body></html>');
});
await new Promise(resolve => source.listen(43991, '127.0.0.1', resolve));
const server = spawn(process.execPath, ['bin/hcanvas.js','serve','--workspace',workspace,'--port','4400'], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace,'.home'), HADAMARD_HOME: path.join(workspace,'.home') }, stdio: ['ignore','pipe','pipe'], windowsHide: true });
let browser;
const assert = (name, condition, detail = '') => { console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : '')); if (!condition) throw new Error(name + (detail ? ': ' + detail : '')); };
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
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '网站公告归档', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#fff', markdown: '# 网站公告归档\n' } }) });
  const docId = created.doc.id;
  const pageId = created.doc.pages[0].id;
  async function markdown() { return (await api('/api/docs/' + docId)).doc.pages[0].markdown || ''; }
  async function revision() { return (await api('/api/docs/' + docId)).doc.revision; }
  async function waitMarkdown(fragment, timeout = 10000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) { if ((await markdown()).includes(fragment)) return; await new Promise(resolve => setTimeout(resolve, 200)); }
    throw new Error('Markdown did not contain: ' + fragment + '\n' + (await markdown()));
  }
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const recording = await createE2EPage(browser, { viewport: { width: 1500, height: 1000 } });
  globalThis.saveHcanvasVideo = recording.saveVideo;
  const page = recording.page;
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await page.locator('[data-sidebar-target="files"]').click();
  await page.locator('#refreshFilesBtn').click();
  const rootName = page.locator('.file-tree-root-name').first();
  const children = page.locator('.file-tree-children').first();
  if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
  await page.locator('.file-tree-node', { hasText: 'jobs.hnb.md' }).first().click();
  await page.locator('[data-nb-jobs]').click();
  await page.locator('[data-job-name]').fill('网站公告监控');
  await page.locator('[data-job-url]').fill('http://127.0.0.1:43991/api/news');
  await page.locator('[data-job-format]').selectOption('json');
  await page.locator('[data-job-json-path]').fill('data.message');
  await page.locator('[data-job-interval]').fill('60');
  await page.locator('[data-job-doc]').selectOption(docId);
  await page.locator('[data-job-page]').selectOption(pageId);
  await page.locator('[data-job-private]').check();
  await page.locator('[data-job-create]').click();
  await page.locator('.job-row', { hasText: '网站公告监控' }).waitFor();
  const jobId = await page.locator('.job-row', { hasText: '网站公告监控' }).getAttribute('data-job-id');
  assert('Notebook creates a persistent background job', Boolean(jobId));
  const cliList = spawnSync(process.execPath, ['bin/hcanvas.js', 'jobs', 'list', '--workspace', workspace], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert('Jobs CLI lists the created task', cliList.status === 0 && cliList.stdout.includes(jobId), String(cliList.stderr || cliList.stdout).slice(-300));
  await page.locator('[data-job-run="' + jobId + '"]').click();
  await waitMarkdown('网站公告：版本 1');
  const firstRevision = await revision();
  await page.locator('[data-job-run="' + jobId + '"]').click();
  await page.waitForTimeout(700);
  assert('Unchanged content does not create another revision', await revision() === firstRevision);
  version = 2;
  await page.locator('[data-job-run="' + jobId + '"]').click();
  await waitMarkdown('网站公告：版本 2');
  assert('Changed content appends a new Markdown revision', await revision() > firstRevision);
  await page.locator('.job-row', { hasText: '网站公告监控' }).locator('.job-history summary').click();
  assert('Job history records successful runs', await page.locator('.job-history-row').count() >= 2);
  await page.screenshot({ path: path.join(outDir, 'background-jobs-dialog.png') });
  await page.locator('[data-job-toggle="' + jobId + '"]').click();
  await page.waitForTimeout(400);
  assert('Job can be disabled from Notebook', (await api('/api/jobs')).jobs.find(job => job.id === jobId)?.enabled === false);
  const scheduled = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name: '自动抓取验证', url: 'http://127.0.0.1:43991/api/news', format: 'json', jsonPath: 'data.message', intervalSeconds: 5, allowPrivate: true, target: { docId, pageId, mode: 'append' } }) });
  assert('Second job can be created through the API', Boolean(scheduled.job.id));
  version = 3;
  await waitMarkdown('网站公告：版本 3', 12000);
  assert('Scheduler automatically writes changed site content', true);
  await api('/api/jobs/' + scheduled.job.id + '/toggle', { method: 'POST', body: JSON.stringify({ enabled: false }) });
  await api('/api/jobs/' + scheduled.job.id, { method: 'DELETE' });
  await page.locator('[data-jobs-close]').click();
  await page.locator('[data-sidebar-target="canvases"]').click();
  await page.locator('#docsList .doc-item[data-doc-id="' + docId + '"]').click();
  await page.locator('.tab-open', { hasText: 'Markdown · A4' }).first().click();
  await page.waitForTimeout(700);
  const frame = page.frameLocator('.html-page-surface iframe');
  await frame.locator('body').waitFor();
  await page.screenshot({ path: path.join(outDir, 'background-job-document.png') });
  assert('No browser page errors in background job flow', errors.length === 0, errors.join('; '));
  console.log('Hcanvas background jobs E2E passed');
} finally {
  await globalThis.saveHcanvasVideo?.('background-jobs');
  await browser?.close().catch(() => undefined);
  server.kill();
  await new Promise(resolve => source.close(resolve));
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}