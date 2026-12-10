import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.HCANVAS_LIBRARY_E2E_PORT || 4395);
let browser;
let server;
let workspace;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};

try {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-library-e2e-'));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
  let agentRequest;
  page.on('pageerror', error => { errors.push(error.message); console.error(error.stack || error.message); });
  await page.addInitScript(() => {
    try {
      if (localStorage.getItem('hcanvas.library.e2e.seeded')) return;
      localStorage.setItem('hcanvas.library.e2e.seeded', '1');
      localStorage.setItem('hcanvas.components.v1', JSON.stringify([{ id: 'component_legacy', name: 'Legacy component', blocks: [{ id: 'block_legacy', type: 'text', x: 10, y: 10, w: 180, h: 80, z: 0, text: 'Legacy component' }], createdAt: new Date().toISOString() }]));
    } catch { /* sandboxed preview frames do not expose localStorage */ }
  });
  await page.route('**/api/agent/tasks**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/agent/tasks' && route.request().method() === 'GET') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, tasks: [{ id: 'atask_library', title: 'Library action', status: 'completed' }] }) });
      return;
    }
    if (url.pathname === '/api/agent/tasks' && route.request().method() === 'POST') {
      agentRequest = route.request().postDataJSON();
      await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ ok: true, task: { id: 'atask_library', sessionId: 'asession_library', title: 'Library action', goal: agentRequest.goal, workspace: 'test', scope: agentRequest.scope, permissionMode: 'askBeforeWrite', status: 'draft', createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() } }) });
      return;
    }
    if (url.pathname.endsWith('/runs')) {
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true, taskId: 'atask_library', runId: 'arun_library', attempt: 1, status: 'running' }) });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, task: { id: 'atask_library', sessionId: 'asession_library', title: 'Library action', goal: agentRequest?.goal || '', workspace: 'test', scope: agentRequest?.scope || { kind: 'workspace', workspace: 'test' }, permissionMode: 'askBeforeWrite', status: 'completed', createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() }, session: { id: 'asession_library', workspace: 'test', createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString(), revision: 0 }, runs: [], events: [] }) });
  });
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  const openLibrary = async section => {
    await page.locator('#libraryBtn').click();
    await page.locator('.library-modal').waitFor();
    await page.locator('[data-library-tab="' + section + '"]').click();
    await page.waitForFunction(() => !document.querySelector('#libraryContent')?.textContent?.includes('Loading library'));
  };
  const closeLibrary = async () => { await page.keyboard.press('Escape'); await page.locator('.library-modal').waitFor({ state: 'hidden' }); };

  await page.locator('.page-open', { hasText: 'Canvas playground' }).click();
  await page.locator('.block-wrap .block-hit').first().click();
  await openLibrary('components');
  await page.waitForFunction(() => document.querySelector('#libraryContent')?.textContent?.includes('Legacy component'));
  assert('Legacy local components migrate into the project library', true);
  await page.locator('#libraryComponentName').fill('Reusable card');
  await page.locator('#librarySaveComponent').click();
  await page.waitForFunction(() => document.querySelector('#libraryContent')?.textContent?.includes('Reusable card'));
  assert('Selected blocks save as a named project component', true);
  await closeLibrary();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  await openLibrary('components');
  await page.waitForFunction(() => document.querySelector('#libraryContent')?.textContent?.includes('Reusable card'));
  assert('Project components survive a full reload', true);
  await closeLibrary();
  await page.locator('.page-open', { hasText: 'Canvas playground' }).click();
  const beforeInsert = await page.locator('.block-wrap').count();
  await openLibrary('components');
  await page.locator('.library-card', { hasText: 'Reusable card' }).locator('[data-library-insert]').click();
  await page.waitForFunction(count => document.querySelectorAll('.block-wrap').length === count + 1, beforeInsert);
  assert('Library inserts a component as independent canvas blocks', true);

  await openLibrary('pages');
  await page.locator('#librarySavePage').click();
  await page.locator('#masterNameInput').fill('Reusable summary');
  await page.locator('#saveMasterBtn').click();
  await page.locator('.modal-backdrop').waitFor({ state: 'hidden' });
  await openLibrary('pages');
  const template = page.locator('.library-card', { hasText: 'Reusable summary' });
  await template.waitFor();
  await template.locator('[data-library-master]').click();
  await page.waitForFunction(() => document.querySelector('.page-item.active .page-open')?.textContent?.includes('Reusable summary'));
  assert('Saved page templates create a new independent page', true);

  await openLibrary('actions');
  await page.locator('#libraryActionName').fill('Summarize page');
  await page.locator('#libraryActionPrompt').fill('Summarize the current page in three bullets.');
  await page.locator('#librarySaveAction').click();
  await page.waitForFunction(() => document.querySelector('.library-action')?.textContent?.includes('Summarize page'));
  await page.locator('[data-library-edit-action]').click();
  await page.locator('#libraryActionPrompt').fill('Summarize the current page in three concise bullets.');
  await page.locator('#librarySaveAction').click();
  await page.waitForFunction(() => document.querySelector('.library-action')?.textContent?.includes('three concise bullets'));
  assert('Reusable Agent actions can be saved and edited', true);
  await page.locator('[data-library-run-action]').click();
  await page.waitForFunction(() => document.querySelector('#libraryAgentStatus')?.textContent?.includes('Agent task started: atask_library'));
  assert('Agent action creates a managed page-scoped task and opens the shared panel', agentRequest?.goal?.includes('three concise bullets') && agentRequest?.scope?.kind === 'page' && await page.locator('#hcanvasAgentPanel').isVisible(), JSON.stringify(agentRequest));
  await closeLibrary();

  await openLibrary('components');
  await page.locator('.library-card', { hasText: 'Reusable card' }).locator('[data-library-delete-component]').click();
  await page.locator('#confirmOk').click();
  await page.locator('.library-modal').waitFor();
  await page.waitForFunction(() => document.querySelector('#libraryContent')?.textContent?.includes('Legacy component'));
  assert('Component deletion restores Library and persists the change', !(await page.locator('#libraryContent').innerText()).includes('Reusable card'));
  assert('Library flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas project Library E2E passed');
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
