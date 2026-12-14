import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { deleteRegisteredProject, type ProjectDeletionDependencies } from '../src/hcanvas/projectDeletion.js';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

async function fixture() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-delete-'));
  dirs.push(base);
  const projectPath = path.join(base, 'projects', 'alpha');
  const project = { name: 'alpha', projectPath, workspacePath: path.join(projectPath, '.hcanvas') };
  await mkdir(project.workspacePath, { recursive: true });
  await writeFile(path.join(projectPath, 'note.md'), '# project note\n', 'utf8');
  await writeFile(path.join(project.workspacePath, 'doc.json'), '{}', 'utf8');
  const order: string[] = [];
  const deps: ProjectDeletionDependencies = {
    listProjects: async () => [project],
    removeProject: async () => { order.push('remove'); },
    closeProjectWindows: async () => { order.push('close'); },
    homeDir: path.join(base, 'home'),
    dataRoot: path.join(base, 'data'),
  };
  return { base, projectPath, deps, order };
}

describe('hcanvas project deletion', () => {
  it('closes the project window, deletes every file and unregisters the project', async () => {
    const { projectPath, deps, order } = await fixture();
    const result = await deleteRegisteredProject(projectPath, 'alpha', deps);
    expect(result).toEqual({ ok: true, name: 'alpha', deletedPath: projectPath });
    expect(order).toEqual(['close', 'remove']);
    await expect(access(projectPath)).rejects.toThrow();
  });

  it('requires the exact project name before touching the filesystem', async () => {
    const { projectPath, deps, order } = await fixture();
    await expect(deleteRegisteredProject(projectPath, 'alph', deps)).rejects.toThrow(/exact project name/i);
    await expect(access(projectPath)).resolves.toBeUndefined();
    expect(order).toEqual([]);
  });

  it('rejects an unregistered project path', async () => {
    const { base, projectPath, deps } = await fixture();
    await expect(deleteRegisteredProject(path.join(base, 'other'), 'alpha', deps)).rejects.toThrow(/not registered/i);
    await expect(access(projectPath)).resolves.toBeUndefined();
  });

  it('refuses protected locations and projects containing app data', async () => {
    const { base, projectPath, deps } = await fixture();
    await expect(deleteRegisteredProject(projectPath, 'alpha', { ...deps, homeDir: projectPath })).rejects.toThrow(/protected directory/i);
    await expect(deleteRegisteredProject(projectPath, 'alpha', { ...deps, dataRoot: path.join(projectPath, '.app-data') })).rejects.toThrow(/contains Hcanvas application data/i);
    await expect(access(projectPath)).resolves.toBeUndefined();
  });

  it('keeps the registry entry when file deletion fails', async () => {
    const { projectPath, deps, order } = await fixture();
    const failureDeps = { ...deps, deleteDirectory: async () => { order.push('delete-failed'); throw new Error('locked file'); } };
    await expect(deleteRegisteredProject(projectPath, 'alpha', failureDeps)).rejects.toThrow(/locked file/);
    expect(order).toEqual(['close', 'delete-failed']);
    await expect(access(projectPath)).resolves.toBeUndefined();
  });

  it('removes a stale registry entry when the folder is already gone', async () => {
    const { projectPath, deps, order } = await fixture();
    await rm(projectPath, { recursive: true, force: true });
    const result = await deleteRegisteredProject(projectPath, 'alpha', deps);
    expect(result.name).toBe('alpha');
    expect(order).toEqual(['close', 'remove']);
  });
});
