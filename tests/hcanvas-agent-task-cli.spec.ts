import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { FakeHcanvasProvider } from '../src/hcanvas/agent/fakeProvider.js';

const root = process.cwd();
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const mainCli = path.join(root, 'src', 'hcanvas', 'cli.ts');
const temps: string[] = [];
const servers: HcServer[] = [];
let home = '';
afterEach(async () => { await Promise.all(servers.splice(0).map(server => server.close())); await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function run(args: string[], server: HcServer): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, mainCli, 'agent', ...args], { cwd: root, env: { ...process.env, HCANVAS_HOME: home, HCANVAS_CONFIG_HOME: path.join(home, 'config'), HCANVAS_URL: server.url, HCANVAS_TOKEN: server.token }, windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Agent CLI timeout')); }, 30000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}
function json(output: string): any {
  for (const line of output.trim().split(/\r?\n/u).reverse()) {
    try { return JSON.parse(line); } catch { /* next */ }
  }
  throw new Error('No JSON output: ' + output);
}

describe('Hcanvas managed Agent task CLI', () => {
  it('lists, reads events and cancels managed tasks with structured output', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-task-cli-'));
    temps.push(dir);
    home = path.join(dir, 'workspace');
    const server = await startHcanvasServer({ workspace: home, runtimeConfigHome: path.join(dir, 'runtime'), port: 0, agentProvider: new FakeHcanvasProvider() });
    servers.push(server);
    const doc = (await server.store.listDocs())[0]!;
    const task = server.agentTasks.createTask({ goal: '[read] inspect', scope: { kind: 'document', docId: doc.id, baseRevision: 0 }, permissionMode: 'readOnly' });
    await server.agentTasks.startRun(task.id);
    await server.agentTasks.waitForIdle(task.id);
    const listed = await run(['tasks', 'list', '--limit', '5'], server);
    expect(listed.code).toBe(0);
    expect(json(listed.stdout).tasks.some((item: { id: string }) => item.id === task.id)).toBe(true);
    const shown = await run(['task', 'show', task.id, '--events', '--after-seq', '1', '--limit', '5'], server);
    expect(shown.code).toBe(0);
    expect(json(shown.stdout).snapshot.task.id).toBe(task.id);
    expect(json(shown.stdout).events.events.length).toBeGreaterThan(0);
    const slow = server.agentTasks.createTask({ goal: '[slow] wait', scope: { kind: 'document', docId: doc.id, baseRevision: 0 } });
    await server.agentTasks.startRun(slow.id);
    const cancelled = await run(['task', 'cancel', slow.id], server);
    expect(cancelled.code).toBe(0);
    expect(json(cancelled.stdout).ok).toBe(true);
    expect(server.agentTasks.getTask(slow.id).status).toBe('cancelled');
    expect(server.audit.list({ source: 'cli', action: 'agent.task.write' }).length).toBeGreaterThan(0);
  }, 120_000);
});
