import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

import { startHadamardGuiServer } from '../../../dist/src/hadamard/gui/hadamardGui.js';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const artifacts = path.join(root, 'plan', 'acceptance', 'gui', 'simplified-workspace');
const temp = await mkdtemp(path.join(os.tmpdir(), 'hadamard-simplified-e2e-'));
const homeDir = path.join(temp, 'home');
const workDir = path.join(temp, 'workspace');
const providerRequests = [];
let provider;
let server;
let browser;
function pass(message) { console.log('PASS ' + message); }
async function requestBody(request) { let raw = ''; for await (const chunk of request) raw += chunk; return JSON.parse(raw || '{}'); }
async function startProvider() {
  provider = createServer(async (request, response) => {
    if (request.method !== 'POST' || !request.url?.endsWith('/chat/completions')) {
      response.writeHead(404).end(); return;
    }
    const body = await requestBody(request);
    providerRequests.push(body);
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    response.write(`data: ${JSON.stringify({ id: 'chatcmpl-simplified', object: 'chat.completion.chunk', choices: [{ index: 0, delta: { content: 'PROVIDER_OK' }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n`);
    response.end('data: [DONE]\n\n');
  });
  await new Promise(resolve => provider.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${provider.address().port}/v1`;
}
async function state(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/state', { headers: { 'x-hadamard-token': window.__HADAMARD_TOKEN__ } });
    return response.json();
  });
}
async function findSessionFile(root, sessionId) {
  const queue = [root];
  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try { entries = await readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) queue.push(full);
      else if (entry.isFile() && entry.name.endsWith('.json')) {
        try {
          const parsed = JSON.parse(await readFile(full, 'utf8'));
          if (parsed && parsed.id === sessionId) return full;
        } catch {}
      }
    }
  }
  return null;
}
async function createConversation(page, mode) {
  await page.locator('#conversationNewBtn').click();
  await page.locator('#newConversationModal').waitFor({ state: 'visible' });
  await page.locator('#newConversationMode').selectOption(mode);
  if (mode === 'codeact') assert(await page.locator('#newConversationWarning').isVisible(), 'CodeAct creation warning must be visible');
  const responsePromise = page.waitForResponse(response => response.url().endsWith('/api/session/new') && response.request().method() === 'POST');
  await page.locator('#newConversationForm button[type="submit"]').click();
  const response = await responsePromise;
  assert.equal(response.status(), 200);
  const body = await response.json();
  assert.equal(body.sessionExecution.mode, mode);
  assert.equal(body.sessionExecution.fixed, true);
  await page.waitForFunction(expected => document.querySelector('#composerAgentMode')?.value === expected, mode);
  assert(await page.locator('#composerAgentMode').isDisabled(), 'created mode must be read-only');
  pass(`create ${mode} through the real dialog and persist fixed metadata`);
}
try {
  const baseURL = await startProvider();
  await mkdir(homeDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const configPath = path.join(homeDir, 'settings.json');
  await writeFile(configPath, JSON.stringify({ env: {
    HADAMARD_PROVIDER: 'openai', HADAMARD_API_KEY: 'test-key', HADAMARD_BASE_URL: baseURL, HADAMARD_MODEL: 'model-alpha',
  } }), 'utf8');
  await writeFile(path.join(homeDir, 'bridge-configs.json'), JSON.stringify({
    configs: [
      {
        name: 'E2E Models',
        runtime: 'hadamard',
        provider: 'openai',
        apiKey: 'test-key',
        baseURL,
        model: 'model-alpha',
        models: [{ name: 'model-alpha', context1M: true }, { name: 'model-beta', maxContextWindowTokens: 256000 }],
      },
      {
        name: 'E2E Claude API',
        runtime: 'claude',
        execution: 'api',
        provider: 'anthropic',
        apiKey: 'test-key',
        baseURL,
        model: 'model-alpha',
        models: [{ name: 'model-alpha' }],
      },
      {
        name: 'E2E Unconfigured',
        runtime: 'hadamard',
        provider: 'openai',
        model: 'model-alpha',
        models: [{ name: 'model-alpha' }],
      },
    ],
  }), 'utf8');
  server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
  const executableCandidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = executableCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  const stateRequests = [];
  page.on('request', request => { if (request.url().endsWith('/api/state')) stateRequests.push(request.url()); });
  page.on('pageerror', error => { pageErrors.push(error.message); console.error('PAGEERROR ' + error.message); });
  page.on('console', message => { if (message.type() === 'error') console.error('CONSOLE ' + message.text()); });
  await page.goto(server.url, { waitUntil: 'domcontentloaded' });
  await page.locator('#projectConversation').waitFor({ state: 'visible' });
  assert(await page.locator('#projectOverview').isHidden(), 'full GUI lands on conversation instead of Project overview');
  assert(await page.locator('#navBridge').isHidden() && await page.locator('#navTeam').isHidden(), 'Configuration and Agents are removed from primary navigation');
  assert.equal((await state(page)).workspace.cwd, workDir);
  assert(await page.locator('#auxPanel').isHidden(), 'empty side panel starts collapsed');
  const brandMarkMatches = await page.evaluate(() => {
    const brand = (document.querySelector('.brand-mark')?.innerHTML || '').replace(/\s+/g, '');
    const runtime = (document.querySelector('#composerMetaRuntimeIcon')?.innerHTML || '').replace(/\s+/g, '');
    return Boolean(brand && runtime && brand === runtime);
  });
  assert(brandMarkMatches, 'default runtime status uses the canonical Hadamard brand mark');
  pass('lightweight workspace DTO, canonical brand mark and chat landing render without page errors');

  await mkdir(artifacts, { recursive: true });
  await page.locator('#sidebarWorkspaceAddBtn').click();
  await page.locator('#workspaceModal').waitFor({ state: 'visible' });
  assert(await page.locator('#workspaceCreatePanel').isVisible(), 'new workspace dialog defaults to create mode');
  assert(await page.locator('#workspaceOpenPanel').isHidden(), 'open folder panel is hidden in create mode');
  const createdName = 'created-workspace';
  const createdPath = path.join(temp, createdName);
  await page.locator('#workspaceParentInput').fill(temp);
  await page.locator('#workspaceNameInput').fill(createdName);
  assert((await page.locator('#workspaceTargetPreview').textContent()).includes(createdName), 'target folder preview updates live');
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(artifacts, 'workspace-create.png'), fullPage: true });
  const createResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/workspace/create') && response.request().method() === 'POST');
  const createOpenResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/project/open') && response.request().method() === 'POST');
  await page.locator('#openWorkspaceBtn').click();
  const createResponse = await createResponsePromise;
  assert.equal(createResponse.status(), 201);
  assert.equal((await createResponse.json()).path, createdPath);
  assert.equal((await createOpenResponsePromise).status(), 200);
  await page.locator('#workspaceModal').waitFor({ state: 'hidden' });
  assert(existsSync(createdPath), 'new workspace folder is created on disk');
  await page.waitForFunction(expected => document.querySelector('#workspace')?.textContent?.includes(expected), createdName);
  assert.equal(path.resolve((await state(page)).workspace.cwd), path.resolve(createdPath));
  pass('New workspace dialog creates a folder and opens it immediately');

  await page.locator('#sidebarWorkspaceAddBtn').click();
  await page.locator('#workspaceModal').waitFor({ state: 'visible' });
  await page.locator('#workspaceModeOpen').click();
  await page.locator('#workspaceOpenPanel').waitFor({ state: 'visible' });
  await page.locator('.workspace-choice').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(180);
  await page.screenshot({ path: path.join(artifacts, 'workspace-open.png'), fullPage: true });
  await page.locator('#workspacePathInput').fill(workDir);
  const reopenResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/project/open') && response.request().method() === 'POST');
  await page.locator('#openWorkspaceBtn').click();
  assert.equal((await reopenResponsePromise).status(), 200);
  await page.locator('#workspaceModal').waitFor({ state: 'hidden' });
  assert.equal(path.resolve((await state(page)).workspace.cwd), path.resolve(workDir));
  pass('Open folder dialog lists recent workspaces and switches back');

  await createConversation(page, 'react-ptc');
  assert(await page.locator('#sessionExecutionWarning').isVisible(), 'PTC persistent local-execution warning is visible');
  await createConversation(page, 'codeact');
  assert((await page.locator('#sessionExecutionWarning').textContent()).includes('not a security sandbox'));
  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, 'codeact-warning.png'), fullPage: true });
  await createConversation(page, 'react');
  assert(await page.locator('#sessionExecutionWarning').isHidden(), 'standard ReAct has no non-sandbox warning');

  await page.locator('#modelPickerBtn').click();
  await page.locator('#modelPickerFlyout').waitFor({ state: 'visible' });
  const pickerText = await page.locator('#modelPickerItems').innerText();
  assert(pickerText.includes('model-alpha') && pickerText.includes('E2E Models'), 'configured default model and Hadamard API config are listed');
  assert(!pickerText.includes('E2E Claude API') && !pickerText.includes('E2E Unconfigured'), 'non-Hadamard and unconfigured entries are hidden');
  await page.locator('.picker-item[data-picker-value="config:E2E Models"]').click();
  await page.locator('#modelPickerEditPopover').waitFor({ state: 'visible' });
  const detailText = await page.locator('#modelPickerEditPopover').innerText();
  assert(!/context window/i.test(detailText), 'manual context window selection must be removed from the picker');
  assert.equal((await state(page)).contextWindowTokens, 1000000, 'automatic context window defaults to 1M when supported');
  await page.screenshot({ path: path.join(artifacts, 'model-picker-detail.png'), fullPage: true });
  const modelResponsePromise = page.waitForResponse(response =>
    response.url().endsWith('/api/session/model') && response.request().method() === 'POST');
  await page.locator('#modelPickerEditPopover .picker-detail-item[data-model="model-beta"]').click();
  const modelResponse = await modelResponsePromise;
  assert.equal(modelResponse.status(), 200);
  const switched = { body: await modelResponse.json() };
  assert.equal(switched.body.session.model, 'model-beta');
  assert.equal(switched.body.modelSwitches.length, 1);
  assert.equal(switched.body.bridgeState.activeConfig.name, 'E2E Models');
  assert.equal(switched.body.contextWindowTokens, 256000, 'automatic context window uses the highest supported limit below 1M');
  await page.waitForFunction(() => document.getElementById('modelPickerBtn')?.textContent?.includes('model-beta'));
  await page.locator('#modelPickerBtn').click();
  await page.locator('#modelPickerFlyout').waitFor({ state: 'hidden' });
  await page.locator('#promptInput').fill('Reply with OK');
  await page.locator('#sendBtn').click();
  await page.waitForFunction(() => document.querySelector('#transcript')?.textContent?.includes('PROVIDER_OK'));
  assert.equal(providerRequests.at(-1).model, 'model-beta');
  assert(!JSON.stringify(providerRequests.at(-1).messages).includes('Work mode'));
  pass('mid-session model switch through composer picker affects the next provider request and preserves minimal prompt');

  const legacyState = await state(page);
  const legacySessionFile = await findSessionFile(homeDir, legacyState.session.id);
  assert(legacySessionFile, 'stored session file should be discoverable');
  const legacyRaw = JSON.parse(await readFile(legacySessionFile, 'utf8'));
  legacyRaw.metadata = { ...(legacyRaw.metadata || {}), __hadamardContextWindowTokens: 400000 };
  await writeFile(legacySessionFile, JSON.stringify(legacyRaw), 'utf8');
  const resumedLegacy = await page.evaluate(async (id) => {
    const response = await fetch('/api/session/resume', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hadamard-token': window.__HADAMARD_TOKEN__ },
      body: JSON.stringify({ id }),
    });
    return { status: response.status, body: await response.json() };
  }, legacyState.session.id);
  assert.equal(resumedLegacy.status, 200);
  assert.equal(resumedLegacy.body.contextWindowTokens, 256000, 'legacy manual context override is cleared on resume and resolves automatically');
  assert.equal(resumedLegacy.body.session.contextWindowTokens, null, 'legacy context metadata is removed');
  pass('legacy manual context-window override is cleared on conversation resume');

  const stateRequestsBeforeSettings = stateRequests.length;
  await page.locator('#settingsBtn').click();
  await page.locator('#settingsModal').waitFor({ state: 'visible' });
  assert.equal(stateRequests.length, stateRequestsBeforeSettings, 'Settings opens without an extra /api/state request');
  assert(await page.locator('[data-settings-panel="general"]').isVisible(), 'General settings panel is restored');
  assert(await page.locator('.settings-tab[data-settings-tab="integrations"]').isVisible(), 'Full settings tabs are visible');
  await page.screenshot({ path: path.join(artifacts, 'settings-general.png'), fullPage: true });
  await page.locator('[data-settings-tab="models"]').click();
  await page.locator('[data-settings-panel="models"]').waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('#modelProviderPresets')?.textContent?.includes('Loading providers'));
  await page.screenshot({ path: path.join(artifacts, 'settings-models.png'), fullPage: true });
  await page.locator('#backToAppBtn').click();
  await page.locator('#navAutomation').click();
  await page.locator('#regionAutomation').waitFor({ state: 'visible' });
  await page.locator('.auto-new').click();
  await page.locator('#automationDialog').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#automationDialog select').first().inputValue(), 'prompt');
  assert(await page.locator('#automationDialog select').first().isDisabled(), 'new Automation target must be fixed to Hadamard prompt');
  await page.locator('#automationDialog input').first().fill('E2E prompt task');
  await page.locator('#automationDialog textarea').last().fill('Summarize the current workspace');
  await page.locator('#automationDialog .te-btn.primary').click();
  await page.locator('#automationDialog').waitFor({ state: 'detached' });
  await page.getByText('E2E prompt task', { exact: true }).waitFor();
  assert((await state(page)).scheduledTasks.some(task => task.kind === 'prompt' && task.name === 'E2E prompt task'));
  await page.screenshot({ path: path.join(artifacts, 'automation.png'), fullPage: true });
  pass('Automation creates a Hadamard prompt task without Agent workflow targets');

  await page.locator('#navPlugins').click();
  await page.locator('#regionPlugins').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#pluginsViewPluginsBtn').count(), 0, 'Plugins tab was removed');
  assert.equal(await page.locator('#pluginsViewSkillsBtn').getAttribute('aria-selected'), 'true');
  await page.locator('.capability-search').waitFor({ state: 'visible' });
  await page.locator('.capability-row').first().waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(artifacts, 'capabilities-skills.png'), fullPage: true });
  await page.locator('#pluginsViewToolsBtn').click();
  await page.locator('.capability-layout').waitFor({ state: 'visible' });
  await page.locator('.web-search-card').waitFor({ state: 'visible' });
  const webSearchText = await page.locator('.web-search-card').innerText();
  assert(webSearchText.includes('Tavily Search') && webSearchText.includes('Exa Search'), 'web search card lists Tavily and Exa backends');
  await page.screenshot({ path: path.join(artifacts, 'capabilities-tools.png'), fullPage: true });
  const tavilyRow = page.locator('.web-search-provider[data-provider="tavily"]');
  const tavilyToggle = tavilyRow.locator('input[type="checkbox"]');
  const wasEnabled = await tavilyToggle.isChecked();
  const searchSavePromise = page.waitForResponse(response => response.url().endsWith('/api/customize/search') && response.request().method() === 'POST');
  await tavilyToggle.setChecked(!wasEnabled);
  assert.equal((await searchSavePromise).status(), 200);
  await page.waitForFunction(expected => document.querySelector('.web-search-provider[data-provider="tavily"] input[type="checkbox"]')?.checked === expected, !wasEnabled);
  assert.equal((await state(page)).settings.webSearch.tavily.enabled, !wasEnabled);
  await page.locator('#pluginsViewMcpBtn').click();
  await page.locator('.capability-add').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(artifacts, 'capabilities-mcp.png'), fullPage: true });
  assert((await page.locator('#regionPluginsBody').textContent()).includes('Connection details and arguments are not echoed') || await page.locator('.capability-add').isVisible());
  pass('Capabilities provides Skills, Tools with web-search settings, and MCP views');

  await page.locator('#settingsBtn').click();
  await page.locator('#settingsModal').waitFor({ state: 'visible' });
  await page.locator('[data-settings-tab="integrations"]').click();
  await page.locator('[data-settings-panel="devices"]').waitFor({ state: 'visible' });
  await page.locator('#devicesPanelBody .device-card').waitFor({ state: 'visible' });
  const lanText = await page.locator('#devicesPanelBody').innerText();
  assert(lanText.includes('Same Wi-Fi (LAN)') && lanText.includes('Start LAN pairing'));
  await page.screenshot({ path: path.join(artifacts, 'devices-lan.png'), fullPage: true });
  await page.locator('[data-device-action="pair"]').click();
  await page.waitForFunction(() => Boolean(document.querySelector('.device-code') || document.querySelector('#devicesNotice')?.textContent?.trim()));
  if (await page.locator('.device-code').count()) {
    assert(await page.locator('.device-pair img').isVisible(), 'LAN pairing QR is shown');
    assert(/^\d{6}$/.test((await page.locator('.device-code').innerText()).trim()), 'LAN pairing code is six digits');
    await page.screenshot({ path: path.join(artifacts, 'devices-lan-pairing.png'), fullPage: true });
  }
  await page.locator('#deviceModeRelayBtn').click();
  await page.locator('#deviceRelayUrl').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(artifacts, 'devices-relay.png'), fullPage: true });
  await page.locator('#backToAppBtn').click();
  pass('Devices lives in Settings with minimal LAN and Relay modes');

  await page.locator('#navProject').click();
  await page.locator('#projectConversation').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(artifacts, 'desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 720, height: 900 });
  await page.screenshot({ path: path.join(artifacts, 'narrow.png'), fullPage: true });
  await page.locator('#navPlugins').click();
  await page.locator('#regionPlugins').waitFor({ state: 'visible' });
  await page.locator('#pluginsViewSkillsBtn').click();
  await page.locator('.capability-layout').waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(artifacts, 'capabilities-skills-narrow.png'), fullPage: true });
  assert.equal(pageErrors.length, 0, pageErrors.join('\n'));
  pass('Full settings and desktop/narrow screenshots complete without browser errors');
  console.log('Hadamard simplified GUI E2E passed: ' + artifacts);
} finally {
  if (browser) await browser.close();
  if (server) await server.close();
  if (provider) await new Promise(resolve => provider.close(resolve));
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
