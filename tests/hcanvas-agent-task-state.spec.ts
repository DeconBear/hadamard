import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../src/hcanvas/agent/fakeProvider.js';
import { HcanvasAgentStorage } from '../src/hcanvas/agent/storage.js';
import { pageContentToken } from '../src/hcanvas/pageVersion.js';
import { MINIMAL_MODEL_CAPABILITIES, mergeModelCapabilities, OpenAIChatCompatProvider } from '../src/providers-v2/index.js';
import { HCANVAS_CHAT_CAPABILITIES } from '../src/hcanvas/agent/runtimeEngine.js';
import type { ModelCallContext, ModelCapabilities, ModelProvider, ModelRequest, ModelResponse, ModelStream, ResolvedModel } from '../src/providers-v2/index.js';
import type { AgentSpec, Usage } from '../src/core/index.js';

const usage: Usage = { requests: 1, inputTokens: 10, outputTokens: 5, totalTokens: 15, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, audioInputTokens: 0, audioOutputTokens: 0, costUsd: 0 };
const temps: string[] = [];
const servers: HcServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
  vi.unstubAllEnvs();
});

function isolateEnv(dir: string): void {
  for (const key of ['HCANVAS_LLM_BASE_URL', 'HCANVAS_LLM_API_KEY', 'HCANVAS_LLM_MODEL', 'HCANVAS_LLM_PROVIDER', 'HADAMARD_BASE_URL', 'HADAMARD_API_KEY', 'HADAMARD_MODEL', 'HADAMARD_PROVIDER', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL']) {
    vi.stubEnv(key, '');
  }
  vi.stubEnv('HCANVAS_HOME', path.join(dir, 'hcanvas-home'));
  vi.stubEnv('HCANVAS_CONFIG_HOME', path.join(dir, 'config'));
  vi.stubEnv('HADAMARD_HOME', path.join(dir, 'hadamard-home'));
}

async function makeServer(options: { provider?: ModelProvider; providerModel?: string } = {}): Promise<{ server: HcServer; dir: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-state-'));
  temps.push(dir);
  isolateEnv(dir);
  const server = await startHcanvasServer({
    workspace: dir,
    runtimeConfigHome: path.join(dir, 'config'),
    port: 0,
    ...(options.provider ? { agentProvider: options.provider, ...(options.providerModel ? { agentProviderModel: options.providerModel } : {}) } : {}),
  });
  servers.push(server);
  return { server, dir };
}

class NotebookWriteProvider implements ModelProvider {
  readonly id = 'notebook-test';
  readonly requests: ModelRequest[] = [];
  constructor(private readonly target: () => { docId: string; pageId: string; baseRevision: number; pageToken: string; cellId: string }) {}
  async resolve(ref: AgentSpec['model']): Promise<ResolvedModel> {
    const modelId = typeof ref === 'string' ? ref : ref?.model ?? 'notebook-test';
    return { providerId: this.id, modelId, ref: { provider: this.id, model: modelId } };
  }
  async capabilities(): Promise<ModelCapabilities> {
    return mergeModelCapabilities(MINIMAL_MODEL_CAPABILITIES, { tools: { function: true, parallel: false }, streaming: true });
  }
  async generate(request: ModelRequest, _context: ModelCallContext = {}): Promise<ModelResponse> {
    this.requests.push(request);
    const target = this.target();
    const hasToolResult = request.input.some(item => item.type === 'tool_result');
    const output = hasToolResult
      ? [{ type: 'text' as const, role: 'assistant' as const, text: 'Notebook changed.' }]
      : [{ type: 'tool_call' as const, id: 'call_nb', name: 'notebook_apply', input: {
          docId: target.docId,
          pageId: target.pageId,
          baseRevision: target.baseRevision,
          basePageToken: target.pageToken,
          ops: [{ op: 'update_cell', cellId: target.cellId, source: '# Changed by agent' }],
        } }];
    return {
      id: 'notebook_response_' + this.requests.length,
      model: { providerId: this.id, modelId: 'notebook-test', ref: { provider: this.id, model: 'notebook-test' } },
      output,
      finishReason: hasToolResult ? 'stop' : 'tool_calls',
      usage,
    };
  }
  stream(request: ModelRequest, context: ModelCallContext = {}): ModelStream {
    const pending = this.generate(request, context);
    let cancelled = false;
    return {
      cancel: () => { cancelled = true; },
      finalResponse: () => pending,
      async *[Symbol.asyncIterator]() {
        const response = await pending;
        if (cancelled) return;
        for (const item of response.output) if (item.type === 'text') yield { type: 'text.delta' as const, delta: item.text };
        yield { type: 'response.completed' as const, response };
      },
    };
  }
}

describe('Hcanvas Agent run state invariants', () => {
  it('does not create a running run when the provider is not configured', async () => {
    const { server } = await makeServer();
    const doc = (await server.store.listDocs())[0]!;
    const task = server.agentTasks.createTask({ goal: 'inspect', scope: { kind: 'document', docId: doc.id, baseRevision: doc.revision }, permissionMode: 'readOnly' });
    await expect(server.agentTasks.startRun(task.id)).rejects.toThrow(/not configured/i);
    const snapshot = server.agentTasks.getSnapshot(task.id);
    expect(snapshot.task.status).toBe('draft');
    expect(snapshot.runs).toHaveLength(0);
  });

  it('reviews only the current run and completes a later read-only run', async () => {
    const { server } = await makeServer({ provider: new FakeHcanvasProvider() });
    const doc = (await server.store.listDocs())[0]!;
    const task = server.agentTasks.createTask({ goal: '[write] add page', scope: { kind: 'document', docId: doc.id, baseRevision: doc.revision }, permissionMode: 'askBeforeWrite' });
    await server.agentTasks.startRun(task.id);
    let snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('waiting_approval');
    const approval = snapshot.runs.at(-1)?.approval;
    expect(approval).toBeTruthy();
    await server.agentTasks.respondApproval(task.id, approval!.interruptionId, { outcome: 'approve' });
    snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('waiting_review');
    expect(snapshot.runs.at(-1)?.changed).toBe(true);
    server.agentTasks.accept(task.id);

    await server.agentTasks.startRun(task.id, '[read] inspect only');
    snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('completed');
    expect(snapshot.runs.map(run => run.status)).toEqual(['completed', 'completed']);
    expect(snapshot.runs.at(-1)?.changed).not.toBe(true);
  });

  it('puts Notebook writes into review and records the changed run', async () => {
    let target = { docId: '', pageId: '', baseRevision: 0, pageToken: '', cellId: 'nbcell_review' };
    const provider = new NotebookWriteProvider(() => target);
    const { server } = await makeServer({ provider, providerModel: 'notebook-test' });
    const original = (await server.store.listDocs())[0]!;
    await server.store.applyOps(original.id, {
      baseRevision: original.revision,
      ops: [{ op: 'add_page', page: {
        id: 'page_nb_review', name: 'Notebook review', mode: 'extension', width: 1000, height: 800, background: '#fff',
        extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'nbcell_review', kind: 'markdown', source: '# Original' }] } },
      } }],
    });
    const doc = await server.store.readDoc(original.id);
    const page = doc.pages.find(item => item.id === 'page_nb_review')!;
    target = { docId: doc.id, pageId: page.id, baseRevision: doc.revision, pageToken: pageContentToken(page), cellId: 'nbcell_review' };
    const task = server.agentTasks.createTask({ goal: 'change notebook', scope: { kind: 'document', docId: doc.id, baseRevision: doc.revision }, permissionMode: 'allowEdits' });
    await server.agentTasks.startRun(task.id);
    const snapshot = await server.agentTasks.waitForIdle(task.id);
    expect(snapshot.task.status).toBe('waiting_review');
    expect(snapshot.runs.at(-1)?.changed).toBe(true);
    const after = await server.store.readDoc(doc.id);
    const cell = (after.pages.find(item => item.id === 'page_nb_review')!.extension!.data as { cells: Array<{ source: string }> }).cells[0]!;
    expect(cell.source).toBe('# Changed by agent');
    expect(after.revision).toBeGreaterThan(doc.revision);
  });

  it('enables reasoning replay only for Hcanvas chat providers', async () => {
    const provider = new OpenAIChatCompatProvider({ capabilities: HCANVAS_CHAT_CAPABILITIES });
    const model = await provider.resolve({ provider: 'openai-chat', model: 'deepseek-flash' });
    const capabilities = await provider.capabilities(model);
    expect(capabilities.reasoning.opaqueRoundTrip).toBe(true);
    expect(capabilities.reasoning.request).toBe(true);
  });

  it('keeps Agent state in its own database and imports legacy rows once', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-storage-'));
    temps.push(dir);
    const legacy = path.join(dir, 'runtime.sqlite');
    const old = await HcanvasAgentStorage.open({ filePath: legacy });
    const session = old.createSession({ id: 'asession_legacy', workspace: dir });
    old.createTask({
      id: 'atask_legacy', sessionId: session.id, title: 'Legacy task', goal: 'legacy goal', workspace: dir,
      scope: { kind: 'workspace', workspace: dir }, permissionMode: 'readOnly', status: 'draft', createdAt: session.createdAt, updatedAt: session.updatedAt,
    });
    old.close();

    const freshPath = path.join(dir, 'agent.sqlite');
    const fresh = await HcanvasAgentStorage.open({ filePath: freshPath, legacyFilePath: legacy });
    expect(fresh.getTask('atask_legacy')?.title).toBe('Legacy task');
    fresh.close();
    const reopened = await HcanvasAgentStorage.open({ filePath: freshPath, legacyFilePath: legacy });
    expect(reopened.listTasks()).toHaveLength(1);
    reopened.close();
  });
});
