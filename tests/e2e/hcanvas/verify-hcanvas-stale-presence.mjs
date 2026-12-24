import { mkdtemp, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';

const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-stale-presence-'));
const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
const base = server.url.replace(/\/$/, '');
const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
let browser;
try {
  const state = await (await fetch(base + '/api/state', { headers })).json();
  const docId = state.active.docId;
  const doc = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
  const pageId = doc.pages.find(page => page.mode === 'infinite')?.id || doc.pages.find(page => page.mode === 'canvas')?.id || state.active.pageId;
  await fetch(base + '/api/context/activate', { method: 'POST', headers, body: JSON.stringify({ docId, pageId }) });
  async function createSession(actor) {
    const result = await (await fetch(base + '/api/sessions', { method: 'POST', headers, body: JSON.stringify({ docId, actor }) })).json();
    await fetch(base + '/api/sessions/' + result.session.id + '/heartbeat', { method: 'POST', headers, body: JSON.stringify({ pageId }) });
    return result.session;
  }
  const stale = await createSession('human-stale');
  const current = await createSession('human-current');
  server.store.state.sessions[stale.id].updatedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/?token=' + encodeURIComponent(server.token), { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1800);
  const staleCount = await page.locator('.agent-cursor[data-agent-session="' + stale.id + '"]').count();
  const currentCount = await page.locator('.agent-cursor[data-agent-session="' + current.id + '"]').count();
  if (staleCount !== 0) throw new Error('Stale presence cursor is still rendered: ' + staleCount);
  if (currentCount !== 1) throw new Error('Current presence cursor is missing: ' + currentCount);
  if (errors.length) throw new Error(errors.join('; '));
  console.log(JSON.stringify({ ok: true, staleCursors: staleCount, currentCursors: currentCount }));
} finally {
  await browser?.close().catch(() => undefined);
  await server.close().catch(() => undefined);
  await rm(workspace, { recursive: true, force: true });
}
