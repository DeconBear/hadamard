import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';

const root = process.cwd();
const tsx = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'src', 'hcanvas', 'cli.ts');
const temps: string[] = [];
const servers: HcServer[] = [];
let home = '';
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});
async function run(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsx, cli, ...args], {
      cwd: root,
      env: { ...process.env, HCANVAS_HOME: home, HCANVAS_CONFIG_HOME: path.join(home, 'config'), HADAMARD_HOME: home },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timeout')); }, 60_000);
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

describe('Hcanvas audit CLI', () => {
  it('links service operations with local invocations and exports both', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-audit-cli-'));
    temps.push(dir);
    home = path.join(dir, 'home');
    const server = await startHcanvasServer({ workspace: home, runtimeConfigHome: path.join(dir, 'runtime'), port: 0 });
    servers.push(server);
    const status = await run(['status', '--actor', 'integration']);
    expect(status.code).toBe(0);
    expect(json(status.stdout).ok).toBe(true);
    const listed = await run(['audit', 'list', '--source', 'cli', '--action', 'state.read']);
    expect(listed.code).toBe(0);
    const operations = json(listed.stdout).operations as Array<{ operationId: string; actor: string }>;
    expect(operations.length).toBeGreaterThan(0);
    expect(operations[0]?.actor).toBe('integration');
    const shown = await run(['audit', 'show', operations[0]!.operationId]);
    expect(json(shown.stdout).events).toHaveLength(2);
    const local = await run(['audit', 'local', '--limit', '20']);
    expect(local.code).toBe(0);
    const entries = json(local.stdout).entries as Array<{ phase: string; command: string }>;
    expect(entries.some(entry => entry.command === 'status' && entry.phase === 'settled')).toBe(true);
    const out = path.join(dir, 'audit.jsonl');
    const exported = await run(['audit', 'export', '--out', out, '--include-local']);
    expect(exported.code).toBe(0);
    const raw = await readFile(out, 'utf8');
    expect(raw).toContain('state.read');
    expect(raw).toContain('"command":"status"');
    expect(raw).not.toContain(server.token);
  }, 120_000);
});
