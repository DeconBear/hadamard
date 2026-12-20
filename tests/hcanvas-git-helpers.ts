// Shared helpers for the Hcanvas Git v1 backend tests. These create isolated
// temp repositories and never touch the network.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { HcGitService } from '../src/hcanvas/git/service.js';

const tempDirs: string[] = [];

export async function makeTempDir(prefix = 'hcanvas-git-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  // Windows CI's os.tmpdir() may use an 8.3 short name (RUNNER~1). The Git
  // service reports realpath-canonical roots, so compare against canonical
  // temp paths too and keep these tests independent of the runner user name.
  const canonical = await realpath(dir);
  tempDirs.push(canonical);
  return canonical;
}

export async function cleanupTempDirs(): Promise<void> {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }).catch(() => undefined)));
}

/**
 * Point the git CLI at an empty global config and skip the system config so
 * tests are independent of the developer's git settings (autocrlf, signing,
 * global identity). Call in beforeAll and await the returned restore in afterAll.
 */
export async function isolateGitConfig(): Promise<() => Promise<void>> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-git-config-'));
  const file = path.join(dir, 'gitconfig');
  await writeFile(file, '', 'utf8');
  const previousGlobal = process.env.GIT_CONFIG_GLOBAL;
  const previousNoSystem = process.env.GIT_CONFIG_NOSYSTEM;
  process.env.GIT_CONFIG_GLOBAL = file;
  process.env.GIT_CONFIG_NOSYSTEM = '1';
  return async () => {
    if (previousGlobal === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previousGlobal;
    if (previousNoSystem === undefined) delete process.env.GIT_CONFIG_NOSYSTEM;
    else process.env.GIT_CONFIG_NOSYSTEM = previousNoSystem;
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  };
}

export function gitSync(cwd: string, args: string[], options: { allowFailure?: boolean; env?: Record<string, string> } = {}): string {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', ...(options.env ?? {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    }).replace(/\r\n/gu, '\n');
  } catch (error) {
    if (options.allowFailure) return '';
    const stderr = (error as { stderr?: Buffer | string }).stderr;
    throw new Error('git ' + args.join(' ') + ' failed: ' + String(stderr ?? error));
  }
}

export interface InitRepoOptions {
  identity?: boolean;
  branch?: string;
}

export async function initTestRepo(dir: string, options: InitRepoOptions = {}): Promise<void> {
  await mkdir(dir, { recursive: true });
  gitSync(dir, ['init', '-b', options.branch ?? 'main']);
  gitSync(dir, ['config', 'core.autocrlf', 'false']);
  gitSync(dir, ['config', 'commit.gpgsign', 'false']);
  gitSync(dir, ['config', 'tag.gpgsign', 'false']);
  if (options.identity !== false) {
    gitSync(dir, ['config', 'user.name', 'Hc Git Tester']);
    gitSync(dir, ['config', 'user.email', 'git-tester@example.test']);
  }
}

export async function writeRepoFile(dir: string, relPath: string, content: string | Buffer): Promise<void> {
  const full = path.join(dir, ...relPath.split('/'));
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}

/** Stage everything and create a commit; returns the new HEAD sha. */
export function commitAll(dir: string, message: string): string {
  gitSync(dir, ['add', '-A']);
  gitSync(dir, ['commit', '-m', message]);
  return gitSync(dir, ['rev-parse', 'HEAD']).trim();
}

export function newService(workspace: string, gitCommand?: string): HcGitService {
  return new HcGitService({ workspace, ...(gitCommand ? { gitCommand } : {}) });
}

/** Create a temp repo workspace with at least one commit. Returns dir, sha, and service. */
export async function makeRepoWithCommit(files: Record<string, string | Buffer> = { 'README.md': '# test repo\n' }): Promise<{
  dir: string;
  sha: string;
  service: HcGitService;
}> {
  const dir = await makeTempDir();
  await initTestRepo(dir);
  for (const [rel, content] of Object.entries(files)) await writeRepoFile(dir, rel, content);
  const sha = commitAll(dir, 'initial commit');
  return { dir, sha, service: newService(dir) };
}
