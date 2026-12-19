/**
 * Hcanvas canvas-tab cache E2E.
 *
 * Switching between fresh canvas page tabs must restore their view state
 * (camera zoom) without refetching the document, while a tab inactive for more
 * than three hours reloads on return.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_TAB_CACHE_E2E_PORT || 4397);
let browser;
let server;
let workspace;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-tab-cache-e2e-'));
  const env = { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') };
  delete env.HCANVAS_AGENT_UI;
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const info = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('Hcanvas server did not start: ' + output.slice(-2000))), 30_000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try { const value = JSON.parse(line); if (value?.url && value?.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ }
      }
    });
    server.stderr.on('data', chunk => { output += String(chunk); });
    server.once('error', error => { clearTimeout(timer); reject(error); });
    server.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas exited ' + code + ': ' + output.slice(-2000))); });
  });
  const base = info.url.replace(/\/$/, '');
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);

  // Open a second page so two canvas tabs exist. The server seeds a doc with
  // "Welcome" and "Canvas playground" pages.
  await page.locator('[data-sidebar-target="pages"]').click();
  const secondPage = page.locator('#pagesList .page-open', { hasText: 'Canvas playground' }).first();
  await secondPage.click();
  await page.waitForTimeout(700);
  const p1Tab = page.locator('.workspace-tab.canvas-tab').first();
  const p2Tab = page.locator('.workspace-tab.canvas-tab', { hasText: 'Canvas playground' }).first();
  assert('Two canvas tabs are open', await page.locator('.workspace-tab.canvas-tab').count() >= 2 && await p1Tab.count() === 1 && await p2Tab.count() === 1);
  assert('The second page tab is active', await p2Tab.evaluate(element => element.classList.contains('active')));
  const zoomBefore = await page.locator('#zoomReset').innerText();
  await page.locator('#zoomIn').click();
  await page.waitForTimeout(150);
  const zoomAfter = await page.locator('#zoomReset').innerText();
  assert('Canvas zoom changes before the round-trip', zoomBefore !== zoomAfter, zoomBefore + ' -> ' + zoomAfter);

  // Warm both tab caches, then watch for any document GET during a fresh round-trip.
  await p1Tab.click();
  await page.waitForTimeout(400);
  await p2Tab.click();
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    window.__docFetches = 0;
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = typeof input === 'string' ? input : input.url;
      const method = String(init?.method || 'GET').toUpperCase();
      if (method === 'GET' && url.includes('/api/docs/') && !url.includes('/revisions') && !url.includes('/restore')) window.__docFetches += 1;
      return original(input, init);
    };
  });
  await p1Tab.click();
  await page.waitForTimeout(500);
  await p2Tab.click();
  await page.waitForTimeout(500);
  const freshState = await page.evaluate(() => ({ fetches: window.__docFetches }));
  assert('Switching between fresh canvas tabs does not refetch the document', freshState.fetches === 0, JSON.stringify(freshState));
  assert('Switching back restores the canvas camera state', (await page.locator('#zoomReset').innerText()) === zoomAfter, zoomAfter + ' -> ' + await page.locator('#zoomReset').innerText());

  // Let the inactive tab cross the three-hour TTL, then return to it.
  await p1Tab.click();
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__originalDateNow = Date.now;
    Date.now = () => window.__originalDateNow() + 3 * 60 * 60 * 1000 + 60_000;
  });
  await p2Tab.click();
  await page.waitForTimeout(900);
  const expiredState = await page.evaluate(() => ({ fetches: window.__docFetches }));
  assert('A canvas tab inactive for more than three hours reloads on return', expiredState.fetches > 0, JSON.stringify(expiredState));
  await page.evaluate(() => {
    if (window.__originalDateNow) Date.now = window.__originalDateNow;
    delete window.__originalDateNow;
  });

  // Wheel zoom should be a small, eased step instead of one abrupt jump.
  const wheelSamples = await page.evaluate(() => new Promise(resolve => {
    const viewport = document.getElementById('viewport');
    const zoomLabel = document.getElementById('zoomReset');
    const read = () => parseFloat(zoomLabel?.textContent || '0');
    const before = read();
    const rect = viewport.getBoundingClientRect();
    viewport.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      deltaMode: 0,
      deltaX: 0,
      deltaY: 100,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    }));
    const samples = [before];
    const started = performance.now();
    const tick = () => {
      samples.push(read());
      if (performance.now() - started < 450) requestAnimationFrame(tick);
      else resolve(samples);
    };
    requestAnimationFrame(tick);
  }));
  const wheelBefore = wheelSamples[0];
  const wheelAfter = wheelSamples[wheelSamples.length - 1];
  assert('One wheel notch makes a small zoom change', wheelBefore > 0 && Math.abs(wheelAfter - wheelBefore) >= 1 && Math.abs(wheelAfter - wheelBefore) <= 8, String(wheelBefore) + '% -> ' + String(wheelAfter) + '%');
  const eased = wheelSamples.slice(1, -1).some(value => value !== wheelBefore && value !== wheelAfter);
  assert('Mouse wheel zoom eases through intermediate frames', eased, wheelSamples.join(','));
  assert('No browser page errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas canvas-tab cache E2E passed');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.stack : error);
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
