import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HcStore } from '../src/hcanvas/store.js';
import { scanHcanvasSkills } from '../src/hcanvas/skillsCatalog.js';
import { buildSkillsGuideDocument, buildSkillsGuidePayload, skillsGuideCoverage } from '../src/hcanvas/skillsGuide.js';
import { HCANVAS_SKILLS_DOC_ID } from '../src/hcanvas/skillsShared.js';

let temp = '';
let home = '';
let project = '';

async function writeSkill(root: string, dir: string, content: string): Promise<void> {
  await mkdir(path.join(root, '.agents', 'skills', dir), { recursive: true });
  await writeFile(path.join(root, '.agents', 'skills', dir, 'SKILL.md'), content, 'utf8');
}

beforeEach(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-skills-catalog-'));
  home = path.join(temp, 'home');
  project = path.join(temp, 'project');
  await mkdir(path.join(home, '.agents', 'skill-sources'), { recursive: true });
  await mkdir(path.join(project, '.agents', 'skills'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'skill-sources', 'pack.json'), JSON.stringify({
    installedAt: '2026-12-01T00:00:00Z',
    installed: [{ name: 'auto-demo', source: 'example/skills', relationship: 'requested' }],
    sources: [{ repository: 'example/skills', url: 'https://example.com/skills', commit: 'abcdef1234567890', license: 'MIT' }],
  }));
  await writeFile(path.join(home, '.agents', '.skill-lock.json'), JSON.stringify({
    skills: { 'lock-demo': { source: 'example/lock', sourceType: 'github', sourceUrl: 'https://example.com/lock', installedAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-02T00:00:00Z' } },
  }));
  await writeSkill(home, 'auto-demo', '---\nname: auto-demo\ndescription: Auto demo skill. Use when testing.\nversion: 1.0.0\nmetadata:\n  requires:\n    bins: ["demo-cli"]\n    env: ["DEMO_KEY"]\n---\n\n# Auto\n\nSee `manual-demo`.\n');
  await writeSkill(home, 'manual-demo', '---\nname: manual-demo\ndescription: Manual demo skill.\ndisable-model-invocation: true\nargument-hint: <topic>\n---\n\n# Manual\n');
  await writeSkill(home, 'lock-demo', '---\nname: lock-demo\ndescription: Lockfile source demo.\n---\n\n# Lock\n');
  await writeSkill(home, 'homepage-demo', '---\nname: homepage-demo\ndescription: Homepage source demo.\nmetadata:\n  homepage: https://example.com/homepage-demo\n  version: "2.0.0"\n---\n\n# Homepage\n');
  await writeSkill(home, 'unknown-demo', '---\nname: unknown-demo\ndescription: Unknown source demo.\n---\n\n# Unknown\n');
  await writeSkill(home, 'skillhub-demo', '---\nname: skillhub-demo\ndescription: SkillHub metadata demo.\nversion: 0.4.0\n---\n\n# SkillHub\n');
  await writeFile(path.join(home, '.agents', 'skills', 'skillhub-demo', '_skillhub_meta.json'), JSON.stringify({ slug: 'skillhub-demo', version: '0.4.0', installedAt: 1767225600000, source: 'skillhub' }));
  await mkdir(path.join(home, '.agents', 'skills', 'not-a-skill'), { recursive: true });
  await writeFile(path.join(home, '.agents', 'skills', 'not-a-skill', 'README.md'), 'support files only', 'utf8');
  await writeSkill(project, 'project-demo', '---\nname: project-demo\ndescription: Project demo skill.\n---\n\n# Project\n');
  await writeSkill(project, 'auto-demo', '---\nname: auto-demo\ndescription: Auto demo copy in project.\n---\n\n# Auto project\n');
});
afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

describe('Hcanvas skills catalog', () => {
  it('scans only global and project roots with invocation, dependencies and sources', async () => {
    const scan = await scanHcanvasSkills({ homeDir: home, projectRoot: project, workspace: path.join(project, '.hcanvas') });
    expect(scan.counts).toMatchObject({ total: 8, global: 6, project: 2, auto: 7, manual: 1 });
    expect(scan.duplicates).toEqual(['auto-demo']);
    expect(scan.roots.global).toMatchObject({ exists: true, skillCount: 6 });
    expect(scan.roots.project).toMatchObject({ exists: true, skillCount: 2 });
    expect(scan.diagnostics).toEqual([]);
    expect(scan.skills.map(skill => skill.name)).not.toContain('not-a-skill');
    expect(scan.skills.find(skill => skill.name === 'manual-demo')).toMatchObject({ invocation: 'manual', argumentHint: '<topic>' });
    expect(scan.skills.find(skill => skill.name === 'auto-demo' && skill.scope === 'global')).toMatchObject({
      invocation: 'auto',
      dependencies: { bins: ['demo-cli'], env: ['DEMO_KEY'], relatedSkills: ['manual-demo'] },
      source: { label: 'example/skills', commit: 'abcdef1234567890', relationship: 'requested', license: 'MIT' },
    });
    expect(scan.skills.find(skill => skill.name === 'lock-demo')?.source).toMatchObject({ label: 'example/lock', url: 'https://example.com/lock', sourceType: 'github' });
    expect(scan.skills.find(skill => skill.name === 'homepage-demo')?.source).toMatchObject({ label: 'https://example.com/homepage-demo', version: '2.0.0' });
    expect(scan.skills.find(skill => skill.name === 'skillhub-demo')?.source).toMatchObject({ label: 'SkillHub', version: '0.4.0' });
    expect(scan.skills.find(skill => skill.name === 'unknown-demo')?.source).toBeUndefined();
    expect(scan.skills.find(skill => skill.name === 'project-demo')?.scope).toBe('project');
    expect(scan.skills.find(skill => skill.name === 'project-demo')?.source).toBeUndefined();
  });

  it('builds the dedicated Notebook skills guide and reports coverage', async () => {
    const scan = await scanHcanvasSkills({ homeDir: home, projectRoot: project, workspace: path.join(project, '.hcanvas') });
    const doc = buildSkillsGuideDocument(scan, { language: 'zh', now: new Date('2026-12-20T00:00:00Z') });
    expect(doc.id).toBe(HCANVAS_SKILLS_DOC_ID);
    expect(doc.title).toBe('Skills 说明文档');
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]).toMatchObject({ mode: 'extension', extension: { format: 'hadamard-notebook' } });
    const cells = (doc.pages[0]!.extension!.data as { cells: Array<{ id: string; kind: string; source: string }> }).cells;
    expect(cells.length).toBeGreaterThan(scan.counts.total);
    expect(cells[0]!.source).toContain('扫描范围');
    expect(cells.some(cell => cell.source.includes('### auto-demo · 全局'))).toBe(true);
    expect(cells.some(cell => cell.source.includes('### auto-demo · 项目'))).toBe(true);
    expect(cells.some(cell => cell.source.includes('仅手动触发'))).toBe(true);
    expect(cells.some(cell => cell.source.includes('CLI `demo-cli`'))).toBe(true);
    expect(cells.some(cell => cell.source.includes('来源'))).toBe(true);
    expect(cells.some(cell => cell.source.includes('未知来源'))).toBe(false);
    expect(skillsGuideCoverage(scan, doc)).toEqual({ total: 8, documented: 8, missing: [] });

    const payload = buildSkillsGuidePayload(scan, doc, 'zh');
    expect(payload.kind).toBe('hcanvas-skills-guide');
    expect(payload.document.cellCount).toBe(cells.length);
    expect(payload.instructions.length).toBeGreaterThanOrEqual(5);
    expect(payload.nextCommands.read).toContain('hcanvas read "doc_skillsguide"');
    expect(payload.nextCommands.dryRun).toContain('--dry-run');

    const partial = JSON.parse(JSON.stringify(doc)) as typeof doc;
    const partialData = partial.pages[0]!.extension!.data as { cells: Array<{ source: string }> };
    partialData.cells = partialData.cells.filter(cell => !cell.source.includes('### auto-demo · 全局'));
    expect(skillsGuideCoverage(scan, partial).missing).toContain('global:auto-demo');

    const english = buildSkillsGuideDocument(scan, { language: 'en' });
    expect(english.title).toBe('Skills guide');
    expect(english.pages[0]!.extension!.data as Record<string, unknown>).toMatchObject({ version: 1 });
  });

  it('hides the guide from the ordinary document list and protects it from deletion', async () => {
    const workspace = path.join(temp, 'workspace');
    const store = new HcStore(workspace);
    await store.init();
    const scan = await scanHcanvasSkills({ homeDir: home, projectRoot: project, workspace });
    const first = await store.ensureSkillsGuideDoc(() => buildSkillsGuideDocument(scan, { language: 'zh' }));
    expect(first.created).toBe(true);
    const second = await store.ensureSkillsGuideDoc(() => buildSkillsGuideDocument(scan, { language: 'zh' }));
    expect(second.created).toBe(false);
    expect(second.doc.revision).toBe(0);
    expect((await store.listDocs()).some(doc => doc.id === HCANVAS_SKILLS_DOC_ID)).toBe(false);
    expect((await store.readDoc(HCANVAS_SKILLS_DOC_ID)).title).toBe('Skills 说明文档');
    await expect(store.deleteDoc(HCANVAS_SKILLS_DOC_ID)).rejects.toThrow('cannot be deleted');
  });
});
