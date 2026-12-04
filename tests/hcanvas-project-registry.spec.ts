import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { listProjects, registerProject, setProjectFavorite } from '../src/hcanvas/projectRegistry.js';

const dirs: string[] = [];
const previousHome = process.env.HCANVAS_HOME;
afterEach(async () => {
  if (previousHome === undefined) delete process.env.HCANVAS_HOME; else process.env.HCANVAS_HOME = previousHome;
  await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('hcanvas project registry', () => {
  it('persists favorites and orders them before recent projects', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-projects-'));
    dirs.push(dir);
    process.env.HCANVAS_HOME = dir;
    const record = (name: string, lastOpenedAt: string) => ({ id: 'project_' + name, name, projectPath: path.join(dir, name), workspacePath: path.join(dir, name, '.hcanvas'), createdAt: lastOpenedAt, lastOpenedAt });
    await writeFile(path.join(dir, 'projects.json'), JSON.stringify({ schema: 'hadamard-canvas-projects/1', projects: [record('alpha', '2026-12-01T00:00:00.000Z'), record('beta', '2026-12-04T00:00:00.000Z'), record('gamma', '2026-12-03T00:00:00.000Z')] }));
    expect((await listProjects()).map(project => project.name)).toEqual(['beta', 'gamma', 'alpha']);
    await setProjectFavorite(path.join(dir, 'alpha'), true);
    expect((await listProjects()).map(project => project.name)).toEqual(['alpha', 'beta', 'gamma']);
    await setProjectFavorite(path.join(dir, 'beta'), true);
    expect((await listProjects()).map(project => project.name)).toEqual(['beta', 'alpha', 'gamma']);
    const saved = JSON.parse(await readFile(path.join(dir, 'projects.json'), 'utf8')) as { projects: Array<{ name: string; favorite?: boolean }> };
    expect(saved.projects.find(project => project.name === 'beta')?.favorite).toBe(true);
    await registerProject(path.join(dir, 'beta'));
    expect((await listProjects()).find(project => project.name === 'beta')?.favorite).toBe(true);
    expect((await readdir(dir)).some(name => name.endsWith('.tmp'))).toBe(false);
  });

  it('rejects favorites for unregistered paths', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-projects-'));
    dirs.push(dir);
    process.env.HCANVAS_HOME = dir;
    await expect(setProjectFavorite(path.join(dir, 'missing'), true)).rejects.toThrow(/not registered/);
  });
});
