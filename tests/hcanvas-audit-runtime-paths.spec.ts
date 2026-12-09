import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { canonicalHcanvasWorkspacePath, hcanvasRuntimeDirectory, hcanvasWorkspaceKey } from '../src/hcanvas/audit/runtimePaths.js';

const temps: string[] = [];
afterEach(async () => { await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

describe('Hcanvas runtime paths', () => {
  it('uses a local per-workspace directory and resolves symlink aliases', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-runtime-path-'));
    temps.push(root);
    const workspace = path.join(root, 'workspace');
    const alias = path.join(root, 'alias');
    const config = path.join(root, 'config');
    await mkdir(workspace);
    await symlink(workspace, alias, 'dir');
    const [canonical, aliasCanonical] = await Promise.all([canonicalHcanvasWorkspacePath(workspace), canonicalHcanvasWorkspacePath(alias)]);
    expect(aliasCanonical).toBe(canonical);
    expect(hcanvasWorkspaceKey(aliasCanonical)).toBe(hcanvasWorkspaceKey(canonical));
    const runtime = await hcanvasRuntimeDirectory(alias, config);
    expect(runtime.startsWith(config)).toBe(true);
    expect(runtime.startsWith(workspace)).toBe(false);
  });
});
