#!/usr/bin/env node
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { startHcanvasServer } from '../dist/src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../dist/src/hcanvas/agent/fakeProvider.js';

const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
};
async function waitForValue(read, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Timed out waiting for Agent state');
}
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-panel-e2e-'));
let browser;
let server;
try {
  const provider = new FakeHcanvasProvider();
  process.env.HCANVAS_CONFIG_HOME = path.join(workspace, '.config');
  process.env.HCANVAS_HOME = path.join(workspace, '.home');
  process.env.HADAMARD_HOME = path.join(workspace, '.hadamard');
  server = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(workspace, '.config'), port: 0, agentProvider: provider });
  const doc = (await server.store.listDocs())[0];
  const other = await server.store.createDoc({ title: 'Search target', preset: { id: 'infinite', title: 'Infinite', mode: 'infinite', width: 1000, height: 800, background: '#fff', blocks: [{ id: 'block_quantum', type: 'text', x: 0, y: 0, w: 200, h: 60, z: 0, text: 'Quantum searchable text' }] } });
  await server.store.activate({ docId: doc.id });
  assert('E2E documents are ready', Boolean(doc && other));
  browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.stack || error.message); });
  await page.goto(server.url, { waitUntil: 'domcontentloaded' });
  await page.locator('#agentBtn').click();
  await page.locator('#hcanvasAgentPanel').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('[data-agent-model] option')].some(option => option.value === 'fake-model'));
  assert('Model picker only shows models for the active Provider', !(await page.locator('[data-agent-model] option[value="deepseek-chat"]').count()));
  await page.locator('[data-agent-input]').fill('first line');
  await page.locator('[data-agent-input]').press('Shift+Enter');
  await page.locator('[data-agent-input]').type('second line');
  assert('Shift+Enter inserts a newline instead of sending', (await page.locator('[data-agent-input]').inputValue()).includes('\n'));
  await page.locator('[data-agent-input]').fill('');
  const run = async (scope, input) => {
    await page.locator('[data-agent-new-quick]').click();
    await page.locator('[data-agent-scope]').selectOption(scope);
    await page.locator('[data-agent-input]').fill(input);
    await page.locator('[data-agent-input]').press('Enter');
  };
  await run('page', '[read] inspect this page');
  await page.waitForFunction(() => document.querySelector('#hcanvasAgentPanel')?.getAttribute('data-agent-status') === 'completed' && document.querySelector('[data-agent-timeline]')?.textContent?.includes('document_read'));
  assert('Agent panel completes a scoped read task with runtime events', true);
  assert('Enter sends once and streaming renders one assistant message', await page.locator('.ac-message').count() === 1, String(await page.locator('.ac-message').count()));
  assert('A completed tool is updated in place', await page.locator('.ac-tool.completed').count() === 1);
  await page.waitForFunction(() => Boolean(document.querySelector('.ac-task-row.active .ac-task-status.status-completed')));
  assert('Task list status refreshes after completion', true);
  const retryTaskId = await page.locator('#hcanvasAgentPanel').getAttribute('data-agent-task');
  await page.locator('[data-agent-retry]').click();
  await waitForValue(() => {
    const runs = server.agentTasks.getSnapshot(retryTaskId).runs;
    return runs.length === 2 && runs.at(-1).status === 'completed';
  });
  assert('Retry starts a second managed run for rework', server.agentTasks.getSnapshot(retryTaskId).runs.map(run => run.attempt).join(',') === '1,2');

  await run('workspace', '[search] find Quantum');
  await page.waitForFunction(() => document.querySelector('#hcanvasAgentPanel')?.getAttribute('data-agent-status') === 'completed');
  assert('Workspace scope reads the matching document through cross-document search', server.audit.list({ source: 'agent', action: 'content.search', status: 'succeeded' }).length === 1 && JSON.stringify(provider.requests).includes(other.id));

  await run('document', '[write] add page');
  await page.locator('[data-approval]').waitFor();
  const beforePreview = (await server.store.readDoc(doc.id)).revision;
  await page.locator('[data-agent-preview-btn]').click();
  await page.locator('[data-agent-preview]').waitFor();
  assert('Approval preview is a non-mutating Dry Run', (await server.store.readDoc(doc.id)).revision === beforePreview);
  assert('Approval preview renders a visual diff', await page.locator('.proposal-diff-section').count() === 1);
  await page.locator('[data-agent-approve]').click();
  await page.waitForFunction(() => document.querySelector('#hcanvasAgentPanel')?.getAttribute('data-agent-status') === 'waiting_review');
  assert('Approved write applies exactly once', (await server.store.readDoc(doc.id)).revision === beforePreview + 1);
  await page.locator('[data-agent-accept]').click();
  await page.waitForFunction(() => document.querySelector('#hcanvasAgentPanel')?.getAttribute('data-agent-status') === 'completed');
  assert('User can accept Agent changes', true);
  await page.locator('[data-agent-review]').click();
  await page.locator('[data-agent-review-panel]').waitFor();
  assert('Review opens the run history with an open-document action', await page.locator('.agent-review-run').count() >= 1 && await page.locator('[data-agent-open-doc]').count() === 1);
  await page.locator('[data-agent-review]').click();

  await run('page', '[slow] wait for cancellation');
  await waitForValue(() => server.agentTasks.listTasks().some(item => item.status === 'running'));
  await page.locator('[data-agent-send]').click();
  await waitForValue(() => server.agentTasks.listTasks().some(item => item.status === 'cancelled'));
  assert('Send becomes Stop and cancels an active provider run', true);

  await page.locator('.page-open', { hasText: 'Canvas playground' }).click();
  await page.locator('.block-wrap .block-hit').first().click();
  await page.locator('#sendSelectionToAgent').click();
  await page.waitForFunction(() => document.querySelector('[data-agent-scope]')?.value === 'selection');
  assert('Canvas selection opens a selection-scoped task draft', true);
  await page.locator('#hcanvasAgentPanel [data-agent-close]').click();
  await page.locator('#sendSelectionToAgentCode').click();
  await page.locator('#agentHandoffTitle').waitFor();
  assert('Advanced Agent code remains available separately', true);
  await page.locator('.agent-handoff [data-agent-close]').click();
  await page.locator('.agent-handoff').waitFor({ state: 'detached' });

  const latest = await server.store.readDoc(doc.id);
  await server.store.applyOps(doc.id, {
    baseRevision: latest.revision,
    ops: [{
      op: 'add_page',
      page: {
        id: 'page_agent_ui_notebook', name: 'Agent Notebook', mode: 'extension', width: 1000, height: 800, background: '#fff',
        extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'nbcell_ui', kind: 'markdown', source: '# Notebook selection' }] } },
      },
    }],
  });
  await page.locator('#refreshWorkspaceBtn').click();
  await page.locator('.page-open', { hasText: 'Agent Notebook' }).click();
  await page.waitForFunction(() => (document.querySelector('[data-nb-cell="nbcell_ui"]')?.getBoundingClientRect().width || 0) > 0, null, { timeout: 15000 });
  await page.locator('[data-nb-cell="nbcell_ui"]').click();
  await page.locator('[data-nb-agent]').click();
  await page.waitForFunction(() => document.querySelector('[data-agent-scope]')?.value === 'selection');
  assert('Notebook selection uses the same Agent draft panel', true);
  assert('Agent panel has no browser errors', errors.length === 0, errors.join('; '));
  console.log('Hcanvas Agent panel E2E passed');
} finally {
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
  await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
}
