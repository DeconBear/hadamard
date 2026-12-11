import { installHcanvasAgentBridge, type HcanvasAgentBridge, type HcanvasAgentBridgeDeps } from './agentBridge.js';
import { isAgentWindow } from './agentWindow.js';
import { installAgentHandoff } from './agentHandoff.js';
import { installAgentWindowChannel } from './agentWindowChannel.js';
import { createNotebookFigureAgent } from './notebookFigureAgent.js';
import { installNotebookCanvasFigures } from './notebookCanvasFigures.js';
import { activeNotebookSourceFromDom, activateAgentTarget, notebookCellExistsInDom, resolveAgentTarget, agentTargetFromSelection } from './agentTargetResolver.js';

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
  onTaskSelection?(selection: import('../agent/selectionTypes.js').HcSelectionContext, target: ReturnType<typeof agentTargetFromSelection>): void;
}

export function installHcanvasAgentRuntime(deps: HcanvasAgentRuntimeDeps): HcanvasAgentBridge {
  const insertFigure = createNotebookFigureAgent({ request: deps.request, getDocument: deps.getDocument });
  const bridge = installHcanvasAgentBridge({ ...deps, insertFigure });
  installAgentHandoff({ ...deps, bridge });
  const targetDeps = { session: deps.session, getDocument: deps.getDocument, getActivePageId: deps.getActivePageId, getActiveNotebookSource: () => activeNotebookSourceFromDom(), hasNotebookCell: notebookCellExistsInDom, navigate: deps.navigate, openFile: deps.openFile, flushSources: deps.flushSources, request: deps.request };
  if (!isAgentWindow()) installAgentWindowChannel({ bridge, session: deps.session, token: () => deps.token, request: deps.request, resolveTarget: async (target, activate) => {
    if (target && activate) await activateAgentTarget(target, targetDeps);
    return resolveAgentTarget(target, targetDeps);
  } });
  installNotebookCanvasFigures(deps);
  return bridge;
}
