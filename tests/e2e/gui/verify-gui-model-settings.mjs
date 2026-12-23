import assert from 'node:assert/strict';
import net from 'node:net';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ARTIFACTS = path.join(ROOT, 'plan', 'acceptance', 'gui', 'model-settings');
const TMP = await mkdtemp(path.join(os.tmpdir(), 'hadamard-model-settings-e2e-'));
const HOME = path.join(TMP, 'home');
const WORK = path.join(TMP, 'work');
const CONFIG = path.join(HOME, 'settings.json');
let app;
const browserErrors = [];

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise(resolve => server.close(resolve));
  return port;
}

try {
  await mkdir(HOME, { recursive: true });
  await mkdir(WORK, { recursive: true });
  await mkdir(ARTIFACTS, { recursive: true });
  await writeFile(CONFIG, JSON.stringify({
    env: {
      HADAMARD_API_KEY: 'offline-test-key',
      HADAMARD_PROVIDER: 'openai',
      HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
      HADAMARD_MODEL: 'offline-test-model',
    },
    bridge: { enabled: false },
  }), 'utf8');

  const env = {
    ...process.env,
    HADAMARD_HOME: HOME,
    NODE_ENV: 'test',
    HADAMARD_GUI_DEVELOPMENT: '1',
    HADAMARD_GUI_APP_USER_MODEL_ID: 'com.hadamard.desktop.e2e.modelsettings',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await electron.launch({
    executablePath: path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe'),
    args: [
      '--user-data-dir=' + path.join(TMP, 'electron-profile'),
      path.join(ROOT, 'dist', 'src', 'hadamard', 'gui', 'electronMain.js'),
      WORK,
      '--config', CONFIG,
      '--port', String(await freePort()),
    ],
    env,
  });
  const page = await app.firstWindow();
  page.on('pageerror', error => browserErrors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') browserErrors.push(message.text());
  });
  await page.waitForSelector('#settingsBtn');
  await page.click('#settingsBtn');
  await page.click('[data-settings-tab="models"]');
  await page.waitForSelector('.model-provider-empty');
  assert.equal(await page.locator('.model-provider-group').count(), 0);
  assert.equal(await page.locator('.model-provider-empty h2').textContent(), 'No providers connected');
  await page.evaluate(async () => {
    await fetch('/api/bridge/config', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hadamard-token': window.__HADAMARD_TOKEN__ },
      body: JSON.stringify({
        name: 'provider:minimax', runtime: 'hadamard', execution: 'api', authSource: 'apiKey',
        provider: 'openai', apiKey: 'offline-test-key', baseURL: 'https://api.minimaxi.com/v1',
        model: 'MiniMax-M4', models: [{ name: 'MiniMax-M4' }],
      }),
    });
  });
  await page.click('[data-settings-tab="models"]');
  await page.waitForSelector('.model-provider-group');
  const cards = await page.locator('.model-provider-group').count();
  assert.equal(cards, 1);
  const providerText = await page.locator('#modelProviderPresets').innerText();
  assert(providerText.includes('MiniMax') && providerText.includes('Connected · 1 model'));
  for (const unconfigured of ['DeepSeek', 'Kimi Code', 'Z Code', 'Kimi Open Platform']) {
    assert(!providerText.includes(unconfigured), 'unconfigured provider must not render on the Models page: ' + unconfigured);
  }
  const providerState = await page.evaluate(async () => {
    const response = await fetch('/api/model-providers', {
      headers: { 'x-hadamard-token': window.__HADAMARD_TOKEN__ },
    });
    return response.json();
  });
  assert.equal(providerState.providers.length, 1, 'API lists only configured providers');
  assert.equal(providerState.available.length, 4, 'unconfigured presets are reserved for the add dialog');
  console.log(JSON.stringify({
    providers: providerState.providers.map(item => ({ id: item.id, hasApiKey: item.hasApiKey, model: item.model })),
    available: providerState.available.map(item => item.id),
  }, null, 2));
  assert.equal(await page.locator('[data-settings-panel="models"] #bridgeModeEnabled').count(), 0);
  assert.equal(await page.locator('[data-settings-panel="models"] summary').first().textContent(), 'Advanced model settings');
  await page.screenshot({ path: path.join(ARTIFACTS, 'models.png'), fullPage: true });

  const preferredSelect = page.locator('#settingsPreferredModel');
  assert.equal(await preferredSelect.locator('option').count(), 2, 'preferred model picker lists the connected model');
  await preferredSelect.selectOption('provider:minimax::MiniMax-M4');
  await page.waitForFunction(() =>
    document.querySelector('#settingsPreferredModelStatus')?.textContent?.includes('Preferred model saved'));
  const preferredState = await page.evaluate(async () => {
    const response = await fetch('/api/model-providers', {
      headers: { 'x-hadamard-token': window.__HADAMARD_TOKEN__ },
    });
    return response.json();
  });
  assert.deepEqual(preferredState.preferredModel, { config: 'provider:minimax', model: 'MiniMax-M4' });
  await page.screenshot({ path: path.join(ARTIFACTS, 'models-preferred.png'), fullPage: true });

  assert(await page.locator('.settings-tab[data-settings-tab="integrations"]').isVisible(), 'Integrations settings tab is visible in full Settings');
  assert(await page.locator('.settings-tab[data-settings-tab="general"]').isVisible(), 'General settings tab is visible');
  assert(await page.locator('[data-settings-panel="models"]').isVisible(), 'Models settings panel remains visible');

  await page.click('[data-settings-tab="models"]');
  const minimax = page.locator('[data-provider-id="minimax"]');
  await minimax.locator('button', { hasText: 'Account / usage' }).click();
  await page.waitForFunction(() =>
    document.querySelector('[data-provider-status="minimax"]')?.textContent?.includes('MiniMax console'));
  const accountText = await minimax.locator('[data-provider-status="minimax"]').textContent();
  assert.match(accountText, /Usage and account details are available only in the MiniMax console/);
  await page.screenshot({ path: path.join(ARTIFACTS, 'models-account.png'), fullPage: true });
  await page.click('#modelProviderAdd');
  await page.waitForSelector('#modelProviderAddModal:not(.hidden)');
  assert.equal(await page.locator('#modelProviderAddTitle').textContent(), 'Add provider');
  const addOptions = await page.locator('#modelProviderAddId option').allTextContents();
  assert.equal(addOptions.length, 4);
  assert(!addOptions.includes('MiniMax'), 'configured provider is not offered as a new connection');
  assert.equal(await page.locator('#modelProviderAddKey').getAttribute('type'), 'password');
  await page.screenshot({ path: path.join(ARTIFACTS, 'add-provider.png'), fullPage: true });
  await page.click('#modelProviderAddCancel');
  assert.equal(await page.locator('#modelProviderAddModal.hidden').count(), 1);
  await page.click('#modelProviderAdd');
  await page.waitForSelector('#modelProviderAddModal:not(.hidden)');
  assert.equal(await page.locator('#modelProviderAddId option').count(), 4);
  await page.click('#modelProviderAddCancel');
  assert.deepEqual(browserErrors, []);
  console.log(JSON.stringify({ cards, fullSettings: true, accountText, browserErrors, artifacts: ARTIFACTS }, null, 2));
} finally {
  if (app) await app.close().catch(() => undefined);
  await rm(TMP, { recursive: true, force: true });
}
