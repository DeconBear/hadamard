#!/usr/bin/env node
/**
 * Hcanvas headless / remote browser E2E:
 *  - wildcard bind prints a loopback url (CLI/daemon usable) + tokenized accessUrls;
 *  - remote UI HTML is token-gated (login page, cookie, 302 strip token);
 *  - CLI still connects through daemon.json on a wildcard-bound server;
 *  - browser-mode Project Hub shows server commands instead of a desktop dead end;
 *  - clipboard copy has a plain-HTTP fallback when navigator.clipboard is unavailable.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
let tmp; let server; let browser;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function main() {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-remote-ui-'));
  const project = path.join(tmp, 'project');
  const workspace = path.join(project, '.hcanvas');
  await mkdir(workspace, { recursive: true });
  const env = {
    ...process.env,
    HCANVAS_CONFIG_HOME: path.join(tmp, 'config'),
    HCANVAS_HOME: path.join(tmp, 'home'),
    HADAMARD_HOME: path.join(tmp, 'home'),
  };
  delete env.ELECTRON_RUN_AS_NODE;

  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--project', project, '--port', '0', '--host', '0.0.0.0'], {
    cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 20000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* startup */ }
      }
    });
    server.stderr.on('data', chunk => { output += String(chunk); });
    server.once('error', reject);
    server.once('exit', code => reject(new Error('server exited ' + code + ': ' + output)));
  });

  const base = info.url.replace(/\/$/, '');
  const port = new URL(info.url).port;
  assert('wildcard bind prints a loopback url for local clients', info.url === 'http://127.0.0.1:' + port + '/' && !info.url.includes('0.0.0.0'), info.url);
  assert('serve reports requiresUiToken', info.requiresUiToken === true);
  assert('accessUrls are tokenized and include the loopback url', Array.isArray(info.accessUrls) && info.accessUrls.length >= 1 && info.accessUrls[0].includes('?token=' + info.token));
  assert('serve urls include only reachable hosts', Array.isArray(info.urls) && info.urls[0] === info.url && !info.urls.some(url => url.includes('0.0.0.0')));
  // Prefer a conventional RFC1918 LAN address for the browser check; virtual TUN
  // adapters in 198.18.0.0/15 can route differently through the browser stack.
  const privateLan = info.accessUrls.filter(url => {
    const host = new URL(url).hostname;
    return /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2[0-9]|3[01])\./.test(host);
  });
  const lanUrl = privateLan[0] || info.accessUrls.find(url => {
    const host = new URL(url).hostname;
    return host !== '127.0.0.1' && !/^198\.(18|19)\./.test(host);
  }) || null;

  let response = await fetch(base);
  assert('unauthenticated remote UI shows login page', response.status === 401 && (await response.text()).includes('name="token"'));
  response = await fetch(base + '?token=wrong');
  assert('wrong token is rejected', response.status === 401);
  response = await fetch(base + '/api/docs');
  assert('unauthenticated API is rejected', response.status === 401);

  response = await fetch(info.accessUrls[0], { redirect: 'manual' });
  const setCookie = response.headers.get('set-cookie') || '';
  assert('tokenized accessUrl redirects after setting its cookie', response.status === 302 && response.headers.get('location') === '/' && setCookie.includes('hc_ui_token='));
  const cookie = setCookie.split(';')[0];
  response = await fetch(base, { headers: { cookie } });
  const bootHtml = await response.text();
  assert('cookie loads the browser UI boot HTML', response.status === 200 && bootHtml.includes(info.token));
  response = await fetch(base + '/api/docs', { headers: { 'x-hcanvas-token': info.token } });
  const docs = await response.json();
  assert('authenticated API returns documents', response.status === 200 && docs.ok === true && docs.docs.length >= 1);

  const cli = spawnSync(process.execPath, ['bin/hcanvas.js', 'docs', 'list', '--workspace', workspace], { cwd: root, env, encoding: 'utf8', timeout: 20000 });
  assert('CLI still connects through daemon.json on wildcard bind', cli.status === 0 && cli.stdout.includes('doc_'), (cli.stderr || '').slice(0, 200));

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addInitScript(() => {
    window.__hcanvasFallbackCopy = '';
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined }); } catch { /* ignore */ }
    const original = Document.prototype.execCommand;
    Document.prototype.execCommand = function (command, ...args) {
      if (command === 'copy') {
        const active = document.activeElement;
        window.__hcanvasFallbackCopy = active && 'value' in active ? String(active.value) : '';
        return true;
      }
      return original.apply(this, [command, ...args]);
    };
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  assert('browser sees the remote login page first', await page.locator('input[name="token"]').count() === 1 && await page.locator('#docsList').count() === 0);
  await page.locator('input[name="token"]').fill(info.token);
  await page.locator('form button[type="submit"]').click();
  await page.waitForFunction(() => window.location.search === '' && Boolean(document.querySelector('#docsList')));
  await page.locator('[data-sidebar-target="canvases"]').click();
  await page.waitForSelector('#docsList .doc-item', { state: 'visible' });
  assert('token login opens the real UI', await page.title() === 'Hadamard Canvas');
  assert('browser has no Electron bridge', await page.evaluate(() => !window.hcanvasDesktop));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('[data-sidebar-target="canvases"]').click();
  await page.waitForSelector('#docsList .doc-item', { state: 'visible' });
  assert('HttpOnly cookie keeps the remote session after reload', true);

  // Plain-HTTP clipboard fallback: navigator.clipboard is unavailable in this context.
  await page.locator('.agent-target-disclosure summary').click();
  await page.waitForSelector('#copyAgentDocCliBtn');
  await page.locator('#copyAgentDocCliBtn').click();
  await page.waitForFunction(() => window.__hcanvasFallbackCopy.includes('hcanvas read'));
  assert('clipboard fallback copies CLI text over plain HTTP', await page.evaluate(() => window.__hcanvasFallbackCopy.includes('hcanvas read')));

  // Browser-mode folder action copies the server path rather than opening a server file manager.
  await page.locator('#openProjectFolderBtn').click();
  await page.waitForFunction(needle => window.__hcanvasFallbackCopy.includes(needle), project);
  assert('browser Open folder falls back to copying the server path', true);

  // Project Hub in browser mode shows a usable server command.
  const hub = await context.newPage();
  hub.on('pageerror', error => pageErrors.push(error.message));
  await hub.goto(base + '/?hub=1', { waitUntil: 'domcontentloaded' });
  await hub.waitForSelector('#projectHub:not(.hidden)');
  await hub.waitForSelector('#hubNewProjectBtn');
  await hub.locator('#hubNewProjectBtn').click();
  await hub.waitForSelector('.hub-browser-help');
  const helpText = await hub.locator('.hub-browser-help').innerText();
  assert('browser Project Hub explains how to switch projects', helpText.includes('hcanvas serve --project') && helpText.includes('hcanvas'));
  await hub.locator('#copyBrowserProjectCommand').click();
  await hub.waitForFunction(() => window.__hcanvasFallbackCopy.includes('hcanvas serve --project'));
  assert('browser Project Hub command can be copied', true);

  if (lanUrl) {
    const lanContext = await browser.newContext({ viewport: { width: 1000, height: 800 } });
    const lanPage = await lanContext.newPage();
    await lanPage.goto(lanUrl, { waitUntil: 'domcontentloaded' });
    await lanPage.waitForSelector('#docsList', { state: 'attached' });
    assert('LAN accessUrl works for a fresh browser context', await lanPage.evaluate(() => location.hostname !== '127.0.0.1'));
    await lanContext.close();
  } else {
    console.log('SKIP LAN accessUrl browser check (no non-loopback network interface reported)');
  }

  assert('no browser page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 500));
  console.log('Hcanvas remote browser E2E passed');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? (error.stack || error.message) : error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) server.kill();
  await new Promise(r => setTimeout(r, 500));
  if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
}
