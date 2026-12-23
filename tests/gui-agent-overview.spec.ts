import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('GUI Agent overview API', () => {
  it('returns session, model switches, usage, budgets, tasks, executions and worktree data', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-agent-overview-'));
    tempDirs.push(root);
    const homeDir = path.join(root, 'home');
    const workDir = path.join(root, 'work');
    await mkdir(homeDir, { recursive: true });
    await mkdir(workDir, { recursive: true });
    const configPath = path.join(homeDir, 'settings.json');
    await writeFile(configPath, JSON.stringify({
      env: {
        HADAMARD_PROVIDER: 'openai',
        HADAMARD_API_KEY: 'offline-test-key',
        HADAMARD_BASE_URL: 'http://127.0.0.1:1/v1',
        HADAMARD_MODEL: 'offline-test-model',
      },
      bridge: { enabled: false },
    }), 'utf8');
    const server = await startHadamardGuiServer({ homeDir, workDir, configPath, host: '127.0.0.1', port: 0 });
    try {
      const res = await fetch(server.url.replace(/\/+$/u, '') + '/api/agent-overview', {
        headers: { 'x-hadamard-token': server.token },
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.session).toMatchObject({ model: 'offline-test-model', agentMode: 'react' });
      expect(typeof body.session.providerId).toBe('string');
      expect(Array.isArray(body.modelSwitches)).toBe(true);
      expect(body.sessionUsage).toMatchObject({ inputTokens: 0, outputTokens: 0 });
      expect(body.today?.summary).toMatchObject({ requests: expect.any(Number), totalTokens: expect.any(Number) });
      expect(Array.isArray(body.budgets)).toBe(true);
      expect(Array.isArray(body.tasks)).toBe(true);
      expect(Array.isArray(body.executions)).toBe(true);
      expect(body.worktree).toMatchObject({ workDir: expect.any(String), git: { isRepo: false } });
    } finally {
      await server.close();
    }
  });
});
