import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createE2EPage } from '../shared/e2eVideo.mjs';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_PROJECTS_E2E_PORT || 4396);
let browser;
let server;
let workspace;
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};

try {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-projects-e2e-'));
  const home = path.join(workspace, '.home');
  await mkdir(home, { recursive: true });
  const projectRoot = path.join(workspace, 'registered');
  const record = (name, lastOpenedAt, favorite = false) => ({ id: 'project_' + name, name, projectPath: path.join(projectRoot, name), workspacePath: path.join(projectRoot, name, '.hcanvas'), createdAt: lastOpenedAt, lastOpenedAt, favorite });
  await writeFile(path.join(home, 'projects.json'), JSON.stringify({ schema: 'hadamard-canvas-projects/1', projects: [
    record('alpha', '2026-12-01T00:00:00.000Z', true),
    record('beta', '2026-12-04T00:00:00.000Z'),
    record('gamma', '2026-12-03T00:00:00.000Z'),
  ] }, null, 2));
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], { cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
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
  const recording = await createE2EPage(browser, { viewport: { width: 1440, height: 960 } });
  globalThis.saveHcanvasVideo = recording.saveVideo;
  const page = recording.page;
  // Keep the existing registry assertions on one page; the real Electron
  // multi-window behavior is covered by the desktop E2E.
  await page.addInitScript(() => { window.open = url => { window.location.href = String(url); return window; }; });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(info.url, { waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  const openHub = async () => {
    if (!page.url().includes('hub=1')) await page.locator('#projectMenuBtn').click();
    await page.locator('#hubProjectGrid .hub-card').first().waitFor();
  };
  const names = async () => page.locator('#hubProjectGrid .hub-card-top > strong').allInnerTexts();
  await openHub();
  assert('Project hub has no Return to canvas button', await page.locator('#hubCloseBtn').count() === 0);
  assert('Projects list favorites before recent entries', JSON.stringify(await names()) === JSON.stringify(['alpha', 'beta', 'gamma']), JSON.stringify(await names()));
  assert('Project cards omit server running/closed status badges', await page.locator('.hub-badge.running, .hub-badge.idle').count() === 0 && !/Running:|Closed:|运行中|已关闭/u.test(await page.locator('#hubFootNote').innerText()));
  assert('Project cards expose favorite state and last-opened time', await page.locator('[data-hub-favorite][aria-pressed="true"]').count() === 1 && (await page.locator('.hub-card').first().innerText()).includes('Last opened'));
  await page.locator('[data-hub-project-filter="favorites"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#hubProjectGrid .hub-card').length === 1);
  assert('Favorites filter shows only starred projects', JSON.stringify(await names()) === JSON.stringify(['alpha']));
  await page.locator('[data-hub-project-filter="recent"]').click();
  await page.waitForFunction(() => document.querySelector('#hubProjectGrid .hub-card-top > strong')?.textContent === 'beta');
  assert('Recent filter orders by last-opened time instead of favorite', JSON.stringify(await names()) === JSON.stringify(['beta', 'gamma', 'alpha']));
  await page.locator('#hubProjectSearch').fill('beta');
  await page.waitForTimeout(350);
  assert('Project search filters names and paths', JSON.stringify(await names()) === JSON.stringify(['beta']));
  await page.locator('#hubProjectSearch').fill('');
  await page.waitForTimeout(250);
  await page.locator('[data-hub-project-filter="all"]').click();
  await page.waitForFunction(() => document.querySelectorAll('#hubProjectGrid .hub-card').length === 3);
  const betaFavorite = page.locator('.hub-card', { hasText: 'beta' }).locator('[data-hub-favorite]');
  await betaFavorite.click();
  await page.waitForFunction(() => [...document.querySelectorAll('.hub-card')].find(card => card.textContent?.includes('beta'))?.querySelector('[data-hub-favorite]')?.getAttribute('aria-pressed') === 'true');
  const registry = JSON.parse(await readFile(path.join(home, 'projects.json'), 'utf8'));
  assert('Starring a project persists to the user registry', registry.projects.find(project => project.name === 'beta')?.favorite === true);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.page-open').first().waitFor();
  await openHub();
  assert('Favorite state survives reload', await page.locator('.hub-card', { hasText: 'beta' }).locator('[data-hub-favorite]').getAttribute('aria-pressed') === 'true');
  const keyboardFavorite = page.locator('.hub-card', { hasText: 'beta' }).locator('[data-hub-favorite]');
  await keyboardFavorite.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => [...document.querySelectorAll('.hub-card')].find(card => card.textContent?.includes('beta'))?.querySelector('[data-hub-favorite]')?.getAttribute('aria-pressed') === 'false');
  assert('Keyboard favorite toggle does not open the project', await page.locator('#projectHub').isVisible());
  const homePage = await browser.newPage();
  await homePage.addInitScript(() => {
    window.__deletedProjects = [];
    window.hcanvasDesktop = {
      deleteProject: async (projectPath, confirmName) => {
        window.__deletedProjects.push({ projectPath, confirmName });
        return { ok: true, name: confirmName, deletedPath: projectPath };
      },
    };
  });
  const homeUrl = new URL(info.url);
  homeUrl.searchParams.set('hub', '1');
  await homePage.goto(homeUrl.toString(), { waitUntil: 'domcontentloaded' });
  await homePage.locator('#projectHub .hub-card').first().waitFor();
  assert('Project page opens directly as the Hcanvas home', await homePage.locator('#projectHub').isVisible());
  assert('Project cards expose a delete action', await homePage.locator('.hub-delete-btn').count() === 3);
  const alphaCard = homePage.locator('.hub-card', { hasText: 'alpha' });
  await alphaCard.locator('.hub-delete-btn').click();
  await homePage.locator('#hubDeleteNameInput').waitFor();
  const deleteButton = homePage.locator('#hubDeleteConfirm');
  assert('Delete is blocked until the project name is typed', await deleteButton.isDisabled());
  await homePage.locator('#hubDeleteNameInput').fill('alph');
  assert('A partial project name cannot confirm deletion', await deleteButton.isDisabled());
  await homePage.locator('#hubDeleteNameInput').fill('alpha');
  assert('Typing the exact project name enables deletion', await deleteButton.isEnabled());
  await deleteButton.click();
  await homePage.locator('#hubDeleteNameInput').waitFor({ state: 'detached' });
  const deletedProjects = await homePage.evaluate(() => window.__deletedProjects);
  assert('Deletion passes the confirmed project path through desktop IPC', deletedProjects.length === 1 && deletedProjects[0].confirmName === 'alpha' && deletedProjects[0].projectPath.endsWith(path.join('registered', 'alpha')), JSON.stringify(deletedProjects));
  await homePage.close();
  assert('Project hub flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas project favorites and recents E2E passed');
} finally {
  await globalThis.saveHcanvasVideo?.('project-manager');
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
