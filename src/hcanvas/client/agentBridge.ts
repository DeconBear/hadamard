import type { HcDocument } from '../types.js';
import type { HcSemanticTreeOptions } from '../agent/semanticTypes.js';
import { HcSemanticTree } from './semanticTree.js';
import { HcSemanticActions } from './semanticActions.js';
import { HcAgentCodeRunner, type HcAgentCodeOptions, type HcAgentCodeResult } from './agentCodeRunner.js';
import { HcSelectionStore } from './selectionStore.js';
import type { HcSelectionContext } from '../agent/selectionTypes.js';

export interface HcanvasAgentBridgeDeps {
  getDocument(): HcDocument | null;
  getActivePageId(): string | null;
  insertFigure?(input: Record<string, unknown>, selection?: HcSelectionContext): Promise<unknown>;
  openSettings?(): unknown | Promise<unknown>;
}

export class HcanvasAgentBridge {
  readonly tree: HcSemanticTree;
  readonly actions: HcSemanticActions;
  readonly selections: HcSelectionStore;
  private readonly runner: HcAgentCodeRunner;

  constructor(deps: HcanvasAgentBridgeDeps) {
    this.tree = new HcSemanticTree(deps);
    this.actions = new HcSemanticActions(this.tree, deps.openSettings);
    this.selections = new HcSelectionStore();
    this.runner = new HcAgentCodeRunner(this.tree, this.actions, selectionId => this.selections.get(selectionId), deps.insertFigure);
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
