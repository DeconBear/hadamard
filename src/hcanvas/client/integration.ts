import type { HcDocument } from '../types.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import type { HcAgentTarget } from '../agent/targetTypes.js';
import { writeClipboardText } from './clipboard.js';

export const HC_AGENT_DRAFT_EVENT = 'hcanvas:agent-task-draft';
export const HC_AGENT_PROMPT_EVENT = 'hcanvas:agent-prompt';

let agentUiEnabled = false;

/** Connection entry points are paused while the two apps are stabilized separately. */
export function setHcanvasAgentUiEnabled(value: boolean): void {
  agentUiEnabled = value;
}

export function isHcanvasAgentUiEnabled(): boolean {
  return agentUiEnabled;
}

export interface HadamardIntegrationStatus {
  supported: boolean;
  installed: boolean;
  running: boolean;
  path?: string;
  version?: string;
  workspace?: string;
  downloadUrl: string;
  error?: string;
}

export interface HadamardOpenResult extends HadamardIntegrationStatus {
  ok: boolean;
}

declare global {
  interface Window {
    hcanvasDesktop?: {
      integrationStatus?(): Promise<HadamardIntegrationStatus>;
      openHadamard?(): Promise<HadamardOpenResult>;
      openExternal?(url: string): Promise<boolean>;
    };
  }
}

interface IntegrationDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  getSelectedBlockIds(): string[];
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  openModal(html: string): void;
  closeModal(): void;
}

const DOWNLOAD_URL = 'https://github.com/DeconBear/hadamard/releases';

function escape(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export interface HcanvasIntegration {
  install(): void;
  openCurrent(): Promise<void>;
  openSelection(selection: HcSelectionContext, target?: HcAgentTarget): Promise<void>;
  openPrompt(prompt: string, detail?: { selection?: HcSelectionContext; target?: HcAgentTarget }): Promise<void>;
  status(): Promise<HadamardIntegrationStatus>;
}

export function installHcanvasIntegration(deps: IntegrationDeps): HcanvasIntegration {
  const desktop = () => window.hcanvasDesktop;
  const currentContext = (): { docId?: string; pageId?: string; blockIds: string[] } => {
    const doc = deps.getDocument();
    const pageId = deps.getActivePageId();
    return {
      ...(doc?.id ? { docId: doc.id } : {}),
      ...(pageId ? { pageId } : {}),
      blockIds: deps.getSelectedBlockIds(),
    };
  };
  const postContext = async (extra: Record<string, unknown> = {}): Promise<void> => {
    try {
      await deps.request('/api/integration/v1/context', {
        method: 'POST',
        body: JSON.stringify({ ...currentContext(), ...extra }),
      });
    } catch {
      // Opening Hadamard is still useful when context publishing fails.
    }
  };
  const showInstallPrompt = (status: HadamardIntegrationStatus): void => {
    const url = status.downloadUrl || DOWNLOAD_URL;
    deps.openModal('<div class="modal small"><div class="modal-head"><div><strong>Hadamard is not installed</strong><small>Hcanvas uses Hadamard\'s agent and document tools.</small></div><button class="icon-btn" data-close>×</button></div>' +
      '<div class="modal-body"><p class="hint-card">Install Hadamard, then reopen Hcanvas. The apps connect automatically; no token or pairing step is required.</p>' +
      '<p class="muted">' + escape(url) + '</p></div>' +
      '<div class="modal-foot"><button class="btn" data-close>Later</button><button class="btn primary" data-integration-download>Download Hadamard</button></div></div>');
    document.querySelector<HTMLElement>('[data-integration-download]')?.addEventListener('click', () => {
      deps.closeModal();
      if (desktop()?.openExternal) void desktop()!.openExternal!(url);
      else window.open(url, '_blank', 'noopener');
    });
  };
  const open = async (extra: Record<string, unknown> = {}): Promise<void> => {
    await postContext(extra);
    const bridge = desktop();
    if (!bridge?.openHadamard) {
      showInstallPrompt({ supported: false, installed: false, running: false, downloadUrl: DOWNLOAD_URL });
      return;
    }
    try {
      const result = await bridge.openHadamard();
      if (!result.installed) showInstallPrompt(result);
      else if (!result.ok) deps.toast(result.error || 'Could not focus Hadamard. Switch to it from the taskbar.', 'error');
    } catch (error) {
      deps.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  };
  const tryDraftHandoff = async (
    initialPrompt: string,
    detail: { selection?: HcSelectionContext; target?: HcAgentTarget } = {},
  ): Promise<boolean> => {
    const context = currentContext();
    const selection = detail.selection;
    const selectionSource = selection?.source.kind === 'page' ? selection.source : null;
    if ((selection && !selectionSource) || (!selection && !context.docId)) return false;
    try {
      const listing = await deps.request<{ sessions?: Array<{ id: string; title?: string; preview?: string }> }>(
        '/api/integration/v1/hadamard/sessions',
      );
      const draftId = globalThis.crypto?.randomUUID?.() || 'draft-' + Date.now().toString(36);
      const options = (listing.sessions || []).map(session =>
        '<option value="' + escape(session.id) + '">' + escape(session.title || session.preview || session.id) + '</option>').join('');
      const scopeControl = selection
        ? '<p class="muted">Selection · ' + escape(selection.items.length) + ' item(s)</p>'
        : '<label class="field"><span>Reference scope</span><select id="hcanvasDraftScope"><option value="page">Current page</option><option value="document">Whole document</option></select></label>';
      deps.openModal('<div class="modal small"><form id="hcanvasDraftForm"><div class="modal-head"><div><strong>Send to Hadamard</strong><small>Writes an editable composer draft. Nothing is executed automatically.</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
        '<div class="modal-body"><label class="field"><span>Target conversation</span><select id="hcanvasDraftTarget"><option value="">+ New conversation</option>' + options + '</select></label>' +
        scopeControl + '<label class="field"><span>Prompt</span><textarea id="hcanvasDraftPrompt" rows="5">' + escape(initialPrompt) + '</textarea></label><p id="hcanvasDraftStatus" class="muted"></p></div>' +
        '<div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn primary">Send draft</button></div></form></div>');
      const form = document.querySelector<HTMLFormElement>('#hcanvasDraftForm');
      form?.addEventListener('submit', event => {
        event.preventDefault();
        void (async () => {
          const targetId = document.querySelector<HTMLSelectElement>('#hcanvasDraftTarget')?.value || '';
          const scope = document.querySelector<HTMLSelectElement>('#hcanvasDraftScope')?.value || 'page';
          const text = document.querySelector<HTMLTextAreaElement>('#hcanvasDraftPrompt')?.value || '';
          const reference = selection
            ? {
                kind: 'selection', docId: selectionSource!.docId, pageId: selectionSource!.pageId,
                selectionId: selection.selectionId, itemIds: selection.items.map(item => item.id), selection,
              }
            : {
                kind: scope === 'page' && context.pageId ? 'page' : 'document',
                docId: context.docId,
                ...(scope === 'page' && context.pageId ? { pageId: context.pageId } : {}),
              };
          try {
            await deps.request('/api/integration/v1/hadamard/draft', {
              method: 'POST',
              body: JSON.stringify({
                draftId,
                target: targetId ? { kind: 'existing', sessionId: targetId } : { kind: 'new' },
                text,
                reference,
              }),
            });
            deps.closeModal();
            deps.toast('Draft sent to Hadamard. Review it and press Send when ready.', 'success');
            await open({
              prompt: text,
              ...(selection ? { selection } : {}),
              ...(detail.target ? { target: detail.target } : {}),
            });
          } catch (error) {
            deps.closeModal();
            if (await writeClipboardText(text)) deps.toast('Draft delivery unavailable; prompt copied for the legacy handoff.', 'info');
            await open({
              prompt: text,
              ...(selection ? { selection } : {}),
              ...(detail.target ? { target: detail.target } : {}),
            });
            deps.toast(error instanceof Error ? error.message : String(error), 'error');
          }
        })();
      });
      return true;
    } catch {
      return false;
    }
  };
  const integration: HcanvasIntegration = {
    install() {
      document.addEventListener(HC_AGENT_DRAFT_EVENT, event => {
        const detail = (event as CustomEvent<{ selection?: HcSelectionContext; target?: HcAgentTarget }>).detail;
        if (detail?.selection) void integration.openSelection(detail.selection, detail.target);
      });
      document.addEventListener(HC_AGENT_PROMPT_EVENT, event => {
        const detail = (event as CustomEvent<{ prompt?: string; selection?: HcSelectionContext; target?: HcAgentTarget }>).detail;
        if (detail?.prompt) void integration.openPrompt(detail.prompt, { selection: detail.selection, target: detail.target });
      });
    },
    async openCurrent() {
      await open();
    },
    async openSelection(selection, target) {
      if (await tryDraftHandoff('Use the selected Hcanvas content for this request.', { selection, ...(target ? { target } : {}) })) return;
      await open({ selection, ...(target ? { target } : {}), blockIds: selection.items.map(item => item.id).slice(0, 500) });
    },
    async openPrompt(prompt, detail = {}) {
      if (await tryDraftHandoff(prompt, detail)) return;
      if (await writeClipboardText(prompt)) deps.toast('Prompt copied — paste it in Hadamard to run this action.', 'info');
      await open({
        prompt,
        ...(detail.selection ? { selection: detail.selection } : {}),
        ...(detail.target ? { target: detail.target } : {}),
        ...(detail.selection ? { blockIds: detail.selection.items.map(item => item.id).slice(0, 500) } : {}),
      });
    },
    async status() {
      const bridge = desktop();
      if (!bridge?.integrationStatus) return { supported: false, installed: false, running: false, downloadUrl: DOWNLOAD_URL };
      try { return await bridge.integrationStatus(); }
      catch (error) { return { supported: false, installed: false, running: false, downloadUrl: DOWNLOAD_URL, error: error instanceof Error ? error.message : String(error) }; }
    },
  };
  return integration;
}
