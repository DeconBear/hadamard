#!/usr/bin/env node
/**
 * Hcanvas Skills UI E2E:
 *  - the sixth sidebar tab is Skills (技能) with global + project .agents/skills;
 *  - the Skills guide is a dedicated Notebook document, absent from Documents;
 *  - its Inspector exposes exactly one copyable Skills CLI;
 *  - the copied CLI runs and returns maintenance instructions.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
let browser;
let server;
let tmp;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

function runCopiedCli(command) {
  return new Promise((resolve, reject) => {
    const launcher = '"' + process.execPath + '" "' + path.join(root, 'bin/hcanvas.js') + '" ';
    const fullCommand = command.replace(/^hcanvas\s+/u, launcher);
    const child = spawn(fullCommand, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, shell: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Copied command timed out: ' + command)); }, 30000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('close', code => {
      clearTimeout(timer);
      let payload;
      try { payload = JSON.parse(code === 0 ? stdout : stderr); } catch { payload = { raw: stdout || stderr }; }
      resolve({ code, payload, stdout, stderr });
    });
  });
}

async function main() {
  tmp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-skills-e2e-'));
  const home = path.join(tmp, 'home');
  const project = path.join(tmp, 'project');
  const workspace = path.join(project, '.hcanvas');
  await mkdir(path.join(home, '.agents', 'skills', 'auto-demo'), { recursive: true });
  await mkdir(path.join(home, '.agents', 'skills', 'manual-demo'), { recursive: true });
  await mkdir(path.join(project, '.agents', 'skills', 'project-demo'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'SKILL.md'),
    '---\nname: auto-demo\ndescription: Auto demo skill for the Hcanvas Skills panel.\nversion: 1.0.0\n---\n\n# Auto demo\n\nUse this automatically.\n');
  await writeFile(path.join(home, '.agents', 'skills', 'manual-demo', 'SKILL.md'),
    '---\nname: manual-demo\ndescription: Manual demo skill for the Hcanvas Skills panel.\ndisable-model-invocation: true\nargument-hint: <topic>\n---\n\n# Manual demo\n');
  await writeFile(path.join(project, '.agents', 'skills', 'project-demo', 'SKILL.md'),
    '---\nname: project-demo\ndescription: Project demo skill for the Hcanvas Skills panel.\n---\n\n# Project demo\n');

  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    HCANVAS_CONFIG_HOME: path.join(home, 'config'),
    HCANVAS_HOME: path.join(home, 'hcanvas-home'),
    HADAMARD_HOME: path.join(home, 'hadamard'),
  };
  server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', '0'], {
    cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let output = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 20000);
    server.stdout.on('data', chunk => {
      output += String(chunk);
      for (const line of output.split(/\r?\n/)) {
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* startup */ }
      }
    });
    server.stderr.on('data', chunk => { output += String(chunk); });
    server.once('error', reject);
    server.once('exit', code => reject(new Error('server exited ' + code + ': ' + output)));
  });
  const base = String(info.url).replace(/\/$/, '');
  const api = async (pathname, init = {}) => {
    const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    return { status: response.status, body: await response.json() };
  };
  const lang = await api('/api/settings/language', { method: 'POST', body: JSON.stringify({ language: 'zh' }) });
  assert('language switched to zh', lang.status === 200 && lang.body.language === 'zh');

  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  page.setDefaultTimeout(25_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.__skillsCopied = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async text => { window.__skillsCopied.push(String(text)); },
      readText: async () => window.__skillsCopied[window.__skillsCopied.length - 1] || '',
    } });
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#skillsPanel .skill-item', { state: 'attached' });

  const nav = page.locator('[data-sidebar-target="skills"]');
  await page.waitForFunction(() => document.querySelector('[data-sidebar-target="skills"] .workspace-nav-count')?.textContent === '3');
  assert('sixth sidebar tab is Skills in Chinese', (await nav.locator('.workspace-nav-label').innerText()).trim() === '技能');
  assert('Skills tab count is 3', (await nav.locator('.workspace-nav-count').innerText()).trim() === '3');

  await nav.click();
  await page.waitForSelector('#skillsPanel .skill-item', { state: 'visible' });
  const panelText = await page.locator('#skillsPanel').innerText();
  assert('global group shown', panelText.includes('全局 skills') && panelText.includes('auto-demo') && panelText.includes('manual-demo'));
  assert('project group shown', panelText.includes('项目 skills') && panelText.includes('project-demo'));
  assert('automatic badge shown', panelText.includes('自动加载'));
  assert('manual badge shown', panelText.includes('仅手动'));
  assert('guide card shown', await page.locator('[data-skill-open-guide]').count() === 1);
  await page.screenshot({ path: path.join(root, 'plan', 'skills-tab-e2e.png') });
  await page.locator('#skillsPanel .skill-item').first().locator('summary').click();
  await page.waitForFunction(() => document.querySelector('#skillsPanel .skill-item')?.innerText.includes('使用说明'));
  const expandedText = await page.locator('#skillsPanel .skill-item').first().innerText();
  assert('skill details show purpose, usage, dependencies and path', expandedText.includes('用途') && expandedText.includes('使用说明') && expandedText.includes('依赖') && expandedText.includes('路径'));

  const docItemsBefore = await page.locator('#docsList .doc-item').count();
  assert('guide is not in Documents list before opening', docItemsBefore === 1, 'docs=' + docItemsBefore);
  await page.locator('[data-skill-open-guide]').click();
  await page.waitForSelector('#copySkillsGuideCliBtn');
  await page.waitForSelector('.notebook-host');
  await page.waitForFunction(() => (document.querySelector('#docTitle')?.value || '').length > 0);
  assert('guide opens as a Notebook page', await page.locator('.notebook-host').count() === 1);
  await page.waitForFunction(() => document.querySelector('.notebook-host')?.innerText.includes('auto-demo'));
  const guideText = await page.locator('.notebook-host').innerText();
  assert('guide mentions skills and invocation', guideText.includes('auto-demo') && guideText.includes('manual-demo') && guideText.includes('project-demo') && guideText.includes('使用说明'));
  assert('document title follows the guide', (await page.locator('#docTitle').inputValue()).includes('Skills'));
  assert('guide is not added to Documents list', await page.locator('#docsList .doc-item').count() === docItemsBefore);
  assert('two old CLI buttons are gone', await page.locator('#copyAgentDocCliBtn').count() === 0 && await page.locator('#copyAgentPageCliBtn').count() === 0);
  assert('document notes button is gone for guide', await page.locator('#openDocNotesBtn').count() === 0);
  assert('exactly one Agent CLI button appears', await page.locator('.skills-agent-id-section .agent-target-actions button').count() === 1 && await page.locator('#copySkillsGuideCliBtn').count() === 1);
  await page.screenshot({ path: path.join(root, 'plan', 'skills-guide-e2e.png') });

  await page.locator('#copySkillsGuideCliBtn').click();
  const command = await page.evaluate(() => window.__skillsCopied.at(-1) || '');
  assert('copied CLI is the Skills guide command', command.startsWith('hcanvas skills guide ') && command.includes('--workspace ') && command.includes('--pretty'), command);
  assert('copied CLI has no document/page read command', !command.includes('hcanvas read'));

  const result = await runCopiedCli(command);
  assert('copied CLI exits 0', result.code === 0, result.stderr.slice(0, 300));
  assert('copied CLI returns the guide payload', result.payload.kind === 'hcanvas-skills-guide' && result.payload.document?.id === 'doc_skillsguide');
  assert('copied CLI tells the agent how to maintain', Array.isArray(result.payload.instructions) && result.payload.instructions.length >= 5 && result.payload.nextCommands?.dryRun?.includes('--dry-run'));
  assert('copied CLI includes scanned skills and coverage', result.payload.skills?.length === 3 && result.payload.coverage?.missing?.length === 0);

  await page.locator('[data-sidebar-target="canvases"]').click();
  await page.locator('#docsList .doc-item').first().click();
  await page.waitForSelector('#copyAgentDocCliBtn', { state: 'attached' });
  assert('ordinary documents still have the normal Agent CLI controls', await page.locator('#copyAgentDocCliBtn').count() === 1 && await page.locator('#copyAgentPageCliBtn').count() === 1);

  assert('no page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 500));
  console.log('Hcanvas Skills UI E2E passed');
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? (error.stack || error.message) : error);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) server.kill();
  await new Promise(r => setTimeout(r, 500));
  if (tmp) await rm(tmp, { recursive: true, force: true }).catch(() => undefined);
}
