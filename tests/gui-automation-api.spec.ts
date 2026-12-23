import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { startHadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';
import { saveTeamDefinition } from '../src/hadamard/team/teamDefinitions.js';
import { saveWorkflow } from '../src/hadamard/workflow/workflowPersistence.js';
import { upsertScheduledAutomationTask } from '../src/hadamard/scheduling/taskPersistence.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('GUI Automation workflow API', () => {
  it('accepts new Hadamard prompts, rejects new legacy targets, and updates existing legacy tasks', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hadamard-gui-automation-'));
    tempDirs.push(root);
    const workDir = path.join(root, 'work');
    const homeDir = path.join(root, 'home');
    await mkdir(workDir, { recursive: true });
    await mkdir(homeDir, { recursive: true });
    await saveTeamDefinition({
      name: 'daily-review',
      mode: 'graph',
      version: 3,
      orchestration: 'graph',
      squadType: 'workflow',
      members: [],
      nodes: [],
      edges: [],
      workflowTree: {
        id: 'review',
        type: 'agent',
        label: 'Review',
        prompt: 'Review {{input}}',
        children: [],
      },
    }, { projectDir: workDir });
    await saveWorkflow('legacy-review', 'return "legacy";', { projectDir: workDir });
    const legacyTask = await upsertScheduledAutomationTask(workDir, {
      name: 'Legacy review', kind: 'workflow', trigger: 'schedule', cron: '0 9 * * *', workflowName: 'legacy-review',
    });

    const server = await startHadamardGuiServer({
      workDir,
      homeDir,
      host: '127.0.0.1',
      port: 45000 + Math.floor(Math.random() * 10000),
    });
    const create = async (body: Record<string, unknown>) => {
      const response = await fetch(new URL('api/scheduled-tasks', server.url), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-hadamard-token': server.token,
        },
        body: JSON.stringify({ kind: 'prompt', cron: '0 9 * * *', ...body }),
      });
      return { status: response.status, body: await response.json() as Record<string, any> };
    };

    try {
      const created = await create({ name: 'Daily prompt', prompt: 'Review the current workspace' });
      expect(created.status).toBe(200);
      expect(created.body.task).toMatchObject({ kind: 'prompt', name: 'Daily prompt', prompt: 'Review the current workspace' });

      const rejected = await create({ kind: 'workflow', workflowName: 'daily-review', workflowSource: 'agent' });
      expect(rejected.status).toBe(400);
      expect(rejected.body.code).toBe('AUTOMATION_TARGET_UNAVAILABLE');
      const manager = await create({ kind: 'manager' });
      expect(manager.status).toBe(400);

      const legacy = await create({
        id: legacyTask.id, kind: 'workflow', workflowName: 'legacy-review', name: 'Updated legacy', cron: '0 10 * * *',
      });
      expect(legacy.status).toBe(200);
      expect(legacy.body.task).toMatchObject({ id: legacyTask.id, name: 'Updated legacy', workflowName: 'legacy-review', cron: '0 10 * * *' });
    } finally {
      await server.close();
    }
  });
});
