import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const root = process.cwd();
const tsxCli = path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const cli = path.join(root, 'src', 'hcanvas', 'cli.ts');
let temp = '';
let home = '';

async function runCli(args: string[]): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, cli, ...args], {
      cwd: root,
      env: { ...process.env, HCANVAS_HOME: home, HADAMARD_HOME: home },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('CLI timed out: ' + args.join(' '))); }, 90_000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', reject);
    child.once('exit', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

function jsonLine(output: string): Record<string, unknown> {
  for (const line of output.trim().split(/\r?\n/).reverse()) {
    try { return JSON.parse(line) as Record<string, unknown>; } catch { /* keep looking */ }
  }
  throw new Error('no JSON output: ' + output);
}

beforeEach(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-skill-'));
  home = path.join(temp, 'home');
  await mkdir(home, { recursive: true });
});
afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

describe('Hcanvas CLI agent skill', () => {
  it('installs, is idempotent, protects local edits and force-replaces', async () => {
    const dest = path.join(temp, 'skills', 'hcanvas');
    const first = await runCli(['skill', 'install', '--dest', dest]);
    expect(first.code).toBe(0);
    const firstPayload = jsonLine(first.stdout);
    expect(firstPayload).toMatchObject({ ok: true, skill: 'hcanvas', scope: 'custom', status: 'installed' });
    expect(firstPayload.directory).toBe(dest);
    expect(firstPayload.skillFile).toBe(path.join(dest, 'SKILL.md'));
    const original = await readFile(path.join(dest, 'SKILL.md'), 'utf8');
    expect(original).toContain('name: hcanvas');
    expect(original).toContain('hcanvas context --json');

    const second = await runCli(['skill', 'install', '--dest', dest]);
    expect(second.code).toBe(0);
    expect(jsonLine(second.stdout)).toMatchObject({ status: 'already-installed', dryRun: false });

    await writeFile(path.join(dest, 'SKILL.md'), original + '\nlocal edit\n', 'utf8');
    const blocked = await runCli(['skill', 'install', '--dest', dest]);
    expect(blocked.code).toBe(1);
    expect(blocked.stderr).toContain('--force');
    expect(await readFile(path.join(dest, 'SKILL.md'), 'utf8')).toContain('local edit');

    const forced = await runCli(['skill', 'install', '--dest', dest, '--force']);
    expect(forced.code).toBe(0);
    expect(jsonLine(forced.stdout)).toMatchObject({ status: 'installed' });
    expect(await readFile(path.join(dest, 'SKILL.md'), 'utf8')).toBe(original);
  }, 120_000);

  it('supports --dry-run and project-local installation', async () => {
    const dryDest = path.join(temp, 'dry-skill');
    const dry = await runCli(['skill', 'install', '--dest', dryDest, '--dry-run']);
    expect(dry.code).toBe(0);
    expect(jsonLine(dry.stdout)).toMatchObject({ status: 'would-install', dryRun: true });
    expect(existsSync(dryDest)).toBe(false);

    const project = path.join(temp, 'project');
    await mkdir(project, { recursive: true });
    const installed = await runCli(['skill', 'install', '--project', project]);
    expect(installed.code).toBe(0);
    const payload = jsonLine(installed.stdout);
    expect(payload).toMatchObject({ ok: true, scope: 'project', status: 'installed' });
    expect(payload.skillFile).toBe(path.join(project, '.agents', 'skills', 'hcanvas', 'SKILL.md'));
    expect(existsSync(payload.skillFile as string)).toBe(true);
  }, 120_000);

  it('advertises the skill command in --help and guide', async () => {
    const help = await runCli(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('hcanvas skill install');
    const guide = await runCli(['guide']);
    expect(guide.code).toBe(0);
    expect(guide.stdout).toContain('Install the portable agent skill with "hcanvas skill install"');
    expect(guide.stdout).toContain('hcanvas schema scene|ops|layout');
  }, 120_000);

  it('reports the shared Hcanvas version with --version and advertises serve', async () => {
    const expected = (JSON.parse(await readFile(path.join(root, 'hcanvas.version.json'), 'utf8')) as { version: string }).version;
    const version = await runCli(['--version']);
    expect(version.code).toBe(0);
    expect(version.stdout.trim()).toBe(expected);
    const help = await runCli(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('hcanvas --version');
    expect(help.stdout).toContain('hcanvas serve [--workspace <dir> | --project <dir>]');
  }, 120_000);
});
