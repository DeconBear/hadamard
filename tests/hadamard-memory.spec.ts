import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';
import { createHadamardMemoryApi } from '../src/index.js';

const tempDirs: string[] = [];
const originalConfigDir = process.env.HADAMARD_CONFIG_DIR;

afterEach(async () => {
  if (originalConfigDir == null) delete process.env.HADAMARD_CONFIG_DIR;
  else process.env.HADAMARD_CONFIG_DIR = originalConfigDir;
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function sandbox() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-compact-state-'));
  tempDirs.push(root);
  process.env.HADAMARD_CONFIG_DIR = path.join(root, '.hadamard');
  const projectPath = path.join(root, 'workspace');
  const configPath = path.join(root, 'settings.json');
  await writeFile(configPath, JSON.stringify({ autoCompactEnabled: true }), 'utf8');
  return { root, projectPath, configPath };
}

describe('Hadamard compact memory facade', () => {
  it('resolves project state, honors overrides, and persists only compact settings', async () => {
    const { root, projectPath, configPath } = await sandbox();
    const memory = createHadamardMemoryApi({ configPath, homeDir: root, projectPath, sessionId: 'one' });
    const paths = await memory.paths();
    expect(paths.projectStateDir).toContain(path.join('.hadamard', 'projects'));
    expect(paths.sessionId).toBe('one');
    expect((await memory.state()).enabled).toEqual({ autoCompact: true });
    expect((await memory.state({ enabledOverrides: { autoCompact: false } })).enabled).toEqual({ autoCompact: false });
    expect(await memory.updateSettings({ autoCompactEnabled: false })).toEqual({ autoCompactEnabled: false });
    expect(await memory.getSettings()).toEqual({ autoCompactEnabled: false });
  });

  it('returns an empty compact state with a safe transcript locator', async () => {
    const { root, projectPath, configPath } = await sandbox();
    const memory = createHadamardMemoryApi({ configPath, homeDir: root, projectPath });
    const state = await memory.compactState({ sessionId: 'boundary-session', includeBoundaries: true });
    expect(state).toMatchObject({
      compactCount: 0,
      microcompactCount: 0,
      hasCompacted: false,
      boundaries: undefined,
      latestBoundary: undefined,
    });
    expect(state.transcriptPath).toBe(path.join(state.paths.projectStateDir, 'boundary-session.jsonl'));
    await expect(memory.paths({ sessionId: '../escape' })).rejects.toThrow();
  });
});
