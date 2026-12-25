/**
 * Hcanvas settings E2E: opens Project Hub -> Settings, verifies runtime rows,
 * tests a configured interpreter, saves and reprobes the persisted value.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_SETTINGS_E2E_PORT || 4377);
const results = [];
let browser;
let server;
let workspace;

function assert(name, condition, detail = '') {
  results.push({ name, passed: Boolean(condition), detail });
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function runCli(base, token, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['bin/hcanvas.js', ...args, '--url', base, '--token', token, '--pretty'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timed out: ' + args.join(' '))); }, 20000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      let payload;
      try { payload = JSON.parse(code === 0 ? stdout : stderr); } catch { payload = { raw: stdout || stderr }; }
      resolve({ code, payload, stdout, stderr });
    });
  });
}

function contrastRatio(foreground, background) {
  const luminance = color => {
    const values = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255).map(value => value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4));
    return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
  };
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

async function startServer(ws) {
  const child = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', ws, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(ws, '.e2e-config'), HCANVAS_HOME: path.join(ws, '.home'), HADAMARD_HOME: path.join(ws, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Hcanvas server did not start: ' + stderr.slice(-2000))), 30_000);
    child.stdout.on('data', chunk => {
      buffer += String(chunk);
      for (const line of buffer.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const value = JSON.parse(line);
          if (value?.url && value?.token) { clearTimeout(timer); resolve(value); return; }
        } catch { /* keep waiting */ }
      }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas exited ' + code)); });
  });
  return { child, info };
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-settings-e2e-'));
  const started = await startServer(workspace);
  server = started.child;
  const base = started.info.url.replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': started.info.token, 'content-type': 'application/json' };
  await fetch(base + '/api/workspace/trust', { method: 'POST', headers, body: JSON.stringify({ trust: 'trusted' }) });
  await fetch(base + '/api/extensions/trust', { method: 'POST', headers, body: JSON.stringify({ id: 'com.hadamard.kernel-cpp', trusted: true }) });
  await fetch(base + '/api/extensions/toggle', { method: 'POST', headers, body: JSON.stringify({ id: 'com.hadamard.kernel-cpp', enabled: true }) });
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe'),
  ].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.goto(base + '/?hub=1', { waitUntil: 'domcontentloaded' });
  await page.locator('#projectHub:not(.hidden)').waitFor();
  assert('Project Hub no longer duplicates language and data-location settings', await page.locator('#hubLanguageSelect, .hub-data-root').count() === 0);
  const openedSettings = await runCli(base, started.info.token, ['open', 'settings']);
  assert('open settings opens the real Settings dialog through Agent Bridge', openedSettings.code === 0 && openedSettings.payload.opened.kind === 'settings', openedSettings.stderr || openedSettings.stdout);
  await page.locator('.settings-modal').waitFor();
  assert('open settings makes Settings visible', await page.locator('.settings-modal').isVisible());
  await page.locator('.settings-modal [data-close]').first().click();
  await page.locator('.settings-modal').waitFor({ state: 'detached' });
  await page.locator('#hubSettingsBtn').click();
  await page.locator('.settings-modal').waitFor();
  assert('Settings dialog opens from Project Hub', await page.locator('.settings-modal').isVisible());
  assert('Settings shows all three runtime paths', await page.locator('[data-runtime="python"], [data-runtime="octave"], [data-runtime="cpp"]').count() === 3);
  assert('Settings exposes update preferences', await page.locator('#settings-auto-check').count() === 1 && await page.locator('#settings-update-channel').count() === 1);
  assert('Settings exposes Notebook cache budget and cleanup', await page.locator('#settings-output-cache').count() === 1 && await page.locator('#settings-clear-output-cache').count() === 1);
  assert('Settings exposes HTML export output option', await page.locator('#settings-html-export-outputs').count() === 1);
  assert('Settings offers four visual appearance styles', await page.locator('[data-appearance]').count() === 4);
  for (const appearance of ['porcelain', 'warm', 'sage', 'midnight']) {
    await page.locator('[data-appearance="' + appearance + '"]').click();
    await page.waitForFunction(id => document.documentElement.dataset.hcanvasTheme === id && document.querySelector('[data-appearance="' + id + '"]')?.getAttribute('aria-pressed') === 'true' && !document.querySelector('[data-appearance="' + id + '"]')?.disabled, appearance);
    const appearanceSettings = await (await fetch(base + '/api/settings', { headers })).json();
    assert('Appearance ' + appearance + ' applies and persists immediately', appearanceSettings.settings?.appearance === appearance);
    const colorScheme = await page.evaluate(() => document.documentElement.style.colorScheme);
    assert('Appearance ' + appearance + ' exposes the correct native color scheme', colorScheme === (appearance === 'midnight' ? 'dark' : 'light'));
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  assert('Appearance survives a full page reload through boot config', await page.evaluate(() => document.documentElement.dataset.hcanvasTheme) === 'midnight');
  await page.locator('#projectHub:not(.hidden)').waitFor();
  await page.locator('#hubSettingsBtn').click();
  await page.locator('.settings-modal').waitFor();
  assert('Settings restores the selected appearance card', await page.locator('[data-appearance="midnight"]').getAttribute('aria-pressed') === 'true');
  await page.locator('[data-appearance="warm"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.hcanvasTheme === 'warm' && !document.querySelector('[data-appearance="warm"]')?.disabled);
  await page.locator('[data-appearance="midnight"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.hcanvasTheme === 'midnight' && !document.querySelector('[data-appearance="midnight"]')?.disabled);
  const statusContrast = await page.evaluate(() => ({
    foreground: getComputedStyle(document.querySelector('#settings-save-status')).color,
    background: getComputedStyle(document.querySelector('.settings-modal .modal-foot')).backgroundColor,
    text: document.querySelector('#settings-save-status').textContent,
  }));
  const statusRatio = contrastRatio(statusContrast.foreground, statusContrast.background);
  assert('Dark Settings success status meets normal-text contrast', statusRatio >= 4.5, JSON.stringify({ ...statusContrast, ratio: statusRatio }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root: cdpRoot } = await cdp.send('DOM.getDocument');
  const saveNode = await cdp.send('DOM.querySelector', { nodeId: cdpRoot.nodeId, selector: '#settings-save' });
  await page.evaluate(() => { const probe = document.createElement('button'); probe.id = 'dangerContrastProbe'; probe.className = 'btn danger'; probe.textContent = 'Delete'; document.body.appendChild(probe); });
  const hoverProbe = await cdp.send('DOM.querySelector', { nodeId: cdpRoot.nodeId, selector: '#dangerContrastProbe' });
  await cdp.send('CSS.forcePseudoState', { nodeId: saveNode.nodeId, forcedPseudoClasses: ['hover'] });
  const hoverColors = await page.evaluate(() => { const style = getComputedStyle(document.querySelector('#settings-save')); return { foreground: style.color, background: style.backgroundColor }; });
  await cdp.send('CSS.forcePseudoState', { nodeId: saveNode.nodeId, forcedPseudoClasses: [] });
  const hoverRatio = contrastRatio(hoverColors.foreground, hoverColors.background);
  assert('Dark primary button hover meets normal-text contrast', hoverRatio >= 4.5, JSON.stringify({ ...hoverColors, ratio: hoverRatio }));
  const dangerColors = await page.evaluate(() => { const style = getComputedStyle(document.querySelector('#dangerContrastProbe')); return { foreground: style.color, background: style.backgroundColor }; });
  const dangerRatio = contrastRatio(dangerColors.foreground, dangerColors.background);
  assert('Dark danger button text meets normal-text contrast', dangerRatio >= 4.5, JSON.stringify({ ...dangerColors, ratio: dangerRatio }));
  await page.evaluate(() => document.getElementById('dangerContrastProbe')?.remove());
  const pythonInput = page.locator('#settings-runtime-python');
  await pythonInput.fill(process.execPath);
  await page.locator('[data-test-runtime="python"]').click();
  await page.waitForFunction(() => document.querySelector('[data-runtime-row="python"] .runtime-badge')?.classList.contains('ok'), null, { timeout: 15_000 });
  assert('Test button reports a working configured interpreter', (await page.locator('[data-runtime-row="python"] .runtime-badge').innerText()).length > 0, await page.locator('[data-runtime-row="python"] .runtime-badge').innerText());
  await page.locator('#settings-language').selectOption('zh');
  await page.locator('#settings-default-kernel').selectOption('cpp');
  await page.locator('#settings-output-cache').fill('8');
  await page.locator('#settings-html-export-outputs').uncheck();
  const saveResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/settings') && response.request().method() === 'PUT', { timeout: 10000 }).catch(() => null);
  await page.locator('#settings-save').click();
  const saveResponse = await saveResponsePromise;
  await page.waitForFunction(() => document.querySelector('#settings-save-status')?.classList.contains('success'), null, { timeout: 10_000 });
  assert('Settings save reports success', (await page.locator('#settings-save-status').innerText()).length > 0);
  const saved = await (await fetch(base + '/api/settings', { headers })).json();
  assert('Settings persist configured Python path', saved.settings?.runtimes?.python === process.execPath, JSON.stringify(saved.settings?.runtimes));
  assert('Settings persist language, appearance, default kernel, cache budget and HTML export option', saved.settings?.language === 'zh' && saved.settings?.appearance === 'midnight' && saved.settings?.notebook?.defaultKernel === 'cpp' && saved.settings?.notebook?.outputCacheBytes === 8 * 1024 * 1024 && saved.settings?.notebook?.htmlExportIncludeOutputs === false, JSON.stringify(saved.settings?.notebook));
  const cliAppearance = await runCli(base, started.info.token, ['settings', 'set', 'appearance', 'porcelain']);
  assert('settings set persists appearance through the CLI', cliAppearance.code === 0 && cliAppearance.payload.settings.appearance === 'porcelain', cliAppearance.stderr || cliAppearance.stdout);
  await page.waitForFunction(() => document.documentElement.dataset.hcanvasTheme === 'porcelain');
  assert('settings set applies the new theme to the open window immediately', await page.evaluate(() => document.documentElement.dataset.hcanvasTheme) === 'porcelain');
  const cliTheme = await runCli(base, started.info.token, ['settings', 'set', 'theme', 'midnight']);
  assert('settings set supports the theme alias', cliTheme.code === 0 && cliTheme.payload.settings.appearance === 'midnight', cliTheme.stderr || cliTheme.stdout);
  await page.waitForFunction(() => document.documentElement.dataset.hcanvasTheme === 'midnight');
  const cliKernel = await runCli(base, started.info.token, ['settings', 'get', 'kernel']);
  assert('settings get returns the configured default kernel', cliKernel.code === 0 && cliKernel.payload.value === 'cpp', cliKernel.stderr || cliKernel.stdout);
  const invalidAppearance = await runCli(base, started.info.token, ['settings', 'set', 'appearance', 'not-a-theme']);
  assert('settings set rejects an unknown appearance', invalidAppearance.code !== 0, invalidAppearance.stderr);
  await page.waitForFunction(() => document.querySelector('#settings-save')?.textContent === '保存设置');
  const settingsHeadings = await page.locator('.settings-section h3').allInnerTexts();
  assert('Settings renders localized sections and actions', settingsHeadings.includes('常规') && settingsHeadings.includes('外观') && settingsHeadings.includes('语言运行时') && settingsHeadings.includes('更新'), JSON.stringify(settingsHeadings));
  await page.locator('.settings-modal [data-close]').first().click();
  await page.waitForTimeout(300);
  assert('Saved Settings stays closed instead of reopening over the workspace', await page.locator('.settings-modal').count() === 0);
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.locator('#pagesList .page-item').first().waitFor();
  await page.locator('#addPageMini').click();
  await page.locator('[data-notebook-page]').waitFor();
  await page.locator('[data-notebook-page]').click();
  await page.waitForFunction(() => Boolean(document.querySelector('.notebook-page-host')), null, { timeout: 15_000 });
  await page.waitForFunction(() => document.querySelector('[data-nb-runall]')?.textContent === '全部运行');
  assert('Notebook run controls render in the selected language', (await page.locator('[data-nb-run-options] > summary').innerText()).includes('运行选项'));
  const notebookTheme = await page.locator('.notebook-page-host').evaluate(host => {
    const rootStyle = getComputedStyle(document.documentElement);
    return {
      theme: document.documentElement.dataset.hcanvasTheme,
      host: getComputedStyle(host).backgroundColor,
      expectedHost: rootStyle.getPropertyValue('--notebook-bg').trim(),
      code: getComputedStyle(host.querySelector('.nb-code-input')).backgroundColor,
      expectedCode: rootStyle.getPropertyValue('--notebook-code-bg').trim(),
      panel: getComputedStyle(host.querySelector('.nb-variable-panel')).backgroundColor,
      expectedPanel: rootStyle.getPropertyValue('--notebook-panel').trim(),
      strong: getComputedStyle(host.querySelector('.nb-markdown-body strong')).color,
      leftBackground: getComputedStyle(document.querySelector('#leftbar')).backgroundImage,
      leftColor: getComputedStyle(document.querySelector('#leftbar')).backgroundColor,
      expectedChrome: rootStyle.getPropertyValue('--panel').trim(),
    };
  });
  const rgb = value => value.startsWith('#') ? 'rgb(' + [1, 3, 5].map(offset => parseInt(value.slice(offset, offset + 2), 16)).join(', ') + ')' : value;
  assert('Dark appearance reaches Notebook background, code and variable panel', notebookTheme.theme === 'midnight' && notebookTheme.host === rgb(notebookTheme.expectedHost) && notebookTheme.code === rgb(notebookTheme.expectedCode) && notebookTheme.panel === rgb(notebookTheme.expectedPanel), JSON.stringify(notebookTheme));
  const strongRatio = contrastRatio(notebookTheme.strong, notebookTheme.host);
  assert('Dark Notebook strong text meets normal-text contrast', strongRatio >= 4.5, JSON.stringify({ strong: notebookTheme.strong, host: notebookTheme.host, ratio: strongRatio }));
  assert('Dark appearance removes the legacy light sidebar gradient', notebookTheme.leftBackground === 'none' && notebookTheme.leftColor === rgb(notebookTheme.expectedChrome), JSON.stringify({ leftBackground: notebookTheme.leftBackground, leftColor: notebookTheme.leftColor }));
  const state = await (await fetch(base + '/api/state', { headers })).json();
  const activeDoc = await (await fetch(base + '/api/docs/' + state.active.docId, { headers })).json();
  const notebookPage = activeDoc.doc.pages.find(item => item.extension?.format === 'hadamard-notebook');
  assert('New Notebook page uses the configured default kernel', notebookPage?.extension?.data?.defaultKernelId === 'cpp', JSON.stringify(notebookPage?.extension?.data?.defaultKernelId));
  assert('No browser page errors during settings flow', errors.length === 0, errors.join('; '));
  console.log('Settings E2E passed');
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
