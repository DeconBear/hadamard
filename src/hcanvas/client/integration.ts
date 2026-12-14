import type { HcDocument } from '../types.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';
import type { HcAgentTarget } from '../agent/targetTypes.js';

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
      await open({ selection, ...(target ? { target } : {}), blockIds: selection.items.map(item => item.id).slice(0, 500) });
    },
    async openPrompt(prompt, detail = {}) {
      try {
        await navigator.clipboard.writeText(prompt);
        deps.toast('Prompt copied — paste it in Hadamard to run this action.', 'info');
      } catch {
        // Clipboard access can be denied in a sandboxed window.
      }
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
