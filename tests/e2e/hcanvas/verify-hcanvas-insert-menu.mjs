import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-insert-menu-'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', '0'], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, 'config') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
let output = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(output)), 15_000);
  server.stdout.on('data', chunk => {
    output += String(chunk);
    for (const line of output.split(/\r?\n/)) {
      try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ }
    }
  });
  server.stderr.on('data', chunk => { output += String(chunk); });
});
let browser;
try {
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const base = String(info.url).replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
  const state = await (await fetch(base + '/api/state', { headers })).json();
  const doc = (await (await fetch(base + '/api/docs/' + state.active.docId, { headers })).json()).doc;
  const canvasPage = doc.pages.find(page => page.mode === 'infinite') || doc.pages.find(page => page.mode === 'canvas');
  await fetch(base + '/api/context/activate', { method: 'POST', headers, body: JSON.stringify({ docId: doc.id, pageId: canvasPage.id }) });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(900);
  await page.locator('#insertTools > summary').click();
  await page.locator('#insertTools[open] .tool-group-menu').waitFor();
  const layout = await page.locator('#insertTools .tool-group-menu .tool-btn').evaluateAll(buttons => buttons.map(button => {
    const glyph = button.querySelector('.tool-glyph').getBoundingClientRect();
    const label = button.querySelector('.tool-tiny').getBoundingClientRect();
    return { glyph: button.querySelector('.tool-glyph').textContent, right: glyph.right, left: label.left, gap: label.left - glyph.right };
  }));
  const overlaps = layout.filter(item => item.gap < 0);
  if (overlaps.length) throw new Error('Overlapping insert labels: ' + JSON.stringify(overlaps));
  await page.screenshot({ path: 'plan/acceptance/hcanvas/insert-menu-layout.png' });
  console.log(JSON.stringify({ ok: true, layout }));
} finally {
  await browser?.close().catch(() => undefined);
  server.kill();
  await new Promise(resolve => setTimeout(resolve, 400));
  await rm(workspace, { recursive: true, force: true });
}
