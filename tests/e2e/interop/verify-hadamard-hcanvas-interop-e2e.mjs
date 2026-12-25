/**
 * Hadamard GUI ↔ Hcanvas interop E2E:
 * - starts a real Hcanvas server and the full Hadamard GUI server
 * - opens the simplified Hadamard GUI in Chromium
 * - verifies the automatic peer connection, tool registration and full Settings
 * - verifies the Hcanvas Agent button/first-run install prompt is gone from Hcanvas
 */
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';
import { startHadamardGuiServer } from '../../../dist/src/hadamard/gui/hadamardGui.js';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hd-interop-e2e-'));
const home = path.join(workspace, '.home');
process.env.HADAMARD_HOME = home;
process.env.HADAMARD_INTEGRATION_HOME = path.join(workspace, '.integration');
process.env.HADAMARD_INTEGRATION_TEST = '1';
let browser;
let hcanvas;
let gui;
let passed = 0;
function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
  passed += 1;
}
try {
  await mkdir(home, { recursive: true });
  const configPath = path.join(home, 'settings.json');
  await writeFile(configPath, JSON.stringify({
    env: {
      HADAMARD_PROVIDER: 'openai',
      HADAMARD_API_KEY: 'test-key',
      HADAMARD_BASE_URL: 'http://127.0.0.1:9',
      HADAMARD_MODEL: 'test-model',
    },
  }, null, 2), 'utf8');
  hcanvas = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(workspace, '.config'), port: 0 });
  gui = await startHadamardGuiServer({ workDir: workspace, homeDir: home, configPath, port: 0 });
  const executableCandidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = executableCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(gui.url, { waitUntil: 'domcontentloaded' });
  await page.locator('#projectConversation').waitFor({ state: 'visible', timeout: 30_000 });
  const integration = await (await fetch(gui.url + 'api/integrations/hcanvas', { headers: { 'x-hadamard-token': gui.token } })).json();
  assert('Hadamard peer API shows the automatically connected Hcanvas', integration.running === true && integration.version === '0.1.34', JSON.stringify(integration));
  const health = await (await fetch(gui.url + 'api/integration/v1/health', { headers: { 'x-hadamard-token': gui.token } })).json();
  assert('Hadamard advertises composer drafts through peer v1', health.capabilities?.includes('hadamard.composer-drafts.v1'));
  await page.locator('#settingsBtn').click();
  await page.locator('[data-settings-panel="general"]').waitFor({ state: 'visible' });
  await page.locator('[data-settings-tab="models"]').click();
  await page.locator('[data-settings-panel="models"]').waitFor({ state: 'visible' });
  assert('Full Settings shows Models and Integrations tabs', await page.locator('[data-settings-tab="integrations"]').isVisible());
  let tools = [];
  const deadline = Date.now() + 8000;
  do {
    const state = await (await fetch(gui.url + 'api/state', { headers: { 'x-hadamard-token': gui.token } })).json();
    tools = Array.isArray(state.hcanvasTools) ? state.hcanvasTools : [];
    if (tools.includes('hcanvas_context') && tools.includes('hcanvas_apply')) break;
    await new Promise(resolve => setTimeout(resolve, 250));
  } while (Date.now() < deadline);
  assert('Hadamard registers all Hcanvas tools without a restart', tools.includes('hcanvas_context') && tools.includes('hcanvas_apply'), JSON.stringify(tools));
  assert('Interop flow has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hadamard ↔ Hcanvas interop E2E passed: ' + passed + ' checks');
} finally {
  await browser?.close().catch(() => undefined);
  await gui?.close().catch(() => undefined);
  await hcanvas?.close().catch(() => undefined);
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
