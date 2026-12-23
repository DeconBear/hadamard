import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createHarnessToolPolicy, createHarnessToolRegistry } from '../src/hadamard/harness/tools/index.js';
import type { ToolExecutionContext } from '../src/runtime-v2/tools.js';
import type { HarnessPermissionMode } from '../src/hadamard/harness/contracts.js';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

function context(permissionMode: HarnessPermissionMode = 'default'): ToolExecutionContext<unknown> {
  return {
    runId: 'run_tools',
    callId: 'call_tools',
    signal: new AbortController().signal,
    context: undefined,
    metadata: { harnessSessionId: 'session_tools', harnessPermissionMode: permissionMode },
  } as ToolExecutionContext<unknown>;
}

describe('Harness tools', () => {
  it('reads, writes, edits, globs, greps and runs Bash in the workspace', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'harness-tools-'));
    dirs.push(dir);
    const file = path.join(dir, 'alpha.txt');
    await writeFile(file, 'alpha\n', 'utf8');
    const registry = createHarnessToolRegistry({ workspace: dir, artifactsDir: path.join(dir, '.artifacts') });
    const tool = (name: string) => registry.resolve<unknown, any, any>(name)!;

    const read = await tool('Read').execute(context(), { file_path: file });
    expect(JSON.stringify(read)).toContain('alpha');
    await tool('Write').execute(context(), { file_path: file, content: 'beta\n' });
    expect(await readFile(file, 'utf8')).toBe('beta\n');
    await tool('Read').execute(context(), { file_path: file });
    await tool('Edit').execute(context(), { file_path: file, old_string: 'beta', new_string: 'gamma' });
    expect(await readFile(file, 'utf8')).toContain('gamma');

    const globbed = await tool('Glob').execute(context(), { pattern: '*.txt' });
    expect(JSON.stringify(globbed)).toContain('alpha.txt');
    const grep = await tool('Grep').execute(context(), { pattern: 'gamma', path: file, output_mode: 'files_with_matches' });
    expect(JSON.stringify(grep)).toContain('alpha.txt');
    const bash = await tool('Bash').execute(context(), { command: 'node -e "console.log(process.cwd())"' });
    expect(bash.exitCode).toBe(0);
    expect(bash.stdout).toContain(path.basename(dir));

    const outside = path.join(path.dirname(dir), 'harness-outside-' + path.basename(dir) + '.txt');
    await writeFile(outside, 'outside', 'utf8');
    try {
      await expect(tool('Read').execute(context(), { file_path: outside })).rejects.toThrow(/outside the workspace/);
      await expect(tool('Read').execute(context(), { file_path: path.relative(dir, file) })).rejects.toThrow(/absolute/);
      await expect(tool('Glob').execute(context(), { pattern: '*.txt', path: path.dirname(dir) })).rejects.toThrow(/outside the workspace/);
    } finally {
      await rm(outside, { force: true });
    }
  });

  it('applies the approval policy for mutating tools and honors an approved decision', async () => {
    const policy = createHarnessToolPolicy();
    const registry = createHarnessToolRegistry({ workspace: process.cwd(), artifactsDir: path.join(process.cwd(), '.harness-test-artifacts') });
    const bash = registry.resolve('Bash')!.descriptor;
    const edit = registry.resolve('Edit')!.descriptor;
    const read = registry.resolve('Read')!.descriptor;

    expect(policy.authorize({ tool: read, input: { file_path: 'x' }, context: context('default') })).toEqual({ type: 'allow' });
    const interrupt = await policy.authorize({ tool: bash, input: { command: 'rm -rf build' }, context: context('default') });
    expect(interrupt.type).toBe('interrupt');
    const approved = await policy.authorize({ tool: bash, input: { command: 'rm -rf build' }, context: {
      ...context('default'),
      approval: { interruptionId: 'x', outcome: 'approve' },
    } });
    expect(approved).toEqual({ type: 'allow' });
    const editDefault = await policy.authorize({ tool: edit, input: { file_path: 'x', old_string: 'a', new_string: 'b' }, context: context('default') });
    expect(editDefault.type).toBe('interrupt');
    const editAccept = await policy.authorize({ tool: edit, input: { file_path: 'x', old_string: 'a', new_string: 'b' }, context: context('acceptEdits') });
    expect(editAccept).toEqual({ type: 'allow' });
    const bypass = await policy.authorize({ tool: bash, input: { command: 'rm -rf build' }, context: context('bypassPermissions') });
    expect(bypass).toEqual({ type: 'allow' });
  });
});
