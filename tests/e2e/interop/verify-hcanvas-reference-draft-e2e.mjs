import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import { startHadamardGuiServer } from '../../../dist/src/hadamard/gui/hadamardGui.js';
import { startHcanvasServer } from '../../../dist/hcanvas-node/hcanvas/server.js';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const artifacts = path.join(root, 'plan', 'acceptance', 'interop', 'hcanvas-references');
const temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-reference-e2e-'));
const integrationHome = path.join(temp, 'integration');
process.env.HADAMARD_HOME = path.join(temp, 'home');
process.env.HADAMARD_INTEGRATION_HOME = integrationHome;
process.env.HADAMARD_INTEGRATION_TEST = '1';
process.env.HCANVAS_AGENT_UI = '1';
let provider;
let hcanvas;
let hadamard;
let browser;
const providerRequests = [];
function pass(message) { console.log('PASS ' + message); }
async function body(request) { let raw = ''; for await (const chunk of request) raw += chunk; return JSON.parse(raw || '{}'); }
async function startProvider() {
  provider = createServer(async (request, response) => {
    if (!request.url?.endsWith('/chat/completions')) { response.writeHead(404).end(); return; }
    const input = await body(request);
    providerRequests.push(input);
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    response.write(`data: ${JSON.stringify({ id: 'chatcmpl-ref', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'PROVIDER_OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n`);
    response.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${provider.address().port}/v1`;
}
async function hadamardState(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/state', { headers: { 'x-hadamard-token': window.__HADAMARD_TOKEN__ } });
    return response.json();
  });
}
async function send(page, text) {
  await page.locator('#promptInput').fill(text);
  await page.locator('#sendBtn').click();
  await page.waitForFunction(() => document.querySelector('#transcript')?.textContent?.includes('PROVIDER_OK'));
}
try {
  const baseURL = await startProvider();
  const workspace = path.join(temp, 'workspace');
  const homeDir = path.join(temp, 'home');
  await mkdir(homeDir, { recursive: true });
  const configPath = path.join(homeDir, 'settings.json');
  await writeFile(configPath, JSON.stringify({ env: {
    HADAMARD_PROVIDER: 'openai', HADAMARD_API_KEY: 'test-key', HADAMARD_BASE_URL: baseURL, HADAMARD_MODEL: 'model-alpha',
  } }), 'utf8');
  hcanvas = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(temp, 'config'), port: 0 });
  hadamard = await startHadamardGuiServer({ workspace, workDir: workspace, homeDir, configPath, host: '127.0.0.1', port: 0 });
  const executableCandidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = executableCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const hadamardPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const hcanvasPage = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  for (const page of [hadamardPage, hcanvasPage]) page.on('pageerror', error => { pageErrors.push(error.message); console.error('PAGEERROR ' + error.message); });
  await hadamardPage.goto(hadamard.url, { waitUntil: 'domcontentloaded' });
  await hadamardPage.locator('#projectConversation').waitFor({ state: 'visible' });
  await hcanvasPage.goto(hcanvas.url, { waitUntil: 'domcontentloaded' });
  await hcanvasPage.waitForTimeout(1200);

  await hadamardPage.locator('#fileUploadBtn').click();
  await hadamardPage.getByText('Hcanvas document', { exact: true }).click();
  await hadamardPage.locator('#hcanvasReferenceModal').waitFor({ state: 'visible' });
  await hadamardPage.waitForFunction(() => !document.querySelector('#hcanvasReferenceSubmit')?.disabled);
  await hadamardPage.locator('#hcanvasReferenceKind').selectOption('page');
  await hadamardPage.locator('#hcanvasReferenceSubmit').click();
  await hadamardPage.locator('#attachmentTray .attachment-chip').waitFor({ state: 'visible' });
  assert((await hadamardPage.locator('#attachmentTray').textContent()).includes('· r'));
  pass('Hadamard composer adds a real Hcanvas page reference chip');
  await send(hadamardPage, 'Inspect the referenced page');
  assert(JSON.stringify(providerRequests.at(-1).messages).includes('hcanvas-reference/1'));
  pass('structured Hcanvas reference JSON reaches the next provider request');
  const sessionId = (await hadamardState(hadamardPage)).session.id;

  await hcanvasPage.evaluate(() => {
    window.hcanvasDesktop = {
      openHadamard: async () => ({ supported: true, installed: true, running: true, ok: true, downloadUrl: '' }),
      integrationStatus: async () => ({ supported: true, installed: true, running: true, downloadUrl: '' }),
    };
    document.dispatchEvent(new CustomEvent('hcanvas:agent-prompt', { detail: { prompt: 'Draft from Hcanvas' } }));
  });
  await hcanvasPage.locator('#hcanvasDraftForm').waitFor({ state: 'visible' });
  await hcanvasPage.locator('#hcanvasDraftTarget').selectOption(sessionId);
  await mkdir(artifacts, { recursive: true });
  await hcanvasPage.screenshot({ path: path.join(artifacts, 'hcanvas-send-draft.png'), fullPage: true });
  await hcanvasPage.locator('#hcanvasDraftForm button[type="submit"]').click();
  await hcanvasPage.locator('#hcanvasDraftForm').waitFor({ state: 'detached' });
  const runsBefore = (await hadamardState(hadamardPage)).runs?.length || 0;
  await hadamardPage.evaluate(() => window.dispatchEvent(new Event('focus')));
  await hadamardPage.waitForFunction(() => document.querySelector('#promptInput')?.value === 'Draft from Hcanvas');
  await hadamardPage.waitForFunction(() => document.querySelectorAll('#attachmentTray .attachment-chip').length > 0);
  assert(!(await hadamardPage.locator('#transcript').textContent()).includes('Draft from Hcanvas'));
  assert.equal((await hadamardState(hadamardPage)).runs?.length || 0, runsBefore);
  assert.equal((await hadamardState(hadamardPage)).pendingComposerDraft, null);
  await hadamardPage.screenshot({ path: path.join(artifacts, 'hadamard-draft.png'), fullPage: true });
  pass('Hcanvas existing-session handoff fills only composer and acknowledges without a run');

  await hcanvas.close();
  hcanvas = null;
  await send(hadamardPage, 'Use the saved snapshot while Hcanvas is offline');
  const offlineRequest = JSON.stringify(providerRequests.at(-1).messages);
  assert(offlineRequest.includes('hcanvas-reference/1'));
  assert(offlineRequest.includes('snapshot'));
  pass('pinned snapshot remains sendable after Hcanvas closes');
  assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
  console.log('Hcanvas reference/draft E2E passed: ' + artifacts);
} finally {
  if (browser) await browser.close();
  await hadamard?.close().catch(() => undefined);
  await hcanvas?.close().catch(() => undefined);
  if (provider) await new Promise(resolve => provider.close(resolve));
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
