import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
const root = process.cwd();
const outDir = path.join(root, 'docs', 'assets', 'hcanvas', 'tutorial');
await mkdir(outDir, { recursive: true });
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-tutorial-'));
const home = path.join(workspace, '.home');
const configDir = path.join(workspace, '.config');
await mkdir(configDir, { recursive: true });
await mkdir(home, { recursive: true });
await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
const projects = ['智能硬件', '电源评审'].map((name, index) => ({ id: 'project_' + index, name, projectPath: 'E:/projects/' + name, workspacePath: 'E:/projects/' + name + '/.hcanvas', createdAt: '2026-12-01T00:00:00.000Z', lastOpenedAt: '2026-12-15T0' + (index + 1) + ':00:00.000Z', favorite: index === 0 }));
await writeFile(path.join(home, 'projects.json'), JSON.stringify({ schema: 'hadamard-canvas-projects/1', projects }, null, 2));
const longCode = 'const tv = { model: "SMBJ24A", clampVoltage: 24.4, note: "' + 'check-pulse-power-and-thermal-'.repeat(14) + '" };';
await writeFile(path.join(workspace, 'analysis.hnb.md'), ['---','hcanvas: notebook','kernel: python','---','','# 电源完整性分析','','```python','rail_voltage = 24','load_current = 1.8','power = rail_voltage * load_current','print(f"Rail power: {power:.1f} W")','```',''].join('\n'));
await writeFile(path.join(workspace, 'power_bom.csv'), 'Designator,Value,Footprint,Note\nP1-C0,47uF,C1210,' + '输入 bulk 47uF/25V 1210 X5R; TVS 钳位 24.4V; '.repeat(12) + '\nP1-D1,SMBJ24A,SMB,输入 TVS 24V\n');
const source = createServer((req, res) => { res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify({ data: { message: '新版 35V 电源模块已发布，评审表需要同步更新。' } })); });
await new Promise(resolve => source.listen(43991, '127.0.0.1', resolve));
const server = spawn(process.execPath, ['bin/hcanvas.js','serve','--workspace',workspace,'--port','4401'], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: home, HADAMARD_HOME: home }, stdio: ['ignore','pipe','pipe'], windowsHide: true });
let browser;
try {
  let output = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
    server.stdout.on('data', chunk => { output += String(chunk); for (const line of output.split(/\r?\n/)) { if (!line.trim().startsWith('{')) continue; try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ } } });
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
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="170"><rect width="480" height="170" rx="18" fill="#e9e2fa"/><rect x="24" y="24" width="122" height="122" rx="12" fill="#6d5bd0"/><text x="170" y="72" font-family="Arial,sans-serif" font-size="25" font-weight="700" fill="#49368d">Power Board</text><text x="170" y="110" font-family="Arial,sans-serif" font-size="18" fill="#6b5d83">24 V input · TVS protection</text></svg>';
  const asset = await api('/api/assets', { method: 'POST', body: JSON.stringify({ name: 'power-board.svg', mime: 'image/svg+xml', data: Buffer.from(svg).toString('base64') }) });
  const markdown = [
    '# 智能硬件设计评审','', '> 目标：确认 24V 输入、TVS 保护与电源完整性是否满足批量生产要求。','',
    '- [x] 完成需求梳理','- [ ] 审核电源完整性','- [ ] 确认 35V 版本封装','',
    '## 设计资料','', '[电源与 TVS 设计规范](https://example.com/power-design)','',
    '<figure class="hc-image-block"><img src="' + asset.asset.url + '" alt="电源板示意图"><figcaption>24V 电源板与保护器件</figcaption></figure>','',
    '<div class="hc-columns" data-columns="2"><div class="hc-column"><h3>输入侧</h3><p>24V 额定输入，最高 30V。</p></div><div class="hc-column"><h3>保护侧</h3><p>TVS 钳位电压 24.4V，需要复核脉冲功率。</p></div></div>','',
    '<div class="hc-table-block"><table class="hc-enhanced-table"><thead><tr><th>器件</th><th>参数</th><th>评审状态</th></tr></thead><tbody><tr><td>C0</td><td>47uF / 25V</td><td>待复核</td></tr><tr><td>D1</td><td>SMBJ24A</td><td>通过</td></tr></tbody></table></div>','',
    String.fromCharCode(96).repeat(3) + 'javascript', longCode, String.fromCharCode(96).repeat(3),'',
  ].join('\n');
  const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: '智能硬件设计评审', preset: { id: 'markdown-a4', title: 'Markdown · A4', mode: 'html', width: 794, height: 1123, background: '#fff', markdown } }) });
  const docId = created.doc.id;
  const pageId = created.doc.pages[0].id;
  await api('/api/context/activate', { method: 'POST', body: JSON.stringify({ docId, pageId }) });
  const job = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ name: '供应商公告监控', url: 'http://127.0.0.1:43991/api/news', format: 'json', jsonPath: 'data.message', intervalSeconds: 300, allowPrivate: true, target: { docId, pageId, mode: 'append' } }) });
  await api('/api/jobs/' + job.job.id + '/run', { method: 'POST', body: '{}' });
  await api('/api/docs/' + docId + '/annotations', { method: 'POST', body: JSON.stringify({ text: '补充 TVS 脉冲功率的计算依据。', kind: 'note', pageId, selectionText: 'TVS 钳位电压 24.4V', actor: 'human' }) });
  await api('/api/docs/' + docId + '/annotations', { method: 'POST', body: JSON.stringify({ text: '确认 35V 版本的封装与散热。', kind: 'todo', pageId, selectionText: '确认 35V 版本封装', actor: 'human' }) });
  const done = await api('/api/docs/' + docId + '/annotations', { method: 'POST', body: JSON.stringify({ text: '整理评审表初稿。', kind: 'todo', pageId, actor: 'human' }) });
  await api('/api/docs/' + docId + '/annotations/' + done.annotation.id + '/resolve', { method: 'POST', body: JSON.stringify({ resolved: true, actor: 'human' }) });
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
  await page.addInitScript(entries => {
    window.hcanvasDesktop = {
      listProjects: async () => entries,
      openProject: async () => ({ ok: true }),
      openProjectHub: async () => ({ ok: true }),
    };
  }, projects);
  page.setDefaultTimeout(20000);
  async function sanitizeLocalPaths() {
    await page.evaluate(() => {
      const workspace = document.querySelector('#workspacePath');
      if (workspace) workspace.textContent = '本地工作区';
      const hubWorkspace = document.querySelector('#hubCurrentWorkspace');
      if (hubWorkspace) hubWorkspace.textContent = '当前工作区：本地工作区';
      document.querySelectorAll('.file-tree-root-name').forEach(element => { element.textContent = 'tutorial-workspace'; });
    });
  }
  async function go(pathname = '/') { await page.goto(base + pathname, { waitUntil: 'domcontentloaded' }); await page.waitForTimeout(900); const help = page.locator('.markdown-help-popover'); if (await help.isVisible().catch(() => false)) await page.locator('[data-help-dismiss]').click().catch(() => undefined); await sanitizeLocalPaths(); }
  await go('/?hub=1');
  await page.locator('#projectHub .hub-card').first().waitFor();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'project-home.png') });
  await go('/');
  await page.frameLocator('.html-page-surface iframe').locator('article.hc-markdown-page').waitFor();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'markdown-editor.png') });
  await page.locator('[data-tab="annotations"]').click();
  await page.locator('[data-annotation-toggle-resolved]').click();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'annotations.png') });
  await page.locator('[data-sidebar-target="files"]').click();
  await page.locator('#refreshFilesBtn').click();
  const rootName = page.locator('.file-tree-root-name').first();
  const children = page.locator('.file-tree-children').first();
  if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
  await page.locator('.file-tree-node', { hasText: 'analysis.hnb.md' }).first().click();
  await page.locator('.nb-code').first().waitFor();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'notebook.png') });
  await page.locator('[data-nb-jobs]').click();
  await page.locator('.job-row', { hasText: '供应商公告监控' }).waitFor();
  await page.locator('.job-history summary').click();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'background-jobs.png') });
  await page.locator('[data-jobs-close]').click();
  await page.locator('.file-tree-node', { hasText: 'power_bom.csv' }).first().click();
  await page.locator('[data-file-action="wrap"]').waitFor();
  await page.locator('[data-file-action="wrap"]').click();
  await sanitizeLocalPaths();
  await page.screenshot({ path: path.join(outDir, 'files-and-tabs.png') });
  console.log('Tutorial screenshots saved to ' + outDir);
} finally {
  await browser?.close().catch(() => undefined);
  server.kill();
  await new Promise(resolve => source.close(resolve));
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}