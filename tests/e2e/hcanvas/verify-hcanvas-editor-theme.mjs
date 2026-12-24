import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const tmp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-editor-theme-'));
const project = path.join(tmp, 'project');
const workspace = path.join(project, '.hcanvas');
const configHome = path.join(tmp, 'config');
await mkdir(workspace, { recursive: true });
await writeFile(path.join(project, 'sample.json'), JSON.stringify({ name: 'demo', enabled: true, count: 42 }, null, 2));
await writeFile(path.join(project, 'second.json'), JSON.stringify({ title: 'second', enabled: false, count: 7 }, null, 2));
await writeFile(path.join(project, 'third.json'), JSON.stringify({ title: 'third', enabled: true }, null, 2));
await writeFile(path.join(project, 'note.md'), '# Theme note\n\nMarkdown **content** and `code`.\n');
await writeFile(path.join(project, 'notebook.hnb.md'), ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Theme notebook', '', '```python hc-cell=cell_theme exec', 'value = 42', 'print(value)', '```', ''].join('\n'));

const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', '0'], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: configHome, HCANVAS_HOME: path.join(tmp, 'home'), HADAMARD_HOME: path.join(tmp, 'home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(output)), 20_000);
  server.stdout.on('data', chunk => {
    output += String(chunk);
    for (const line of output.split(/\r?\n/)) {
      try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* wait */ }
    }
  });
  server.stderr.on('data', chunk => { output += String(chunk); });
  server.once('error', reject);
});
const base = String(info.url).replace(/\/$/, '');
let browser;
const results = [];
function assert(name, condition, detail = '') {
  results.push({ name, condition: Boolean(condition), detail });
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}
try {
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE, path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe')].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const page = await browser.newPage({ viewport: { width: 1500, height: 960 } });
  page.setDefaultTimeout(20_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    window.hcanvasDesktop = {
      openProjectHub: async () => { document.getElementById('projectHub')?.classList.remove('hidden'); },
    };
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(1000);

  async function openFile(name) {
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    const rootName = page.locator('.file-tree-root-name').first();
    const children = page.locator('.file-tree-children').first();
    if (await children.evaluate(element => element.classList.contains('hidden'))) await rootName.click();
    await page.locator('.file-tree-node', { hasText: name }).first().click();
    await page.waitForTimeout(350);
  }
  async function chooseAppearance(id) {
    await page.evaluate(() => { window.hcanvasDesktop = undefined; history.pushState({}, '', '?hub=1'); });
    await page.locator('#projectMenuBtn').click();
    await page.locator('#hubSettingsBtn').click();
    await page.locator('.settings-modal').waitFor();
    await page.locator('[data-appearance="' + id + '"]').click();
    await page.waitForFunction(value => document.documentElement.dataset.hcanvasTheme === value && !document.querySelector('[data-appearance="' + value + '"')?.disabled, id);
    await page.locator('.settings-modal [data-close]').first().click();
    await page.evaluate(() => document.getElementById('projectHub')?.classList.add('hidden'));
    await page.waitForTimeout(150);
  }
  async function editorColors() {
    return page.evaluate(() => {
      const editors = [...document.querySelectorAll('.file-editor-host .cm-editor')];
      const active = editors.find(editor => editor.offsetParent !== null) || editors[editors.length - 1];
      const token = active ? [...active.querySelectorAll('.cm-line span')].find(span => /^(?:true|false)$/.test(span.textContent || '') || /"(?:name|title|enabled)"/.test(span.textContent || '')) : null;
      return {
        count: editors.length,
        backgrounds: editors.map(editor => getComputedStyle(editor).backgroundColor),
        tokenColor: token ? getComputedStyle(token).color : null,
        tokenText: token?.textContent || null,
      };
    });
  }

  await openFile('sample.json');
  await openFile('second.json');
  const initial = await editorColors();
  assert('two CodeMirror instances stay mounted across file tabs', initial.count >= 2 && initial.tokenColor, JSON.stringify(initial));
  const initialBackground = initial.backgrounds[initial.backgrounds.length - 1];

  await openFile('note.md');
  await page.waitForSelector('.file-surface:not(.hidden) iframe');
  await chooseAppearance('midnight');
  const dark = await editorColors();
  assert('all existing editors switch to midnight background', dark.backgrounds.every(color => color === 'rgb(24, 28, 37)'), JSON.stringify(dark));
  assert('midnight syntax highlighting is not the previous fixed palette', dark.tokenColor && dark.tokenColor !== initial.tokenColor, JSON.stringify({ before: initial.tokenColor, after: dark.tokenColor }));
  const frameTheme = await page.locator('.file-surface:not(.hidden) iframe').evaluate(frame => ({
    theme: frame.contentDocument?.documentElement.dataset.hcanvasTheme || '',
    codeBackground: getComputedStyle(frame.contentDocument.documentElement).getPropertyValue('--notebook-code-bg').trim(),
  }));
  assert('same-origin rich Markdown iframe follows appearance', frameTheme.theme === 'midnight' && frameTheme.codeBackground === '#181c25', JSON.stringify(frameTheme));
  const labelContrast = await page.evaluate(() => {
    const style = getComputedStyle(document.querySelector('.page-info strong'));
    const root = getComputedStyle(document.documentElement);
    return { color: style.color, expected: root.getPropertyValue('--ink').trim() };
  });
  assert('dark page labels explicitly use theme ink', labelContrast.color === 'rgb(237, 240, 247)', JSON.stringify(labelContrast));

  await openFile('notebook.hnb.md');
  await page.waitForSelector('.nb-code-input .cm-editor');
  const notebookDark = await page.locator('.nb-code-input .cm-editor').evaluate(editor => ({
    background: getComputedStyle(editor).backgroundColor,
    text: getComputedStyle(editor).color,
  }));
  assert('Notebook editor uses midnight code surface', notebookDark.background === 'rgb(24, 28, 37)', JSON.stringify(notebookDark));
  await page.screenshot({ path: 'plan/acceptance/hcanvas/editor-theme-midnight.png' });

  await chooseAppearance('warm');
  const warmNotebook = await page.locator('.nb-code-input .cm-editor').evaluate(editor => getComputedStyle(editor).backgroundColor);
  assert('open Notebook editor switches back to a light surface', warmNotebook === 'rgb(247, 244, 236)', warmNotebook);
  await openFile('third.json');
  const warm = await editorColors();
  assert('new and existing editors both use the selected light theme', warm.backgrounds.every(color => color === initialBackground), JSON.stringify({ initialBackground, warm }));
  const presetBackground = await page.evaluate(() => { const node = document.createElement('span'); node.className = 'svg-preset-thumb'; document.body.appendChild(node); const color = getComputedStyle(node).backgroundColor; node.remove(); return color; });
  assert('SVG preset thumbnails keep a readable neutral background', presetBackground === 'rgb(255, 255, 255)', presetBackground);
  await page.screenshot({ path: 'plan/acceptance/hcanvas/editor-theme-warm.png' });
  assert('no browser page errors during live theme changes', errors.length === 0, errors.join('; '));
  console.log(JSON.stringify({ ok: true, checks: results.length }));
} finally {
  await browser?.close().catch(() => undefined);
  server.kill();
  await new Promise(resolve => setTimeout(resolve, 500));
  await rm(tmp, { recursive: true, force: true });
}
