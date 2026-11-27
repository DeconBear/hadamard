import { installHcanvasAgentBridge, type HcanvasAgentBridge, type HcanvasAgentBridgeDeps } from './agentBridge.js';
import { installAgentHandoff } from './agentHandoff.js';
import { installAgentWindowChannel } from './agentWindowChannel.js';
import { createNotebookFigureAgent } from './notebookFigureAgent.js';

export interface HcanvasAgentRuntimeDeps extends HcanvasAgentBridgeDeps {
  getSelectedBlockIds(): string[];
  session: string;
  token: string;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
}

export function installHcanvasAgentRuntime(deps: HcanvasAgentRuntimeDeps): HcanvasAgentBridge {
  const insertFigure = createNotebookFigureAgent({ request: deps.request, getDocument: deps.getDocument });
  const bridge = installHcanvasAgentBridge({ ...deps, insertFigure });
  installAgentHandoff({ ...deps, bridge });
  installAgentWindowChannel({ bridge, session: deps.session, token: () => deps.token, request: deps.request });
  return bridge;
}
