import { applyHcanvasAppearance } from './appearance.js';
import { startLocalization } from './i18n.js';
import { installHcanvasAgentPanel } from './agentPanel.js';
import type { HcDocument } from '../types.js';
import type { HcanvasAppearance } from '../appearance.js';

interface BootConfig {
  token: string;
  workspace: string;
  mode?: string;
  version?: string;
  language?: 'en' | 'zh';
  appearance?: HcanvasAppearance;
}

const boot = JSON.parse(document.getElementById('hc-boot')?.textContent || '{}') as BootConfig;
applyHcanvasAppearance(boot.appearance);
startLocalization(boot.language === 'zh' ? 'zh' : 'en');

const session = 'agent_' + (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 16) : String(Date.now()));
let cachedDoc: HcDocument | null = null;

async function request<T = Record<string, unknown>>(pathname: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'x-hcanvas-token': boot.token,
    'x-hcanvas-client': 'gui',
    'x-hcanvas-actor': 'human',
    'x-hcanvas-window-session': session,
  };
  if (init.body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(pathname, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } });
  const raw = await response.text();
  let payload: unknown = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
  if (!response.ok) {
    const message = payload && typeof payload === 'object' && 'error' in payload ? String((payload as { error?: unknown }).error) : 'Request failed (' + response.status + ')';
    throw new Error(message);
  }
  return payload as T;
}

function toast(message: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  const node = document.createElement('div');
  node.className = 'agent-window-toast ' + kind;
  node.setAttribute('role', 'status');
  node.textContent = message;
  document.body.appendChild(node);
  window.setTimeout(() => node.remove(), kind === 'error' ? 7000 : 4000);
}

async function openDoc(docId: string, pageId?: string): Promise<void> {
  const focused = await window.hcanvasDesktop?.focusDocument?.({ workspace: boot.workspace, docId, ...(pageId ? { pageId } : {}) });
  if (focused === false) toast('The Canvas window for this workspace is no longer open.', 'error');
}

const panel = installHcanvasAgentPanel({
  request,
  getDocument: () => cachedDoc,
  getActivePageId: () => null,
  getSelectedBlockIds: () => [],
  session,
  token: boot.token,
  workspace: boot.workspace,
  openDoc,
  toast,
});

// The document is fetched lazily by the panel for page/document scope.
window.hcanvasDesktop?.onFocusDocument?.(() => { cachedDoc = null; });
// A newly opened window may have been launched with a pending task/selection.
// The main process keeps that payload until the renderer is ready, so a
// did-finish-load race cannot drop the handoff.
void window.hcanvasDesktop?.consumeAgentHandoff?.().then(pending => {
  if (!pending) return;
  if (pending.taskId) panel.openTask(pending.taskId);
  else if (pending.selection) panel.openSelection(pending.selection, pending.target);
}).catch(() => undefined);
