#!/usr/bin/env node
/**
 * verify-hcanvas — launch, doctor, drive and clean up an isolated Hcanvas instance.
 *
 * Usage:
 *   node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch [--run-id <id>] [--seed git]
 *   node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor [--run-id <id>]
 *   node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs drive git-changes [--run-id <id>]
 *   node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup [--run-id <id>]
 *
 * Run from the repository root. dist/ must be built first with "npm run build".
 * Evidence lives at plan/verify-hcanvas/<run-id>/ (gitignored); scratch state lives
 * under the OS temp dir at hcanvas-verify-<run-id>/ and is removed by cleanup.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, openSync, closeSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..', '..');
const evidenceRoot = path.join(repoRoot, 'plan', 'verify-hcanvas');
const binPath = path.join(repoRoot, 'bin', 'hcanvas.js');
const hcanvasVersion = JSON.parse(await readFile(path.join(repoRoot, 'hcanvas.version.json'), 'utf8')).version;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

class UsageError extends Error {}
function fail(message, code = 1) { const e = new Error(message); e.exitCode = code; throw e; }

function parse(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const plain = [];
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === '--help' || arg === '-h') { flags.help = true; continue; }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) { flags[arg.slice(2, eq)] = arg.slice(eq + 1); continue; }
      const key = arg.slice(2);
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith('--')) { flags[key] = next; i += 1; } else flags[key] = true;
      continue;
    }
    plain.push(arg);
  }
  return { command, flags, plain };
}

function validateRunId(runId) {
  if (!runId || !/^[A-Za-z0-9._-]+$/.test(runId)) throw new UsageError('run id must match [A-Za-z0-9._-]+: ' + String(runId));
  return runId;
}
const sessionPath = runId => path.join(evidenceRoot, validateRunId(runId), 'session.json');
async function readSession(runId) {
  const file = sessionPath(runId);
  let raw;
  try { raw = await readFile(file, 'utf8'); }
  catch { fail('No session at ' + file + '. Run launch first or pass --run-id.'); }
  return JSON.parse(raw);
}
async function resolveRunId(flags) {
  if (flags['run-id']) return validateRunId(String(flags['run-id']));
  try {
    const latest = JSON.parse(await readFile(path.join(evidenceRoot, 'latest.json'), 'utf8'));
    if (latest?.runId) return validateRunId(String(latest.runId));
  } catch { /* no latest pointer */ }
  throw new UsageError('No --run-id and no plan/verify-hcanvas/latest.json pointer. Run launch or pass --run-id <id>.');
}
async function waitFor(label, fn, timeoutMs = 30000, intervalMs = 250) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try { last = await fn(); if (last) return last; }
    catch (error) { last = error; }
    await sleep(intervalMs);
  }
  fail('Timed out waiting for ' + label + (last ? ': ' + String(last?.message || last).slice(0, 400) : ''));
}

function runSync(cmd, args, opts = {}) {
  const result = spawnSync(cmd, args, { cwd: opts.cwd || repoRoot, env: opts.env || process.env, encoding: 'utf8', timeout: opts.timeoutMs || 30000 });
  if (result.error) throw new Error('Failed to run ' + cmd + ': ' + result.error.message);
  if (result.status !== 0) throw new Error(cmd + ' ' + args.slice(0, 4).join(' ') + ' exited ' + result.status + '\n' + String(result.stderr || result.stdout || '').slice(-1500));
  return String(result.stdout || '').trim();
}
function git(cwd, env, args) { return runSync('git', args, { cwd, env }); }

function isolatedEnv(scratch) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.startsWith('HCANVAS_')) delete env[key];
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ATTACH_CONSOLE;
  env.HCANVAS_CONFIG_HOME = path.join(scratch, 'config');
  env.HCANVAS_HOME = path.join(scratch, 'home');
  env.HADAMARD_HOME = path.join(scratch, 'home');
  env.GIT_CONFIG_GLOBAL = path.join(scratch, 'gitconfig');
  env.GIT_CONFIG_NOSYSTEM = '1';
  return env;
}

async function api(base, token, pathname, options = {}) {
  const response = await fetch(base.replace(/\/$/, '') + pathname, {
    ...options,
    headers: { 'x-hcanvas-token': token, 'content-type': 'application/json', ...(options.headers || {}) },
    signal: AbortSignal.timeout(options.timeoutMs || 15000),
  });
  const text = await response.text();
  let body;
  try { body = text ? JSON.parse(text) : {}; } catch { body = { raw: text.slice(0, 1000) }; }
  if (!response.ok) throw new Error(pathname + ' -> HTTP ' + response.status + ': ' + (body.error || text.slice(0, 300)));
  return body;
}

async function serverInfoFromLog(logPath, child, timeoutMs) {
  const started = Date.now();
  let raw = '';
  while (Date.now() - started < timeoutMs) {
    try { raw = await readFile(logPath, 'utf8'); } catch { /* not written yet */ }
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim().startsWith('{')) continue;
      try { const value = JSON.parse(line); if (value?.url && value?.token) return value; } catch { /* keep waiting */ }
    }
    if (child.exitCode !== null) throw new Error('server exited ' + child.exitCode + ': ' + raw.slice(-1500));
    await sleep(200);
  }
  throw new Error('server did not print {url,token} in ' + timeoutMs + 'ms: ' + raw.slice(-1500));
}

function isPidAlive(pid) {
  try { process.kill(pid, 0); return true; }
  catch (error) { return error?.code === 'EPERM'; }
}

function killTree(pid) {
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
}

let failures = 0;
let checkLog = [];
function check(name, condition, detail = '') {
  if (!condition) failures += 1;
  checkLog.push({ name, passed: Boolean(condition), detail });
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  return Boolean(condition);
}

async function readLatestRail(runId) {
  return {
    sessionFile: sessionPath(runId),
    evidenceDir: path.join(evidenceRoot, runId),
    latestFile: path.join(evidenceRoot, 'latest.json'),
  };
}

async function launch(flags) {
  const seed = String(flags.seed || 'git');
  if (seed !== 'git') throw new UsageError('--seed supports only: git');
  if (!existsSync(binPath)) fail('Missing bin/hcanvas.js');
  if (!existsSync(path.join(repoRoot, 'dist', 'src', 'hcanvas', 'cli.js')) || !existsSync(path.join(repoRoot, 'dist', 'hcanvas', 'index.html'))) {
    fail('Hcanvas is not built. Run: npm run build');
  }
  const ts = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12);
  const runId = validateRunId(String(flags['run-id'] || ('run-' + ts + '-' + Math.random().toString(36).slice(2, 6))));
  const evidenceDir = path.join(evidenceRoot, runId);
  if (existsSync(evidenceDir)) throw new UsageError('Evidence directory already exists; choose a fresh --run-id: ' + evidenceDir);
  const scratch = path.join(os.tmpdir(), 'hcanvas-verify-' + runId);
  if (existsSync(scratch)) throw new UsageError('Scratch directory already exists: ' + scratch);

  await mkdir(evidenceDir, { recursive: true });
  await mkdir(path.join(scratch, 'project'), { recursive: true });
  await mkdir(path.join(scratch, 'config'), { recursive: true });
  await mkdir(path.join(scratch, 'home'), { recursive: true });
  await writeFile(path.join(scratch, 'gitconfig'), '', 'utf8');
  const project = path.join(scratch, 'project');
  const env = isolatedEnv(scratch);
  const readme = [
    '# Hcanvas verification project', '',
    'This disposable project was seeded by the verify-hcanvas skill.', '',
    '## Seed baseline', '',
    '- README.md', '- CONTRIBUTING.md', '',
  ].join('\n');
  await writeFile(path.join(project, 'README.md'), readme, 'utf8');
  await writeFile(path.join(project, 'CONTRIBUTING.md'), '# Contributing\n\n- Use imperative commit subjects under ~72 characters.\n- Explain why in the body.\n', 'utf8');

  runSync(process.execPath, [binPath, 'workspace', 'init', project], { cwd: repoRoot, env, timeoutMs: 60000 });
  const logPath = path.join(evidenceDir, 'server.log');
  const logFd = openSync(logPath, 'a');
  const child = spawn(process.execPath, [binPath, 'serve', '--project', project, '--port', '0'], {
    cwd: repoRoot, env, stdio: ['ignore', logFd, logFd], detached: true, windowsHide: true,
  });
  closeSync(logFd);
  child.unref();
  const timeoutMs = Number(flags['timeout-ms'] || 30000);
  let session = null;
  try {
    const info = await serverInfoFromLog(logPath, child, timeoutMs);
    const base = info.url.replace(/\/$/, '');
    const token = info.token;
    const health = await api(base, token, '/api/health');
    if (!health.ok) throw new Error('health not ok: ' + JSON.stringify(health));
    const initialDocs = await api(base, token, '/api/docs');
    if (!initialDocs.docs?.length) await api(base, token, '/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Hcanvas verification document' }) });
    const docs = (await api(base, token, '/api/docs')).docs || [];
    const docId = docs[0]?.id;
    if (!docId) throw new Error('No document after workspace init');
    const before = (await api(base, token, '/api/docs/' + encodeURIComponent(docId))).doc;
    if (!before?.pages?.length) throw new Error('Seed document has no pages');
    await api(base, token, '/api/docs/' + encodeURIComponent(docId), { method: 'PATCH', body: JSON.stringify({ title: 'Hcanvas verification document' }) });
    let doc = (await api(base, token, '/api/docs/' + encodeURIComponent(docId))).doc;
    const pageId = doc.pages[0].id;
    await api(base, token, '/api/docs/' + encodeURIComponent(docId) + '/apply', {
      method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, actor: 'human', ops: [{ op: 'update_page', pageId, patch: { name: 'Verification overview' } }] }),
    });

    // Warm the lazily-created Skills guide during seeding so the browser's
    // startup skills scan does not create files halfway through Git verification.
    await api(base, token, '/api/skills');

    const head = runSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, timeoutMs: 10000 });
    session = {
      runId, seed, createdAt: new Date().toISOString(), repoRoot, scratchDir: scratch, projectDir: project,
      workspaceDir: info.workspace || path.join(project, '.hcanvas'), evidenceDir, url: info.url, token, pid: child.pid,
      version: hcanvasVersion, build: { head, command: 'npm run build' }, docId,
      docPath: '.hcanvas/docs/' + docId + '.json', seedInfo: { pageId, pageNameBefore: before.pages[0].name },
    };
    await writeFile(path.join(evidenceDir, 'session.json'), JSON.stringify(session, null, 2) + '\n', 'utf8');

    // Seed a real Git history: 5 commits on main (including one merge), a tag,
    // a merged feature branch and an unmerged experiment branch.
    git(project, env, ['init', '-b', 'main']);
    git(project, env, ['config', '--local', 'user.name', 'Hcanvas Verification']);
    git(project, env, ['config', '--local', 'user.email', 'verify-hcanvas@example.test']);
    git(project, env, ['config', '--local', 'commit.gpgsign', 'false']);
    git(project, env, ['config', '--local', 'core.autocrlf', 'false']);
    git(project, env, ['add', '-A']);
    git(project, env, ['commit', '-m', 'Initial Hcanvas verification workspace']);

    await writeFile(path.join(project, 'README.md'), readme + '\n## Verification roadmap\n\n- Open Git → Changes.\n- Commit the working-tree change.\n', 'utf8');
    git(project, env, ['add', 'README.md']);
    git(project, env, ['commit', '-m', 'Add verification roadmap']);

    git(project, env, ['switch', '-c', 'feature/verify-timeline']);
    await writeFile(path.join(project, 'timeline-verify.md'), '# Verification timeline\n\n1. Check Changes.\n2. Check History and compare.\n3. Commit and clean up.\n', 'utf8');
    git(project, env, ['add', 'timeline-verify.md']);
    git(project, env, ['commit', '-m', 'Draft the verification timeline']);

    git(project, env, ['switch', 'main']);
    await writeFile(path.join(project, 'metrics-verify.md'), '# Verification metrics\n\n- Seeded commits on main: 5\n', 'utf8');
    git(project, env, ['add', 'metrics-verify.md']);
    git(project, env, ['commit', '-m', 'Add verification metrics']);
    git(project, env, ['merge', '--no-ff', 'feature/verify-timeline', '-m', 'Merge verification timeline into main']);
    git(project, env, ['tag', 'verify-v1']);

    git(project, env, ['switch', '-c', 'experiment/pending']);
    await writeFile(path.join(project, 'pending-experiment.md'), '# Pending experiment\n\nAn unmerged branch for the History graph.\n', 'utf8');
    git(project, env, ['add', 'pending-experiment.md']);
    git(project, env, ['commit', '-m', 'Try a pending experiment']);
    git(project, env, ['switch', 'main']);

    // Leave three working-tree shapes for Changes: a semantic Hcanvas doc edit,
    // a tracked README edit and a new untracked file.
    doc = (await api(base, token, '/api/docs/' + encodeURIComponent(docId))).doc;
    await api(base, token, '/api/docs/' + encodeURIComponent(docId) + '/apply', {
      method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, actor: 'human', ops: [{ op: 'update_page', pageId, patch: { name: 'Verification overview — working change' } }] }),
    });
    await writeFile(path.join(project, 'README.md'), (await readFile(path.join(project, 'README.md'), 'utf8')) + '\n## Uncommitted verification change\n\nThis line is a working-tree change produced by the verify-hcanvas seed.\n', 'utf8');
    await writeFile(path.join(project, 'verify-scratch.md'), '# Verify scratch\n\nAn untracked file produced by the verify-hcanvas seed.\n', 'utf8');

    session.seededAt = new Date().toISOString();
    session.seedInfo.head = git(project, env, ['rev-parse', 'HEAD']);
    session.seedInfo.status = git(project, env, ['status', '--short']);
    session.seedInfo.branches = git(project, env, ['branch', '--format=%(refname:short)']).split(/\r?\n/).filter(Boolean);
    session.seedInfo.tag = 'verify-v1';
    await writeFile(path.join(evidenceDir, 'session.json'), JSON.stringify(session, null, 2) + '\n', 'utf8');
    await writeFile(path.join(evidenceDir, 'seed-status.txt'), session.seedInfo.status + '\n', 'utf8');
    await mkdir(evidenceRoot, { recursive: true });
    await writeFile(path.join(evidenceRoot, 'latest.json'), JSON.stringify({ runId, updatedAt: new Date().toISOString() }) + '\n', 'utf8');

    console.log('PASS launch: server ready at ' + info.url);
    console.log('PASS launch: seeded Git project at ' + project);
    console.log('PASS launch: 5 commits on main incl. merge, tag verify-v1, branch experiment/pending; working changes left');
    console.log('run id: ' + runId);
    console.log('evidence: ' + evidenceDir);
    console.log('next: node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id ' + runId);
  } catch (error) {
    if (session) { try { await writeFile(path.join(evidenceDir, 'launch-error.json'), JSON.stringify({ error: String(error?.stack || error) }, null, 2)); } catch { /* evidence best effort */ } }
    if (isPidAlive(child.pid)) killTree(child.pid);
    throw error;
  }
}

async function doctor(flags) {
  const runId = await resolveRunId(flags);
  const session = await readSession(runId);
  failures = 0;
  check('session loaded', Boolean(session.runId === runId && session.url && session.token && session.pid), session.sessionFile || sessionPath(runId));
  const evidenceExists = existsSync(session.evidenceDir);
  check('evidence directory exists', evidenceExists, session.evidenceDir);
  check('recorded process is alive', Number.isInteger(session.pid) && isPidAlive(session.pid), 'pid=' + session.pid);
  check('session URL is loopback', (() => { try { return new URL(session.url).hostname === '127.0.0.1'; } catch { return false; } })(), session.url);
  check('dist build artifacts exist', existsSync(path.join(repoRoot, 'dist', 'src', 'hcanvas', 'cli.js')) && existsSync(path.join(repoRoot, 'dist', 'hcanvas', 'index.html')));
  let currentHead = '';
  try { currentHead = runSync('git', ['rev-parse', 'HEAD'], { cwd: repoRoot, timeoutMs: 10000 }); } catch { /* checked below */ }
  check('build recorded from current HEAD', currentHead && session.build?.head === currentHead, session.build?.head + ' vs ' + currentHead);

  let health = null;
  let state = null;
  let docs = null;
  try { health = await api(session.url, session.token, '/api/health'); } catch (error) { console.log('FAIL health request — ' + error.message); failures += 1; }
  try { state = await api(session.url, session.token, '/api/state'); } catch (error) { console.log('FAIL state request — ' + error.message); failures += 1; }
  try { docs = await api(session.url, session.token, '/api/docs'); } catch (error) { console.log('FAIL docs request — ' + error.message); failures += 1; }
  check('health accepts session token and reports ok', Boolean(health?.ok));
  check('health version equals hcanvas.version.json', Boolean(health) && health.version === hcanvasVersion && health.version === session.version, hcanvasVersion);
  check('health workspace is this session workspace', Boolean(health) && path.resolve(health.workspace) === path.resolve(session.workspaceDir), health?.workspace || '');
  check('authenticated state responds', Boolean(state?.ok));
  check('seeded document is listed', Boolean(docs?.docs?.some(doc => doc.id === session.docId)));
  check('seeded Git state is reachable', await (async () => { try { const s = await api(session.url, session.token, '/api/git/state'); return Boolean(s?.repo?.branch === 'main' && s.counts && (s.counts.staged + s.counts.unstaged + s.counts.untracked) >= 1); } catch { return false; } })(), 'main with working changes');
  if (failures) console.log('doctor: ' + failures + ' check(s) FAILED — do not drive this instance.');
  else console.log('doctor: Hcanvas instance is healthy. Evidence: ' + session.evidenceDir);
  if (failures) process.exitCode = 1;
}

async function getGitState(session) { return api(session.url, session.token, '/api/git/state'); }
async function getLog(session) { return api(session.url, session.token, '/api/git/log?scope=all&limit=20'); }
function screenshotPath(session, name) { return path.join(session.evidenceDir, name); }

async function launchBrowser() {
  const candidates = [process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE].filter(Boolean).filter(candidate => existsSync(candidate));
  return chromium.launch({ headless: true, args: ['--no-sandbox'], ...(candidates[0] ? { executablePath: candidates[0] } : {}) });
}

async function driveGitChanges(flags) {
  const runId = await resolveRunId(flags);
  const session = await readSession(runId);
  failures = 0;
  checkLog = [];
  if (!isPidAlive(session.pid)) fail('Instance is not running. Run doctor and relaunch before driving.');
  const message = 'Verify Git changes from the verify-hcanvas skill';
  const result = { runId, feature: 'git-changes-and-commit', sessionUrl: session.url, startedAt: new Date().toISOString(), checks: [], evidence: [] };
  let browser;
  try {
    browser = await launchBrowser();
    const context = await browser.newContext({ viewport: { width: 1500, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.goto(session.url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.querySelectorAll('.workspace-nav-item').length === 7, undefined, { timeout: 20000 });
    check('Hcanvas UI exposes all 7 workspace sections', await page.locator('.workspace-nav-item').count() === 7);
    await page.locator('[data-sidebar-target="git"]').click();
    await page.waitForSelector('#gitViews:not(.hidden)', { timeout: 15000 });
    await page.waitForSelector('.git-change-row', { timeout: 20000 });
    check('Git sidebar opens with seeded Changes', await page.locator('#gitChangesView').isVisible());
    check('branch chip shows main and dirty state', (await page.locator('#gitBranchChip').getAttribute('data-git-branch')) === 'main' && Number(await page.locator('#gitBranchChip').getAttribute('data-git-dirty-count')) >= 1);
    const before = await getGitState(session);
    const dirtyCount = Number(await page.locator('#gitBranchChip').getAttribute('data-git-dirty-count'));
    check('branch chip dirty count matches Git state', dirtyCount === before.counts.staged + before.counts.unstaged + before.counts.untracked + before.counts.conflicted, dirtyCount + ' vs ' + JSON.stringify(before.counts));
    result.beforeSha = before.repo.sha;
    result.beforeCounts = before.counts;
    await writeFile(path.join(session.evidenceDir, 'state-before.json'), JSON.stringify(before, null, 2) + '\n', 'utf8');
    await page.screenshot({ path: screenshotPath(session, '01-git-changes.png') });
    result.evidence.push('01-git-changes.png', 'state-before.json');

    const docName = session.docPath.split('/').pop();
    const docRow = page.locator('.git-change-row').filter({ hasText: docName }).first();
    check('seeded Hcanvas document is a changed file', await docRow.count() === 1, session.docPath);
    if (await docRow.count()) {
      const opener = docRow.locator('[data-git-action="open-diff"]');
      if (await opener.count()) await opener.first().click(); else await docRow.locator('.git-change-name, .git-change-path').first().click().catch(() => undefined);
      await page.waitForSelector('.git-semantic-diff', { timeout: 15000 });
      const semantic = await page.locator('.git-semantic-diff').innerText();
      check('Hcanvas document opens the semantic diff by default', semantic.includes('Verification overview') && semantic.includes('working change'));
      await page.screenshot({ path: screenshotPath(session, '02-semantic-diff.png') });
      result.evidence.push('02-semantic-diff.png');
      const close = page.locator('.workspace-tab.view-tab .tab-close').first();
      if (await close.count()) await close.click();
      await page.waitForFunction(() => !document.querySelector('.git-diff-shell'), undefined, { timeout: 10000 }).catch(() => undefined);
    }

    let staged = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await page.waitForFunction(() => document.querySelector('#gitStageAllBtn') && !document.querySelector('#gitStageAllBtn').disabled);
      await page.locator('#gitStageAllBtn').click();
      await sleep(600);
      const current = await getGitState(session);
      if (current.counts.staged > 0 && current.counts.unstaged === 0 && current.counts.untracked === 0 && current.counts.conflicted === 0) { staged = current; break; }
      await page.locator('#gitRefreshBtn').click();
      await sleep(700);
    }
    if (!staged) {
      const stuck = await getGitState(session);
      fail('Stage all did not clear working changes: ' + JSON.stringify(stuck.counts));
    }
    check('Stage all stages every changed file', staged.counts.staged >= before.counts.staged + 1, JSON.stringify(staged.counts));
    await page.waitForFunction(() => document.querySelector('#gitCommitBtn') && !document.querySelector('#gitCommitBtn').disabled);
    await page.locator('#gitCommitMessage').fill(message);
    await page.locator('#gitCommitBtn').click();
    const after = await waitFor('UI commit completes', async () => {
      const current = await getGitState(session);
      return current.repo.sha !== before.repo.sha && current.counts.staged === 0 && current.counts.unstaged === 0 && current.counts.untracked === 0 ? current : null;
    }, 30000);
    result.afterSha = after.repo.sha;
    result.afterCounts = after.counts;
    await writeFile(path.join(session.evidenceDir, 'state-after.json'), JSON.stringify(after, null, 2) + '\n', 'utf8');
    const log = await getLog(session);
    const top = log.commits?.[0];
    check('commit appears in Git log with the entered message', Boolean(top && top.subject === message && top.sha === after.repo.sha), top?.subject || '');
    const gitSubject = runSync('git', ['-C', session.projectDir, 'log', '-1', '--pretty=%s'], { cwd: repoRoot, timeoutMs: 10000 });
    check('git CLI confirms the commit subject', gitSubject === message, gitSubject);
    await page.screenshot({ path: screenshotPath(session, '03-after-commit.png') });
    result.evidence.push('03-after-commit.png', 'state-after.json', 'result.json');
    check('no browser page errors', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
    result.passed = failures === 0;
  } catch (error) {
    failures += 1;
    result.error = String(error?.stack || error);
    console.error('DRIVE ERROR ' + (error?.message || error));
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    result.finishedAt = new Date().toISOString();
    result.checksFailed = failures;
    result.checks = checkLog.slice();
    await writeFile(path.join(session.evidenceDir, 'result.json'), JSON.stringify(result, null, 2) + '\n').catch(() => undefined);
  }
  if (failures) { console.error('drive git-changes FAILED — run cleanup before retrying: node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup --run-id ' + runId); process.exitCode = 1; }
  else console.log('drive git-changes passed. Evidence: ' + session.evidenceDir);
}

async function cleanup(flags) {
  const runId = await resolveRunId(flags);
  const session = await readSession(runId);
  failures = 0;
  const aliveBefore = Number.isInteger(session.pid) && isPidAlive(session.pid);
  check('recorded process found', aliveBefore, 'pid=' + session.pid);
  if (aliveBefore) {
    killTree(session.pid);
    await waitFor('recorded process stops', () => !isPidAlive(session.pid), 15000, 250).catch(() => undefined);
    if (isPidAlive(session.pid)) { try { process.kill(session.pid, 'SIGKILL'); } catch { /* best effort */ } await sleep(500); }
  }
  check('recorded process is stopped', !isPidAlive(session.pid));
  const scratchLooksOurs = session.scratchDir && path.basename(session.scratchDir).startsWith('hcanvas-verify-') && path.resolve(path.dirname(session.scratchDir)) === path.resolve(os.tmpdir());
  check('scratch path is a verify-hcanvas temp dir', Boolean(scratchLooksOurs), session.scratchDir);
  if (scratchLooksOurs) await rm(session.scratchDir, { recursive: true, force: true });
  check('scratch state removed', !existsSync(session.scratchDir));
  const evidenceExists = existsSync(session.evidenceDir);
  let evidenceFiles = [];
  try { evidenceFiles = await readdir(session.evidenceDir); } catch { /* missing */ }
  check('evidence retained after teardown', evidenceExists && evidenceFiles.includes('session.json'), session.evidenceDir);
  const report = { runId, cleanedAt: new Date().toISOString(), pid: session.pid, wasAlive: aliveBefore, scratchRemoved: !existsSync(session.scratchDir), evidenceDir: session.evidenceDir, evidenceFiles };
  await writeFile(path.join(session.evidenceDir, 'cleanup.json'), JSON.stringify(report, null, 2) + '\n', 'utf8').catch(() => undefined);
  console.log('cleanup: evidence retained at ' + session.evidenceDir);
  if (failures) process.exitCode = 1;
}

function usage() {
  console.log('verify-hcanvas — isolated Hcanvas verification session helper');
  console.log('');
  console.log('  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch [--run-id <id>] [--seed git]');
  console.log('  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor [--run-id <id>]');
  console.log('  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs drive git-changes [--run-id <id>]');
  console.log('  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup [--run-id <id>]');
  console.log('');
  console.log('launch prints a run id and writes plan/verify-hcanvas/<run-id>/session.json.');
  console.log('When one run is active you may omit --run-id (latest pointer is used).');
  console.log('Always use an explicit --run-id when runs overlap.');
}

try {
  const cliArgs = process.argv.slice(2);
  if (!cliArgs.length || cliArgs[0] === '--help' || cliArgs[0] === '-h' || cliArgs[0] === 'help') { usage(); process.exit(0); }
  const { command, flags, plain } = parse(cliArgs);
  if (flags.help) usage();
  else if (command === 'launch') await launch(flags);
  else if (command === 'doctor') await doctor(flags);
  else if (command === 'drive') {
    if (plain[0] !== 'git-changes') throw new UsageError('drive currently supports: git-changes');
    await driveGitChanges(flags);
  } else if (command === 'cleanup') await cleanup(flags);
  else throw new UsageError('Unknown command: ' + command);
} catch (error) {
  console.error((error instanceof UsageError ? '' : 'verify-hcanvas: ') + (error?.message || error));
  if (error?.stack && !(error instanceof UsageError)) console.error(String(error.stack).split('\n').slice(1, 4).join('\n'));
  if (!(error instanceof UsageError)) console.error('If a server was left behind: node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup');
  process.exitCode = error?.exitCode || 1;
}
