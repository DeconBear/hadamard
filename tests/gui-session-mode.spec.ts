import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { DEFAULT_PROJECT_SETTINGS } from '../src/hadamard/config/projectSettings.js';
import { addBridgeConfig } from '../src/hadamard/parity/bridgeConfigs.js';
import { buildGuiSystemPrompt, startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';

import {
  guiSessionContinuationMetadata,
  guiSessionModeMetadata,
  parseGuiSessionMode,
  projectGuiSessionExecution,
  SESSION_GUI_EXECUTION_MODE_KEY,
} from '../src/hadamard/gui/guiSessionMode.js';

describe('Hadamard GUI fixed session execution modes', () => {
  it('defaults to ReAct and rejects unknown values', () => {
    expect(parseGuiSessionMode(undefined)).toBe('react');
    expect(parseGuiSessionMode('react-ptc')).toBe('react-ptc');
    expect(() => parseGuiSessionMode('hybrid')).toThrow(/react, react-ptc, or codeact/u);
  });

  it.each([
    ['react', 'react', 'native'],
    ['react-ptc', 'react', 'ptc'],
    ['codeact', 'codeact', 'native'],
  ] as const)('persists %s as the complete independent policy', (mode, agentMode, presentation) => {
    const metadata = guiSessionModeMetadata(mode);
    expect(metadata).toMatchObject({
      [SESSION_GUI_EXECUTION_MODE_KEY]: mode,
      __hadamardAgentMode: agentMode,
      __hadamardToolPresentation: presentation,
    });
    expect(projectGuiSessionExecution(metadata)).toMatchObject({ mode, fixed: true, agentMode, toolPresentation: presentation });
  });

  it('does not equate legacy hybrid with ReAct-PTC', () => {
    const legacy = projectGuiSessionExecution({ __hadamardAgentMode: 'hybrid' });
    expect(legacy).toMatchObject({ mode: 'hybrid', fixed: false });
    expect(legacy.warning).toContain('not a security sandbox');
  });

  it('keeps a persistent warning for CodeAct and local PTC execution', () => {
    expect(projectGuiSessionExecution(guiSessionModeMetadata('codeact')).warning).toContain('current user permissions');
    expect(projectGuiSessionExecution(guiSessionModeMetadata('react-ptc')).warning).toContain('not a security sandbox');
    expect(projectGuiSessionExecution(guiSessionModeMetadata('react')).warning).toBeNull();
  });

  it('continues a fixed PTC session without losing either metadata field', () => {
    const continued = guiSessionContinuationMetadata(guiSessionModeMetadata('react-ptc'));
    expect(continued).toMatchObject({
      [SESSION_GUI_EXECUTION_MODE_KEY]: 'react-ptc',
      __hadamardAgentMode: 'react',
      __hadamardToolPresentation: 'ptc',
    });
  });
});


const tempDirs: string[] = [];
const servers: Array<Awaited<ReturnType<typeof startHadamardGuiServer>>> = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })));
});
async function startServer() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-session-mode-'));
  tempDirs.push(root);
  const homeDir = path.join(root, 'home');
  const workDir = path.join(root, 'workspace');
  await mkdir(homeDir, { recursive: true });
  await mkdir(workDir, { recursive: true });
  const configPath = path.join(homeDir, 'settings.json');
  await writeFile(configPath, JSON.stringify({ env: {
    HADAMARD_PROVIDER: 'openai',
    HADAMARD_API_KEY: 'test-key',
    HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
    HADAMARD_MODEL: 'model-default',
  } }), 'utf8');
  addBridgeConfig({
    name: 'direct-test', runtime: 'hadamard', execution: 'api', provider: 'openai',
    apiKey: 'test-key', baseURL: 'http://127.0.0.1:1/v1', model: 'model-config',
  }, homeDir);
  const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
  servers.push(server);
  return server;
}
async function api(server: Awaited<ReturnType<typeof startHadamardGuiServer>>, pathname: string, init: RequestInit = {}) {
  const response = await fetch(new URL(pathname, server.url), {
    ...init,
    headers: {
      'x-hadamard-token': server.token,
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.headers ?? {}),
    },
  });
  return { status: response.status, body: await response.json() as Record<string, any> };
}

describe('Hadamard GUI HTTP fixed session lifecycle', () => {
  it('fixes the initial session to ReAct by default', async () => {
    const server = await startServer();
    const state = await api(server, '/api/state');
    expect(state.status).toBe(200);
    expect(state.body.sessionExecution).toMatchObject({ mode: 'react', fixed: true, agentMode: 'react', toolPresentation: 'native' });
  });

  it('creates all three modes and rejects every different mode with 409', async () => {
    const server = await startServer();
    for (const [mode, agentMode, presentation] of [
      ['react', 'react', 'native'],
      ['react-ptc', 'react', 'ptc'],
      ['codeact', 'codeact', 'native'],
    ] as const) {
      const created = await api(server, '/api/session/new', { method: 'POST', body: JSON.stringify({ mode }) });
      expect(created.status).toBe(200);
      expect(created.body.sessionExecution).toMatchObject({ mode, fixed: true, agentMode, toolPresentation: presentation });
      const same = await api(server, '/api/session-agent-mode', { method: 'PUT', body: JSON.stringify({ mode }) });
      expect(same.status).toBe(200);
      const different = await api(server, '/api/session-agent-mode', {
        method: 'PUT', body: JSON.stringify({ mode: mode === 'react' ? 'codeact' : 'react' }),
      });
      expect(different.status).toBe(409);
      expect(different.body.code).toBe('SESSION_MODE_IMMUTABLE');
    }
  });

  it('rejects invalid creation modes before changing the active session', async () => {
    const server = await startServer();
    const before = await api(server, '/api/state');
    const invalid = await api(server, '/api/session/new', { method: 'POST', body: JSON.stringify({ mode: 'hybrid' }) });
    expect(invalid.status).toBe(400);
    const after = await api(server, '/api/state');
    expect(after.body.session.id).toBe(before.body.session.id);
    expect(after.body.workDir).toBe(before.body.workDir);
  });

  it('keeps the CodeAct non-sandbox warning across state refreshes', async () => {
    const server = await startServer();
    const created = await api(server, '/api/session/new', { method: 'POST', body: JSON.stringify({ mode: 'codeact' }) });
    expect(created.body.sessionExecution.warning).toContain('not a security sandbox');
    const first = await api(server, '/api/state');
    const second = await api(server, '/api/state');
    expect(first.body.sessionExecution.warning).toBe(created.body.sessionExecution.warning);
    expect(second.body.sessionExecution.warning).toBe(created.body.sessionExecution.warning);
  });
});

describe('Hadamard minimal GUI system prompt', () => {
  it('omits Work mode, custom Project prompts and Canvas content while retaining workspace rules', () => {
    const prompt = buildGuiSystemPrompt('E:\\workspace', {
      ...DEFAULT_PROJECT_SETTINGS,
      workMode: 'daily',
      customPrompt: 'DO_NOT_INCLUDE_CUSTOM_PROMPT',
    });
    expect(prompt).toContain('Working directory: E:\\workspace');
    expect(prompt).toContain('AGENTS.md');
    expect(prompt).toContain('permission');
    expect(prompt).not.toContain('Work mode');
    expect(prompt).not.toContain('DO_NOT_INCLUDE_CUSTOM_PROMPT');
    expect(prompt).not.toContain('Canvas');
    expect(prompt).not.toContain('Doing tasks');
  });
});


describe('Hadamard per-session direct model switching', () => {
  it('changes the current session model and records successive switches', async () => {
    const server = await startServer();
    const switched = await api(server, '/api/session/model', {
      method: 'POST', body: JSON.stringify({ model: 'model-b' }),
    });
    expect(switched.status).toBe(200);
    expect(switched.body.session.model).toBe('model-b');
    expect(switched.body.modelSwitches).toHaveLength(1);
    expect(switched.body.modelSwitches[0]).toMatchObject({ from: 'model-default', to: 'model-b', configName: null });
    const again = await api(server, '/api/session/model', {
      method: 'POST', body: JSON.stringify({ model: 'model-c' }),
    });
    expect(again.body.session.model).toBe('model-c');
    expect(again.body.modelSwitches).toHaveLength(2);
    expect(again.body.modelSwitches[1]).toMatchObject({ from: 'model-b', to: 'model-c' });
  });

  it('rejects an unknown provider config without changing the session', async () => {
    const server = await startServer();
    const before = await api(server, '/api/state');
    const result = await api(server, '/api/session/model', {
      method: 'POST', body: JSON.stringify({ model: 'model-b', configName: 'config-b' }),
    });
    expect(result.status).toBe(400);
    const after = await api(server, '/api/state');
    expect(after.body.session.model).toBe(before.body.session.model);
    expect(after.body.modelSwitches).toHaveLength(0);
  });
});


describe('Hadamard saved direct provider model selection', () => {
  it('activates a saved provider config with a model override even while legacy Bridge is disabled', async () => {
    const server = await startServer();
    const result = await api(server, '/api/session/model', {
      method: 'POST', body: JSON.stringify({ configName: 'direct-test', model: 'model-override' }),
    });
    expect(result.status).toBe(200);
    expect(result.body.session.model).toBe('model-override');
    expect(result.body.bridgeState.activeConfig).toMatchObject({ name: 'direct-test', model: 'model-override', execution: 'api' });
    expect(result.body.modelSwitches.at(-1)).toMatchObject({ to: 'model-override', configName: 'direct-test' });
  });
});
