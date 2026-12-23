import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const artifacts = path.join(root, 'plan', 'acceptance', 'orchadama');
const temp = await mkdtemp(path.join(os.tmpdir(), 'orchadama-e2e-'));
const source = `orchadama 1
entry start
node start input
node work agent label="Work"
node done output
edge e1 start -> work
edge e2 work -> done
`;
let child;
let browser;
let stderr = '';
function assert(condition, message) { if (!condition) throw new Error(message); console.log('PASS ' + message); }
async function startServer() {
  child = spawn(process.execPath, ['bin/orchadama.js', 'serve', '--port', '0', '--data-root', temp], {
    cwd: root,
    env: { ...process.env, ORCHADAMA_HOME: temp, ORCHADAMA_CONFIG_HOME: temp },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  child.stderr.on('data', chunk => { stderr += String(chunk); });
  return new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error('orchadama startup timed out: ' + stderr.slice(-1500))), 30_000);
    child.stdout.on('data', chunk => {
      output += String(chunk);
      const match = output.match(/listening on (http:\/\/(?:127\.0\.0\.1|localhost):\d+\/)/u);
      if (match) { clearTimeout(timer); resolve(match[1]); }
    });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('orchadama exited with ' + code + ': ' + stderr.slice(-1500))); });
  });
}
try {
  const url = await startServer();
  const executableCandidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = executableCandidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('.cm-content').waitFor();
  await page.waitForFunction(() => document.querySelector('#dirty')?.textContent === 'saved');
  assert(await page.title() === 'orchadama', 'real browser loads the independent orchadama shell');
  assert(await page.locator('.node-card').count() === 1, 'default DSL renders a real AST node');
  assert(!page.url().includes('token='), 'token is not placed in the browser URL');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(source);
  await page.waitForFunction(() => document.querySelectorAll('.node-card').length === 3);
  assert(true, 'valid code edits immediately update the unified canvas');
  await page.locator('#save').click();
  await page.waitForFunction(() => document.querySelector('#revision')?.textContent === 'revision 2');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#revision')?.textContent === 'revision 2');
  await page.waitForFunction(() => document.querySelectorAll('.node-card').length === 3);
  assert(true, 'source, AST and revision survive a full browser reload');

  await page.locator('#openRun').click();
  await page.locator('#runInput').fill('{}');
  await page.locator('#runMocks').fill(JSON.stringify({ work: { output: { answer: 'OK' } }, done: { output: true } }));
  await page.locator('#executeRun').click();
  await page.waitForFunction(() => document.querySelector('#runSummary')?.textContent?.startsWith('success'));
  const firstTrace = await page.locator('#runTrace').textContent();
  await page.locator('#executeRun').click();
  assert((await page.locator('#runTrace').textContent()) === firstTrace, 'two mock Test Runs return identical deterministic traces');
  assert(firstTrace.includes('run.finished') && firstTrace.includes('OK'), 'Test Run executes node mocks and emits a finished trace');
  await page.locator('#closeRun').click();

  await page.locator('[data-node-id="work"]').click();
  await page.locator('#nodeLabel').fill('Research');
  await page.locator('#nodeLabel').press('Tab');
  await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent?.includes('Research'));
  assert(await page.locator('[data-node-id="work"] strong').textContent() === 'Research', 'canvas inspector edits regenerate DSL from the shared AST');
  const node = page.locator('[data-node-id="work"]');
  const box = await node.boundingBox();
  await page.mouse.move(box.x + 50, box.y + 25);
  await page.mouse.down();
  await page.mouse.move(box.x + 90, box.y + 55, { steps: 4 });
  await page.mouse.up();
  const saveResponsePromise = page.waitForResponse(response => response.url().endsWith('/api/document') && response.request().method() === 'PUT');
  await page.locator('#save').click();
  const saveResponse = await saveResponsePromise;
  assert(saveResponse.status() === 200, 'canvas layout save returns HTTP 200');
  assert((await saveResponse.json()).document.revision === 3, 'canvas layout save advances to revision 3');
  const savedLeft = await node.evaluate(element => element.style.left);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelector('#revision')?.textContent === 'revision 3');
  assert(await page.locator('[data-node-id="work"]').evaluate(element => element.style.left) === savedLeft, 'canvas layout persists independently across reload');

  await page.locator('.cm-content').click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText('orchadama 1\nentry start\nnode ???');
  await page.waitForFunction(() => document.querySelector('#dirty')?.textContent === 'invalid draft');
  assert(await page.locator('.node-card').count() === 3 && await page.locator('#save').isDisabled(), 'invalid code preserves the last-good canvas and blocks saving');
  await page.locator('#reload').click();
  await page.waitForFunction(() => document.querySelector('#dirty')?.textContent === 'saved');
  assert(await page.locator('.node-card').count() === 3, 'reload restores the last saved valid document');

  await mkdir(artifacts, { recursive: true });
  await page.screenshot({ path: path.join(artifacts, 'shell-desktop.png'), fullPage: true });
  await page.setViewportSize({ width: 720, height: 900 });
  assert(!(await page.locator('.sidebar').isVisible()), 'narrow layout collapses the sidebar into the stacked workspace');
  await page.screenshot({ path: path.join(artifacts, 'shell-narrow.png'), fullPage: true });
  await page.locator('#importFile').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      nodes: [{ id: 'task', kind: 'task' }, { id: 'legacyWork', apiKey: 'DO_NOT_LEAK' }, { id: 'exit', kind: 'return' }],
      edges: [{ from: 'task', to: 'legacyWork' }, { from: 'legacyWork', to: 'exit' }],
    })),
  });
  await page.waitForFunction(() => document.querySelector('#revision')?.textContent === 'revision 4');
  assert((await page.locator('#status').textContent()).includes('review warning'), 'legacy Graph import reports review warnings in the real UI');
  assert(!(await page.locator('.cm-content').textContent()).includes('DO_NOT_LEAK'), 'legacy credential values never enter the imported DSL');
  assert(pageErrors.length === 0, 'browser has no page errors');
  console.log('orchadama E2E passed; screenshots: ' + artifacts);
} finally {
  if (browser) await browser.close();
  if (child && child.exitCode === null) {
    const exited = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 5000))]);
  }
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}
