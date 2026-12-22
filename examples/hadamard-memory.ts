import path from 'node:path';
import os from 'node:os';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';

import { createHadamardMemoryApi } from 'actoviq-agent-sdk';

const tempDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-compact-example-'));
const projectDir = path.join(tempDir, 'workspace');
const configPath = path.join(tempDir, 'settings.json');
const sessionId = 'compact-demo-session';
await mkdir(projectDir, { recursive: true });
await writeFile(configPath, JSON.stringify({ autoCompactEnabled: true }, null, 2) + '\n', 'utf8');

const memory = createHadamardMemoryApi({ configPath, projectPath: projectDir, sessionId });
try {
  const state = await memory.compactState({
    sessionId,
    runtimeState: {
      initialized: true,
      tokensAtLastExtraction: 11_000,
      lastMessageCountAtExtraction: 4,
      extractionCount: 0,
      pendingPostCompaction: false,
    },
  });
  console.log('Paths:', await memory.paths());
  console.log('Settings:', await memory.getSettings());
  console.log('Compact state:', {
    hasCompacted: state.hasCompacted,
    compactCount: state.compactCount,
    transcriptPath: state.transcriptPath,
  });
  console.log('Updated:', await memory.updateSettings({ autoCompactEnabled: false }));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
