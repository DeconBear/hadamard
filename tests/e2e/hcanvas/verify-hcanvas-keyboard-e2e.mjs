import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_KEYBOARD_E2E_PORT || 4393);
let browser;
let server;
let workspace;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};

try {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-keyboard-'));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_AGENT_UI: '1', HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home') },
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error('BROWSER ERROR', error.stack || error.message); });
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();

  const unnamed = await page.locator('#inspectorPanel input, #inspectorPanel textarea, #inspectorPanel select').evaluateAll(nodes => nodes.filter(node => {
    const id = node.getAttribute('aria-labelledby');
    return !node.getAttribute('aria-label') && !(id && document.getElementById(id)?.textContent);
  }).map(node => node.id || node.outerHTML.slice(0, 100)));
  assert('Inspector fields expose accessible labels', unnamed.length === 0, JSON.stringify(unnamed));
  assert('Document panel tabs expose tab semantics', await page.locator('.tabs [role="tab"]').count() === 5 && await page.locator('#inspectorTab').getAttribute('aria-selected') === 'true');
  await page.locator('#inspectorTab').focus();
  await page.keyboard.press('ArrowRight');
  assert('ArrowRight activates Layers', await page.locator('#layersTab').getAttribute('aria-selected') === 'true' && await page.locator('#layersPanel').isVisible());
  await page.keyboard.press('End');
  assert('End activates History', await page.locator('#historyTab').getAttribute('aria-selected') === 'true' && await page.locator('#historyPanel').isVisible());
  await page.keyboard.press('Home');
  assert('Home returns to Inspector', await page.locator('#inspectorTab').getAttribute('aria-selected') === 'true');

  await page.locator('.page-open', { hasText: 'Canvas playground' }).click();
  await page.locator('.artboard.mode-canvas').waitFor();
  assert('Canvas tools are grouped without removing their actions', await page.locator('#drawTools [data-tool="pen"], #drawTools [data-tool="curve"], #insertTools [data-block="markdown"], #viewTools #toggleGrid').count() === 4);
  await page.locator('#drawTools > summary').focus();
  await page.keyboard.press('ArrowDown');
  const drawKeyboard = await page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 200), open: document.querySelector('#drawTools')?.hasAttribute('open') }));
  assert('Draw group opens and focuses Pen from the keyboard', await page.evaluate(() => document.activeElement?.getAttribute('data-tool') === 'pen'), JSON.stringify(drawKeyboard));
  await page.keyboard.press('Enter');
  assert('Choosing Pen closes the tool group', await page.locator('#drawTools').getAttribute('open') === null && await page.locator('[data-tool="pen"]').evaluate(button => button.classList.contains('active')));
  await page.locator('#insertTools > summary').click();
  await page.waitForFunction(() => document.querySelector('#insertTools')?.hasAttribute('open'));
  const insertMenuProbe = await page.evaluate(() => {
    const menu = document.querySelector('#insertTools .tool-group-menu');
    const button = document.querySelector('[data-block="markdown"]');
    const menuRect = menu.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(buttonRect.left + buttonRect.width / 2, buttonRect.top + buttonRect.height / 2);
    return { menu: { x: menuRect.x, y: menuRect.y, width: menuRect.width, height: menuRect.height }, hit: hit === button || Boolean(button.contains(hit)) };
  });
  assert('Insert tool menu is rendered and hit-testable', insertMenuProbe.menu.width > 0 && insertMenuProbe.hit, JSON.stringify(insertMenuProbe));
  const markdownButtonBox = await page.locator('[data-block="markdown"]').boundingBox();
  assert('Insert menu button has a visible box', Boolean(markdownButtonBox && markdownButtonBox.width > 0 && markdownButtonBox.height > 0), JSON.stringify(markdownButtonBox));
  await page.locator('[data-block="markdown"]').click();
  await page.waitForFunction(() => document.querySelector('[data-block="markdown"]')?.classList.contains('placing') && !document.querySelector('#insertTools')?.hasAttribute('open'), undefined, { timeout: 5_000 });
  assert('Insert group activates Markdown placement and closes', await page.locator('#insertTools').getAttribute('open') === null && await page.locator('[data-block="markdown"]').evaluate(button => button.classList.contains('placing')));
  await page.keyboard.press('Escape');
  assert('Layout and advanced canvas actions are separated', await page.locator('#autoLayoutSelect option[value="theme-neon"]').count() === 0 && await page.locator('#canvasAdvancedSelect option[value="theme-neon"]').count() === 1);

  await page.goto(info.url.replace(/\/$/, '') + '/?hub=1', { waitUntil: 'domcontentloaded' });
  await page.locator('#projectHub:not(.hidden)').waitFor();
  await page.locator('#hubSettingsBtn').click();
  await page.locator('.settings-modal').waitFor();
  assert('Settings has modal semantics and receives focus', await page.locator('.settings-modal').getAttribute('role') === 'dialog' && await page.locator('.settings-modal').getAttribute('aria-modal') === 'true' && await page.evaluate(() => Boolean(document.activeElement?.closest('.settings-modal'))));
  assert('Dialog background is inert', await page.locator('#app').getAttribute('inert') !== null && await page.locator('#projectHub').getAttribute('inert') !== null);
  await page.locator('.settings-modal [data-close]').first().focus();
  await page.keyboard.press('Shift+Tab');
  assert('Shift+Tab wraps to the last Settings control', await page.evaluate(() => document.activeElement?.id === 'settings-save'));
  await page.keyboard.press('Tab');
  assert('Tab wraps back to the first Settings control', await page.evaluate(() => document.activeElement?.matches('.settings-modal [data-close]')));
  await page.keyboard.press('Escape');
  assert('Escape closes only Settings above Projects', await page.locator('.settings-modal').count() === 0 && await page.locator('#projectHub').isVisible());
  assert('Closing Settings restores its trigger focus', await page.evaluate(() => document.activeElement?.id === 'hubSettingsBtn'));
  await page.keyboard.press('Escape');
  assert('A second Escape closes Projects', !(await page.locator('#projectHub').isVisible()));

  await page.locator('.page-open', { hasText: 'Canvas playground' }).click();
  await page.locator('.artboard.mode-canvas').waitFor();
  await page.locator('.block-wrap .block-hit').first().click();
  await page.locator('#sendSelectionToAgent').click();
  await page.getByText('Hadamard is not installed').waitFor();
  assert('Selection Agent opens the Hadamard install prompt', await page.getByText('Hadamard is not installed').isVisible());
  assert('Selection dialog traps focus', await page.evaluate(() => Boolean(document.activeElement?.closest('.modal-backdrop'))));
  await page.locator('.modal [data-close]').first().click();
  await page.locator('.modal').waitFor({ state: 'detached' });
  assert('Hadamard prompt close restores the selection trigger focus', await page.evaluate(() => document.activeElement?.id === 'sendSelectionToAgent'));
  assert('Dialog close removes background inert state', await page.locator('#app').getAttribute('inert') === null);

  const cutId = await page.locator('.block-wrap.selected').getAttribute('data-block-id');
  await page.locator('.block-wrap.selected .block-hit').click({ button: 'right' });
  assert('Block context menu focuses the first menuitem', await page.evaluate(() => document.activeElement?.getAttribute('data-hc-action') === 'edit'));
  await page.keyboard.press('ArrowDown');
  assert('ArrowDown reaches Cut', await page.evaluate(() => document.activeElement?.getAttribute('data-hc-action') === 'cut'));
  await page.keyboard.press('End');
  assert('End reaches the last block action', await page.evaluate(() => document.activeElement?.getAttribute('data-hc-action') === 'delete'));
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.waitForFunction(id => !document.querySelector('[data-block-id="' + id + '"]'), cutId);
  assert('Context menu Cut removes the selected block', true);
  const beforePaste = await page.locator('.block-wrap').count();
  await page.locator('.block-wrap .block-hit').first().click({ button: 'right' });
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert('Three downward moves reach Paste', await page.evaluate(() => document.activeElement?.getAttribute('data-hc-action') === 'paste'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(count => document.querySelectorAll('.block-wrap').length === count + 1, beforePaste);
  assert('Context menu Paste creates a block', true);
  await page.keyboard.press('Control+z');
  await page.waitForFunction(count => document.querySelectorAll('.block-wrap').length === count, beforePaste);
  assert('Undo reverts context menu Paste', true);
  assert('Keyboard flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas keyboard E2E passed');
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
