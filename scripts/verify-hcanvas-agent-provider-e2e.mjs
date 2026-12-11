import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..');
const port = Number(process.env.HCANVAS_PROVIDER_E2E_PORT || 4389);
const secret = 'e2e-provider-secret';
const replacement = 'e2e-replacement-secret';
let browser;
let server;
let provider;
let workspace;
let failModels = false;
const authorizations = [];

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function startHcanvas(ws) {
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
        } catch { }
      }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Hcanvas exited ' + code)); });
  });
  return { child, info };
}

async function main() {
  workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-provider-e2e-'));
  provider = createServer((req, res) => {
    if (req.url === '/v1/models') {
      authorizations.push(req.headers.authorization);
      if (failModels) {
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'quota exhausted; apiKey=' + replacement } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'deepseek-reasoner' }, { id: 'deepseek-chat' }] }));
      return;
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  const providerAddress = provider.address();
  const providerUrl = 'http://127.0.0.1:' + providerAddress.port + '/v1';
  const started = await startHcanvas(workspace);
  server = started.child;
  const base = started.info.url.replace(/\/$/, '');
  const headers = { 'x-hcanvas-token': started.info.token, 'content-type': 'application/json' };
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);
  await page.locator('#projectMenuBtn').click();
  await page.locator('#hubSettingsBtn').click();
  await page.locator('.settings-modal').waitFor();
  assert('Settings offers seven built-in providers and custom OpenAI-compatible', await page.locator('#settings-provider-id option').count() === 8);
  await page.locator('#settings-provider-id').selectOption('kimi');
  assert('Selecting a preset fills its endpoint without manual typing', (await page.locator('#settings-provider-base-url').inputValue()) === 'https://api.moonshot.cn/v1');
  await page.locator('#settings-provider-id').selectOption('deepseek');
  await page.locator('#settings-provider-base-url').fill(providerUrl);
  await page.locator('#settings-provider-key').fill(secret);
  await page.locator('#settings-provider-save').click();
  await page.waitForFunction(() => document.querySelector('#settings-provider-status')?.classList.contains('success'), null, { timeout: 15_000 });
  assert('Provider key is sent only to the selected mock endpoint', authorizations.at(-1) === 'Bearer ' + secret);
  assert('Recommended model is selected automatically', (await page.locator('#settings-provider-model').inputValue()) === 'deepseek-chat');
  assert('Fetched models are available in the model dropdown', await page.locator('#settings-provider-model-options option').count() === 2);
  assert('Saved API key is never rendered back into the password field', (await page.locator('#settings-provider-key').inputValue()) === '');

  const current = await (await fetch(base + '/api/agent/providers', { headers })).json();
  assert('Public Provider API contains metadata but no secret', current.current?.model === 'deepseek-chat' && current.current?.hasApiKey === true && !JSON.stringify(current).includes(secret));
  const configHome = path.join(workspace, '.e2e-config');
  const settingsText = await readFile(path.join(configHome, 'hcanvas-settings.json'), 'utf8');
  const credentialsText = await readFile(path.join(configHome, 'agent-credentials.json'), 'utf8');
  assert('Settings stores a SecretRef rather than the API key', settingsText.includes('secret:hcanvas-agent-provider:deepseek:') && !settingsText.includes(secret));
  assert('Credential file is encrypted and does not contain plaintext key', credentialsText.includes('aes-256-gcm') && !credentialsText.includes(secret));
  const status = await (await fetch(base + '/api/agent/status', { headers })).json();
  assert('New Agent runs resolve the saved Provider and model', status.configured === true && status.model === 'deepseek-chat', JSON.stringify(status));

  await page.locator('.settings-modal [data-close]').first().click();
  await page.locator('#hubSettingsBtn').click();
  await page.locator('.settings-modal').waitFor();
  assert('Reopened Settings indicates a saved key without revealing it', (await page.locator('#settings-provider-key').inputValue()) === '' && (await page.locator('#settings-provider-key').getAttribute('placeholder'))?.includes('Saved key'));

  failModels = true;
  await page.locator('#settings-provider-key').fill(replacement);
  await page.locator('#settings-provider-save').click();
  await page.waitForFunction(() => document.querySelector('#settings-provider-status')?.classList.contains('error'), null, { timeout: 15_000 });
  const failure = await page.locator('#settings-provider-status').innerText();
  assert('Model loading failure preserves the real HTTP status and redacts secrets', failure.includes('429') && failure.includes('[REDACTED]') && !failure.includes(replacement), failure);
  const afterFailure = await (await fetch(base + '/api/agent/providers', { headers })).json();
  assert('Failed refresh does not overwrite the last valid model', afterFailure.current?.model === 'deepseek-chat');
  assert('Failed replacement key is not persisted', !(await readFile(path.join(configHome, 'agent-credentials.json'), 'utf8')).includes(replacement));

  await page.locator('#settings-provider-key').fill('');
  await page.locator('#settings-provider-model').fill('manual-fallback-model');
  const requestsBeforeManual = authorizations.length;
  await page.locator('#settings-provider-manual').click();
  await page.waitForFunction(() => document.querySelector('#settings-provider-status')?.classList.contains('success'), null, { timeout: 10_000 });
  assert('Manual fallback saves without another model request', authorizations.length === requestsBeforeManual && (await page.locator('#settings-provider-model').inputValue()) === 'manual-fallback-model');
  failModels = false;
  await page.locator('#settings-provider-model').fill('');
  await page.locator('#settings-provider-save').click();
  await page.waitForFunction(() => document.querySelector('#settings-provider-status')?.classList.contains('success'), null, { timeout: 15_000 });
  assert('Blank key after a failed update still uses the previous valid credential', authorizations.at(-1) === 'Bearer ' + secret && (await page.locator('#settings-provider-model').inputValue()) === 'deepseek-chat');

  const audit = await (await fetch(base + '/api/audit/operations?limit=100', { headers })).json();
  assert('Provider audit records do not contain either API key', !JSON.stringify(audit).includes(secret) && !JSON.stringify(audit).includes(replacement));
  assert('No browser page errors during Provider settings flow', errors.length === 0, errors.join('; '));
  console.log('Agent Provider settings E2E passed');
}

try {
  await main();
} finally {
  await browser?.close().catch(() => undefined);
  server?.kill();
  if (provider) await new Promise(resolve => provider.close(() => resolve()));
  if (workspace) await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
