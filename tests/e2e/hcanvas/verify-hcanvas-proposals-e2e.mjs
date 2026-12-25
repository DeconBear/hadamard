
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = 47036;
const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-proposal-preview-'));
const server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
  cwd: root,
  env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
  stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
});
let output = '';
const info = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('startup timeout ' + output)), 20000);
  server.stdout.on('data', chunk => {
    output += String(chunk);
    for (const line of output.split(/\r?\n/)) { try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch {} }
  });
  server.stderr.on('data', chunk => { output += String(chunk); });
  server.once('error', reject);
});
const base = info.url.replace(/\/$/, '');
const api = async (pathname, init = {}) => {
  const response = await fetch(base + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
  return { status: response.status, body: await response.json() };
};
const assert = (name, condition, detail = '') => {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + ': ' + detail);
};
const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Proposal preview', preset: { id: 'infinite', title: 'Proposal page', mode: 'infinite', width: 1280, height: 820, background: '#fff', blocks: [] } }) });
const doc = created.body.doc;
const page = doc.pages[0];
const proposal = await api('/api/docs/' + doc.id + '/proposals', { method: 'POST', body: JSON.stringify({ baseRevision: doc.revision, actor: 'e2e-agent', intent: 'Add a readable proposal block', ops: [{ op: 'add_block', pageId: page.id, block: { id: 'block_proposal_e2e', type: 'text', x: 100, y: 100, w: 420, h: 120, z: 1, text: 'Proposed readable text' } }] }) });
assert('proposal created', proposal.status === 201, JSON.stringify(proposal.body));
const proposalId = proposal.body.proposal.id;

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
tab.setDefaultTimeout(20000);
const pageErrors = [];
tab.on('pageerror', error => pageErrors.push(error.message));
await tab.goto(base, { waitUntil: 'domcontentloaded' });
await tab.waitForTimeout(1000);
await tab.locator('[data-sidebar-target="canvases"]').click();
await tab.waitForTimeout(250);
await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
await tab.waitForTimeout(500);
await tab.locator('[data-tab="proposals"]').click();
await tab.waitForTimeout(300);
const card = tab.locator('.proposal-card').first();
await card.waitFor();
assert('proposal card uses readable operation summary instead of raw JSON only', await card.locator('.proposal-op-summary').getByText('Add text block').count() === 1 && await card.locator('.proposal-raw').count() === 1);
assert('pending proposal stays expanded without a collapse toggle', await card.locator('.proposal-collapse-toggle').count() === 0 && await card.locator('.proposal-op-summary').isVisible());
await card.locator('[data-preview]').click();
await tab.locator('.proposal-preview-modal').waitFor();
assert('proposal preview shows before/after sections', await tab.locator('.proposal-preview-modal .proposal-diff-section').count() > 0 && await tab.locator('.proposal-preview-modal').innerText().then(text => /before/i.test(text) && /after/i.test(text) && text.includes('Proposed readable text')));
assert('proposal preview is read-only and decisions stay on the card', await tab.locator('.proposal-preview-modal [data-proposal-preview-accept]').count() === 0 && await tab.locator('.proposal-preview-modal [data-proposal-preview-reject]').count() === 0 && await tab.locator('.proposal-preview-modal [data-proposal-preview-close]').count() === 2);
await tab.locator('.proposal-preview-modal [data-proposal-preview-close]').first().click();
await tab.waitForTimeout(200);
await card.locator('[data-feedback-input="' + proposalId + '"]').fill('Please keep the title and make the text shorter.');
await card.locator('[data-feedback-send="' + proposalId + '"]').click();
await tab.waitForTimeout(500);
assert('feedback is rendered in the proposal thread', await tab.locator('.proposal-feedback-item').getByText('Please keep the title').count() === 1);
const afterFeedback = (await api('/api/docs/' + doc.id)).body.doc;
assert('agent can read feedback from the proposal', afterFeedback.proposals[0]?.feedback?.[0]?.text?.includes('Please keep the title'), JSON.stringify(afterFeedback.proposals[0]?.feedback));
await tab.locator('.proposal-card').first().locator('[data-preview]').click();
await tab.locator('.proposal-preview-modal').waitFor();
await tab.locator('.proposal-preview-modal [data-proposal-preview-close]').first().click();
const accept = tab.locator('.proposal-card').first().locator('[data-accept]');
await accept.hover();
await tab.mouse.down();
await tab.waitForFunction(() => {
  const button = document.querySelector('.proposal-card [data-accept]');
  return button instanceof HTMLElement && getComputedStyle(button).transform !== 'none';
});
assert('Accept visibly depresses under a real mouse press', await accept.evaluate(button => getComputedStyle(button).transform !== 'none'));
await tab.mouse.up();
await tab.waitForTimeout(800);
const afterAccept = (await api('/api/docs/' + doc.id)).body.doc;
assert('card Accept applies the proposal after closing its read-only preview', afterAccept.proposals[0]?.status === 'accepted' && afterAccept.pages[0].blocks?.some(block => block.id === 'block_proposal_e2e'));
const acceptedCard = tab.locator('.proposal-card[data-proposal-status="accepted"]').first();
assert('accepted proposal is collapsed by default', await acceptedCard.locator('.proposal-collapsible-content').isHidden() && await acceptedCard.locator('.proposal-collapse-toggle').getAttribute('aria-expanded') === 'false');
await acceptedCard.locator('.proposal-collapse-toggle').click();
assert('accepted proposal expands details on demand', await acceptedCard.locator('.proposal-collapsible-content').isVisible() && await acceptedCard.locator('.proposal-raw').count() === 1 && await acceptedCard.locator('.proposal-collapse-toggle').getAttribute('aria-expanded') === 'true');
await acceptedCard.locator('.proposal-collapse-toggle').click();
assert('accepted proposal collapses again', await acceptedCard.locator('.proposal-collapsible-content').isHidden());

const rejectedProposal = await api('/api/docs/' + doc.id + '/proposals', { method: 'POST', body: JSON.stringify({ baseRevision: afterAccept.revision, actor: 'e2e-agent', intent: 'Reject this secondary proposal', ops: [{ op: 'add_block', pageId: page.id, block: { id: 'block_rejected_e2e', type: 'text', x: 160, y: 160, w: 320, h: 100, z: 2, text: 'Rejected text' } }] }) });
assert('secondary proposal created for rejection', rejectedProposal.status === 201, JSON.stringify(rejectedProposal.body));
await tab.locator('.proposal-card[data-proposal-status="pending"]').first().locator('[data-reject]').click();
await tab.waitForTimeout(600);
const rejectedCard = tab.locator('.proposal-card[data-proposal-status="rejected"]').first();
assert('rejected proposal is collapsed by default', await rejectedCard.locator('.proposal-collapsible-content').isHidden() && await rejectedCard.locator('.proposal-collapse-toggle').getAttribute('aria-expanded') === 'false');
await rejectedCard.locator('.proposal-collapse-toggle').click();
assert('rejected proposal also expands details on demand', await rejectedCard.locator('.proposal-collapsible-content').isVisible());
assert('no browser page errors in proposal flow', pageErrors.length === 0, pageErrors.join('; '));
console.log('Hcanvas proposal preview/feedback E2E passed');
await browser.close();
server.kill();
await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
