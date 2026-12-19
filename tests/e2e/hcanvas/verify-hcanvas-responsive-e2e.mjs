import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_RESPONSIVE_E2E_PORT || 4392);
let browser;
let server;
let workspace;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};

try {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-responsive-'));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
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
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], executablePath: candidates.find(candidate => existsSync(candidate)) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  await page.locator('#addPageMini').click();
  await page.locator('[data-notebook-page]').click();
  await page.locator('.notebook-page-host').waitFor();
  assert('Notebook without kernels offers a setup action', await page.locator('[data-nb-runall]').innerText() === 'Set up kernels');
  await page.locator('[data-nb-runall]').click();
  await page.locator('.plugin-manager-modal').waitFor();
  assert('Kernel setup opens the Extensions manager', await page.locator('.plugin-manager-modal .modal-head strong').innerText() === 'Extensions');
  await page.keyboard.press('Escape');

  for (const width of [1280, 1024, 800, 600]) {
    await page.setViewportSize({ width, height: 850 });
    await page.waitForTimeout(180);
    const layout = await page.evaluate(() => {
      const rect = selector => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const box = element.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height, visible: getComputedStyle(element).display !== 'none' && box.width > 0 };
      };
      const top = ['#docTitle', '#projectMenuBtn', '#presentBtn', '#exportBtn'].map(selector => ({ selector, ...rect(selector) })).filter(item => item.visible);
      const overlaps = [];
      for (let i = 0; i < top.length; i += 1) for (let j = i + 1; j < top.length; j += 1) {
        const a = top[i]; const b = top[j];
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([a.selector, b.selector]);
      }
      const workspace = rect('#workspace');
      const actions = [...document.querySelectorAll('.nb-actions button, .nb-actions select')].map(element => {
        const box = element.getBoundingClientRect();
        return { name: element.textContent || element.value, left: box.left, right: box.right, visible: getComputedStyle(element).display !== 'none' && box.width > 0 };
      }).filter(item => item.visible);
      return { columns: getComputedStyle(document.querySelector('#app')).gridTemplateColumns, workspace, left: rect('#leftbar'), right: rect('#rightbar'), bodyOverflow: document.body.scrollWidth > innerWidth, overlaps, actionsOut: actions.filter(item => item.left < workspace.left - 1 || item.right > workspace.right + 1).map(item => item.name) };
    });
    assert(width + 'px keeps a usable Notebook workspace', layout.workspace.width >= (width <= 700 ? width - 5 : 500) && !layout.bodyOverflow, JSON.stringify(layout));
    assert(width + 'px top bar has no overlapping primary controls', layout.overlaps.length === 0, JSON.stringify(layout.overlaps));
    assert(width + 'px Notebook actions stay inside the workspace', layout.actionsOut.length === 0, JSON.stringify(layout.actionsOut));
    if (width === 800 || width === 600) await page.screenshot({ path: path.resolve('plan/hcanvas-responsive-' + width + '.png') });
  }

  await page.setViewportSize({ width: 800, height: 850 });
  await page.locator('#toggleRightSidebarBtn').click();
  assert('Right sidebar opens as an overlay at 800px', await page.locator('#rightbar').isVisible() && await page.locator('#app').evaluate(app => app.classList.contains('right-overlay') && app.style.gridTemplateColumns.endsWith(' 0px')));
  await page.locator('#toggleRightSidebarBtn').click();
  assert('Right sidebar overlay closes', !(await page.locator('#rightbar').isVisible()));
  await page.setViewportSize({ width: 600, height: 850 });
  await page.locator('#toggleLeftSidebarBtn').click();
  assert('Left sidebar opens as an overlay at 600px', await page.locator('#leftbar').isVisible() && await page.locator('#app').evaluate(app => app.classList.contains('left-overlay')));
  await page.keyboard.press('Escape');
  assert('Escape closes the sidebar overlay', !(await page.locator('#leftbar').isVisible()));
  assert('Responsive flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas responsive E2E passed');
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
