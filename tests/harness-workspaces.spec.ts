import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { startHarnessServer, type HarnessServerHandle } from '../src/hadamard/harness/server.js';
import { HarnessWorkspaceManager } from '../src/hadamard/harness/workspaces.js';
import { HarnessStorage } from '../src/hadamard/harness/storage.js';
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
      body: JSON.stringify({ path: '"' + workspaceB + '"' }),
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

  it('migrates the pre-workspace-manager single-workspace data directory', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'harness-workspace-migrate-'));
    dirs.push(root);
    const workspace = path.join(root, 'project');
    await mkdir(workspace, { recursive: true });
    const legacyDir = path.join(root, createHash('sha1').update(workspace).digest('hex').slice(0, 12));
    await mkdir(legacyDir, { recursive: true });
    const legacy = await HarnessStorage.open({ filePath: path.join(legacyDir, 'harness.sqlite') });
    const session = legacy.createSession({ id: 'session_legacy', title: 'legacy', workspace });
    const at = new Date().toISOString();
    legacy.createTask({
      id: 'task_legacy',
      sessionId: session.id,
      title: 'legacy task',
      goal: 'legacy task',
      workspace,
      permissionMode: 'default',
      status: 'completed',
      verification: { commands: [], required: false },
      verificationStatus: 'not_required',
      createdAt: at,
      updatedAt: at,
      model: 'legacy-model',
    });
    legacy.close();

    const provider = new ScriptedProvider([textResponse('unused')]);
    const manager = await HarnessWorkspaceManager.open({
      initialWorkspace: workspace,
      dataDir: root,
      provider,
      providerModel: 'fake-model',
    });
    expect(manager.state().tasks.map(task => task.id)).toContain('task_legacy');
    await manager.close();
  });

  it('reports legacy migration failures instead of opening an empty workspace', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'harness-workspace-corrupt-'));
    dirs.push(root);
    const workspace = path.join(root, 'project');
    await mkdir(workspace, { recursive: true });
    const legacyDir = path.join(root, createHash('sha1').update(workspace).digest('hex').slice(0, 12));
    await mkdir(legacyDir, { recursive: true });
    await writeFile(path.join(legacyDir, 'harness.sqlite'), 'not a sqlite database', 'utf8');
    await expect(HarnessWorkspaceManager.open({
      initialWorkspace: workspace,
      dataDir: root,
      provider: new ScriptedProvider([textResponse('unused')]),
      providerModel: 'fake-model',
    })).rejects.toThrow(/Legacy workspace data migration failed/);
  });

  it('migrates a database addressed by a path alias before realpath resolution', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'harness-workspace-alias-'));
    dirs.push(root);
    const workspace = path.join(root, 'project');
    const alias = path.join(root, 'alias');
    await mkdir(workspace, { recursive: true });
    await symlink(workspace, alias, process.platform === 'win32' ? 'junction' : 'dir');
    const legacyDir = path.join(root, createHash('sha1').update(alias).digest('hex').slice(0, 12));
    await mkdir(legacyDir, { recursive: true });
    const legacy = await HarnessStorage.open({ filePath: path.join(legacyDir, 'harness.sqlite') });
    const session = legacy.createSession({ id: 'session_alias', title: 'alias', workspace });
    const at = new Date().toISOString();
    legacy.createTask({
      id: 'task_alias', sessionId: session.id, title: 'alias task', goal: 'alias task', workspace,
      permissionMode: 'default', status: 'completed', verification: { commands: [], required: false },
      verificationStatus: 'not_required', createdAt: at, updatedAt: at,
    });
    legacy.close();
    const manager = await HarnessWorkspaceManager.open({
      initialWorkspace: alias,
      dataDir: root,
      provider: new ScriptedProvider([textResponse('unused')]),
      providerModel: 'fake-model',
    });
    expect(manager.state().tasks.map(task => task.id)).toContain('task_alias');
    await manager.close();
  });

  it('remembers the last workspace and reopens it on the next local launch', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'harness-workspace-recent-'));
    dirs.push(root);
    const workspaceA = path.join(root, 'a');
    const workspaceB = path.join(root, 'b');
    await mkdir(workspaceA, { recursive: true });
    await mkdir(workspaceB, { recursive: true });
    const provider = new ScriptedProvider([textResponse('unused')]);
    const dataDir = path.join(root, 'data');
    const first = await HarnessWorkspaceManager.open({
      initialWorkspace: workspaceA,
      dataDir,
      provider,
      providerModel: 'fake-model',
    });
    await first.openWorkspace(workspaceB);
    await first.close();

    const reopened = await HarnessWorkspaceManager.open({
      initialWorkspace: workspaceA,
      dataDir,
      provider,
      providerModel: 'fake-model',
      preferRecentWorkspace: true,
    });
    expect(reopened.workspace).toBe(await realpathSafe(workspaceB));
    expect(reopened.workspaces().length).toBeGreaterThanOrEqual(2);
    await reopened.close();
  });
});

async function realpathSafe(target: string): Promise<string> {
  const { realpath } = await import('node:fs/promises');
  return realpath(target);
}
