import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { HarnessDiff, HarnessDiffFile } from './contracts.js';

const execFileAsync = promisify(execFile);
const MAX_PATCH_CHARS = 500_000;

async function git(workspace: string, args: string[]): Promise<string> {
  const result = await execFileAsync('git', ['-C', workspace, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
    maxBuffer: 50 * 1024 * 1024,
  });
  return result.stdout;
}

/** Read-only workspace diff. Harness never applies the patch itself. */
export async function computeHarnessDiff(workspace: string): Promise<HarnessDiff> {
  const computedAt = new Date().toISOString();
  try {
    await git(workspace, ['rev-parse', '--is-inside-work-tree']);
  } catch {
    return {
      available: false,
      source: 'none',
      files: [],
      patch: '',
      truncated: false,
      computedAt,
      note: 'The workspace is not a git repository; use checkpoints or run git init to review diffs.',
    };
  }
  try {
    const [status, worktree, staged] = await Promise.all([
      git(workspace, ['status', '--porcelain']),
      git(workspace, ['diff', '--no-color', '--no-ext-diff']),
      git(workspace, ['diff', '--cached', '--no-color', '--no-ext-diff']),
    ]);
    const files: HarnessDiffFile[] = status.split(/\r?\n/u).filter(Boolean).map(line => ({
      path: line.slice(3).trim(),
      status: line.slice(0, 2).trim() || 'modified',
    }));
    const patch = ['# staged', staged, '# worktree', worktree].filter(Boolean).join('\n');
    const truncated = patch.length > MAX_PATCH_CHARS;
    return {
      available: true,
      source: 'git',
      files,
      patch: truncated ? patch.slice(0, MAX_PATCH_CHARS) + '\n… [diff truncated]' : patch,
      truncated,
      computedAt,
      note: 'This is a workspace-level Git diff, not an isolated task diff. It may include other tasks and user edits.',
    };
  } catch (error) {
    return {
      available: false,
      source: 'none',
      files: [],
      patch: '',
      truncated: false,
      computedAt,
      note: 'Unable to read git diff: ' + (error instanceof Error ? error.message : String(error)),
    };
  }
}
