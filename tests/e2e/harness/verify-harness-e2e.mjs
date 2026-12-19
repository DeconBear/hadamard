/**
 * Standalone Hadamard Harness E2E.
 * Starts the real built Harness server with its deterministic provider, then
 * exercises task creation, streaming, approval, review, diff, and restart
 * recovery through the browser UI.
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const timeout = 20_000;
const results = [];
let browser;
let server;

function report(name, passed, detail = '') {
  results.push({ name, passed, detail });
  console.log((passed ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
}

function assert(name, condition, detail = '') {
  report(name, Boolean(condition), detail);
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function startServer(workspace) {
  const dataDir = path.join(workspace, '.harness-data');
  const child = spawn(process.execPath, ['bin/hadamard-harness.js', '--web', '--workdir', workspace, '--data-dir', dataDir, '--port', '0', '--fake-provider'], {
    cwd: root,
    env: { ...process.env, HADAMARD_HARNESS_FAKE_PROVIDER: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let buffer = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Harness server did not start. stderr=' + stderr.slice(-3000))), 40_000);
    child.stdout.on('data', chunk => {
      buffer += String(chunk);
      for (const line of buffer.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try {
          const value = JSON.parse(line);
          if (value && value.url && value.token) { clearTimeout(timer); resolve(value); return; }
        } catch { /* keep waiting */ }
      }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('Harness server exited with ' + code + ': ' + stderr.slice(-3000))); });
  });
  return { child, info, dataDir };
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill();
  await new Promise(resolve => {
    const timer = setTimeout(resolve, 5000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

async function main() {
  if (!existsSync(path.join(root, 'dist', 'src', 'harness', 'main.js')) || !existsSync(path.join(root, 'dist', 'harness', 'index.html'))) {
    throw new Error('Harness build is missing; run npm run build first.');
  }
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'harness-e2e-'));
  try {
  try {
    execFileSync('git', ['init'], { cwd: workspace, stdio: 'ignore' });
    execFileSync('git', ['-c', 'user.name=Harness E2E', '-c', 'user.email=e2e@example.invalid', 'commit', '--allow-empty', '-m', 'seed'], { cwd: workspace, stdio: 'ignore' });
  } catch { /* git is optional; diff falls back */ }

  const first = await startServer(workspace);
  server = first.child;
  const base = first.info.url.replace(/\/$/, '');
  const token = first.info.token;
  const headers = { 'x-harness-token': token, 'content-type': 'application/json' };

  const executableCandidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe'),
  ].filter(Boolean);
  const executablePath = executableCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(timeout);
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', error => { pageErrors.push(error.message); console.error('Browser page error:', error.message); });
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Restarting the server intentionally drops SSE/fetch connections; only
    // unexpected console errors should fail the browser check.
    if (text.includes('Failed to load resource') && /ERR_CONNECTION_|ERR_NAME_NOT_RESOLVED|status of 404/.test(text)) return;
    consoleErrors.push(text);
  });

  const uiUrl = base + '/?token=' + encodeURIComponent(token);
  await page.goto(uiUrl, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  assert('Harness UI loads with its own brand', (await page.title()).includes('Hadamard Harness'));
  assert('Empty task state is visible', await page.locator('#taskListEmpty').isVisible());
  assert('Workspace is shown', (await page.locator('#workspacePath').innerText()).includes(path.basename(workspace)));

  // Task 1: approval flow, marker file, review, diff, checkpoints.
  await page.locator('#composerInput').fill('[write] create the e2e marker file');
  await page.locator('#sendBtn').click();
  await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Needs approval'));
  assert('Approval card appears for a mutating Bash command', await page.getByRole('button', { name: 'Approve', exact: true }).isVisible());
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
  assert('Approved task reaches review', (await page.locator('#taskStatus').innerText()).includes('In review'));
  await page.waitForTimeout(400);
  assert('Resolved approval no longer offers approve/reject', await page.getByRole('button', { name: 'Approve', exact: true }).count() === 0 && await page.getByRole('button', { name: 'Reject', exact: true }).count() === 0);
  assert('Approved Bash command actually wrote the marker', (await readFile(path.join(workspace, 'e2e.txt'), 'utf8')).trim() === 'e2e');

  await page.locator('#reviewBtn').click();
  await page.waitForTimeout(500);
  assert('Review drawer opens with diff tab', await page.locator('#drawer').isVisible());
  await page.locator('#drawerTabs button', { hasText: 'Diff' }).click();
  await page.waitForFunction(() => document.querySelector('#drawerBody')?.textContent?.includes('e2e.txt'), null, { timeout: 10_000 }).catch(() => undefined);
  const drawerText = await page.locator('#drawerBody').innerText();
  assert('Diff includes the new marker file', drawerText.includes('e2e.txt'), drawerText.slice(0, 500));
  const tabs = await page.locator('#drawerTabs button').allInnerTexts();
  assert('Review drawer exposes diff/checkpoints/verification/runs', ['Diff', 'Checkpoints', 'Verification', 'Runs'].every(label => tabs.some(tab => tab.includes(label))), tabs.join(','));
  await page.locator('#drawerTabs button', { hasText: 'Checkpoints' }).click();
  await page.waitForTimeout(500);
  const checkpointText = await page.locator('#drawerBody').innerText();
  assert('Run checkpoint is listed with a restore action', /ABORTED|COMPLETED|OPEN/i.test(checkpointText) && /Restore/i.test(checkpointText), checkpointText.slice(0, 400));
  await page.locator('#drawerCloseBtn').click();
  await page.locator('#acceptBtn').click();
  await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Completed'));
  assert('Accept result completes the task', (await page.locator('#taskStatus').innerText()).includes('Completed'));
  await page.screenshot({ path: path.join(root, 'tmp', 'harness-e2e-completed.png'), fullPage: true });

  // Reload: durable task history survives.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1200);
  await page.locator('#taskList button').first().click();
  await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Completed'));
  assert('Task history survives page reload', (await page.locator('#taskStatus').innerText()).includes('Completed'));

  // Task 2: kill the server while approval is pending, restart, resume.
  await page.locator('#newTaskBtn').click();
  await page.locator('#goalInput').fill('[approve] survive a restart');
  await page.locator('#modalCreateBtn').click();
  await page.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Needs approval'));
  assert('New task created separately from the first', (await page.locator('#taskCount').innerText()).trim() === '2');
  await stopServer(server);
  server = null;

  const second = await startServer(workspace);
  server = second.child;
  const secondBase = second.info.url.replace(/\/$/, '');
  const secondToken = second.info.token;
  const secondPage = await context.newPage();
  secondPage.setDefaultTimeout(timeout);
  secondPage.on('pageerror', error => pageErrors.push(error.message));
  await secondPage.goto(secondBase + '/?token=' + encodeURIComponent(secondToken), { waitUntil: 'domcontentloaded' });
  await secondPage.waitForTimeout(1200);
  const approvalTask = secondPage.locator('#taskList button').filter({ hasText: 'survive a restart' }).first();
  await approvalTask.click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Needs approval'));
  assert('Waiting approval survives a process restart', (await secondPage.locator('#taskStatus').innerText()).includes('Needs approval'));
  await secondPage.getByRole('button', { name: 'Approve', exact: true }).click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
  assert('Recovered run resumes from its checkpoint', (await secondPage.locator('#taskStatus').innerText()).includes('In review'));
  assert('Resumed task completed its approved command', (await readFile(path.join(workspace, 'approved.txt'), 'utf8')).trim() === 'approved');
  await secondPage.locator('#acceptBtn').click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Completed'));
  await secondPage.screenshot({ path: path.join(root, 'tmp', 'harness-e2e-recovered.png'), fullPage: true });

  // Task 3: host-run verification commands and evidence in the review drawer.
  const verificationHeaders = { 'x-harness-token': secondToken, 'content-type': 'application/json' };
  const verificationTask = await (await fetch(secondBase + '/api/tasks', {
    method: 'POST',
    headers: verificationHeaders,
    body: JSON.stringify({ goal: 'run a host verification command', verificationCommands: ['node -e "process.exit(0)"'], verificationRequired: true }),
  })).json();
  await fetch(secondBase + '/api/tasks/' + verificationTask.id + '/runs', { method: 'POST', headers: verificationHeaders, body: '{}' });
  await secondPage.reload({ waitUntil: 'domcontentloaded' });
  await secondPage.waitForTimeout(1200);
  await secondPage.locator('#taskList button').filter({ hasText: 'run a host verification command' }).first().click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
  let verificationStatus = 'not_run';
  for (let attempt = 0; attempt < 100 && verificationStatus === 'not_run'; attempt += 1) {
    const snap = await (await fetch(secondBase + '/api/tasks/' + verificationTask.id, { headers: verificationHeaders })).json();
    verificationStatus = snap.task?.verificationStatus ?? 'not_run';
    if (verificationStatus === 'not_run') await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert('Host verification finished', verificationStatus === 'passed' || verificationStatus === 'failed', verificationStatus);
  await secondPage.locator('#reviewBtn').click();
  await secondPage.locator('#drawerRefreshBtn').click();
  await secondPage.locator('#drawerTabs button', { hasText: 'Verification' }).click();
  await secondPage.waitForFunction(() => document.querySelector('#drawerBody')?.textContent?.includes('node -e'), null, { timeout: 10_000 }).catch(() => undefined);
  const verificationText = await secondPage.locator('#drawerBody').innerText();
  assert('Host verification evidence is visible', verificationText.includes('node -e') && /passed|exit\s*0/i.test(verificationText), verificationText.slice(0, 500));
  await secondPage.locator('#drawerCloseBtn').click();
  await secondPage.locator('#acceptBtn').click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Completed'));

  // Workspace and model selection in the shell.
  await secondPage.waitForTimeout(900);
  const modelOptions = await secondPage.locator('#modelSelect option').evaluateAll(options => options.map(option => option.value));
  assert('Model picker exposes configured models', modelOptions.includes('fake-model') && modelOptions.includes('fake-model-alt'), modelOptions.join(','));

  const secondWorkspace = path.join(workspace, 'second-project');
  await mkdir(secondWorkspace, { recursive: true });
  await secondPage.locator('#workspaceChangeBtn').click();
  await secondPage.locator('#workspaceInput').fill(secondWorkspace);
  await secondPage.locator('#workspaceOpenBtn').click();
  await secondPage.waitForFunction(pathValue => document.querySelector('#workspacePath')?.textContent?.includes(pathValue), path.basename(secondWorkspace));
  await secondPage.waitForFunction(() => document.querySelector('#taskCount')?.textContent?.trim() === '0');
  assert('Workspace picker switches to a new workspace', (await secondPage.locator('#taskCount').innerText()).trim() === '0');

  await secondPage.locator('#modelSelect').selectOption('fake-model-alt');
  await secondPage.locator('#composerInput').fill('a task in the second workspace');
  await secondPage.locator('#sendBtn').click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('In review'));
  assert('Task created in the second workspace', (await secondPage.locator('#taskCount').innerText()).trim() === '1');
  assert('Selected model is applied to the new task', (await secondPage.locator('#metaModel').innerText()).trim() === 'fake-model-alt', await secondPage.locator('#metaModel').innerText());
  const workspaceBState = await (await fetch(secondBase + '/api/state', { headers: { 'x-harness-token': secondToken } })).json();
  const workspaceBTask = workspaceBState.tasks.find(task => task.goal === 'a task in the second workspace');
  assert('Selected model is persisted on the task', workspaceBTask?.model === 'fake-model-alt', JSON.stringify(workspaceBTask?.model));
  await secondPage.locator('#acceptBtn').click();
  await secondPage.waitForFunction(() => document.querySelector('#taskStatus')?.textContent?.includes('Completed'));

  await secondPage.waitForTimeout(400);
  await secondPage.locator('#workspaceChangeBtn').click();
  await secondPage.locator('#workspaceInput').fill(workspace);
  await secondPage.locator('#workspaceOpenBtn').click();
  await secondPage.waitForFunction(() => document.querySelector('#taskCount')?.textContent?.trim() === '3');
  assert('Switching back restores the original workspace tasks', (await secondPage.locator('#taskCount').innerText()).trim() === '3');

  assert('No browser page errors', pageErrors.length === 0, pageErrors.join('; ').slice(0, 1000));
  assert('No unexpected browser console errors', consoleErrors.length === 0, consoleErrors.join('; ').slice(0, 1000));
  const apiState = await (await fetch(secondBase + '/api/state', { headers: { 'x-harness-token': secondToken } })).json();
  assert('API state retains all tasks', Array.isArray(apiState.tasks) && apiState.tasks.length === 3, JSON.stringify(apiState.tasks?.length));
  assert('API state exposes recent workspaces', Array.isArray(apiState.workspaces) && apiState.workspaces.length >= 2, JSON.stringify(apiState.workspaces?.length));
} finally {
  await browser?.close().catch(() => undefined);
  await stopServer(server);
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
}

main().then(() => {
  const failed = results.filter(result => !result.passed);
  if (failed.length) {
    console.error('Harness E2E failed: ' + failed.length + ' check(s).');
    process.exitCode = 1;
  } else {
    console.log('Harness E2E passed: ' + results.length + ' checks.');
  }
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
