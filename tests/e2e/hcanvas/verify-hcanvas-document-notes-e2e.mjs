import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_NOTES_E2E_PORT || 4399);
let browser;
let server;
let workspace;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-notes-e2e-'));
  const configDir = path.join(workspace, '.config');
  await mkdir(configDir, { recursive: true });
  await writeFile(path.join(configDir, 'hcanvas-settings.json'), JSON.stringify({ language: 'zh' }));
  
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: configDir, HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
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
  const headers = { 'x-hcanvas-token': info.token, 'content-type': 'application/json' };
  const api = async (pathname, init = {}) => {
    const response = await fetch(base + pathname, { ...init, headers: { ...headers, ...(init.headers || {}) } });
    const payload = await response.json();
    if (!response.ok) throw new Error(pathname + ' ' + response.status + ' ' + JSON.stringify(payload));
    return payload;
  };

  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1600);

  // Find and click the document notes button in the Agent target section
  await page.locator('[data-tab="inspector"]').click();
  await page.waitForTimeout(500);
  
  // Expand the agent target disclosure if needed
  const disclosure = page.locator('.agent-target-disclosure');
  if (await disclosure.count() > 0) {
    await disclosure.locator('summary').click();
    await page.waitForTimeout(300);
  }
  
  const notesBtn = page.locator('#openDocNotesBtn');
  assert('Document notes button exists in Agent target', await notesBtn.count() === 1);
  
  // Click the notes button
  await notesBtn.click();
  await page.waitForTimeout(800);
  
  // Check that the notes tab opened
  const notesTab = page.locator('.workspace-tab.view-tab.active');
  assert('Notes tab opens as active view tab', await notesTab.count() === 1 && (await notesTab.innerText()).includes('说明'));
  
  const notesHost = page.locator('.doc-notes-host');
  assert('Notes editor host is visible', await notesHost.isVisible());
  
  // Check the editor exists
  const editor = page.locator('.doc-notes-editor-host .cm-editor');
  assert('CodeMirror editor is present', await editor.count() === 1);
  
  // Type some notes
  await editor.locator('.cm-content').click();
  await page.keyboard.type('# Test Notes\n\nThis is a test document note.');
  await page.waitForTimeout(500);
  
  // Save button should be enabled
  const saveBtn = page.locator('[data-notes-save]');
  assert('Save button is enabled after editing', await saveBtn.isEnabled());
  
  // Click save
  await saveBtn.click();
  await page.waitForTimeout(500);
  
  // Verify notes were saved via API
  const docId = await page.evaluate(() => {
    const boot = JSON.parse(document.getElementById('hc-boot')?.textContent || '{}');
    return boot.active?.docId;
  });
  if (docId) {
    const result = await api('/api/docs/' + docId);
    assert('Notes saved to document', result.doc.notes?.includes('Test Notes'));
  }
  
  // Test CLI command copy button
  const copyBtn = page.locator('[data-notes-copy-cli]');
  assert('CLI copy button exists', await copyBtn.count() === 1);
  
  // Test agent guide button
  const guideBtn = page.locator('button', { hasText: 'Agent 指南' });
  assert('Agent guide button exists', await guideBtn.count() === 1);
  
  assert('No browser page errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas document notes E2E passed');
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
