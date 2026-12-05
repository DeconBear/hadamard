import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createHarnessTestStack, ScriptedProvider, textResponse, type HarnessTestStack } from './harness-test-support.js';

const stacks: HarnessTestStack[] = [];
afterEach(async () => { await Promise.all(stacks.splice(0).map(stack => stack.cleanup())); });

describe('Harness checkpoints', () => {
  it('lists, diffs and restores file changes outside a git repository', async () => {
    const provider = new ScriptedProvider([textResponse('unused')]);
    const stack = await createHarnessTestStack({ provider });
    stacks.push(stack);
    const task = stack.service.createTask({ goal: 'checkpoint coverage' });
    const file = path.join(stack.dir, 'note.txt');
    await writeFile(file, 'old', 'utf8');
    await stack.journal.beginRun({ sessionId: task.sessionId, runId: 'run_checkpoint', label: 'checkpoint test' });
    await stack.journal.recordRaw({
      sessionId: task.sessionId,
      turnId: 'run_checkpoint',
      filePath: file,
      before: Buffer.from('old'),
      after: Buffer.from('new'),
    });
    await stack.journal.sealRun('run_checkpoint', 'completed');
    await writeFile(file, 'new', 'utf8');

    const diff = await stack.service.getDiff(task.id);
    expect(diff.available).toBe(true);
    expect(diff.source).toBe('checkpoint');
    expect(diff.files.map(item => item.path)).toContain('note.txt');

    const checkpoints = await stack.service.listCheckpoints(task.id);
    expect(checkpoints).toHaveLength(1);
    const result = await stack.service.restoreCheckpoint(task.id, checkpoints[0]!.id, 'files');
    expect(result.restoredFiles).toContain('note.txt');
    expect(await readFile(file, 'utf8')).toBe('old');
  });
});
