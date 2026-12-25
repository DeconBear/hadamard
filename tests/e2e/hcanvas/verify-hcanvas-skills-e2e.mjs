#!/usr/bin/env node
/**
 * Hcanvas Skills UI E2E:
 *  - the sixth sidebar tab is Skills (技能) with global + project .agents/skills;
 *  - the Skills guide is a dedicated Notebook document, absent from Documents;
 *  - its Inspector exposes exactly one copyable Skills CLI;
 *  - the copied CLI runs and returns maintenance instructions.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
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
  const roundtripSource = [
    '# Original heading',
    '',
    'Paragraph with **bold**, *emphasis*, `inline code`, and [a link](https://example.com/docs).',
    '',
    '- Parent item',
    '  - Nested child',
    '- Second item',
    '',
    '| Name | Value |',
    '| --- | --- |',
    '| Alpha | 1 |',
    '| Beta | 2 |',
    '',
    '```python',
    'def answer():',
    '    return 42',
    '```',
    '',
    '<div class="note">Raw <em>HTML block</em>.</div>',
    '',
    'Inline <span data-kind="raw">raw HTML span</span> after a paragraph.',
    '',
  ].join('\n');
  const home = path.join(tmp, 'home');
  const project = path.join(tmp, 'project');
  const workspace = path.join(project, '.hcanvas');
  await mkdir(path.join(home, '.agents', 'skills', 'auto-demo'), { recursive: true });
  await mkdir(path.join(home, '.agents', 'skills', 'manual-demo'), { recursive: true });
  await mkdir(path.join(project, '.agents', 'skills', 'project-demo'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'SKILL.md'),
    '---\nname: auto-demo\ndescription: Auto demo skill for the Hcanvas Skills panel.\nversion: 1.0.0\n---\n\n# Auto demo\n\nUse this automatically.\n\n<script>window.parent.__skillPwned = true</script>\n');
  await writeFile(path.join(home, '.agents', 'skills', 'manual-demo', 'SKILL.md'),
    '---\nname: manual-demo\ndescription: Manual demo skill for the Hcanvas Skills panel.\ndisable-model-invocation: true\nargument-hint: <topic>\n---\n\n# Manual demo\n');
  await writeFile(path.join(project, '.agents', 'skills', 'project-demo', 'SKILL.md'),
    '---\nname: project-demo\ndescription: Project demo skill for the Hcanvas Skills panel.\n---\n\n# Project demo\n');
  await mkdir(path.join(home, '.agents', 'skills', 'auto-demo', 'references', 'deep'), { recursive: true });
  await mkdir(path.join(home, '.agents', 'skills', 'auto-demo', 'scripts'), { recursive: true });
  await mkdir(path.join(home, '.agents', 'skills', 'auto-demo', 'assets'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'references', 'guide.md'), roundtripSource);
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'references', 'deep', 'nested.json'), '{"deep-value": true}\n');
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'scripts', 'run.sh'), '#!/bin/sh\necho demo\n');
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', '.hidden-note.txt'), 'hidden note body\n');
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'assets', 'pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=', 'base64'));
  await writeFile(path.join(home, '.agents', 'skills', 'auto-demo', 'assets', 'blob.bin'), Buffer.from([0, 1, 2, 3, 255, 0, 9, 8]));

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
  assert('global and project guide cards shown', await page.locator('[data-skill-open-guide]').count() === 2 && await page.locator('[data-skill-open-guide="global"]').count() === 1 && await page.locator('[data-skill-open-guide="project"]').count() === 1);
  await page.screenshot({ path: path.join(root, 'plan', 'skills-tab-e2e.png') });

  // Skills search: AND filtering, empty state and clear restore.
  await page.waitForSelector('#skillsSearchInput');
  await page.locator('#skillsSearchInput').fill('project-demo');
  await page.waitForFunction(() => document.querySelectorAll('#skillsPanel .skill-item').length === 1);
  assert('Skills search filters to the matching project skill', (await page.locator('#skillsPanel .skill-item').first().getAttribute('data-skill-name')) === 'project-demo');
  await page.locator('#skillsSearchInput').fill('zz-no-such-skill');
  await page.waitForSelector('.skills-no-results');
  assert('Skills search shows a no-results state', (await page.locator('.skills-no-results').innerText()).includes('没有匹配的 skills'));
  await page.locator('.skills-no-results [data-skills-clear]').click();
  await page.waitForFunction(() => document.querySelectorAll('#skillsPanel .skill-item').length === 3);
  assert('clearing Skills search restores all three skills', (await page.locator('#skillsSearchInput').inputValue()) === '');

  await page.locator('#skillsPanel .skill-item').first().locator('summary').click();
  await page.waitForFunction(() => document.querySelector('#skillsPanel .skill-item')?.innerText.includes('使用说明'));
  const expandedText = await page.locator('#skillsPanel .skill-item').first().innerText();
  assert('skill details show purpose, usage, dependencies and path', expandedText.includes('用途') && expandedText.includes('使用说明') && expandedText.includes('依赖') && expandedText.includes('路径'));

  const docItemsBefore = await page.locator('#docsList .doc-item').count();
  assert('guide is not in Documents list before opening', docItemsBefore === 1, 'docs=' + docItemsBefore);
  await page.locator('[data-skill-open-guide="global"]').click();
  await page.waitForSelector('#copySkillsGuideCliBtn');
  await page.waitForSelector('.notebook-host');
  await page.waitForFunction(() => (document.querySelector('#docTitle')?.value || '').length > 0);
  assert('global guide opens as a Notebook page', await page.locator('.notebook-host').count() === 1);
  await page.waitForFunction(() => document.querySelector('.notebook-host')?.innerText.includes('auto-demo'));
  const globalGuideText = await page.locator('.notebook-host').innerText();
  assert('global guide contains only global skills', globalGuideText.includes('auto-demo') && globalGuideText.includes('manual-demo') && !globalGuideText.includes('project-demo') && globalGuideText.includes('使用说明'));
  assert('global document title follows the guide', (await page.locator('#docTitle').inputValue()).includes('全局'));
  assert('global guide is not added to Documents list', await page.locator('#docsList .doc-item').count() === docItemsBefore);

  await nav.click();
  await page.locator('[data-skill-open-guide="project"]').click();
  await page.waitForFunction(() => document.querySelector('.notebook-host')?.innerText.includes('project-demo'));
  const projectGuideText = await page.locator('.notebook-host').innerText();
  assert('project guide contains only project skills', projectGuideText.includes('project-demo') && !projectGuideText.includes('auto-demo') && !projectGuideText.includes('manual-demo'));
  assert('project document title follows the guide', (await page.locator('#docTitle').inputValue()).includes('项目'));
  assert('project guide is not added to Documents list', await page.locator('#docsList .doc-item').count() === docItemsBefore);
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
  assert('copied CLI returns both scoped documents', result.payload.documents?.global?.document?.id === 'doc_skillsguideglobal' && result.payload.documents?.project?.document?.id === 'doc_skillsguide');
  assert('copied CLI tells the agent how to maintain', Array.isArray(result.payload.instructions) && result.payload.instructions.length >= 5 && result.payload.nextCommands?.dryRun?.includes('--dry-run'));
  assert('copied CLI includes scanned skills and coverage', result.payload.skills?.length === 1 && result.payload.coverage?.missing?.length === 0 && result.payload.documents?.global?.skills?.length === 2 && result.payload.documents?.global?.coverage?.missing?.length === 0);

  // Skill file browser: every skill can be entered, SKILL.md is the default and
  // the full nested tree (hidden files, scripts, references, images, binaries) is readable.
  await page.locator('[data-sidebar-target="skills"]').click();
  await page.waitForSelector('#skillsPanel .skill-item', { state: 'visible' });
  assert('every skill has a View files control', await page.locator('#skillsPanel .skill-item').count() === 3 && await page.locator('#skillsPanel [data-skill-open]').count() === 3);
  const manualItem = page.locator('#skillsPanel .skill-item[data-skill-name="manual-demo"]');
  assert('manual-demo is collapsed before opening files', !(await manualItem.evaluate(node => node.open)));
  await page.locator('#skillsPanel [data-skill-open="global:manual-demo"]').click();
  await page.waitForSelector('.skill-files-modal');
  await page.waitForFunction(() => document.querySelector('#skillBrowserFilePath')?.textContent === 'SKILL.md');
  await page.waitForSelector('.skill-md-editor-host iframe');
  assert('View files renders SKILL.md as rich Markdown', (await page.frameLocator('.skill-md-editor-host iframe').locator('h1').innerText()) === 'Manual demo');
  assert('View files opens the skill modal at SKILL.md', (await page.locator('#skillBrowserTitle').innerText()).includes('manual-demo'));
  assert('View files does not toggle the skill details row', !(await manualItem.evaluate(node => node.open)));
  await page.locator('.skill-files-modal [data-close]').first().click();
  await page.waitForSelector('.skill-files-modal', { state: 'detached' });

  const autoId = 'global:auto-demo';
  const filesApi = await api('/api/skills/files?skill=' + encodeURIComponent(autoId));
  assert('files API returns the whole nested tree', filesApi.status === 200 && filesApi.body.fileCount === 7 && filesApi.body.directoryCount === 4 && filesApi.body.entries.some(entry => entry.path === 'references/deep/nested.json') && filesApi.body.entries.some(entry => entry.path === '.hidden-note.txt') && filesApi.body.entries.some(entry => entry.path === 'assets/pixel.png') && filesApi.body.entries.some(entry => entry.kind === 'directory' && entry.path === 'references/deep'), 'files=' + filesApi.body.fileCount + ' dirs=' + filesApi.body.directoryCount);
  await page.locator('[data-skill-open="' + autoId + '"]').click();
  await page.waitForSelector('.skill-files-modal');
  await page.waitForFunction(() => document.querySelector('#skillBrowserFilePath')?.textContent === 'SKILL.md');
  await page.waitForSelector('.skill-md-editor-host iframe');
  const richFrame = page.frameLocator('.skill-md-editor-host iframe');
  await richFrame.locator('h1').waitFor();
  assert('auto-demo SKILL.md opens as rendered rich Markdown', (await richFrame.locator('h1').innerText()) === 'Auto demo' && (await richFrame.locator('body').getAttribute('contenteditable')) === 'true');
  assert('opening an unchanged file does not mark it dirty', await page.locator('#skillMdSaveBtn').isDisabled());
  assert('rich Markdown controls use Chinese labels', (await page.locator('#skillBrowserStatus').innerText()).includes('Markdown 富文本') && (await page.locator('.skill-md-frontmatter summary').innerText()).includes('YAML frontmatter'));
  assert('embedded skill HTML scripts cannot execute in the parent', await page.evaluate(() => window.__skillPwned === undefined));
  await richFrame.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('Auto demo edited');
  await page.waitForFunction(() => document.querySelector('#skillMdSaveBtn')?.disabled === false);
  await page.locator('#skillMdSaveBtn').click();
  await page.waitForFunction(() => document.querySelector('#skillBrowserStatus')?.textContent?.includes('Ctrl+S'));
  const richSaved = await readFile(path.join(home, '.agents', 'skills', 'auto-demo', 'SKILL.md'), 'utf8');
  assert('rich-text edits save to the skill file and preserve frontmatter', richSaved.includes('# Auto demo edited') && richSaved.startsWith('---\nname: auto-demo\ndescription: Auto demo skill for the Hcanvas Skills panel.\nversion: 1.0.0\n---\n'));

  await page.locator('#skillMdModeBtn').click();
  await page.waitForSelector('[data-skill-md-source]');
  const sourceText = await page.locator('[data-skill-md-source]').inputValue();
  assert('source mode exposes Markdown and YAML frontmatter', sourceText.includes('name: auto-demo') && sourceText.includes('# Auto demo edited'));
  await page.locator('[data-skill-md-source]').fill(sourceText + '\n\nAdded from source.\n');
  await page.locator('[data-skill-md-source]').press('Control+s');
  await page.waitForFunction(() => document.querySelector('#skillBrowserStatus')?.textContent?.includes('Ctrl+S'));
  const sourceSaved = await readFile(path.join(home, '.agents', 'skills', 'auto-demo', 'SKILL.md'), 'utf8');
  assert('source edits save to the same skill file', sourceSaved.includes('Added from source.'));

  await page.locator('#skillMdModeBtn').click();
  await page.waitForSelector('.skill-md-editor-host iframe');
  const richAgain = page.frameLocator('.skill-md-editor-host iframe');
  await richAgain.locator('body').waitFor();
  assert('source content returns to rendered rich-text mode', (await richAgain.locator('body').innerText()).includes('Added from source.'));
  await richAgain.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('Auto demo keyboard save');
  await page.waitForFunction(() => document.querySelector('#skillMdSaveBtn')?.disabled === false);
  await richAgain.locator('h1').press('Control+s');
  await page.waitForFunction(() => document.querySelector('#skillBrowserStatus')?.textContent?.includes('Ctrl+S'));
  const keyboardSaved = await readFile(path.join(home, '.agents', 'skills', 'auto-demo', 'SKILL.md'), 'utf8');
  assert('Ctrl+S saves the rich Markdown edit', keyboardSaved.includes('# Auto demo keyboard save'));
  await page.screenshot({ path: path.join(root, 'plan', 'acceptance', 'hcanvas', 'skills-rich-markdown.png') });

  await page.locator('[data-skill-file-path="references/guide.md"]').click();
  await page.waitForSelector('.skill-md-editor-host iframe');
  const roundtripFrame = page.frameLocator('.skill-md-editor-host iframe');
  await roundtripFrame.locator('h1').waitFor();
  await roundtripFrame.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('Updated heading');
  await page.waitForFunction(() => document.querySelector('#skillMdSaveBtn')?.disabled === false);
  await page.locator('#skillMdSaveBtn').click();
  await page.waitForFunction(() => document.querySelector('#skillBrowserStatus')?.textContent?.includes('Ctrl+S'));
  const roundtripSaved = await readFile(path.join(home, '.agents', 'skills', 'auto-demo', 'references', 'guide.md'), 'utf8');
  const roundtripExpected = roundtripSource.replace('# Original heading', '# Updated heading');
  const roundtripMismatch = [...roundtripSaved].findIndex((char, index) => char !== roundtripExpected[index]);
  assert('editing one heading preserves code fences, tables, links, nested lists, raw HTML and blank lines', roundtripSaved === roundtripExpected, JSON.stringify({ actualLength: roundtripSaved.length, expectedLength: roundtripExpected.length, mismatch: roundtripMismatch, actual: roundtripSaved.slice(Math.max(0, roundtripMismatch - 60), roundtripMismatch + 120), expected: roundtripExpected.slice(Math.max(0, roundtripMismatch - 60), roundtripMismatch + 120) }));

  assert('the file tree lists nested, hidden and asset entries', await page.locator('.skill-browser-file').count() === 7 && await page.locator('.skill-browser-dir').count() === 4 && (await page.locator('#skillBrowserTree').innerText()).includes('.hidden-note.txt'));
  await page.locator('#skillFileFilter').fill('nested');
  await page.waitForFunction(() => document.querySelectorAll('.skill-browser-file').length === 1);
  assert('file filter keeps the match with its ancestor folders', (await page.locator('#skillBrowserFilterMeta').innerText()).includes('1 / 7') && await page.locator('.skill-browser-dir').count() === 2 && await page.locator('[data-skill-file-path="references/deep/nested.json"]').count() === 1);
  await page.locator('[data-skill-file-path="references/deep/nested.json"]').click();
  await page.waitForFunction(() => document.querySelector('#skillBrowserFilePath')?.textContent === 'references/deep/nested.json');
  await page.waitForFunction(() => (document.querySelector('#skillBrowserContent')?.innerText || '').includes('"deep-value": true'));
  assert('clicking a nested file shows its content', await page.locator('.skill-browser-file.active').getAttribute('data-skill-file-path') === 'references/deep/nested.json');
  await page.locator('#skillFileFilter').fill('');
  await page.waitForFunction(() => document.querySelectorAll('.skill-browser-file').length === 7);
  assert('clearing the file filter restores the complete tree', await page.locator('#skillBrowserFilterMeta').isHidden());
  await page.locator('[data-skill-file-path=".hidden-note.txt"]').click();
  await page.waitForFunction(() => (document.querySelector('#skillBrowserContent')?.innerText || '').includes('hidden note body'));
  assert('hidden files are readable from the tree', await page.locator('#skillBrowserFilePath').innerText() === '.hidden-note.txt');
  await page.locator('[data-skill-file-path="assets/pixel.png"]').click();
  await page.waitForSelector('.skill-browser-image img');
  const imageSrc = await page.locator('.skill-browser-image img').getAttribute('src');
  assert('image files get an inline preview', Boolean(imageSrc) && imageSrc.startsWith('data:image/png;base64,'));
  await page.screenshot({ path: path.join(root, 'plan', 'skills-file-browser-e2e.png') });
  await page.locator('[data-skill-file-path="assets/blob.bin"]').click();
  await page.waitForSelector('.skill-browser-binary');
  assert('binary files show metadata instead of text', (await page.locator('.skill-browser-binary').innerText()).includes('application/octet-stream'));
  await page.locator('[data-skill-file-path="references/guide.md"]').click();
  await page.waitForSelector('.skill-md-editor-host iframe');
  const dirtyFrame = page.frameLocator('.skill-md-editor-host iframe');
  await dirtyFrame.locator('h1').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Shift+End');
  await page.keyboard.type('Unsaved close test');
  await page.waitForFunction(() => document.querySelector('#skillMdSaveBtn')?.disabled === false);
  page.once('dialog', dialog => { void dialog.dismiss(); });
  await page.locator('[data-skill-file-path="references/deep/nested.json"]').click();
  await page.waitForTimeout(250);
  assert('switching files can be cancelled without losing unsaved edits', (await page.locator('#skillBrowserFilePath').innerText()) === 'references/guide.md');
  page.once('dialog', dialog => { void dialog.dismiss(); });
  await page.locator('.skill-files-modal [data-close]').first().click();
  await page.waitForTimeout(250);
  assert('closing with unsaved changes can be cancelled', await page.locator('.skill-files-modal').count() === 1);
  page.once('dialog', dialog => { void dialog.accept(); });
  await page.locator('.skill-files-modal [data-close]').first().click();
  await page.waitForSelector('.skill-files-modal', { state: 'detached' });
  const projectSkillItem = page.locator('#skillsPanel .skill-item[data-skill-name="project-demo"]');
  await projectSkillItem.click({ button: 'right' });
  await page.locator('[data-skill-delete]').waitFor();
  await page.screenshot({ path: path.join(root, 'plan', 'acceptance', 'hcanvas', 'skills-delete-context-menu.png') });
  page.once('dialog', dialog => { void dialog.accept(); });
  await page.locator('[data-skill-delete]').click();
  await page.waitForFunction(() => document.querySelectorAll('#skillsPanel .skill-item').length === 2);
  const skillsAfterDelete = await api('/api/skills');
  assert('right-click deletes a skill directory and refreshes the list', skillsAfterDelete.status === 200 && skillsAfterDelete.body.counts.total === 2 && (await readFile(path.join(project, '.agents', 'skills', 'project-demo', 'SKILL.md'), 'utf8').then(() => false).catch(() => true)), JSON.stringify(skillsAfterDelete.body.counts));
  assert('the other global and project scopes remain intact', skillsAfterDelete.body.counts.global === 2 && skillsAfterDelete.body.counts.project === 0, JSON.stringify(skillsAfterDelete.body.counts));
  assert('closing the file browser leaves the remaining Skills list intact', await page.locator('#skillsPanel .skill-item').count() === 2);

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
