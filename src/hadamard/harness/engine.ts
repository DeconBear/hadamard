import { createHash } from 'node:crypto';

import type { InputItem } from '../../core/index.js';
import { AgentRuntime } from '../../runtime-v2/agentRuntime.js';
import { RuntimeServices } from '../../runtime-v2/services.js';
import type { RuntimeSessionStore } from '../../runtime-v2/state.js';
import type { RunCheckpointStore, SerializedRunState } from '../../runtime-v2/state.js';
import type { AgentSpec } from '../../core/agent-spec.js';
import { createModelRef, type ModelProvider } from '../../providers-v2/index.js';
import { HARNESS_TOOL_NAMES } from './contracts.js';
import { createHarnessContextCompactor } from './compaction.js';
import { buildHarnessInstructions, loadHarnessAgentsContext } from './context.js';
import type { HarnessFileJournal } from './fileJournal.js';
import { createHarnessModel, createHarnessModelFromProvider, type HarnessModelSelection } from './provider.js';
import { createHarnessToolPolicy, createHarnessToolRegistry } from './tools/index.js';
import type { HarnessStorage } from './storage.js';

export const HARNESS_AGENT_ID = 'harness-main';

class HarnessRuntimeSessionStore implements RuntimeSessionStore {
  constructor(private readonly storage: HarnessStorage) {}
  async load(request: { tenantId: string; sessionId: string }): Promise<{ items: readonly InputItem[]; revision: string }> {
    const loaded = this.storage.loadSessionItems(request.sessionId);
    return { items: loaded.items as InputItem[], revision: String(loaded.revision) };
  }
  async append(request: { tenantId: string; sessionId: string; items: readonly InputItem[]; expectedRevision: string }): Promise<{ revision: string }> {
    const revision = this.storage.appendSessionItems(request.sessionId, request.items, Number(request.expectedRevision));
    return { revision: String(revision) };
  }
  close(): void { /* storage is owned by the Harness server */ }
}

class HarnessRunCheckpointStore implements RunCheckpointStore {
  constructor(private readonly storage: HarnessStorage) {}
  async save(state: SerializedRunState): Promise<void> { this.storage.saveRunState(state.runId, state); }
  async load(runId: string): Promise<SerializedRunState | undefined> {
    return this.storage.loadRunState<SerializedRunState>(runId) ?? undefined;
  }
  async delete(runId: string): Promise<void> { this.storage.deleteRunState(runId); }
}

export interface HarnessEngineOptions {
  workspace: string;
  storage: HarnessStorage;
  journal: HarnessFileJournal;
  artifactsDir: string;
  model?: string;
  /** Test/embedding hook: use a deterministic provider instead of local settings. */
  provider?: ModelProvider;
  providerModel?: string;
  providerModels?: string[];
}

export interface HarnessEngine {
  runtime: AgentRuntime;
  agent: AgentSpec;
  model: HarnessModelSelection;
  defaultModel: string;
  providerLabel: string;
  models: HarnessModelSelection['models'];
  agentFor(model?: string): AgentSpec;
  refreshAgent(model?: string): Promise<AgentSpec>;
  agentForState(state: SerializedRunState, model?: string): AgentSpec;
  close(): Promise<void>;
}

export async function createHarnessEngine(options: HarnessEngineOptions): Promise<HarnessEngine> {
  const model = options.provider
    ? createHarnessModelFromProvider(options.provider, options.providerModel ?? 'fake-model', options.providerModels ?? [])
    : await createHarnessModel({ workDir: options.workspace, model: options.model });
  const services = new RuntimeServices();
  services.register('sessions', { factory: () => new HarnessRuntimeSessionStore(options.storage) });
  const agents = await loadHarnessAgentsContext(options.workspace);
  const initialInstructions = buildHarnessInstructions({ workspace: options.workspace, agentsText: agents.text });
  let currentInstructions = initialInstructions;
  const runtime = new AgentRuntime({
    models: model.registry,
    defaultModel: model.model,
    tools: createHarnessToolRegistry({
      workspace: options.workspace,
      artifactsDir: options.artifactsDir,
      journal: options.journal,
    }),
    toolPolicy: createHarnessToolPolicy(),
    services,
    checkpointStore: new HarnessRunCheckpointStore(options.storage),
    contextCompactor: createHarnessContextCompactor({ thresholdTokens: model.compactTokenLimit }),
    maxConcurrentRuns: 4,
  });
  const agentsByModel = new Map<string, AgentSpec>();
  const agentsById = new Map<string, AgentSpec>();
  const createAgent = (modelId: string, instructions = currentInstructions, forcedId?: string, makeCurrent = true): AgentSpec => {
    const id = forcedId ?? (modelId === model.defaultModel && instructions === initialInstructions
      ? HARNESS_AGENT_ID
      : HARNESS_AGENT_ID + ':' + createHash('sha1').update(modelId + '\0' + instructions).digest('hex').slice(0, 16));
    const existing = agentsById.get(id);
    if (existing) {
      if (makeCurrent) agentsByModel.set(modelId, existing);
      return existing;
    }
    const agent: AgentSpec = {
      id,
      name: id === HARNESS_AGENT_ID ? 'Hadamard Harness' : 'Hadamard Harness (' + modelId + ')',
      description: 'Focused single-agent coding harness.',
      instructions,
      model: modelId === model.defaultModel ? model.model : createModelRef(model.providerId, modelId),
      tools: [...HARNESS_TOOL_NAMES],
      limits: {
        maxTurns: 1_000_000,
        runDeadlineMs: 24 * 60 * 60 * 1000,
        modelCallTimeoutMs: 10 * 60 * 1000,
        toolTimeoutMs: 10 * 60 * 1000,
        hookTimeoutMs: 30_000,
        maxParallelTools: 1,
        maxSubagentDepth: 1,
        maxSubagentFanout: 1,
        streamBufferSize: 512,
        maxInputTokens: model.contextWindowTokens,
        maxOutputTokens: 128_000,
        maxTotalTokens: model.contextWindowTokens * 4,
        maxCostUsd: 10_000,
      },
      metadata: { product: 'harness', version: 1 },
    };
    runtime.registerAgent(agent);
    agentsById.set(id, agent);
    if (makeCurrent) agentsByModel.set(modelId, agent);
    return agent;
  };
  const defaultAgent = createAgent(model.defaultModel);
  return {
    runtime,
    agent: defaultAgent,
    model,
    defaultModel: model.defaultModel,
    providerLabel: model.providerLabel,
    models: model.models,
    agentFor(requested?: string) {
      const modelId = requested?.trim() || model.defaultModel;
      return agentsByModel.get(modelId) ?? createAgent(modelId);
    },
    async refreshAgent(requested?: string) {
      const modelId = requested?.trim() || model.defaultModel;
      const next = await loadHarnessAgentsContext(options.workspace);
      currentInstructions = buildHarnessInstructions({ workspace: options.workspace, agentsText: next.text });
      return createAgent(modelId, currentInstructions);
    },
    agentForState(state, requested?: string) {
      const modelId = requested?.trim() || model.defaultModel;
      return agentsById.get(state.agentId) ?? createAgent(modelId, currentInstructions, state.agentId, false);
    },
    async close() { await runtime.close(); },
  };
}
