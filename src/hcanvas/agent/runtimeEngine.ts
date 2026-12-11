import { createHash } from 'node:crypto';
import type { InputItem } from '../../core/index.js';
import { AgentRuntime } from '../../runtime-v2/agentRuntime.js';
import { RuntimeServices } from '../../runtime-v2/services.js';
import type { RuntimeSessionStore, RunCheckpointStore, SerializedRunState } from '../../runtime-v2/state.js';
import type { AgentSpec } from '../../core/agent-spec.js';
import {
  AnthropicModelProvider, ModelRegistry, OpenAIChatCompatProvider, OPENAI_CHAT_COMPAT_CAPABILITIES,
  createModelRef, mergeModelCapabilities, type ModelProvider,
} from '../../providers-v2/index.js';
import type { HcStore } from '../store.js';
import type { HcanvasAuditStore } from '../audit/store.js';
import type { HcFileService } from '../fileWorkspace.js';
import type { HcanvasContentService } from '../contentService.js';
import { HCANVAS_AGENT_API_VERSION, type HcAgentTask } from './contracts.js';
import type { HcanvasAgentStorage } from './storage.js';
import { createHcanvasContextCompactor } from './compaction.js';
import { createHcanvasAgentTools, createHcanvasToolPolicy } from './tools.js';
import { resolveLlmConfig } from './providerConfig.js';

class SessionStore implements RuntimeSessionStore {
  constructor(private readonly storage: HcanvasAgentStorage) {}
  async load(request: { sessionId: string }): Promise<{ items: readonly InputItem[]; revision: string }> {
    const loaded = this.storage.loadSessionItems(request.sessionId);
    return { items: loaded.items, revision: String(loaded.revision) };
  }
  async append(request: { sessionId: string; items: readonly InputItem[]; expectedRevision: string }): Promise<{ revision: string }> {
    return { revision: String(this.storage.appendSessionItems(request.sessionId, request.items, Number(request.expectedRevision))) };
  }
  close(): void { /* storage is owned by the Hcanvas server */ }
}
class Checkpoints implements RunCheckpointStore {
  constructor(private readonly storage: HcanvasAgentStorage) {}
  async save(state: SerializedRunState): Promise<void> { this.storage.saveRunState(state.runId, state); }
  async load(runId: string): Promise<SerializedRunState | undefined> { return this.storage.loadRunState<SerializedRunState>(runId) ?? undefined; }
  async delete(runId: string): Promise<void> { this.storage.deleteRunState(runId); }
}

export interface HcanvasAgentEngineOptions {
  workspace: string;
  store: HcStore;
  audit: HcanvasAuditStore;
  storage: HcanvasAgentStorage;
  files: HcFileService;
  content: HcanvasContentService;
  provider?: ModelProvider;
  providerModel?: string;
}
interface ModelState { configured: boolean; model: string; provider: string; contextWindowTokens: number }
// Hcanvas uses reasoning-capable OpenAI-compatible models (DeepSeek, Kimi,
// GLM...). The adapter can replay reasoning_content, so opt in explicitly
// instead of changing the conservative global Chat default.
export const HCANVAS_CHAT_CAPABILITIES = mergeModelCapabilities(OPENAI_CHAT_COMPAT_CAPABILITIES, {
  reasoning: { request: true, opaqueRoundTrip: true },
});
export interface HcanvasAgentEngine {
  runtime: AgentRuntime;
  defaultModel: string;
  agentFor(task: HcAgentTask, model?: string): Promise<AgentSpec>;
  agentForState(state: SerializedRunState, task: HcAgentTask): AgentSpec;
  status(): Promise<ModelState>;
  close(): Promise<void>;
}

function providerModel(provider: ModelProvider, model: string): ModelState {
  return { configured: true, model, provider: provider.id, contextWindowTokens: 200000 };
}
function instructions(task: HcAgentTask): string {
  const scope = task.scope.kind === 'document' ? { kind: task.scope.kind, docId: task.scope.docId }
    : task.scope.kind === 'workspace' ? { kind: task.scope.kind }
    : { kind: task.scope.kind, docId: task.scope.target.document.id, pageId: task.scope.target.page.id };
  return [
    'You are the dedicated Hcanvas Agent. Read before writing and keep changes focused.',
    'Use document_read or workspace_search to inspect content. Never invent a revision.',
    'Use document_apply only with the latest revision and within the authorized scope.',
    'Use notebook_read and notebook_apply for cell-level Notebook work. Preserve cell IDs and use the returned pageToken or file hash.',
    'Respect the permission mode. Do not attempt writes when read-only.',
    'Do not request arbitrary code execution, shell, network or filesystem access.',
    'Reply in the user language, concise and concrete. Report actual changes and revision.',
    'Permission mode: ' + task.permissionMode + '. Scope: ' + JSON.stringify(scope) + '.',
  ].join('\n');
}

export async function createHcanvasAgentEngine(options: HcanvasAgentEngineOptions): Promise<HcanvasAgentEngine> {
  const registry = new ModelRegistry();
  let current: ModelState = options.provider ? providerModel(options.provider, options.providerModel || 'fake-model') : { configured: false, model: 'unconfigured', provider: 'unconfigured', contextWindowTokens: 200000 };
  if (options.provider) registry.register(options.provider);
  const services = new RuntimeServices();
  services.register('sessions', { factory: () => new SessionStore(options.storage) });
  const runtime = new AgentRuntime({
    models: registry,
    defaultModel: createModelRef(options.provider?.id || 'unconfigured', current.model),
    tools: createHcanvasAgentTools({ store: options.store, audit: options.audit, storage: options.storage, files: options.files, content: options.content }),
    toolPolicy: createHcanvasToolPolicy(),
    services,
    checkpointStore: new Checkpoints(options.storage),
    contextCompactor: createHcanvasContextCompactor({ thresholdTokens: Math.floor(current.contextWindowTokens * 0.65) }),
    maxConcurrentRuns: 4,
  });
  const agents = new Map<string, AgentSpec>();
  const createAgent = (task: HcAgentTask, model: string, forcedId?: string): AgentSpec => {
    const id = forcedId || 'hcanvas-main:' + task.id + ':' + createHash('sha1').update(model).digest('hex').slice(0, 12);
    const existing = agents.get(id);
    if (existing) return existing;
    const agent: AgentSpec = {
      id, name: 'Hcanvas Agent', description: 'Dedicated scoped Hcanvas document and Notebook agent.',
      instructions: instructions(task), model: createModelRef(current.provider, model),
      tools: ['document_list', 'document_read', 'document_apply', 'workspace_search', 'notebook_read', 'notebook_apply'],
      limits: {
        maxTurns: 1000000, runDeadlineMs: 24 * 60 * 60 * 1000, modelCallTimeoutMs: 10 * 60 * 1000,
        toolTimeoutMs: 10 * 60 * 1000, hookTimeoutMs: 30000, maxParallelTools: 1, maxSubagentDepth: 1,
        maxSubagentFanout: 1, streamBufferSize: 512, maxInputTokens: current.contextWindowTokens,
        maxOutputTokens: 128000, maxTotalTokens: current.contextWindowTokens * 4, maxCostUsd: 10000,
      },
      metadata: { product: 'hcanvas', version: HCANVAS_AGENT_API_VERSION, taskId: task.id, scope: task.scope.kind },
    };
    agents.set(id, agent);
    runtime.registerAgent(agent);
    return agent;
  };
  const refresh = async (): Promise<ModelState> => {
    if (options.provider) return current;
    const config = await resolveLlmConfig(options.workspace);
    if (!config) { current = { configured: false, model: 'unconfigured', provider: 'unconfigured', contextWindowTokens: 200000 }; return current; }
    const baseUrl = config.baseUrl.replace(/\/(?:chat\/completions|messages)$/u, '');
    const provider = config.provider === 'anthropic'
      ? new AnthropicModelProvider({ baseUrl: baseUrl.endsWith('/v1') ? baseUrl : baseUrl + '/v1', ...(config.apiKey ? { apiKey: config.apiKey } : {}) })
      : new OpenAIChatCompatProvider({ baseUrl, capabilities: HCANVAS_CHAT_CAPABILITIES, ...(config.apiKey ? { apiKey: config.apiKey } : {}) });
    registry.register(provider, { replace: true });
    current = { configured: true, model: config.model, provider: provider.id, contextWindowTokens: 200000 };
    return current;
  };
  if (!options.provider) await refresh();
  return {
    runtime,
    get defaultModel() { return current.model; },
    async agentFor(task, requested) {
      const state = await refresh();
      if (!state.configured) throw new Error('Hcanvas Agent is not configured. Open Settings → Agent Provider, choose a provider and save an API key and model. Legacy HCANVAS_LLM_* and Hadamard configuration are also supported.');
      return createAgent(task, requested?.trim() || state.model);
    },
    agentForState(state, task) {
      const existing = agents.get(state.agentId);
      if (existing) return existing;
      const snapshot = state.metadata.hcanvasAgentSpec;
      if (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) && (snapshot as { id?: unknown }).id === state.agentId) {
        const agent = snapshot as unknown as AgentSpec;
        agents.set(agent.id, agent);
        runtime.registerAgent(agent);
        return agent;
      }
      return createAgent(task, task.model || current.model, state.agentId);
    },
    status: refresh,
    async close() { await runtime.close(); },
  };
}
