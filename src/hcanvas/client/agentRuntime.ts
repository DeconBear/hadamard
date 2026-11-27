import { installHcanvasAgentBridge, type HcanvasAgentBridge, type HcanvasAgentBridgeDeps } from './agentBridge.js';
import { installAgentHandoff } from './agentHandoff.js';
import { installAgentWindowChannel } from './agentWindowChannel.js';
import { createNotebookFigureAgent } from './notebookFigureAgent.js';
import { installNotebookCanvasFigures } from './notebookCanvasFigures.js';
import { activeNotebookSourceFromDom, notebookCellExistsInDom, resolveAgentTarget } from './agentTargetResolver.js';

export interface HcanvasAgentRuntimeDeps extends HcanvasAgentBridgeDeps {
  getSelectedBlockIds(): string[];
  session: string;
  token: string;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  selectBlocks(ids: string[]): void;
  navigate(docId: string, pageId: string): Promise<void>;
  openFile(rootId: string, path: string): Promise<void>;
  flushSources(): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export function installHcanvasAgentRuntime(deps: HcanvasAgentRuntimeDeps): HcanvasAgentBridge {
  const insertFigure = createNotebookFigureAgent({ request: deps.request, getDocument: deps.getDocument });
  const bridge = installHcanvasAgentBridge({ ...deps, insertFigure });
  installAgentHandoff({ ...deps, bridge });
  installAgentWindowChannel({ bridge, session: deps.session, token: () => deps.token, request: deps.request, resolveTarget: target => resolveAgentTarget(target, { session: deps.session, getDocument: deps.getDocument, getActivePageId: deps.getActivePageId, getActiveNotebookSource: () => activeNotebookSourceFromDom(), hasNotebookCell: notebookCellExistsInDom }) });
  installNotebookCanvasFigures(deps);
  return bridge;
}
