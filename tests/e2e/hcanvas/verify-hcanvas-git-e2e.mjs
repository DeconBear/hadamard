#!/usr/bin/env node
/**
 * Hcanvas Git v1 E2E — real <project>/.hcanvas layout.
 *
 * Covers: no-repo -> Initialize Git (UI), missing identity dialog, file-level
 * staging, worktree diff unified/split, empty-message guard, commit guide and
 * examples, Hcanvas semantic diff + Raw JSON, history graph + commit tab,
 * compare refs, ignore dialog (.gitignore), discard confirmation, branch
 * create/switch, UI merge conflict -> resolve -> Continue, branch -d, push to
 * a local bare remote, fetch, and \`hcanvas git status\` CLI connectivity.
 */
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const port = Number(process.env.HCANVAS_GIT_E2E_PORT || 4395);
let browser;
let server;
let tempRoot;
let project;
let base = '';
let token = '';
let authHeaders;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function poll(label, fn, timeout = 30_000, interval = 200) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) { last = error; }
    await sleep(interval);
  }
  throw new Error('Timed out waiting for ' + label + ': ' + String(last));
}

async function getJson(pathname) {
  const response = await fetch(base + pathname, { headers: authHeaders });
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) throw new Error('GET ' + pathname + ' -> ' + response.status + ': ' + (body.error || text.slice(0, 200)));
  return body;
}

async function postJson(pathname, payload = {}) {
  const response = await fetch(base + pathname, {
    method: 'POST', headers: authHeaders, body: JSON.stringify(payload),
  });
  const text = await response.text();
  let body = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text }; }
  if (!response.ok) {
    const error = new Error('POST ' + pathname + ' -> ' + response.status + ': ' + (body.error || text.slice(0, 200)));
    error.status = response.status;
    error.payload = body;
    throw error;
  }
  return body;
}

let gitEnv;

function git(...args) {
  return execFileSync('git', args, { cwd: project, env: gitEnv, encoding: 'utf8', timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
function gitMaybe(...args) {
  try { return { code: 0, out: git(...args) }; }
  catch (error) { return { code: error.status ?? 1, out: String(error.stdout || ''), err: String(error.stderr || '') }; }
}

async function startServer() {
  const child = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--project', project, '--port', String(port)], {
    cwd: root, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start: ' + out.slice(-2000))), 30_000);
    child.stdout.on('data', chunk => {
      out += String(chunk);
      for (const line of out.split(/\r?\n/)) {
        if (!line.trim().startsWith('{')) continue;
        try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* keep waiting */ }
      }
    });
    child.stderr.on('data', chunk => { out += String(chunk); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(new Error('server exited ' + code + ': ' + out.slice(-2000))); });
  });
  return { child, info };
}

async function waitGitIdle(page) {
  await page.waitForFunction(() => document.querySelector('#gitPanel')?.getAttribute('aria-busy') === 'false', undefined, { timeout: 15_000 });
}

async function closeDiffTab(page) {
  const close = page.locator('.workspace-tab.view-tab .tab-close').first();
  if (await close.count()) await close.click();
  await page.waitForFunction(() => !document.querySelector('.git-diff-shell'), undefined, { timeout: 10_000 }).catch(() => undefined);
  await sleep(150);
}

async function run() {
  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-git-e2e-'));
  project = path.join(tempRoot, 'project');
  await mkdir(project, { recursive: true });
  await writeFile(path.join(project, 'README.md'), 'hello from git e2e\n', 'utf8');
  await writeFile(path.join(project, 'CONTRIBUTING.md'), '# Contributing\n\nUse imperative commit subjects and explain why in the body.\n', 'utf8');

  const emptyGitConfig = path.join(tempRoot, 'empty-gitconfig');
  await writeFile(emptyGitConfig, '', 'utf8');
  gitEnv = {
    ...process.env,
    HCANVAS_CONFIG_HOME: path.join(tempRoot, 'config'),
    HCANVAS_HOME: path.join(tempRoot, 'home'),
    HADAMARD_HOME: path.join(tempRoot, 'home'),
    GIT_CONFIG_GLOBAL: emptyGitConfig,
    GIT_CONFIG_NOSYSTEM: '1',
  };
  for (const key of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'EMAIL', 'ELECTRON_RUN_AS_NODE']) delete gitEnv[key];

  const workspaceInit = spawnSync(process.execPath, ['bin/hcanvas.js', 'workspace', 'init', project], { cwd: root, env: gitEnv, encoding: 'utf8', timeout: 30_000 });
  assert('Hcanvas workspace initializes', workspaceInit.status === 0, String(workspaceInit.stderr || '').slice(-300));
  const nonRepoState = await (async () => { const started = await startServer(); server = started.child; base = started.info.url.replace(/\/$/, ''); token = started.info.token; authHeaders = { 'x-hcanvas-token': token, 'content-type': 'application/json' }; return getJson('/api/git/state'); })();
  assert('Git state reports no repository before init', nonRepoState.available === true && nonRepoState.repo === null && nonRepoState.identity.complete === false);
  assert('projectRoot is the enclosing project folder', path.resolve(nonRepoState.projectRoot) === path.resolve(project), nonRepoState.projectRoot);
  await fetch(base + '/api/workspace/trust', { method: 'POST', headers: authHeaders, body: JSON.stringify({ trust: 'trusted' }) }).catch(() => undefined);

  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1234', 'chrome-win64', 'chrome.exe'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright', 'chromium-1228', 'chrome-win64', 'chrome.exe'),
  ].filter(Boolean);
  const executablePath = candidates.find(candidate => existsSync(candidate));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(executablePath ? { executablePath } : {}) });
  const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(20_000);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.querySelectorAll('.workspace-nav-item').length === 7);
  assert('workspace navigator has the Git section (7 total)', await page.locator('[data-sidebar-target="git"]').count() === 1);
  await page.locator('[data-sidebar-target="git"]').click();
  await page.waitForSelector('#gitNoRepo', { state: 'visible' });
  assert('Git shows Initialize Git when the project has no repository', await page.locator('#gitInitBtn').isVisible());
  assert('topbar branch chip is hidden without a repository', !(await page.locator('#gitBranchChip').isVisible()));

  await page.locator('#gitInitBtn').click();
  await page.waitForSelector('#gitViews:not(.hidden)');
  await poll('repository created', async () => (await getJson('/api/git/state')).repo !== null);
  assert('Initialize Git runs git init without auto-committing', git('rev-parse', '--is-inside-work-tree') === 'true' && gitMaybe('rev-parse', '--verify', 'HEAD').code !== 0);
  const unbornState = await getJson('/api/git/state');
  assert('unborn repository has workspace files untracked', unbornState.counts.untracked > 0 && unbornState.files.some(file => file.path === 'README.md' && file.untracked));
  await page.waitForSelector('#gitIdentityBanner', { state: 'visible' });
  assert('missing Git identity is surfaced before committing', await page.locator('#gitIdentityBtn').isVisible());

  await page.locator('#gitIdentityBtn').click();
  await page.waitForSelector('.git-identity-modal');
  await page.locator('#gitIdentityName').fill('Git E2E');
  await page.locator('#gitIdentityEmail').fill('git-e2e@example.com');
  await page.locator('#gitIdentitySaveBtn').click();
  await page.waitForSelector('.git-identity-modal', { state: 'detached' });
  await poll('identity stored', async () => (await getJson('/api/git/state')).identity.complete === true);
  assert('identity is written to repo-local git config', git('config', '--local', 'user.name') === 'Git E2E' && git('config', '--local', 'user.email') === 'git-e2e@example.com');

  // Empty-message guard: clicking Commit without text must not create a commit.
  await page.locator('#gitStageAllBtn').click();
  await poll('stage all', async () => (await getJson('/api/git/state')).counts.staged > 0);
  await page.locator('#gitCommitBtn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('#toastRoot .toast')].some(node => /commit message/i.test(node.textContent || '')));
  assert('empty commit message is rejected', gitMaybe('rev-parse', '--verify', 'HEAD').code !== 0);

  // Worktree diff: unified default + side-by-side toggle.
  await page.waitForSelector('[data-git-group="staged"] .git-change-row[data-git-path="README.md"]');
  await page.locator('[data-git-group="staged"] .git-change-row[data-git-path="README.md"] [data-git-action="open-diff"]').click();
  await page.waitForSelector('.git-diff-shell[data-git-diff-kind="worktree"]');
  await page.waitForSelector('.git-diff-lines[data-git-diff-render="unified"]');
  assert('worktree diff shows the staged README content', (await page.locator('.git-diff-body').innerText()).includes('hello from git e2e'));
  await page.locator('[data-git-diff-view="split"]').click();
  await page.waitForSelector('.git-diff-lines[data-git-diff-render="split"]');
  assert('diff switches to side-by-side view', await page.locator('.git-diff-split-row').count() > 0);
  await closeDiffTab(page);

  await page.locator('#gitCommitMessage').fill('Initial Hcanvas Git commit');
  await page.locator('#gitCommitBtn').click();
  await poll('first commit', async () => { const current = await getJson('/api/git/state'); return current.repo.sha && current.counts.staged === 0; });
  await page.waitForFunction(() => document.querySelector('#gitCommitMessage')?.value === '');
  assert('first commit is created from the UI', git('log', '-1', '--pretty=%s') === 'Initial Hcanvas Git commit');
  assert('commit uses the configured identity', git('log', '-1', '--pretty=%an <%ae>') === 'Git E2E <git-e2e@example.com>');
  const firstState = await getJson('/api/git/state');
  assert('branch becomes main after the first commit', firstState.repo.branch === 'main');
  await page.locator('#gitCommitGuide summary').click();
  await page.waitForSelector('[data-git-example]', { state: 'visible' });
  assert('commit guide exposes built-in tips and repo guide link', (await page.locator('#gitGuideBody').innerText()).includes('72') && await page.locator('[data-git-guide="CONTRIBUTING.md"]').count() === 1);
  assert('commit guide shows recent commit examples', await page.locator('[data-git-example]').count() >= 1);
  const initialLog = await getJson('/api/git/log?scope=all&limit=10');
  const firstSha = initialLog.commits[0].sha;

  // Hcanvas document semantic diff: rename the first page through the normal API.
  const docList = await getJson('/api/docs');
  const targetDoc = (docList.docs || [])[0];
  assert('workspace has an Hcanvas document for semantic diff', Boolean(targetDoc && targetDoc.id));
  const fullDoc = await getJson('/api/docs/' + targetDoc.id);
  const renamedPageId = fullDoc.doc.pages[0].id;
  const oldPageName = fullDoc.doc.pages[0].name;
  await postJson('/api/docs/' + targetDoc.id + '/apply', {
    baseRevision: fullDoc.doc.revision,
    actor: 'human',
    ops: [{ op: 'update_page', pageId: renamedPageId, patch: { name: 'Git E2E renamed page' } }],
  });
  await page.locator('#gitRefreshBtn').click();
  const docPath = await poll('doc JSON appears as unstaged', async () => {
    const current = await getJson('/api/git/state');
    const hit = current.files.find(file => file.path.endsWith('/' + targetDoc.id + '.json') && !file.conflicted);
    return hit ? hit.path : null;
  });
  await page.waitForSelector('.git-change-row[data-git-path="' + docPath + '"]');
  await page.locator('.git-change-row[data-git-path="' + docPath + '"] [data-git-action="open-diff"]').click();
  await page.waitForSelector('.git-diff-shell[data-git-diff-kind="worktree"]');
  await page.waitForSelector('.git-semantic-diff');
  assert('Hcanvas doc opens a semantic page diff by default', (await page.locator('.git-semantic-diff').innerText()).includes('Git E2E renamed page'));
  await page.locator('[data-git-diff-format="raw"]').click();
  await page.waitForSelector('.git-diff-lines[data-git-diff-render="unified"]');
  assert('Raw JSON toggle keeps the full document diff available', (await page.locator('.git-diff-body').innerText()).includes('Git E2E renamed page') && (await page.locator('.git-diff-body').innerText()).includes(oldPageName));
  await closeDiffTab(page);

  await page.locator('#gitStageAllBtn').click();
  await poll('semantic change staged', async () => (await getJson('/api/git/state')).counts.staged > 0);
  await page.locator('#gitCommitMessage').fill('Rename the welcome page');
  await page.locator('#gitCommitBtn').click();
  const afterRenameState = await poll('semantic commit', async () => { const current = await getJson('/api/git/state'); return current.repo.sha !== firstSha && current.repo.sha ? current : null; });
  await poll('clean after semantic commit', async () => { const current = await getJson('/api/git/state'); return current.counts.staged + current.counts.unstaged + current.counts.untracked === 0; });
  const logTwo = await getJson('/api/git/log?scope=all&limit=10');
  assert('semantic change committed', logTwo.commits[0].subject === 'Rename the welcome page');
  const secondSha = afterRenameState.repo.sha;

  // History tab: graph rows, branch/ref badges and commit tab.
  await page.locator('#gitHistoryTab').click();
  await page.waitForFunction(() => document.querySelectorAll('.git-commit-row').length >= 2);
  assert('history lists both commits in the graph', await page.locator('.git-commit-row').count() >= 2 && await page.locator('.git-commit-graph').count() >= 1 && await page.locator('.git-commit-row[data-git-lane]').count() >= 2);
  assert('history exposes HEAD and branch ref badges', await page.locator('.git-ref-badge.git-ref-head').count() >= 1 && await page.locator('.git-ref-badge.git-ref-branch').count() >= 1);
  await page.waitForSelector('#gitCommitInspector:not(.hidden)');
  assert('history selects HEAD by default and shows its inspector', await page.locator('.git-commit-row.selected').getAttribute('data-git-sha') === secondSha && (await page.locator('#gitCommitInspectorSubject').innerText()).includes('Rename the welcome page'));
  assert('commit inspector exposes view, compare and copy actions', await page.locator('#gitCommitViewBtn, #gitCommitCompareBtn, #gitCommitCopyShaBtn').count() === 3);
  assert('the HEAD graph node is marked with a ring', await page.locator('.git-graph-head-ring').count() === 1);
  await page.locator('.git-commit-row').filter({ hasText: 'Initial Hcanvas Git commit' }).first().click();
  await page.waitForFunction(() => document.querySelector('#gitCommitInspectorSubject')?.textContent?.includes('Initial Hcanvas Git commit'));
  assert('clicking a commit selects it without leaving History', await page.locator('.git-commit-row.selected').getAttribute('data-git-sha') === firstSha && await page.locator('#gitHistoryList').isVisible() && await page.locator('.git-diff-shell').count() === 0);
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => document.querySelector('#gitCommitInspectorSubject')?.textContent?.includes('Rename the welcome page'));
  assert('ArrowUp moves commit selection to the newer row', await page.locator('.git-commit-row.selected').getAttribute('data-git-sha') === secondSha);
  await page.locator('#gitCommitViewBtn').click();
  await page.waitForSelector('.git-diff-shell[data-git-diff-kind="commit"]');
  await page.waitForSelector('.git-diff-file');
  assert('commit tab shows commit metadata and changed files', (await page.locator('.git-commit-subject').innerText()).includes('Rename the welcome page') && await page.locator('.git-diff-file').count() >= 1);
  await page.locator('.git-diff-file').filter({ hasText: targetDoc.id }).first().click();
  await page.waitForSelector('.git-semantic-diff');
  assert('commit tab file diff is semantic for Hcanvas docs', (await page.locator('.git-semantic-diff').innerText()).includes('Git E2E renamed page'));
  await closeDiffTab(page);

  // Compare arbitrary refs: oldest -> newest.
  await page.locator('#gitCompareBtn').click();
  await page.waitForSelector('.git-compare-modal');
  await page.locator('#gitCompareBase').fill(firstSha);
  await page.locator('#gitCompareHead').fill(secondSha);
  await page.locator('#gitCompareRunBtn').click();
  await page.waitForSelector('.git-diff-shell[data-git-diff-kind="compare"]');
  await page.waitForSelector('.git-diff-file');
  assert('compare refs tab lists changed files', await page.locator('.git-diff-file').count() >= 1 && (await page.locator('.git-diff-file').allInnerTexts()).join(' ').includes(targetDoc.id));
  await page.locator('.git-diff-file').filter({ hasText: targetDoc.id }).first().click();
  await page.waitForSelector('.git-semantic-diff');
  assert('compare tab renders semantic Hcanvas diff', (await page.locator('.git-semantic-diff').innerText()).includes('Git E2E renamed page'));
  await closeDiffTab(page);

  // Ignore via dialog: extension scope, dryRun preview, .gitignore write.
  await page.locator('#gitChangesTab').click();
  await writeFile(path.join(project, 'scratch.tmp'), 'temporary\n', 'utf8');
  await page.locator('#gitRefreshBtn').click();
  await page.waitForSelector('[data-git-group="untracked"] .git-change-row[data-git-path="scratch.tmp"]');
  await page.locator('[data-git-group="untracked"] .git-change-row[data-git-path="scratch.tmp"] [data-git-action="ignore"]').click();
  await page.waitForSelector('.git-ignore-modal');
  await page.waitForFunction(() => !document.querySelector('#gitIgnoreConfirmBtn')?.disabled);
  await page.locator('#gitIgnoreScopeExtension').check();
  await page.waitForFunction(() => (document.querySelector('#gitIgnorePattern')?.textContent || '').includes('*.tmp'));
  await page.locator('#gitIgnoreConfirmBtn').click();
  await page.waitForSelector('.git-ignore-modal', { state: 'detached' });
  await poll('ignored scratch disappears from changes', async () => (await getJson('/api/git/state')).files.every(file => file.path !== 'scratch.tmp'));
  assert('Ignore writes an extension pattern to repo-root .gitignore', (await readFile(path.join(project, '.gitignore'), 'utf8')).split(/\r?\n/).includes('*.tmp'));

  await page.locator('#gitStageAllBtn').click();
  await poll('gitignore staged', async () => { const current = await getJson('/api/git/state'); return current.files.some(file => file.path === '.gitignore' && file.staged); });
  await page.locator('#gitCommitMessage').fill('Ignore scratch temporary files');
  await page.locator('#gitCommitBtn').click();
  await poll('ignore commit', async () => (await getJson('/api/git/log?limit=1')).commits[0]?.subject === 'Ignore scratch temporary files');
  await poll('clean after ignore commit', async () => { const current = await getJson('/api/git/state'); return current.counts.staged + current.counts.unstaged + current.counts.untracked === 0; });

  // Discard tracked changes to HEAD via confirmation.
  await writeFile(path.join(project, 'README.md'), 'temporary local edit\n', 'utf8');
  await page.locator('#gitRefreshBtn').click();
  await page.waitForSelector('[data-git-group="unstaged"] .git-change-row[data-git-path="README.md"]');
  await page.locator('[data-git-group="unstaged"] .git-change-row[data-git-path="README.md"] [data-git-action="discard"]').click();
  await page.waitForSelector('.git-confirm-modal');
  await page.locator('#confirmOk').click();
  await poll('discard restores README to HEAD', async () => (await readFile(path.join(project, 'README.md'), 'utf8')) === 'hello from git e2e\n' && (await getJson('/api/git/state')).files.length === 0);

  // Branch manager: create + switch to side, then switch back to main.
  await page.locator('#gitHistoryTab').click();
  await page.waitForSelector('#gitBranchManagerBtn', { state: 'visible' });
  await page.locator('#gitBranchManagerBtn').click();
  await page.waitForSelector('.git-branch-modal');
  await page.locator('#gitBranchNameInput').fill('side');
  await page.locator('#gitBranchCreateBtn').click();
  await poll('branch side created and checked out', async () => (await getJson('/api/git/state')).repo.branch === 'side');
  await waitGitIdle(page);
  await page.locator('.git-branch-modal [data-close]').first().click();
  await page.waitForSelector('.git-branch-modal', { state: 'detached' });
  assert('branch manager switched to side', git('branch', '--show-current') === 'side');

  await writeFile(path.join(project, 'README.md'), 'side branch change\n', 'utf8');
  git('add', 'README.md');
  git('commit', '-m', 'Side branch change');

  await page.locator('#gitBranchManagerBtn').click();
  await page.waitForSelector('.git-branch-modal');
  await waitGitIdle(page);
  await page.locator('.git-branch-row[data-git-branch-row="main"] [data-git-branch-action="switch"]').click();
  try { await poll('switched back to main', async () => (await getJson('/api/git/state')).repo.branch === 'main'); }
  catch (switchError) {
    console.log('SWITCH DEBUG state', JSON.stringify((await getJson('/api/git/state')).repo));
    console.log('SWITCH DEBUG git status', JSON.stringify(gitMaybe('status', '--porcelain=v1').out));
    console.log('SWITCH DEBUG modal', (await page.locator('.git-branch-modal').innerText().catch(() => 'no modal')).replace(/\n/g, ' | ').slice(0, 800));
    console.log('SWITCH DEBUG toasts', JSON.stringify(await page.locator('#toastRoot .toast').allInnerTexts()));
    throw switchError;
  }
  await waitGitIdle(page);
  await page.locator('.git-branch-modal [data-close]').first().click();
  await page.waitForSelector('.git-branch-modal', { state: 'detached' });

  await writeFile(path.join(project, 'README.md'), 'main branch change\n', 'utf8');
  git('add', 'README.md');
  git('commit', '-m', 'Main branch change');
  await page.locator('#gitRefreshBtn').click();
  await page.waitForSelector('#gitMergeBtn');

  // UI-triggered merge -> conflict -> resolve in editor (overwrite is equivalent to editing markers) -> mark resolved -> Continue.
  await page.locator('#gitMergeBtn').click();
  await page.waitForSelector('.git-merge-modal');
  assert('merge dialog targets the current branch', (await page.locator('#gitMergeTarget').innerText()).trim() === 'main');
  await page.locator('#gitMergeSource').selectOption('side');
  await page.locator('#gitMergeConfirmBtn').click();
  await page.waitForSelector('.git-merge-modal', { state: 'detached' });
  await page.waitForSelector('#gitOperationBanner', { state: 'visible' });
  await page.waitForSelector('[data-git-group="conflicted"] .git-change-row[data-git-path="README.md"]');
  const conflictState = await getJson('/api/git/state');
  assert('merge conflict is presented with Continue/Abort', conflictState.operation?.kind === 'merge' && conflictState.counts.conflicted === 1 && await page.locator('#gitContinueBtn').isVisible() && await page.locator('#gitAbortBtn').isVisible());
  assert('conflict row offers Edit file in the existing Hcanvas editor', await page.locator('[data-git-group="conflicted"] .git-change-row[data-git-path="README.md"] [data-git-action="edit"]').count() === 1);
  await page.locator('[data-git-group="conflicted"] .git-change-row[data-git-path="README.md"] [data-git-action="open-diff"]').click();
  await page.waitForSelector('.git-diff-shell[data-git-diff-kind="worktree"]');
  await page.waitForSelector('.git-diff-lines');
  assert('conflict diff exposes the conflict markers', (await page.locator('.git-diff-body').innerText()).includes('<<<<<<<'));
  await closeDiffTab(page);

  await writeFile(path.join(project, 'README.md'), 'resolved content\n', 'utf8');
  await page.locator('[data-git-group="conflicted"] .git-change-row[data-git-path="README.md"] [data-git-action="stage"]').click();
  await page.waitForFunction(() => !document.querySelector('[data-git-group="conflicted"] .git-change-row'));
  await page.locator('#gitContinueBtn').click();
  await poll('merge continue completes', async () => { const current = await getJson('/api/git/state'); return current.operation === null; });
  assert('Continue creates the merge commit', git('log', '-1', '--pretty=%s').startsWith("Merge branch 'side'") && gitMaybe('rev-parse', '--verify', 'MERGE_HEAD').code !== 0);
  assert('resolved content is committed', (await readFile(path.join(project, 'README.md'), 'utf8')) === 'resolved content\n');
  await poll('clean tree after merge', async () => { const current = await getJson('/api/git/state'); return current.counts.staged + current.counts.unstaged + current.counts.untracked === 0; });

  // Delete the merged branch via branch manager (safe -d).
  await page.locator('#gitHistoryTab').click();
  await page.waitForSelector('#gitBranchManagerBtn', { state: 'visible' });
  await page.locator('#gitRefreshBtn').click();
  await page.locator('#gitBranchManagerBtn').click();
  await page.waitForSelector('.git-branch-modal');
  await page.locator('.git-branch-row[data-git-branch-row="side"] [data-git-branch-action="delete"]').click();
  await page.waitForSelector('[data-git-branch-action="confirm-delete"]');
  await page.locator('[data-git-branch-action="confirm-delete"]').click();
  await poll('merged branch deleted', async () => !(await getJson('/api/git/state')).branches.includes('side'));
  await page.locator('.git-branch-modal [data-close]').first().click();
  await page.waitForSelector('.git-branch-modal', { state: 'detached' });

  // Push to a local bare remote via the missing-upstream push dialog, then fetch.
  const bare = path.join(tempRoot, 'remote.git');
  execFileSync('git', ['init', '--bare', '-q', bare], { cwd: tempRoot, env: gitEnv, encoding: 'utf8' });
  git('remote', 'add', 'origin', bare);
  await page.locator('#gitRefreshBtn').click();
  await poll('remote visible to state', async () => (await getJson('/api/git/state')).remotes.some(remote => remote.name === 'origin'));
  await page.locator('#gitPushBtn').click();
  await page.waitForSelector('.git-push-modal');
  await page.locator('#gitPushConfirmBtn').click();
  await poll('push sets upstream', async () => (await getJson('/api/git/state')).repo.upstream === 'origin/main');
  await page.waitForSelector('.git-push-modal', { state: 'detached' });
  assert('push wrote the current commit to the bare remote', execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/main'], { encoding: 'utf8' }).trim() === git('rev-parse', 'HEAD'));
  await page.locator('#gitFetchBtn').click();
  await page.waitForFunction(() => [...document.querySelectorAll('#toastRoot .toast')].some(node => /Fetched|fetch/i.test(node.textContent || '')));

  // CLI connectivity through daemon.json.
  const cli = spawnSync(process.execPath, ['bin/hcanvas.js', 'git', 'status', '--project', project], { cwd: root, env: gitEnv, encoding: 'utf8', timeout: 30_000 });
  let cliState = null;
  try { cliState = JSON.parse(cli.stdout); } catch { /* checked below */ }
  assert('hcanvas git status works against the running server', cli.status === 0 && cliState?.repo?.branch === 'main', (cli.stderr || cli.stdout || '').slice(0, 300));
  const cliLog = spawnSync(process.execPath, ['bin/hcanvas.js', 'git', 'log', '--limit', '1', '--project', project], { cwd: root, env: gitEnv, encoding: 'utf8', timeout: 30_000 });
  assert('hcanvas git log returns the latest commit', cliLog.status === 0 && cliLog.stdout.includes('Merge branch'));

  // Repository deletion requires an exact name confirmation and preserves project files and remotes.
  const remoteHead = execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/main'], { encoding: 'utf8' }).trim();
  const deleteState = await getJson('/api/git/state');
  await page.locator('#gitDeleteRepoBtn').click();
  await page.waitForSelector('.git-delete-repository-modal');
  assert('delete dialog shows repository path and irreversible history warning', (await page.locator('.git-delete-repository-modal').innerText()).includes(deleteState.repo.root) && (await page.locator('.git-delete-repository-modal').innerText()).includes('.git'));
  await page.locator('#gitDeleteRepositoryName').fill('wrong-name');
  assert('wrong repository name keeps deletion disabled', await page.locator('#gitDeleteRepositoryConfirmBtn').isDisabled());
  await page.locator('.git-delete-repository-modal [data-close]').first().click();
  await page.waitForSelector('.git-delete-repository-modal', { state: 'detached' });
  assert('cancelling deletion keeps the repository', existsSync(path.join(project, '.git')));

  await page.locator('#gitDeleteRepoBtn').click();
  await page.locator('#gitDeleteRepositoryName').fill(path.basename(project));
  assert('exact repository name enables deletion', !(await page.locator('#gitDeleteRepositoryConfirmBtn').isDisabled()));
  await page.locator('#gitDeleteRepositoryConfirmBtn').click();
  await page.waitForSelector('.git-delete-repository-modal', { state: 'detached' });
  await page.waitForSelector('#gitNoRepo', { state: 'visible' });
  assert('confirmed deletion removes only local Git metadata', !existsSync(path.join(project, '.git')) && (await readFile(path.join(project, 'README.md'), 'utf8')) === 'resolved content\n');
  assert('deleted repository returns to the Initialize Git state', (await getJson('/api/git/state')).repo === null && await page.locator('#gitInitBtn').isVisible());
  assert('remote-hosted repository remains intact', execFileSync('git', ['--git-dir', bare, 'rev-parse', 'refs/heads/main'], { encoding: 'utf8' }).trim() === remoteHead);

  assert('no browser page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 500));
  console.log('Hcanvas Git v1 E2E passed');
}

try { await run(); }
catch (error) { console.error(error instanceof Error ? (error.stack || error.message) : error); process.exitCode = 1; }
finally {
  if (browser) await browser.close().catch(() => undefined);
  if (server) server.kill();
  await sleep(400);
  if (tempRoot) await rm(tempRoot, { recursive: true, force: true }).catch(() => undefined);
}
