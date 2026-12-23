import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { startHarnessServer, type HarnessServerHandle } from '../src/hadamard/harness/server.js';
import { ScriptedProvider, textResponse } from './harness-test-support.js';

const servers: HarnessServerHandle[] = [];
const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Harness HTTP API', () => {
  it('serves authenticated task/run endpoints and SSE exists', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-server-'));
    dirs.push(dir);
    const provider = new ScriptedProvider([textResponse('api answer')]);
    const server = await startHarnessServer({ workspace: dir, dataDir: path.join(dir, 'data'), provider, providerModel: 'fake-model' });
    servers.push(server);
    const unauthorized = await fetch(server.url + 'api/state');
    expect(unauthorized.status).toBe(401);
    const headers = { 'x-harness-token': server.token, 'content-type': 'application/json' };
    const state = await (await fetch(server.url + 'api/state', { headers })).json() as { tasks: unknown[]; model: string };
    expect(state.model).toBe('fake-model');
    expect(state.tasks).toEqual([]);
    const created = await (await fetch(server.url + 'api/tasks', { method: 'POST', headers, body: JSON.stringify({ goal: 'API task' }) })).json() as { id: string; status: string };
    expect(created.status).toBe('draft');
    const accepted = await (await fetch(server.url + 'api/tasks/' + created.id + '/runs', { method: 'POST', headers, body: '{}' })).json() as { runId: string };
    expect(accepted.runId).toBeTruthy();
    interface TaskSnapshotResponse { task: { status: string }; events: Array<{ type: string }> }
    let snapshot: TaskSnapshotResponse | null = null;
    for (let attempt = 0; attempt < 100; attempt += 1) {
      snapshot = await (await fetch(server.url + 'api/tasks/' + created.id, { headers })).json() as TaskSnapshotResponse;
      if (snapshot.task.status === 'waiting_review') break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(snapshot?.task.status).toBe('waiting_review');
    expect(snapshot?.events.some(event => event.type === 'run.completed')).toBe(true);
    const acceptedTask = await (await fetch(server.url + 'api/tasks/' + created.id + '/accept', { method: 'POST', headers, body: '{}' })).json() as { task: { status: string } };
    expect(acceptedTask.task.status).toBe('completed');
  });
});
