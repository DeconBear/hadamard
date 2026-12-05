import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { startHarnessServer, type HarnessServerHandle } from '../src/harness/server.js';
import { ScriptedProvider, textResponse } from './harness-test-support.js';

const servers: HarnessServerHandle[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Harness workspaces and models', () => {
  it('switches workspaces, keeps per-workspace tasks and honors a per-task model', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'harness-workspace-'));
    dirs.push(root);
    const workspaceA = path.join(root, 'project-a');
    const workspaceB = path.join(root, 'project-b');
    await mkdir(workspaceA, { recursive: true });
    await mkdir(workspaceB, { recursive: true });
    const provider = new ScriptedProvider([textResponse('answer')]);
    const server = await startHarnessServer({
      workspace: workspaceA,
      dataDir: path.join(root, 'data'),
      provider,
      providerModel: 'fake-model',
    });
    servers.push(server);
    const headers = { 'x-harness-token': server.token, 'content-type': 'application/json' };
    const state = await (await fetch(server.url + 'api/state', { headers })).json();
    expect(state.workspace).toBe(await realpathSafe(workspaceA));
    expect(state.models).toEqual([expect.objectContaining({ model: 'fake-model' })]);

    const task = await (await fetch(server.url + 'api/tasks', {
      method: 'POST',
      headers,
      body: JSON.stringify({ goal: 'model test', model: 'fake-alt' }),
    })).json();
    expect(task.model).toBe('fake-alt');
    await fetch(server.url + 'api/tasks/' + task.id + '/runs', { method: 'POST', headers, body: '{}' });
    let snapshot;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      snapshot = await (await fetch(server.url + 'api/tasks/' + task.id, { headers })).json();
      if (snapshot.task?.status === 'waiting_review') break;
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    expect(snapshot.task.status).toBe('waiting_review');
    expect(snapshot.runs[0]?.model).toBe('fake-alt');
    expect(provider.requests[0]?.model).toEqual({ provider: 'fake', model: 'fake-alt' });

    const switched = await (await fetch(server.url + 'api/workspaces/open', {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: workspaceB }),
    })).json();
    expect(switched.workspace).toBe(await realpathSafe(workspaceB));
    expect(switched.tasks).toEqual([]);
    expect(switched.workspaces.length).toBeGreaterThanOrEqual(2);

    const taskB = await (await fetch(server.url + 'api/tasks', {
      method: 'POST',
      headers,
      body: JSON.stringify({ goal: 'workspace b task' }),
    })).json();
    expect(taskB.workspace).toBe(await realpathSafe(workspaceB));

    const back = await (await fetch(server.url + 'api/workspaces/open', {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: workspaceA }),
    })).json();
    expect(back.tasks.map((item: { id: string }) => item.id)).toContain(task.id);
    const backAgain = await (await fetch(server.url + 'api/workspaces/open', {
      method: 'POST',
      headers,
      body: JSON.stringify({ path: workspaceB }),
    })).json();
    expect(backAgain.tasks.map((item: { id: string }) => item.id)).toContain(taskB.id);
  });
});

async function realpathSafe(target: string): Promise<string> {
  const { realpath } = await import('node:fs/promises');
  return realpath(target);
}
