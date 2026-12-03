import type { HcAgentAuditEntry } from './semanticActions.js';
import { HcSelectionError, HC_SELECTION_EVENT, type HcSelectionContext, type HcSelectionInput } from '../agent/selectionTypes.js';
import { canvasSelectionInput } from './selectionCapture.js';
import type { HcanvasAgentBridge, HcanvasAgentBridgeDeps } from './agentBridge.js';
import { agentTargetCli, agentTargetJson } from '../agent/targetTypes.js';
import { agentTargetFromSelection } from './agentTargetResolver.js';
import { setDialogBackgroundInert, trapDialogFocus } from './modalHost.js';

const DEFAULT_CODE = `const selection = await hc.selection.get();
return {
  selectionId: selection.selectionId,
  revision: selection.revision,
  items: selection.items.map(item => ({ id: item.id, type: item.type, view: item.view }))
};`;

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function notify(message: string): void {
  const element = document.createElement('div');
  element.className = 'agent-handoff-notice';
  element.setAttribute('role', 'alert');
  element.textContent = message;
  document.body.appendChild(element);
  setTimeout(() => element.remove(), 5000);
}

export interface HcAgentHandoffDeps extends HcanvasAgentBridgeDeps {
  bridge: HcanvasAgentBridge;
  getSelectedBlockIds(): string[];
  session: string;
}

export function installAgentHandoff(deps: HcAgentHandoffDeps): () => void {
  let dialog: HTMLElement | null = null;
  let activeAbort: AbortController | null = null;
  let returnFocus: HTMLElement | null = null;

  const close = (): void => {
    const openDialog = dialog;
    activeAbort?.abort();
    activeAbort = null;
    dialog?.remove();
    dialog = null;
    if (openDialog) {
      setDialogBackgroundInert(false);
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
      returnFocus = null;
    }
  };

  const open = (input: HcSelectionInput): void => {
    close();
    returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let context: HcSelectionContext;
    try { context = deps.bridge.selections.capture(input); }
    catch (error) { notify(error instanceof Error ? error.message : String(error)); return; }
    const target = agentTargetFromSelection(context, deps.getDocument(), deps.getDocument()?.pages.find(page => page.id === deps.getActivePageId()) || null, deps.session);
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop agent-handoff-backdrop';
    backdrop.innerHTML = '<section class="modal agent-handoff" role="dialog" aria-modal="true" aria-labelledby="agentHandoffTitle">' +
      '<header class="modal-head"><div><span class="agent-handoff-kicker">SELECTION → AGENT</span><strong id="agentHandoffTitle">Send selection to Agent</strong><small>' + escapeHtml(target.document.title + ' / ' + target.page.title) + ' · revision ' + context.revision + '</small></div><button type="button" class="icon-btn" data-agent-close aria-label="Close Agent handoff">×</button></header>' +
      '<div class="modal-body agent-handoff-body"><aside class="agent-selection-preview"><div class="agent-section-title">Shared selection <span>' + context.items.length + '</span></div><p>Only the selected items are available to this run.</p><div class="agent-selection-items">' + context.items.map(item => '<article><strong>' + escapeHtml(item.label) + '</strong><span>' + escapeHtml(item.type + ' · ' + item.view) + '</span><code>' + escapeHtml(item.id) + '</code></article>').join('') + '</div><div class="agent-selection-id"><span>Agent target</span><div class="agent-target-copy-actions"><button type="button" class="btn tiny" data-agent-copy-target>Copy target</button><button type="button" class="btn tiny" data-agent-copy-cli>Copy CLI command</button></div><details><summary>Temporary selection ID</summary><code data-agent-selection-id>' + escapeHtml(context.selectionId) + '</code><small>Valid only in this window · expires ' + escapeHtml(new Date(context.expiresAt).toLocaleString()) + '</small></details></div></aside>' +
      '<div class="agent-code-pane"><label for="agentCodeInput">Agent code <span>Runs in the isolated Hcanvas Worker</span></label><textarea id="agentCodeInput" spellcheck="false"></textarea><div class="agent-code-hint"><code>hc.selection.get()</code> returns this snapshot. Use <code>hc.ui</code> for semantic UI actions.</div><div class="agent-run-status" data-agent-status role="status">Ready. Nothing runs until you click Run code.</div><pre class="agent-run-result hidden" data-agent-result></pre><section class="agent-audit hidden" data-agent-audit><div class="agent-section-title">Action audit</div><ol></ol></section></div></div>' +
      '<footer class="modal-foot"><span class="agent-handoff-safety">Network and filesystem access are not available to model code.</span><button type="button" class="btn" data-agent-cancel disabled>Cancel run</button><button type="button" class="btn primary" data-agent-run>Run code</button></footer></section>';
    document.body.appendChild(backdrop);
    dialog = backdrop;
    setDialogBackgroundInert(true);
    const code = backdrop.querySelector<HTMLTextAreaElement>('#agentCodeInput')!;
    const runButton = backdrop.querySelector<HTMLButtonElement>('[data-agent-run]')!;
    const cancelButton = backdrop.querySelector<HTMLButtonElement>('[data-agent-cancel]')!;
    const status = backdrop.querySelector<HTMLElement>('[data-agent-status]')!;
    const result = backdrop.querySelector<HTMLElement>('[data-agent-result]')!;
    const audit = backdrop.querySelector<HTMLElement>('[data-agent-audit]')!;
    code.value = DEFAULT_CODE;
    const showAudit = (entries: HcAgentAuditEntry[]): void => {
      audit.classList.toggle('hidden', !entries.length);
      audit.querySelector('ol')!.innerHTML = entries.map(entry => '<li class="' + (entry.ok ? 'ok' : 'failed') + '"><code>' + escapeHtml(entry.action) + '</code><span>' + escapeHtml(entry.ref || '') + '</span><small>' + escapeHtml(entry.ok ? entry.durationMs + ' ms' : entry.error || 'Failed') + '</small></li>').join('');
    };
    const run = async (): Promise<void> => {
      if (activeAbort) return;
      activeAbort = new AbortController();
      runButton.disabled = true;
      cancelButton.disabled = false;
      code.readOnly = true;
      status.dataset.tone = 'running';
      status.textContent = 'Running in the isolated Worker…';
      result.classList.add('hidden');
      try {
        const execution = await deps.bridge.runCode(code.value, { selectionId: context.selectionId, timeoutMs: 20000, signal: activeAbort.signal });
        result.textContent = JSON.stringify(execution.result ?? null, null, 2);
        result.classList.remove('hidden');
        showAudit(execution.audit);
        status.dataset.tone = 'success';
        status.textContent = 'Completed · ' + execution.audit.length + ' audited action' + (execution.audit.length === 1 ? '' : 's');
      } catch (error) {
        const failure = error as Error & { audit?: HcAgentAuditEntry[] };
        showAudit(failure.audit || []);
        status.dataset.tone = 'error';
        status.textContent = failure.message || String(failure);
      } finally {
        activeAbort = null;
        if (dialog === backdrop) {
          runButton.disabled = false;
          cancelButton.disabled = true;
          code.readOnly = false;
        }
      }
    };
    runButton.addEventListener('click', () => { void run(); });
    cancelButton.addEventListener('click', () => activeAbort?.abort());
    backdrop.querySelector('[data-agent-copy-target]')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(agentTargetJson(target)).then(() => { status.textContent = 'Target JSON copied. It includes document, page, cell and window details, but no token.'; }).catch(() => notify('Could not access the clipboard. Select the target manually.'));
    });
    backdrop.querySelector('[data-agent-copy-cli]')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(agentTargetCli(target, 'run')).then(() => { status.textContent = 'CLI command copied. Replace script.js with your code file.'; }).catch(() => notify('Could not access the clipboard. Select the command manually.'));
    });
    backdrop.querySelectorAll('[data-agent-close]').forEach(button => button.addEventListener('click', close));
    backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
    code.focus();
  };

  const onSelection = (event: Event): void => {
    const input = (event as CustomEvent<HcSelectionInput>).detail;
    const doc = deps.getDocument();
    if (input?.source.kind === 'page' && doc?.id === input.source.docId) input.revision = doc.revision;
    open(input);
  };
  const onClick = (event: MouseEvent): void => {
    if (!(event.target as Element | null)?.closest('#sendSelectionToAgent')) return;
    const doc = deps.getDocument();
    const pageId = deps.getActivePageId();
    if (!doc || !pageId) { notify('Open a canvas and select at least one block first.'); return; }
    try { open(canvasSelectionInput(doc, pageId, deps.getSelectedBlockIds())); }
    catch (error) { notify(error instanceof Error ? error.message : String(error)); }
  };
  const onKeydown = (event: KeyboardEvent): void => {
    if (!dialog) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (trapDialogFocus(event, dialog)) { event.stopPropagation(); return; }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.stopPropagation(); const button = dialog.querySelector<HTMLButtonElement>('[data-agent-run]'); if (!button?.disabled) button?.click(); }
  };
  document.addEventListener(HC_SELECTION_EVENT, onSelection);
  document.addEventListener('click', onClick);
  document.addEventListener('keydown', onKeydown, true);
  return () => { close(); document.removeEventListener(HC_SELECTION_EVENT, onSelection); document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKeydown, true); };
}

export function selectionErrorCode(error: unknown): string {
  if (error instanceof HcSelectionError) return error.code;
  const code = (error as { errorCode?: unknown } | null)?.errorCode;
  return typeof code === 'string' && code.startsWith('selection_') ? code : 'agent_execution_failed';
}
