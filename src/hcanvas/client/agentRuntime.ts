import { installHcanvasAgentBridge, type HcanvasAgentBridge, type HcanvasAgentBridgeDeps } from './agentBridge.js';
import { installAgentHandoff } from './agentHandoff.js';

export interface HcanvasAgentRuntimeDeps extends HcanvasAgentBridgeDeps {
  getSelectedBlockIds(): string[];
}

export function installHcanvasAgentRuntime(deps: HcanvasAgentRuntimeDeps): HcanvasAgentBridge {
  const bridge = installHcanvasAgentBridge(deps);
  installAgentHandoff({ ...deps, bridge });
  return bridge;
}
