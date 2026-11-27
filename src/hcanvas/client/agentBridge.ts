import type { HcDocument } from '../types.js';
import type { HcSemanticTreeOptions } from '../agent/semanticTypes.js';
import { HcSemanticTree } from './semanticTree.js';
import { HcSemanticActions } from './semanticActions.js';
import { HcAgentCodeRunner, type HcAgentCodeOptions, type HcAgentCodeResult } from './agentCodeRunner.js';

export interface HcanvasAgentBridgeDeps {
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
}

export class HcanvasAgentBridge {
  readonly tree: HcSemanticTree;
  readonly actions: HcSemanticActions;
  private readonly runner: HcAgentCodeRunner;

  constructor(deps: HcanvasAgentBridgeDeps) {
    this.tree = new HcSemanticTree(deps);
    this.actions = new HcSemanticActions(this.tree);
    this.runner = new HcAgentCodeRunner(this.tree, this.actions);
  }

  snapshot(options: HcSemanticTreeOptions = {}) {
    return this.tree.snapshot(options);
  }

  runCode(code: string, options: HcAgentCodeOptions = {}): Promise<HcAgentCodeResult> {
    return this.runner.run(code, options);
  }

  audit() { return this.actions.audit(); }

  dispose(): void { this.runner.dispose(); }
}

export function installHcanvasAgentBridge(deps: HcanvasAgentBridgeDeps): HcanvasAgentBridge {
  const bridge = new HcanvasAgentBridge(deps);
  Object.assign(window, { hcanvasAgent: bridge });
  window.addEventListener('beforeunload', () => bridge.dispose(), { once: true });
  return bridge;
}
