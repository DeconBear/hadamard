import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { scanHcanvasSkills, type HcanvasSkillInfo } from '../src/hcanvas/skillsCatalog.js';
import {
  HCANVAS_SKILL_FILE_LIST_LIMIT,
  HCANVAS_SKILL_FILE_TEXT_LIMIT,
  HcSkillFileError,
  deleteSkillDirectory,
  listSkillFiles,
  readSkillFile,
  writeSkillFile,
} from '../src/hcanvas/skillFiles.js';

let temp = '';
let home = '';
let project = '';
let skillDir = '';
let skill: HcanvasSkillInfo;
let server: HcServer | null = null;

const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=', 'base64');

async function write(relative: string, content: string | Buffer): Promise<void> {
  const full = path.join(skillDir, relative);
  await mkdir(path.dirname(full), { recursive: true });
  await writeFile(full, content);
}

beforeEach(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-skill-files-'));
  home = path.join(temp, 'home');
  project = path.join(temp, 'project');
  await mkdir(home, { recursive: true });
  await mkdir(path.join(project, '.hcanvas'), { recursive: true });
  skillDir = path.join(project, '.agents', 'skills', 'file-browser-demo');
  await write('SKILL.md', '---\nname: file-browser-demo\ndescription: Skill file browser demo.\n---\n\n# Demo\n\nRead me.\n');
  await write('scripts/run.sh', '#!/bin/sh\necho hi\n');
  await write('references/guide.md', '# Guide\n\nGuide body.\n');
  await write('references/deep/nested.json', '{"nested":true}\n');
  await write('.hidden-notes.txt', 'hidden but visible in the skill tree\n');
  await write('assets/pixel.png', tinyPng);
  await write('assets/data.bin', Buffer.from([0, 1, 2, 3, 255, 0, 9, 8]));
  await mkdir(path.join(skillDir, 'empty-dir'), { recursive: true });
  const scan = await scanHcanvasSkills({ homeDir: home, projectRoot: project, workspace: path.join(project, '.hcanvas') });
  const found = scan.skills.find(item => item.id === 'project:file-browser-demo');
  if (!found) throw new Error('Test skill was not scanned');
  skill = found;
});

afterEach(async () => {
  if (server) await server.close().catch(() => undefined);
  server = null;
  await rm(temp, { recursive: true, force: true });
});

describe('Hcanvas skill files listing', () => {
  it('lists the whole skill tree: hidden files, nested directories, files and sizes', async () => {
    const listing = await listSkillFiles(skill);
    expect(listing.ok).toBe(true);
    expect(listing.skillId).toBe('project:file-browser-demo');
    expect(listing.fileCount).toBe(7);
    expect(listing.directoryCount).toBe(5);
    expect(listing.truncated).toBe(false);
    expect(listing.totalBytes).toBeGreaterThan(0);
    const paths = listing.entries.map(entry => entry.path);
    expect(paths).toEqual(expect.arrayContaining([
      'SKILL.md', '.hidden-notes.txt', 'scripts', 'scripts/run.sh',
      'references', 'references/guide.md', 'references/deep', 'references/deep/nested.json',
      'assets', 'assets/pixel.png', 'assets/data.bin', 'empty-dir',
    ]));
    expect(listing.entries.find(entry => entry.path === 'SKILL.md')).toMatchObject({ kind: 'file', name: 'SKILL.md', depth: 0 });
    expect(listing.entries.find(entry => entry.path === 'references')).toMatchObject({ kind: 'directory', depth: 0 });
    expect(listing.entries.find(entry => entry.path === 'references/deep/nested.json')).toMatchObject({ kind: 'file', depth: 2 });
    expect(listing.entries.find(entry => entry.path === 'assets/data.bin')?.size).toBe(8);
  });

  it('reports truncation instead of silently dropping entries beyond the list limit', async () => {
    const huge = path.join(temp, 'huge-skill');
    await mkdir(huge, { recursive: true });
    await writeFile(path.join(huge, 'SKILL.md'), '---\nname: huge-skill\ndescription: Big tree.\n---\n');
    await mkdir(path.join(huge, 'files'), { recursive: true });
    for (let index = 0; index < HCANVAS_SKILL_FILE_LIST_LIMIT + 5; index += 1) {
      await writeFile(path.join(huge, 'files', 'f' + index + '.txt'), 'x');
    }
    const scan = await scanHcanvasSkills({ homeDir: home, projectRoot: path.dirname(huge), workspace: path.join(project, '.hcanvas') });
    // scanHcanvasSkills only scans .agents/skills; build the info directly for the size-limit path.
    const hugeSkill: HcanvasSkillInfo = { ...skill, id: 'project:huge-skill', name: 'huge-skill', directory: 'huge-skill', path: huge };
    expect(scan.skills.some(item => item.path === huge)).toBe(false);
    const listing = await listSkillFiles(hugeSkill);
    expect(listing.truncated).toBe(true);
    expect(listing.entries.length).toBe(HCANVAS_SKILL_FILE_LIST_LIMIT);
    expect(listing.limit).toBe(HCANVAS_SKILL_FILE_LIST_LIMIT);
  });
});

describe('Hcanvas skill file reading', () => {
  it('reads text, nested text and gives line count + mime', async () => {
    const skillMd = await readSkillFile(skill, 'SKILL.md');
    expect(skillMd).toMatchObject({ ok: true, path: 'SKILL.md', kind: 'text', truncated: false });
    expect(skillMd.content).toContain('# Demo');
    expect(skillMd.mime).toBe('text/markdown');
    expect(skillMd.lineCount).toBeGreaterThan(3);
    const nested = await readSkillFile(skill, 'references\\deep\\nested.json');
    expect(nested.kind).toBe('text');
    expect(nested.path).toBe('references/deep/nested.json');
    expect(nested.content).toBe('{"nested":true}\n');
    const script = await readSkillFile(skill, 'scripts/run.sh');
    expect(script.mime).toBe('text/x-shellscript');
    expect(script.content).toContain('echo hi');
  });

  it('returns an image data URL for images and metadata only for binary files', async () => {
    const image = await readSkillFile(skill, 'assets/pixel.png');
    expect(image.kind).toBe('image');
    expect(image.mime).toBe('image/png');
    expect(image.dataUrl?.startsWith('data:image/png;base64,')).toBe(true);
    expect(image.content).toBeUndefined();
    const binary = await readSkillFile(skill, 'assets/data.bin');
    expect(binary.kind).toBe('binary');
    expect(binary.content).toBeUndefined();
    expect(binary.size).toBe(8);
  });

  it('truncates a >1 MiB text file but reports the whole size', async () => {
    const big = 'a'.repeat(HCANVAS_SKILL_FILE_TEXT_LIMIT + 1234);
    await write('big.txt', big);
    const read = await readSkillFile(skill, 'big.txt');
    expect(read.kind).toBe('text');
    expect(read.truncated).toBe(true);
    expect(read.size).toBe(big.length);
    expect(read.content?.length).toBe(HCANVAS_SKILL_FILE_TEXT_LIMIT);
    expect(read.lineCount).toBe(1);
  });

  it('rejects path traversal, absolute paths, dot segments and directory reads', async () => {
    for (const candidate of ['../outside.txt', 'references/../../outside.txt', '/etc/passwd', 'C:\\\\Windows\\\\win.ini', 'references//guide.md', './SKILL.md', '']) {
      await expect(readSkillFile(skill, candidate)).rejects.toMatchObject({ status: 400, code: 'invalid_path' });
    }
    await expect(readSkillFile(skill, 'references')).rejects.toMatchObject({ status: 400, code: 'path_is_directory' });
    await expect(readSkillFile(skill, 'missing.txt')).rejects.toMatchObject({ status: 404, code: 'file_not_found' });
    await expect(readSkillFile(skill, 'missing.txt')).rejects.toBeInstanceOf(HcSkillFileError);
  });

  it('does not follow a symlink out of the skill directory', async () => {
    const outside = path.join(temp, 'outside-secret.txt');
    await writeFile(outside, 'outside secret');
    try { await symlink(outside, path.join(skillDir, 'escape.txt')); }
    catch { return; /* Creating symlinks may require privileges on Windows; no assertion is possible then. */ }
    await expect(readSkillFile(skill, 'escape.txt')).rejects.toMatchObject({ status: 400, code: 'symlink_not_followed' });
    const listing = await listSkillFiles(skill);
    expect(listing.entries.find(entry => entry.path === 'escape.txt')?.kind).toBe('symlink');
    const paths = listing.entries.map(entry => entry.path);
    expect(paths).not.toContain('outside-secret.txt');
  });
});

describe('Hcanvas skill Markdown writing', () => {
  it('saves Markdown atomically with a new hash and preserves exact content', async () => {
    const before = await readSkillFile(skill, 'references/guide.md');
    expect(before.hash).toMatch(/^[a-f0-9]{64}$/u);
    const nextSource = '---\ntitle: Guide\n---\n\n# Updated guide\n\n**Rich text** and `code`.\n';
    const saved = await writeSkillFile(skill, 'references/guide.md', nextSource, before.hash!);
    expect(saved.saved).toBe(true);
    expect(saved.content).toBe(nextSource);
    expect(saved.hash).not.toBe(before.hash);
    expect(await readFile(path.join(skillDir, 'references/guide.md'), 'utf8')).toBe(nextSource);
    const reread = await readSkillFile(skill, 'references/guide.md');
    expect(reread.hash).toBe(saved.hash);
  });

  it('rejects stale writes without overwriting external changes', async () => {
    const before = await readSkillFile(skill, 'references/guide.md');
    await write('references/guide.md', '# Externally changed\n');
    await expect(writeSkillFile(skill, 'references/guide.md', '# My stale edit\n', before.hash!)).rejects.toMatchObject({ status: 409, code: 'revision_conflict' });
    expect(await readFile(path.join(skillDir, 'references/guide.md'), 'utf8')).toBe('# Externally changed\n');
  });

  it('rejects non-Markdown writes, traversal and invalid hashes', async () => {
    const before = await readSkillFile(skill, 'SKILL.md');
    await expect(writeSkillFile(skill, 'scripts/run.sh', 'echo changed', before.hash!)).rejects.toMatchObject({ status: 400, code: 'markdown_only' });
    await expect(writeSkillFile(skill, '../outside.md', '# Nope', before.hash!)).rejects.toMatchObject({ status: 400, code: 'invalid_path' });
    await expect(writeSkillFile(skill, 'SKILL.md', '# Nope', 'bad-hash')).rejects.toMatchObject({ status: 400, code: 'invalid_base_hash' });
  });
});

describe('Hcanvas skill directory deletion', () => {
  it('deletes only the scanned skill directory and rejects roots and symlinks', async () => {
    await expect(deleteSkillDirectory({ ...skill, path: path.dirname(skillDir) })).rejects.toMatchObject({ status: 400, code: 'invalid_path' });
    const linked = path.join(temp, 'linked-skill');
    let linkedCreated = false;
    try { await symlink(skillDir, linked, 'dir'); linkedCreated = true; } catch { /* Windows may not permit symlink creation. */ }
    if (linkedCreated) await expect(deleteSkillDirectory({ ...skill, path: linked })).rejects.toMatchObject({ status: 400, code: 'symlink_not_followed' });
    await deleteSkillDirectory(skill);
    await expect(readFile(path.join(skillDir, 'SKILL.md'), 'utf8')).rejects.toThrow();
  });
});

describe('Hcanvas skill files HTTP routes', () => {
  it('lists and reads a project skill, then rejects unknown skills and bad paths', async () => {
    server = await startHcanvasServer({ workspace: path.join(project, '.hcanvas'), runtimeConfigHome: path.join(temp, 'runtime'), port: 0 });
    const headers = { 'x-hcanvas-token': server.token };
    const call = async (route: string, init: RequestInit = {}) => {
      const response = await fetch(server!.url.replace(/\/$/, '') + route, { ...init, headers: { ...headers, ...(init.headers || {}) } });
      let body: Record<string, unknown> = {};
      try { body = await response.json() as Record<string, unknown>; } catch { /* non-JSON */ }
      return { status: response.status, body, headers: response.headers };
    };
    const skillId = encodeURIComponent('project:file-browser-demo');
    const list = await call('/api/skills/files?skill=' + skillId);
    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ ok: true, skillId: 'project:file-browser-demo', fileCount: 7, truncated: false });
    expect((list.body.entries as Array<{ path: string }>).some(entry => entry.path === 'references/deep/nested.json')).toBe(true);
    const file = await call('/api/skills/file?skill=' + skillId + '&path=' + encodeURIComponent('references/guide.md'));
    expect(file.status).toBe(200);
    expect(file.body).toMatchObject({ ok: true, kind: 'text', path: 'references/guide.md' });
    expect(String(file.body.content)).toContain('Guide body.');
    expect(String(file.body.hash || '')).toMatch(/^[a-f0-9]{64}$/u);
    const updated = await call('/api/skills/file?skill=' + skillId + '&path=' + encodeURIComponent('references/guide.md'), {
      method: 'PUT',
      body: JSON.stringify({ content: '# Guide updated through HTTP\n', baseHash: file.body.hash }),
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ ok: true, saved: true, content: '# Guide updated through HTTP\n' });
    const stale = await call('/api/skills/file?skill=' + skillId + '&path=' + encodeURIComponent('references/guide.md'), {
      method: 'PUT',
      body: JSON.stringify({ content: '# Stale overwrite\n', baseHash: file.body.hash }),
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('revision_conflict');
    expect(await readFile(path.join(skillDir, 'references/guide.md'), 'utf8')).toBe('# Guide updated through HTTP\n');
    const nonMarkdown = await call('/api/skills/file?skill=' + skillId + '&path=' + encodeURIComponent('scripts/run.sh'), {
      method: 'PUT',
      body: JSON.stringify({ content: 'echo no', baseHash: file.body.hash }),
    });
    expect(nonMarkdown.status).toBe(400);
    expect(nonMarkdown.body.code).toBe('markdown_only');
    const traversal = await call('/api/skills/file?skill=' + skillId + '&path=' + encodeURIComponent('../outside.txt'));
    expect(traversal.status).toBe(400);
    expect(traversal.body.code).toBe('invalid_path');
    expect((await call('/api/skills/files?skill=missing')).status).toBe(404);
    expect((await call('/api/skills/file?skill=' + skillId)).status).toBe(400);
    const post = await call('/api/skills/files?skill=' + skillId, { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET');
    expect((await call('/api/skills/files?skill=' + skillId, { headers: { 'x-hcanvas-token': 'wrong' } })).status).toBe(401);
    const deleted = await call('/api/skills?skill=' + skillId, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    expect(deleted.body).toMatchObject({ ok: true, deleted: 'project:file-browser-demo' });
    await expect(readFile(path.join(skillDir, 'SKILL.md'), 'utf8')).rejects.toThrow();
    expect((await call('/api/skills/files?skill=' + skillId)).status).toBe(404);
    expect((await call('/api/skills?skill=' + skillId, { method: 'DELETE' })).status).toBe(404);
  });
});
