import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { HcStore } from '../src/hcanvas/store.js';
import { scanHcanvasSkills } from '../src/hcanvas/skillsCatalog.js';
import { buildSkillsGuideDocument, skillsGuideCells } from '../src/hcanvas/skillsGuide.js';
import { HCANVAS_SKILLS_DOC_ID, HCANVAS_SKILLS_GLOBAL_DOC_ID } from '../src/hcanvas/skillsShared.js';

let temp = '';
let previousEnv: Record<string, string | undefined> = {};
const servers: HcServer[] = [];

beforeEach(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-skills-guides-'));
  previousEnv = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, HCANVAS_CONFIG_HOME: process.env.HCANVAS_CONFIG_HOME };
  process.env.HOME = path.join(temp, 'home');
  process.env.USERPROFILE = path.join(temp, 'home');
  process.env.HCANVAS_CONFIG_HOME = path.join(temp, 'config');
  await writeSkill(path.join(temp, 'home'), 'global-demo');
});

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await rm(temp, { recursive: true, force: true });
});

async function writeSkill(projectRoot: string, name: string): Promise<void> {
  const directory = path.join(projectRoot, '.agents', 'skills', name);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'SKILL.md'), '---\nname: ' + name + '\ndescription: ' + name + ' description.\n---\n\n# ' + name + '\n', 'utf8');
}

async function start(workspace: string, globalSkillsGuideRoot: string): Promise<HcServer> {
  const server = await startHcanvasServer({
    workspace,
    globalSkillsGuideRoot,
    runtimeConfigHome: path.join(temp, 'runtime-' + servers.length),
    port: 0,
  });
  servers.push(server);
  return server;
}

async function api(server: HcServer, pathname: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const response = await fetch(new URL(pathname, server.url), {
    ...init,
    headers: { 'x-hcanvas-token': server.token, ...(init.body ? { 'content-type': 'application/json' } : {}) },
  });
  return { status: response.status, body: await response.json() };
}

describe('Hcanvas global and project Skills guides', () => {
  it('separates guide content and shares global edits across workspaces', async () => {
    const projectA = path.join(temp, 'project-a');
    const projectB = path.join(temp, 'project-b');
    await writeSkill(projectA, 'project-a-demo');
    await writeSkill(projectB, 'project-b-demo');
    const globalRoot = path.join(temp, 'shared-global-guide');
    const serverA = await start(path.join(projectA, '.hcanvas'), globalRoot);
    const serverB = await start(path.join(projectB, '.hcanvas'), globalRoot);

    const stateA = await api(serverA, '/api/skills');
    expect(stateA.status, JSON.stringify(stateA.body)).toBe(200);
    expect(stateA.body.documents.global.document.id).toBe(HCANVAS_SKILLS_GLOBAL_DOC_ID);
    expect(stateA.body.documents.project.document.id).toBe(HCANVAS_SKILLS_DOC_ID);
    expect(stateA.body.documents.global.skills.map((skill: { name: string }) => skill.name)).toEqual(['global-demo']);
    expect(stateA.body.documents.project.skills.map((skill: { name: string }) => skill.name)).toEqual(['project-a-demo']);
    expect(stateA.body.documents.global.nextCommands.apply).toContain(HCANVAS_SKILLS_GLOBAL_DOC_ID);
    expect(stateA.body.documents.project.nextCommands.apply).toContain(HCANVAS_SKILLS_DOC_ID);

    const globalA = (await api(serverA, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID)).body.doc;
    expect(skillsGuideCells(globalA).some(cell => cell.source.includes('global-demo'))).toBe(true);
    expect(skillsGuideCells(globalA).some(cell => cell.source.includes('project-a-demo'))).toBe(false);
    const projectAData = (await api(serverA, '/api/docs/' + HCANVAS_SKILLS_DOC_ID)).body.doc;
    expect(skillsGuideCells(projectAData).some(cell => cell.source.includes('project-a-demo'))).toBe(true);
    expect(skillsGuideCells(projectAData).some(cell => cell.source.includes('global-demo'))).toBe(false);
    expect(existsSync(path.join(globalRoot, 'docs', HCANVAS_SKILLS_GLOBAL_DOC_ID + '.json'))).toBe(true);

    const page = globalA.pages[0];
    const extension = page.extension as { data: { cells: Array<{ id: string; kind: 'markdown'; source: string }> } };
    extension.data.cells.push({ id: 'nbcell_shared_edit', kind: 'markdown', source: 'SHARED_GLOBAL_EDIT' });
    const applied = await api(serverA, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID + '/apply', {
      method: 'POST',
      body: JSON.stringify({ baseRevision: globalA.revision, actor: 'test', ops: [{ op: 'update_page', pageId: page.id, patch: { extension } }] }),
    });
    expect(applied.status).toBe(200);
    expect(applied.body.doc.revision).toBe(globalA.revision + 1);

    expect((await api(serverB, '/api/skills')).status).toBe(200);
    const globalB = (await api(serverB, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID)).body.doc;
    expect(skillsGuideCells(globalB).some(cell => cell.source === 'SHARED_GLOBAL_EDIT')).toBe(true);
    expect(globalB.revision).toBe(globalA.revision + 1);
    const projectBData = (await api(serverB, '/api/docs/' + HCANVAS_SKILLS_DOC_ID)).body.doc;
    expect(skillsGuideCells(projectBData).some(cell => cell.source.includes('project-b-demo'))).toBe(true);
    expect(skillsGuideCells(projectBData).some(cell => cell.source.includes('SHARED_GLOBAL_EDIT'))).toBe(false);
    expect((await api(serverB, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID + '/read?format=lint')).status).toBe(200);
    expect((await api(serverB, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID + '/revisions')).body.revisions.some((revision: { revision: number }) => revision.revision === globalB.revision)).toBe(true);
    expect((await api(serverB, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID, { method: 'DELETE' })).status).toBe(400);
  }, 30_000);

  it('migrates a legacy mixed guide without losing custom cells', async () => {
    const project = path.join(temp, 'legacy-project');
    await writeSkill(project, 'project-demo');
    const workspace = path.join(project, '.hcanvas');
    const projectStore = new HcStore(workspace);
    await projectStore.init();
    const scan = await scanHcanvasSkills({ homeDir: path.join(temp, 'home'), projectRoot: project, workspace });
    await projectStore.ensureSkillsGuideDoc(() => buildSkillsGuideDocument(scan, { language: 'zh' }));
    const legacy = await projectStore.readDoc(HCANVAS_SKILLS_DOC_ID);
    const cells = skillsGuideCells(legacy);
    const globalCell = cells.find(cell => cell.source.includes('global-demo'))!;
    globalCell.source += '\n\nLEGACY_GLOBAL_CUSTOM';
    cells.push({ id: 'nbcell_project_custom', kind: 'markdown', source: 'LEGACY_PROJECT_CUSTOM' });
    const migratedLegacy = await projectStore.applyOps(HCANVAS_SKILLS_DOC_ID, {
      baseRevision: legacy.revision,
      actor: 'test',
      ops: [{ op: 'update_page', pageId: legacy.pages[0]!.id, patch: { extension: legacy.pages[0]!.extension } }],
    });
    expect(migratedLegacy.doc.revision).toBe(1);

    const server = await start(workspace, path.join(temp, 'shared-global-guide'));
    const state = await api(server, '/api/skills');
    expect(state.status, JSON.stringify(state.body)).toBe(200);
    const globalDoc = (await api(server, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID)).body.doc;
    expect(skillsGuideCells(globalDoc).some(cell => cell.source.includes('LEGACY_GLOBAL_CUSTOM'))).toBe(true);
    expect(skillsGuideCells(globalDoc).some(cell => cell.source.includes('project-demo'))).toBe(false);
    expect(globalDoc.revision).toBe(0);

    const projectDoc = (await api(server, '/api/docs/' + HCANVAS_SKILLS_DOC_ID)).body.doc;
    expect(projectDoc.title).toBe('Project skills guide');
    expect(projectDoc.revision).toBe(2);
    expect(skillsGuideCells(projectDoc).some(cell => cell.source === 'LEGACY_PROJECT_CUSTOM')).toBe(true);
    expect(skillsGuideCells(projectDoc).some(cell => cell.source.includes('project-demo'))).toBe(true);
    expect(skillsGuideCells(projectDoc).some(cell => cell.source.includes('global-demo'))).toBe(false);

    await api(server, '/api/skills');
    expect((await api(server, '/api/docs/' + HCANVAS_SKILLS_DOC_ID)).body.doc.revision).toBe(2);
    expect((await api(server, '/api/docs/' + HCANVAS_SKILLS_GLOBAL_DOC_ID)).body.doc.revision).toBe(0);
  }, 30_000);
});
