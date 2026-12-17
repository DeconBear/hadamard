import { spawn } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_NOTEBOOK_E2E_PORT || 46770);
const timeout = 30_000;
let browser;
let server;

function assert(name, condition, detail = '') {
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
  console.log('PASS ' + name);
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-notebook-interactions-'));
  try {
    await mkdir(path.join(workspace, 'extensions'), { recursive: true });
    await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
    const fence = String.fromCharCode(96).repeat(3);
    const source = ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Interaction notebook', '', 'Energy: $E=mc^2$', '', fence + 'python exec', 'a = 1\nprint(a)', fence, '', fence + 'python exec', 'b = 2\nprint(b)', fence, '', '## Outline tail', '', 'Outline scroll paragraph.\n\n'.repeat(12)].join('\n');
    await writeFile(path.join(workspace, 'interaction.hnb.md'), source, 'utf8');
    const layoutSource = ['# Layout', '', 'First **bold** paragraph.', '', 'Second paragraph.', '', 'Third paragraph.', '', fence + 'python exec', 'print("layout")', fence, ''].join('\n');
    await writeFile(path.join(workspace, 'layout.hnb.md'), layoutSource, 'utf8');
    const saveSource = ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Save notebook', '', fence + 'python exec', 'x = 1\nprint(x)', fence, ''].join('\n');
    await writeFile(path.join(workspace, 'save.hnb.md'), saveSource, 'utf8');
    const switchSource = ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Switch notebook', '', 'Original body.', ''].join('\n');
    await writeFile(path.join(workspace, 'switch.hnb.md'), switchSource, 'utf8');
    const retrySource = ['---', 'hcanvas: notebook', 'kernel: python', '---', '', '# Retry notebook', '', 'Original retry body.', ''].join('\n');
    await writeFile(path.join(workspace, 'retry.hnb.md'), retrySource, 'utf8');
    await writeFile(path.join(workspace, 'legacy.ipynb'), JSON.stringify({ nbformat: 4, cells: [] }), 'utf8');
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root, env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let output = '';
    const info = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Server startup timed out')), 20_000);
      server.stdout.on('data', chunk => {
        output += String(chunk);
        for (const line of output.split(/\r?\n/)) {
          try {
            const value = JSON.parse(line);
            if (value.url && value.token) { clearTimeout(timer); resolve(value); return; }
          } catch { /* wait for startup JSON */ }
        }
      });
      server.once('error', reject);
      server.once('exit', code => { clearTimeout(timer); reject(new Error('Server exited ' + code)); });
    });
    const base = info.url.replace(/\/$/, '');
    const api = async (pathname, init = {}) => {
      const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
      return { status: response.status, body: await response.json() };
    };
    assert('workspace trust', (await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trust: 'trusted' }) })).status === 200);
    assert('kernel trust', (await api('/api/extensions/trust', { method: 'POST', body: JSON.stringify({ id: 'com.hadamard.examples.python-kernel', trusted: true }) })).status === 200);

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultTimeout(timeout);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    if (process.env.HCANVAS_E2E_DEBUG) {
      page.on('response', async response => {
        if (!response.url().includes('/api/kernels/')) return;
        console.log('KERNEL HTTP', response.request().method(), response.url(), response.status(), await response.text().catch(() => ''));
      });
      page.on('console', message => { if (message.type() === 'error') console.log('BROWSER', message.text()); });
    }
    await page.goto(base, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1000);
    await page.locator('[data-sidebar-target="files"]').click();
    await page.locator('#refreshFilesBtn').click();
    await page.locator('.file-tree-root-name').first().click();
    await page.locator('.file-tree-node', { hasText: 'interaction.hnb.md' }).first().click();
    await page.waitForSelector('.workspace-view-surface:not(.hidden) .nb-code');
    assert('two native code cells', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 2);
    assert('bottom Add a cell control is removed', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-end-add], .nb-end-add').count() === 0);
    assert('Notebook toolbar groups run and session controls', await page.locator('.workspace-view-surface:not(.hidden) .nb-run-group [data-nb-runall], .nb-run-group [data-nb-run-scope], .nb-session-group [data-nb-restart], .nb-session-group [data-nb-tasks]').count() === 4);
    assert('Notebook toolbar omits the SVG insertion button', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-diagram]').count() === 0);
    assert('Run all and Stop all share one idle main button', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall][data-running="false"]').getAttribute('aria-label') !== 'Stop all executions' && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-stop]').count() === 0 && (await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').textContent()).includes('Run all'));
    const toolbarRows = await page.locator('.workspace-view-surface:not(.hidden) .nb-toolbar').evaluate(element => {
      const title = element.querySelector('.nb-toolbar-heading').getBoundingClientRect();
      const actions = element.querySelector('.nb-actions').getBoundingClientRect();
      const exportButton = element.querySelector('[data-nb-export]');
      return { separateRows: actions.top >= title.bottom, exportInHeading: Boolean(exportButton.closest('.nb-toolbar-heading')) };
    });
    assert('Notebook toolbar separates title/status and action rows', toolbarRows.separateRows && toolbarRows.exportInHeading, JSON.stringify(toolbarRows));
    assert('Tasks button uses an icon and hides its empty count badge', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-tasks] svg').isVisible() && !(await page.locator('.workspace-view-surface:not(.hidden) [data-nb-task-count]').isVisible()) && (await page.locator('.workspace-view-surface:not(.hidden) [data-nb-task-count]').textContent()) === '');
    assert('variable dock starts collapsed without toolbar variable or global kernel controls', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-body]').evaluate(element => element.classList.contains('hidden')) && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variables], [data-nb-default-kernel]').count() === 0);
    assert('Notebook outline starts as a compact collapsed rail', await page.locator('.workspace-view-surface:not(.hidden) .nb-outline.collapsed').count() === 1);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-outline-toggle]').click();
    await page.waitForTimeout(200);
    assert('Notebook outline expands to all headings', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-heading]').count() === 2 && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-outline-toggle]').getAttribute('aria-expanded') === 'true');
    const outlineStyle = await page.locator('.workspace-view-surface:not(.hidden) .nb-outline').evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const offenders = [...element.querySelectorAll('*')].map(child => ({ tag: child.tagName, class: child.className, left: Math.round(child.getBoundingClientRect().left - bounds.left), right: Math.round(child.getBoundingClientRect().right - bounds.right), width: child.getBoundingClientRect().width })).filter(child => child.left < -1 || child.right > 1);
      return { overflow: element.scrollWidth - element.clientWidth, shadow: getComputedStyle(element).boxShadow, bodyOverflow: (element.querySelector('.nb-outline-body').scrollWidth - element.querySelector('.nb-outline-body').clientWidth), offenders };
    });
    assert('outline has no card shadow or horizontal overflow', outlineStyle.overflow <= 1 && outlineStyle.bodyOverflow <= 1 && outlineStyle.shadow === 'none', JSON.stringify(outlineStyle));
    const outlineBeforeScroll = await page.locator('.workspace-view-surface:not(.hidden) .nb-outline').boundingBox();
    await page.locator('.notebook-view').evaluate(element => { element.scrollTop = 200; });
    const scrollState = await page.locator('.workspace-view-surface:not(.hidden) .nb-shell').evaluate(shell => ({ host: shell.closest('.notebook-host').scrollTop, view: shell.querySelector('.notebook-view').scrollTop }));
    const outlineAfterScroll = await page.locator('.workspace-view-surface:not(.hidden) .nb-outline').boundingBox();
    assert('Notebook body scrolls independently of its host and fixed outline', scrollState.host === 0 && scrollState.view > 0 && outlineBeforeScroll && outlineAfterScroll && Math.abs(outlineBeforeScroll.y - outlineAfterScroll.y) < 1, JSON.stringify({ scrollState, outlineBeforeScroll, outlineAfterScroll }));
    await page.locator('.notebook-view').evaluate(element => { element.scrollTop = 0; });
    const toolbarStyle = await page.locator('.workspace-view-surface:not(.hidden) .nb-toolbar').evaluate(element => ({ background: getComputedStyle(element).backgroundColor, blur: getComputedStyle(element).backdropFilter, height: element.getBoundingClientRect().height }));
    assert('sticky toolbar is opaque, compact and blur-free', toolbarStyle.background === 'rgb(247, 244, 236)' && toolbarStyle.blur === 'none' && toolbarStyle.height <= 140, JSON.stringify(toolbarStyle));
    const toolbarSurface = await page.locator('.workspace-view-surface:not(.hidden) .nb-toolbar').evaluate(element => {
      const view = element.closest('.notebook-view');
      const host = element.closest('.notebook-host');
      const tab = document.querySelector('.workspace-tab.active');
      const toolbarBounds = element.getBoundingClientRect();
      const viewBounds = view.getBoundingClientRect();
      return {
        toolbar: getComputedStyle(element).backgroundColor,
        host: getComputedStyle(host).backgroundColor,
        tab: getComputedStyle(tab).backgroundColor,
        shadow: getComputedStyle(element).boxShadow,
        left: Math.round(toolbarBounds.left - viewBounds.left),
        right: Math.round(toolbarBounds.right - viewBounds.right),
      };
    });
    assert('Notebook tab, toolbar and canvas share a continuous surface', toolbarSurface.toolbar === toolbarSurface.host && toolbarSurface.toolbar === toolbarSurface.tab && toolbarSurface.shadow === 'none' && Math.abs(toolbarSurface.left) <= 1 && Math.abs(toolbarSurface.right) <= 1, JSON.stringify(toolbarSurface));
    const actionLayout = await page.locator('.workspace-view-surface:not(.hidden) .nb-actions').evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const selectors = ['[data-nb-runall]', '[data-nb-run-options] > summary', '[data-nb-restart]', '[data-nb-tasks]'];
      const clipped = selectors.filter(selector => {
        const rect = element.querySelector(selector).getBoundingClientRect();
        return rect.width === 0 || rect.left < bounds.left - 1 || rect.right > Math.min(bounds.right, window.innerWidth) + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1;
      });
      return { overflow: element.scrollWidth - element.clientWidth, clipped };
    });
    assert('expanded outline leaves all Notebook actions visible without horizontal scrolling', actionLayout.overflow <= 1 && actionLayout.clipped.length === 0, JSON.stringify(actionLayout));
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-heading="1"]').click();
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) .nb-markdown-body h2')?.classList.contains('nb-heading-target'));
    assert('outline click navigates to the matching heading', true);
    assert('outline marks the active heading', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-heading="1"]').getAttribute('aria-current') === 'location');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-outline-toggle]').click();
    assert('outline collapses after navigation', await page.locator('.workspace-view-surface:not(.hidden) .nb-outline.collapsed').count() === 1);

    const firstEditor = page.locator('.workspace-view-surface:not(.hidden) .nb-code-input').first();
    await firstEditor.evaluate(element => { element.dataset.nbKeep = 'preserved'; });
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    assert('insert preserves existing editor DOM', await firstEditor.evaluate(element => element.dataset.nbKeep) === 'preserved');
    assert('insert adds a cell', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 3);
    const insertedEditor = page.locator('.workspace-view-surface:not(.hidden) .nb-code').nth(2).locator('.cm-content');
    await insertedEditor.waitFor();
    assert('insert focuses the new code editor without Enter', await insertedEditor.evaluate(element => element === document.activeElement));

    const ids = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell));
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code-input .cm-content').first().press('Shift+Enter');
    await page.waitForFunction(expected => document.querySelector('.workspace-view-surface:not(.hidden) .nb-cell-active')?.dataset.nbCell === expected && document.querySelector('.workspace-view-surface:not(.hidden) .nb-output')?.textContent?.includes('1'), ids[1]);
    assert('Shift+Enter runs and advances', true);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code').nth(1).locator('.cm-content').press('Control+Enter');
    await page.waitForFunction(expected => document.querySelector('.workspace-view-surface:not(.hidden) .nb-cell-active')?.dataset.nbCell === expected && document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-output')[1]?.textContent?.includes('2'), ids[1]);
    assert('Ctrl+Enter runs in place', true);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code').nth(1).locator('.cm-content').press('Alt+Enter');
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-code').length === 4);
    assert('Alt+Enter runs and inserts', true);

    await page.keyboard.press('Escape');
    await page.keyboard.press('a');
    assert('A inserts above', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 5);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code').first().locator('.nb-cell-head').click();
    await page.keyboard.press('b');
    await page.waitForTimeout(200);
    const countAfterB = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count();
    assert('B inserts below', countAfterB === 6, 'count=' + countAfterB + ' activeText=' + await page.locator('.workspace-view-surface:not(.hidden) .nb-cell-active').innerText());
    await page.keyboard.press('Escape');
    await page.keyboard.press('d');
    await page.keyboard.press('d');
    assert('DD deletes the selected cell', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 5);
    await page.keyboard.press('z');
    const countAfterUndo = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count();
    assert('Z restores the deleted cell', countAfterUndo === 6, 'count=' + countAfterUndo + ' active=' + await page.locator('.workspace-view-surface:not(.hidden) .nb-cell-active').getAttribute('data-nb-cell'));

    const heads = page.locator('.workspace-view-surface:not(.hidden) .nb-code .nb-cell-head');
    await heads.nth(0).click();
    await heads.nth(1).click({ modifiers: ['Control'] });
    assert('Ctrl click selects multiple cells', await page.locator('.workspace-view-surface:not(.hidden) .nb-cell-selected').count() === 2);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-options] > summary').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-selected]').click();
    await page.waitForTimeout(500);
    await page.waitForFunction(() => !document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-cell-status][data-tone="running"], [data-nb-cell-status][data-tone="queued"]'));
    assert('Run selected executes selected cells', true);

    const firstCode = page.locator('.workspace-view-surface:not(.hidden) .nb-code').first();
    await firstCode.locator('[data-nb-toggle-code]').click();
    assert('code collapse toggles', (await firstCode.getAttribute('class')).includes('nb-code-hidden') && await firstCode.locator('[data-nb-toggle-code]').getAttribute('aria-expanded') === 'false');
    await firstCode.locator('[data-nb-toggle-output]').click();
    assert('output collapse toggles', (await firstCode.getAttribute('class')).includes('nb-output-hidden'));
    await firstCode.locator('[data-nb-toggle-code]').click();
    assert('every code block exposes an always-visible collapse control', await page.locator('.workspace-view-surface:not(.hidden) .nb-code [data-nb-toggle-code]').count() === await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() && await page.locator('.workspace-view-surface:not(.hidden) .nb-code [data-nb-toggle-code]').evaluateAll(buttons => buttons.every(button => getComputedStyle(button).display !== 'none' && getComputedStyle(button).visibility !== 'hidden')));

    const beforeDrag = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell));
    const dragHandle = page.locator('.workspace-view-surface:not(.hidden) .nb-code').first().locator('[data-nb-drag]');
    const dragTarget = page.locator('.workspace-view-surface:not(.hidden) .nb-code').nth(1);
    await dragHandle.scrollIntoViewIfNeeded();
    await dragTarget.scrollIntoViewIfNeeded();
    const sourceBox = await dragHandle.boundingBox();
    const targetBox = await dragTarget.boundingBox();
    if (!sourceBox || !targetBox) throw new Error('drag bounds unavailable');
    const sourceX = sourceBox.x + sourceBox.width / 2;
    const sourceY = sourceBox.y + sourceBox.height / 2;
    await page.mouse.move(sourceX, sourceY);
    await page.mouse.down();
    await page.mouse.move(sourceX + 8, sourceY + 4, { steps: 3 });
    await page.waitForTimeout(60);
    await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
    await page.mouse.up();
    const afterDrag = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell));
    assert('drag reorders cells', beforeDrag[0] === afterDrag[1], JSON.stringify({ beforeDrag, afterDrag }));
    assert('drag preserves editor instances', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-keep="preserved"]').count() === 1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('z');
    const afterUndo = await page.locator('.workspace-view-surface:not(.hidden) .nb-code').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell));
    assert('undo restores drag order', JSON.stringify(afterUndo) === JSON.stringify(beforeDrag), JSON.stringify({ beforeDrag, afterUndo }));

    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body .hc-math').click();
    assert('formula click selects without editing', await page.locator('.nb-formula-popover').count() === 0 && await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body .hc-math-selected').count() === 1);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body .hc-math').dblclick();
    await page.locator('[data-formula-symbolic]').click();
    const symbolicCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code', { hasText: 'import sympy as sp' }).first();
    assert('symbolic formula generates real SymPy code', await symbolicCell.count() === 1);
    await symbolicCell.locator('.cm-content').press('Control+Enter');
    await page.waitForFunction(() => [...document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-output')].some(element => /(?:c\*\*2(?:\.0)?\*m|m\*c\*\*2)/u.test(element.textContent || '')));
    const symbolicText = await symbolicCell.locator('.nb-output').innerText();
    const symbolicSource = await symbolicCell.locator('.cm-content').innerText();
    assert('symbolic code executes in Python', /(?:c\*\*2(?:\.0)?\*m|m\*c\*\*2)/u.test(symbolicText), symbolicText + '\nSOURCE:\n' + symbolicSource);

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const parameterCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await parameterCell.locator('.cm-content').fill('distance = hc_get("distance", 2)\ndoubled = distance * 2\nhc_set("distance", distance)\nhc_set("doubled", doubled)\nprint(doubled)');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-popout]').click();
    assert('variable dock pops out as a floating topmost window', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-panel]').evaluate(element => element.classList.contains('floating') && getComputedStyle(element).position === 'fixed') && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-body]').evaluate(element => !element.classList.contains('hidden')));
    const variablePanel = page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-panel]');
    const variableBeforeDrag = await variablePanel.boundingBox();
    const variableBar = await page.locator('.workspace-view-surface:not(.hidden) .nb-variable-summary').boundingBox();
    if (!variableBeforeDrag || !variableBar) throw new Error('Variable panel drag bounds are unavailable');
    await page.mouse.move(variableBar.x + 45, variableBar.y + variableBar.height / 2);
    await page.mouse.down();
    await page.mouse.move(variableBar.x - 75, variableBar.y + variableBar.height / 2 + 70, { steps: 5 });
    await page.mouse.up();
    const variableAfterDrag = await variablePanel.boundingBox();
    assert('floating variable panel moves with mouse drag', Boolean(variableAfterDrag && variableAfterDrag.x < variableBeforeDrag.x - 60 && variableAfterDrag.y > variableBeforeDrag.y + 40), JSON.stringify({ variableBeforeDrag, variableAfterDrag }));
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-popout]').click();
    assert('variable dock returns inline without collapsing', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-panel]').evaluate(element => !element.classList.contains('floating')) && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').getAttribute('aria-expanded') === 'true');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-new-name]').fill('distance');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-new-value]').fill('2');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-add]').click();
    assert('variable panel has no numeric sliders', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-range]').count() === 0);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();
    await parameterCell.locator('.cm-content').press('Control+Enter');
    await parameterCell.locator('.nb-output').filter({ hasText: '4' }).waitFor();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();
    const initialInput = page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-row="distance"] [data-nb-variable-value]');
    const currentText = name => page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-row="' + name + '"] [data-nb-variable-current]').textContent();
    assert('initial and current values are separate after execution', await initialInput.inputValue() === '2' && await currentText('distance') === '2' && await currentText('doubled') === '4');
    await initialInput.fill('4');
    await initialInput.press('Tab');
    assert('editing an initial value does not change current values', await currentText('distance') === '2' && await currentText('doubled') === '4');
    const parameterId = await parameterCell.getAttribute('data-nb-cell');
    const beforeAffectedCount = Number((await parameterCell.locator('[data-nb-execution-count]').innerText()).replace(/\D/g, '')) || 0;
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-options] > summary').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-affected]').click();
    await page.waitForFunction(({ id, before }) => Number(document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-cell="' + id + '"] [data-nb-execution-count]')?.textContent?.replace(/\D/g, '')) > before, { id: parameterId, before: beforeAffectedCount });
    assert('Run affected does not auto-initialize initial values', await currentText('distance') === '2' && await currentText('doubled') === '4');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-initialize]').click();
    assert('Initialize copies initial values without running cells', await currentText('distance') === '4' && await initialInput.inputValue() === '4');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-options] > summary').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-affected]').click();
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-variable-row="doubled"] [data-nb-variable-current]')?.textContent === '8');
    assert('Run affected recomputes dependencies after initialization', true);
    const variableFile = page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-file]');
    const variableChooser = page.waitForEvent('filechooser');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-import]').click();
    await (await variableChooser).setFiles({ name: 'places.json', mimeType: 'application/json', buffer: Buffer.from('{"place":"Yangjiang","days":3}') });
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-variable-row="place"] [data-nb-variable-value]')?.value === '"Yangjiang"');
    assert('JSON variables import through the panel', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-row="days"] [data-nb-variable-value]').inputValue() === '3');
    await variableFile.setInputFiles({ name: 'travel.csv', mimeType: 'text/csv', buffer: Buffer.from('name,value\nscenic,true\ncost,680.5') });
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-variable-row="scenic"] [data-nb-variable-value]')?.value === 'true');
    assert('CSV variables import through the panel', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-row="cost"] [data-nb-variable-value]').inputValue() === '680.5');
    const variablesDownload = page.waitForEvent('download');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-export]').click();
    assert('variables export downloads JSON', (await variablesDownload).suggestedFilename().endsWith('-variables.json'));
    await page.locator('.file-tree-node', { hasText: 'switch.hnb.md' }).first().click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body h1', { hasText: 'Switch notebook' }).waitFor();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first().waitFor();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' CROSS-DOC-AUTOSAVE');
    await page.locator('.file-tree-node', { hasText: 'interaction.hnb.md' }).first().click();
    await page.waitForSelector('.workspace-view-surface:not(.hidden) .nb-code');
    await page.waitForTimeout(1800);
    const switchSaved = await readFile(path.join(workspace, 'switch.hnb.md'), 'utf8');
    const interactionSaved = await readFile(path.join(workspace, 'interaction.hnb.md'), 'utf8');
    assert('switching documents flushes the old notebook file', switchSaved.includes('CROSS-DOC-AUTOSAVE'), switchSaved.slice(0, 200));
    assert('switching documents does not write into the new notebook file', !interactionSaved.includes('CROSS-DOC-AUTOSAVE'), interactionSaved.slice(0, 200));
    await page.locator('.file-tree-node', { hasText: 'retry.hnb.md' }).first().click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body h1', { hasText: 'Retry notebook' }).waitFor();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first().waitFor();
    let failedWrite = false;
    await page.route('**/api/files/write', async route => {
      if (!failedWrite) { failedWrite = true; await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'simulated disk failure' }) }); return; }
      await route.continue();
    });
    const retryBody = page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first();
    await retryBody.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' RETRY-BEFORE');
    await page.waitForTimeout(1500);
    const afterFailure = await readFile(path.join(workspace, 'retry.hnb.md'), 'utf8');
    assert('failed notebook save does not claim the edit reached disk', !afterFailure.includes('RETRY-BEFORE'), afterFailure.slice(0, 200));
    await page.unroute('**/api/files/write');
    await retryBody.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' RETRY-AFTER');
    await page.waitForTimeout(1800);
    const afterRetry = await readFile(path.join(workspace, 'retry.hnb.md'), 'utf8');
    assert('notebook save retries successfully after a transient failure', afterRetry.includes('RETRY-BEFORE') && afterRetry.includes('RETRY-AFTER'), afterRetry.slice(0, 300));

    await page.locator('.file-tree-node', { hasText: 'retry.hnb.md' }).first().click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body h1', { hasText: 'Retry notebook' }).waitFor();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first().waitFor();
    const secondContext = await browser.newContext({ storageState: await page.context().storageState() });
    const secondWindow = await secondContext.newPage();
    secondWindow.setDefaultTimeout(timeout);
    await secondWindow.goto(base, { waitUntil: 'domcontentloaded' });
    await secondWindow.locator('[data-sidebar-target="files"]').click();
    await secondWindow.locator('#refreshFilesBtn').click();
    await secondWindow.locator('.file-tree-root-name').first().click();
    await secondWindow.locator('.file-tree-node', { hasText: 'retry.hnb.md' }).first().click();
    await secondWindow.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body h1', { hasText: 'Retry notebook' }).waitFor();
    await secondWindow.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first().waitFor();
    const firstWindowBody = page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first();
    await firstWindowBody.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' MULTI-WINDOW-A');
    await page.waitForTimeout(1600);
    const secondWindowBody = secondWindow.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').first();
    await secondWindowBody.click();
    await secondWindow.keyboard.press('Control+End');
    await secondWindow.keyboard.type(' MULTI-WINDOW-B');
    await secondWindow.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) .nb-markdown-body')?.textContent?.includes('MULTI-WINDOW-B'));
    await secondWindow.locator('.file-conflict-banner, .notebook-save-conflict').first().waitFor({ timeout: 15000 }).catch(() => undefined);
    const secondConflict = await secondWindow.locator('.file-conflict-banner, .notebook-save-conflict').count();
    assert('a second window gets a conflict instead of silently overwriting', secondConflict > 0);
    await secondContext.close();
    await page.locator('.file-tree-node', { hasText: 'interaction.hnb.md' }).first().click();
    await page.waitForSelector('.workspace-view-surface:not(.hidden) .nb-code');
    await page.waitForTimeout(300);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body .hc-math').dblclick();
    await page.locator('.nb-formula-popover textarea').fill('distance * 2');
    await page.locator('[data-nb-formula-symbol="distance"]').click();
    assert('formula variable opens its panel row', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').getAttribute('aria-expanded') === 'true' && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-row="distance"] [data-nb-variable-value]').inputValue() === '4');
    await page.locator('[data-formula-cancel]').click();
    await initialInput.fill('6');
    await initialInput.press('Tab');
    assert('Run all has not initialized before it is clicked', await currentText('distance') === '4');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').click();
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-runall]')?.dataset.running === 'false', undefined, { timeout: 60000 });
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();
    assert('Run all initializes before executing cells', await currentText('distance') === '6' && await currentText('doubled') === '12');
    const firstExecutionCount = Number((await page.locator('.workspace-view-surface:not(.hidden) [data-nb-execution-count]').first().innerText()).replace(/\D/g, '') || '0');
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code .cm-content').first().press('Control+Shift+Enter');
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-runall]')?.dataset.running === 'false', undefined, { timeout: 60000 });
    const nextExecutionCount = Number((await page.locator('.workspace-view-surface:not(.hidden) [data-nb-execution-count]').first().innerText()).replace(/\D/g, '') || '0');
    assert('Ctrl+Shift+Enter runs the whole Notebook', nextExecutionCount > firstExecutionCount, firstExecutionCount + ' -> ' + nextExecutionCount);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-variable-expand]').click();

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const tableCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await tableCell.locator('.cm-content').fill('hc_display({"application/json": [{"name": "A", "value": 1}, {"name": "B", "value": 2}]})');
    await tableCell.locator('.cm-content').press('Control+Enter');
    await tableCell.locator('.hc-data-table').waitFor();
    assert('JSON array renders native table', await tableCell.locator('.hc-data-table tbody tr').count() === 2);
    const csvDownload = page.waitForEvent('download');
    await tableCell.locator('[data-hc-table-download]').click();
    const csv = await csvDownload;
    assert('table downloads CSV', csv.suggestedFilename().endsWith('.csv'));

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const completionCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await completionCell.locator('.cm-content').fill('pri');
    await completionCell.locator('.cm-content').press('Control+Space');
    await page.waitForSelector('.cm-tooltip-autocomplete');
    assert('kernel completion appears in editor', (await page.locator('.cm-tooltip-autocomplete').innerText()).includes('print'));
    await page.keyboard.press('Tab');
    assert('Tab accepts the kernel completion', (await completionCell.locator('.cm-content').innerText()).includes('print'), JSON.stringify(await completionCell.locator('.cm-content').innerText()));
    await completionCell.locator('.cm-content').fill('print');
    await completionCell.locator('.cm-line').hover({ position: { x: 55, y: 10 } });
    await page.locator('.cm-notebook-doc').waitFor();
    assert('kernel documentation appears on hover', /print/i.test(await page.locator('.cm-notebook-doc').innerText()));
    await page.keyboard.press('Escape');

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const stoppedCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await stoppedCell.locator('.cm-content').fill('import time\ntime.sleep(30)\nprint("should not finish")');
    await stoppedCell.locator('.cm-content').press('Control+Enter');
    await stoppedCell.locator('[data-nb-cell-status][data-tone="running"]').waitFor();
    await page.waitForFunction(() => { const button = document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-runall]'); return button?.dataset.running === 'true' && button.textContent?.includes('Stop all'); });
    assert('single-cell execution switches the main button to Stop all', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-stop]').count() === 0 && (await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').getAttribute('aria-label')) === 'Stop all executions');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-tasks]').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-task-stop]').first().click();
    await stoppedCell.locator('[data-nb-cell-status]').filter({ hasText: /cancelled|aborted/iu }).waitFor();
    await page.waitForFunction(() => { const button = document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-runall]'); return button?.dataset.running === 'false' && button.textContent?.includes('Run all'); });
    assert('execution center stops a real task and restores the main button', true);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-clear-tasks]').click();
    assert('completed tasks can be cleared', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-task-id]').count() === 0);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-tasks]').click();

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').click();
    await stoppedCell.locator('[data-nb-cell-status][data-tone="running"]').waitFor({ timeout: 15000 });
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall][data-running="true"]').click();
    await stoppedCell.locator('[data-nb-cell-status]').filter({ hasText: /cancelled|aborted/iu }).waitFor();
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-runall]')?.dataset.running === 'false');
    assert('the same main button stops Run all and returns to its idle state', (await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').textContent()).includes('Run all'));

    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const backgroundCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await backgroundCell.locator('.cm-content').fill('import time\ntime.sleep(1)\nprint("background")');
    await backgroundCell.locator('.cm-content').press('Control+Enter');
    await page.locator('.workspace-tab.view-tab.active .tab-close').click();
    await page.waitForTimeout(1700);
    await page.locator('.file-tree-node', { hasText: 'interaction.hnb.md' }).first().click();
    await page.waitForFunction(
      () => [...document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-output')].some(element => element.textContent?.includes('background')),
    );
    assert('background task replays after reopening', true);

    await page.locator('.file-tree-node', { hasText: 'layout.hnb.md' }).first().click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-title strong', { hasText: 'layout.hnb.md' }).waitFor();
    const layoutCode = page.locator('.workspace-view-surface:not(.hidden) .nb-code');
    const layoutView = page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]');
    await layoutView.click();
    await page.keyboard.press('Escape');
    assert('selected Markdown has no visible cell chrome in continuous document mode', await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown').evaluate(element => getComputedStyle(element).outlineStyle === 'none' && getComputedStyle(element.querySelector('.nb-markdown-rail')).display === 'none' && getComputedStyle(element.querySelector('.nb-markdown-hover-actions')).display === 'none'));
    const layoutCodeId = await layoutCode.getAttribute('data-nb-cell');
    const originalLayoutSource = await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown').getAttribute('data-nb-rendered-source');
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code-input').evaluate(element => { element.dataset.layoutKeep = 'preserved'; });
    await layoutCode.locator('[data-nb-drag]').dragTo(layoutView.locator('p').nth(1), { targetPosition: { x: 40, y: 1 } });
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-markdown').length === 2);
    const layoutOrder = await page.locator('.workspace-view-surface:not(.hidden) .nb-cell').evaluateAll(cells => cells.map(cell => cell.dataset.nbCell));
    assert('code drop splits Markdown at a paragraph boundary', layoutOrder.length === 3 && layoutOrder[1] === layoutCodeId, JSON.stringify(layoutOrder));
    const splitMarkdownText = await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body').allInnerTexts();
    assert('Markdown halves retain their paragraph content', splitMarkdownText[0].includes('First bold paragraph') && !splitMarkdownText[0].includes('Second paragraph') && splitMarkdownText[1].includes('Second paragraph') && splitMarkdownText[1].includes('Third paragraph'), JSON.stringify(splitMarkdownText));
    assert('code identity and editor instance survive Markdown splitting', await layoutCode.getAttribute('data-nb-cell') === layoutCodeId && await page.locator('.workspace-view-surface:not(.hidden) .nb-code-input').evaluate(element => element.dataset.layoutKeep) === 'preserved');
    assert('code uses continuous document styling instead of a card', await layoutCode.evaluate(element => getComputedStyle(element).borderTopWidth === '0px' && getComputedStyle(element).outlineStyle === 'none' && !element.querySelector('.nb-cell-rail')));
    await page.waitForTimeout(1000);
    const savedLayout = (await api('/api/files/read?root=root_default&path=layout.hnb.md')).body.file?.content || '';
    assert('split layout persists code between Markdown paragraphs', savedLayout.indexOf('First **bold** paragraph.') < savedLayout.indexOf('```python') && savedLayout.indexOf('```python') < savedLayout.indexOf('Second paragraph.'), savedLayout);
    await page.keyboard.press('Control+ArrowDown');
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-markdown').length === 1);
    const mergedMarkdownText = await page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]').innerText();
    assert('moving code away merges adjacent Markdown into one segment', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 1 && mergedMarkdownText.includes('First bold paragraph') && mergedMarkdownText.includes('Second paragraph') && mergedMarkdownText.includes('Third paragraph'));
    const mergedSelection = await page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]').evaluate(view => {
      const range = document.createRange();
      range.selectNodeContents(view);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return selection?.toString() || '';
    });
    assert('one native selection spans all formerly separated Markdown', mergedSelection.includes('First bold paragraph') && mergedSelection.includes('Second paragraph') && mergedSelection.includes('Third paragraph'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('z');
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-markdown').length === 2);
    assert('one undo restores the split around the moved code', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').getAttribute('data-nb-cell') === layoutCodeId);
    await page.keyboard.press('Escape');
    await page.keyboard.press('z');
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-markdown').length === 1);
    assert('a second undo restores the original Markdown and code order', await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown').getAttribute('data-nb-rendered-source') === originalLayoutSource && await page.locator('.workspace-view-surface:not(.hidden) .nb-code-input').evaluate(element => element.dataset.layoutKeep) === 'preserved');

    await layoutView.evaluate(view => { const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); view.appendChild(paragraph); view.dispatchEvent(new Event('input', { bubbles: true })); });
    await layoutView.locator('p').last().hover();
    await page.locator('.nb-block-insert-plus:not(.hidden)').click();
    const plusLayout = await page.locator('.nb-block-insert-menu:not(.hidden)').evaluate(menu => ({
      columns: getComputedStyle(menu).gridTemplateColumns.split(' ').filter(Boolean).length,
      width: menu.getBoundingClientRect().width,
      icons: menu.querySelectorAll('.nb-block-insert-icon').length,
    }));
    assert('plus menu matches the slash menu two-column icon layout', plusLayout.columns === 2 && plusLayout.icons >= 10 && plusLayout.width >= 320, JSON.stringify(plusLayout));
    await page.locator('[data-insert-kernel="python"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-code').length === 2);
    const insertedCode = page.locator('.workspace-view-surface:not(.hidden) .nb-code.nb-cell-active');
    await insertedCode.locator('.cm-content').fill('print("plus")');
    await insertedCode.locator('.cm-content').press('Control+Enter');
    await insertedCode.locator('.nb-output').filter({ hasText: 'plus' }).waitFor();
    assert('blank-line plus inserts and runs a kernel code block', true);
    await layoutView.evaluate(view => { const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); view.appendChild(paragraph); view.dispatchEvent(new Event('input', { bubbles: true })); });
    await layoutView.locator('p').last().hover();
    await page.locator('.nb-block-insert-plus:not(.hidden)').click();
    await page.locator('[data-insert-block="h2"]').click();
    await page.keyboard.type('Inserted heading');
    await layoutView.locator('h2', { hasText: 'Inserted heading' }).waitFor();
    assert('blank-line plus also inserts rich Markdown blocks', true);
    let typingView = page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]').last();
    await typingView.click();
    await typingView.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('#### Shared Markdown heading');
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body h4', { hasText: 'Shared Markdown heading' }).waitFor();
    assert('Notebook # shortcut creates a fourth-level heading', true);
    const sharedOutline = page.locator('.workspace-view-surface:not(.hidden) .nb-outline');
    if (await sharedOutline.evaluate(element => element.classList.contains('collapsed'))) {
      await page.locator('.workspace-view-surface:not(.hidden) [data-nb-outline-toggle]').click();
    }
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-heading]', { hasText: 'Shared Markdown heading' }).waitFor({ state: 'attached' });
    assert('new Markdown heading appears in the outline without saving or reload', true);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-outline-toggle]').click();
    await typingView.click();
    await typingView.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/table');
    await page.locator('.hc-slash-menu').waitFor();
    await page.keyboard.press('Enter');
    await page.locator('.workspace-view-surface:not(.hidden) .nb-markdown-body table').waitFor();
    assert('Notebook /table command inserts a table', true);
    typingView = page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]').last();
    await typingView.evaluate(view => { const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); view.appendChild(paragraph); });
    const composingParagraph = typingView.locator('p').last();
    await composingParagraph.click();
    await composingParagraph.evaluate(element => { element.textContent = '/'; element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true })); });
    assert('IME composition does not open the slash menu', await page.locator('.hc-slash-menu').count() === 0);
    await composingParagraph.evaluate(element => {
      const range = document.createRange(); range.selectNodeContents(element); range.collapse(false);
      const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
      element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: false }));
    });
    await page.locator('.hc-slash-menu').waitFor();
    assert('slash menu opens after composition completes', true);
    const slashLayout = await page.locator('.hc-slash-menu').evaluate(element => ({ columns: getComputedStyle(element).gridTemplateColumns.split(' ').length, overflow: element.scrollWidth - element.clientWidth, height: element.clientHeight, hint: Boolean(element.querySelector('.hc-slash-hint')) }));
    assert('slash menu is a compact two-column panel without horizontal overflow', slashLayout.columns === 2 && slashLayout.overflow <= 1 && slashLayout.height <= 420 && slashLayout.hint, JSON.stringify(slashLayout));
    const initialCommand = await page.locator('.hc-slash-item.active').getAttribute('data-command');
    await page.keyboard.press('ArrowRight');
    const horizontalCommand = await page.locator('.hc-slash-item.active').getAttribute('data-command');
    await page.keyboard.press('ArrowDown');
    const verticalCommand = await page.locator('.hc-slash-item.active').getAttribute('data-command');
    assert('slash menu supports spatial keyboard navigation', horizontalCommand !== initialCommand && verticalCommand !== horizontalCommand, initialCommand + ' -> ' + horizontalCommand + ' -> ' + verticalCommand);
    await page.keyboard.press('Escape');
    typingView = page.locator('.workspace-view-surface:not(.hidden) [data-nb-markdown-view]').last();
    await typingView.evaluate(view => { const paragraph = document.createElement('p'); paragraph.appendChild(document.createElement('br')); view.appendChild(paragraph); view.dispatchEvent(new Event('input', { bubbles: true })); });
    const runnableParagraph = typingView.locator('p').last();
    await runnableParagraph.click();
    await page.keyboard.type('/runnable');
    await page.locator('.hc-slash-menu').waitFor();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-code').length === 3);
    const slashCode = page.locator('.workspace-view-surface:not(.hidden) .nb-code.nb-cell-active .cm-content');
    await slashCode.waitFor();
    await page.waitForFunction(() => document.activeElement?.classList.contains('cm-content'));
    assert('Notebook /runnable command creates and focuses executable code', true);
    const runtimeBeforeSave = await api('/api/runtime');
    for (const session of runtimeBeforeSave.body.kernels || []) {
      await api('/api/kernels/' + session.sessionId, { method: 'DELETE' });
    }
    await page.waitForTimeout(500);

    await page.locator('.file-tree-node', { hasText: 'save.hnb.md' }).first().click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-title strong', { hasText: 'save.hnb.md' }).waitFor();
    await page.waitForFunction(() => document.querySelectorAll('.workspace-view-surface:not(.hidden) .nb-code').length === 1);
    assert('Markdown notebook opens for native editing', await page.locator('.workspace-view-surface:not(.hidden) .nb-code').count() === 1);
    const saveEditor = page.locator('.workspace-view-surface:not(.hidden) .nb-code-input .cm-content').first();
    await saveEditor.press('Control+A');
    await saveEditor.pressSequentially('x = 2\nprint(x)');
    await saveEditor.press('Control+Enter');
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) .nb-output')?.textContent?.includes('2')).catch(async () => {
      throw new Error('Save notebook execution failed: source=' + await saveEditor.innerText() + ' status=' + await page.locator('.workspace-view-surface:not(.hidden) [data-nb-cell-status]').allInnerTexts() + ' output=' + await page.locator('.workspace-view-surface:not(.hidden) .nb-output').allInnerTexts() + ' toasts=' + await page.locator('#toastRoot').innerText());
    });
    await page.waitForTimeout(900);
    const savedMarkdown = (await api('/api/files/read?root=root_default&path=save.hnb.md')).body.file?.content || '';
    assert('Markdown notebook saves edited source', savedMarkdown.includes('x = 2\nprint(x)'), savedMarkdown);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-clear]').first().click({ force: true });
    await page.waitForFunction(() => document.querySelector('.workspace-view-surface:not(.hidden) .nb-output .nb-output-content') === null);
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code').first().locator('[data-nb-toggle-code]').click();
    await page.locator('.workspace-view-surface:not(.hidden) .nb-code').first().locator('[data-nb-toggle-code]').click();
    assert('clear output stays cleared across structural re-render', await page.locator('.workspace-view-surface:not(.hidden) .nb-output .nb-output-content').count() === 0);
    const beforeRestart = Number((await page.locator('.workspace-view-surface:not(.hidden) [data-nb-execution-count]').first().innerText()).replace(/\D/g, '')) || 0;
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-options] > summary').click();
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-run-scope]').selectOption('restart');
    await page.waitForFunction(count => document.querySelector('.workspace-view-surface:not(.hidden) [data-nb-execution-count]')?.textContent === '[' + (count + 1) + ']', beforeRestart);
    assert('Restart and Run All executes the Markdown notebook', true);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const undoCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await undoCell.locator('.cm-content').fill('undo_marker = 1');
    await page.keyboard.press('Escape');
    await page.keyboard.press('z');
    assert('undo restores the live CodeMirror source', (await undoCell.locator('.cm-content').innerText()).trim() === '', await undoCell.locator('.cm-content').innerText());
    await undoCell.locator('.cm-content').fill('print("after undo")');
    await undoCell.locator('.cm-content').press('Control+Enter');
    await undoCell.locator('.nb-output').filter({ hasText: 'after undo' }).waitFor();
    assert('editing/running after undo targets the current cell object', true);
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-add-code]').click();
    const imageCell = page.locator('.workspace-view-surface:not(.hidden) .nb-code').last();
    await imageCell.locator('.cm-content').fill('import matplotlib\nmatplotlib.use("Agg")\nimport matplotlib.pyplot as plt\nplt.plot([1, 2, 3])\nplt.show()');
    await imageCell.locator('.cm-content').press('Control+Enter');
    await imageCell.locator('.nb-output img.exec-out-image').waitFor();
    const htmlDownload = page.waitForEvent('download');
    await page.locator('.workspace-view-surface:not(.hidden) [data-nb-export]').click();
    const exportedHtmlFile = await htmlDownload;
    assert('standalone HTML export downloads', exportedHtmlFile.suggestedFilename().endsWith('.html'));
    const exportedHtmlPath = await exportedHtmlFile.path();
    if (!exportedHtmlPath) throw new Error('HTML export did not produce a file');
    const exportedHtml = await readFile(exportedHtmlPath, 'utf8');
    assert('HTML export embeds kernel image assets', exportedHtml.includes('data:image/png;base64,'));
    const offlineContext = await browser.newContext({ offline: true, viewport: { width: 1100, height: 900 } });
    const offlinePage = await offlineContext.newPage();
    await offlinePage.goto('data:text/html;charset=utf-8,' + encodeURIComponent(exportedHtml), { waitUntil: 'load' });
    await offlineContext.setOffline(true);
    await offlinePage.reload({ waitUntil: 'load' });
    await offlinePage.waitForTimeout(500);
    const offlineImage = offlinePage.locator('img').first();
    await offlineImage.scrollIntoViewIfNeeded();
    await offlinePage.waitForFunction(() => { const image = document.querySelector('img'); return Boolean(image && image.complete && image.naturalWidth > 0); }, undefined, { timeout: 5000 }).catch(() => undefined);
    const offlineImageState = await offlineImage.evaluate(image => ({ src: image.getAttribute('src') || '', complete: image.complete, width: image.naturalWidth }));
    assert('offline HTML export renders the inlined image without Hcanvas', offlineImageState.src.startsWith('data:image/') && offlineImageState.complete && offlineImageState.width > 0, JSON.stringify(offlineImageState));
    await offlineContext.close();
    await page.setViewportSize({ width: 800, height: 900 });
    await page.waitForTimeout(120);
    assert('small window keeps Notebook actions reachable', await page.locator('.workspace-view-surface:not(.hidden) .nb-toolbar').evaluate(element => getComputedStyle(element).flexDirection === 'column') && await page.locator('.workspace-view-surface:not(.hidden) [data-nb-runall]').isVisible());
    const compactActionLayout = await page.locator('.workspace-view-surface:not(.hidden) .nb-actions').evaluate(element => {
      const bounds = element.getBoundingClientRect();
      const selectors = ['[data-nb-runall]', '[data-nb-run-options] > summary', '[data-nb-restart]', '[data-nb-tasks]'];
      const clipped = selectors.filter(selector => {
        const rect = element.querySelector(selector).getBoundingClientRect();
        return rect.width === 0 || rect.left < bounds.left - 1 || rect.right > Math.min(bounds.right, window.innerWidth) + 1 || rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1;
      });
      return { overflow: element.scrollWidth - element.clientWidth, clipped };
    });
    assert('small window wraps every Notebook action into the visible layout', compactActionLayout.overflow <= 1 && compactActionLayout.clipped.length === 0, JSON.stringify(compactActionLayout));
    await page.setViewportSize({ width: 1440, height: 1000 });
    assert('ipynb export control is not offered', await page.locator('.workspace-view-surface:not(.hidden) [data-nb-export-ipynb]').count() === 0);
    await page.locator('.file-tree-node', { hasText: 'legacy.ipynb' }).first().click();
    await page.locator('.file-surface-title strong', { hasText: 'legacy.ipynb' }).waitFor();
    assert('ipynb does not open in the Notebook viewer', await page.locator('.workspace-view-surface:not(.hidden) .notebook-view, .workspace-view-surface:not(.hidden) .nb-code').count() === 0);

    assert('no browser errors', errors.length === 0, errors.join('; '));
    console.log('Notebook interaction E2E passed');
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) server.kill();
    await rm(workspace, { recursive: true, force: true }).catch(() => {});
  }
}

try { await main(); } catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
  if (browser) await browser.close().catch(() => {});
  if (server) server.kill();
}
