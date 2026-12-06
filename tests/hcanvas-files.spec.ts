import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HcFileConflictError, HcFileService } from '../src/hcanvas/fileWorkspace.js';

const temps: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-files-'));
  temps.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('HcFileService', () => {
  it('canonicalizes persisted file roots so relative paths stay stable', async () => {
    const project = await tempDir();
    const workspace = path.join(project, '.hcanvas');
    await mkdir(workspace, { recursive: true });
    await writeFile(path.join(workspace, 'file-roots.json'), JSON.stringify({ roots: [{ id: 'root_default', name: 'Project', path: path.join(project, 'nested', '..') }] }), 'utf8');
    await mkdir(path.join(project, 'nested'), { recursive: true });
    const service = new HcFileService(workspace);
    await service.init();
    expect(service.listRoots()[0]?.path).toBe(await realpath(project));
  });

  it('seeds the project root and lists files without node_modules', async () => {
    const project = await tempDir();
    const workspace = path.join(project, '.hcanvas');
    await mkdir(path.join(project, 'src'), { recursive: true });
    await mkdir(path.join(project, 'node_modules', 'pkg'), { recursive: true });
    await writeFile(path.join(project, 'README.md'), '# Hello');
    await writeFile(path.join(project, 'src', 'main.ts'), 'export const x = 1;');
    const service = new HcFileService(workspace);
    await service.init();
    const roots = service.listRoots();
    expect(roots).toHaveLength(1);
    expect(roots[0]!.path).toBe(await realpath(project));
    const entries = await service.list(roots[0]!.id);
    expect(entries.map(entry => entry.name)).toContain('README.md');
    expect(entries.map(entry => entry.name)).toContain('src');
    expect(entries.map(entry => entry.name)).not.toContain('node_modules');
  });

  it('reads, writes, and classifies text files', async () => {
    const project = await tempDir();
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const root = service.listRoots()[0]!;
    await writeFile(path.join(project, 'note.md'), '# old');
    const content = await service.read(root.id, 'note.md');
    expect(content.language).toBe('markdown');
    expect(content.content).toBe('# old');
    await service.write(root.id, 'note.md', '# new');
    expect(await readFile(path.join(project, 'note.md'), 'utf8')).toBe('# new');
    expect((await service.read(root.id, 'note.md')).content).toBe('# new');
    expect(await service.stat(root.id, 'note.md')).toMatchObject({ exists: true, type: 'file' });
    await rm(path.join(project, 'note.md'));
    expect(await service.stat(root.id, 'note.md')).toEqual({ exists: false });
  });

  it('reports a missing file with the shared not-found error', async () => {
    const project = await tempDir();
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const root = service.listRoots()[0]!;
    const { HcNotFoundError } = await import('../src/hcanvas/store.js');
    await expect(service.read(root.id, 'missing.hnb.md')).rejects.toBeInstanceOf(HcNotFoundError);
    await expect(service.read(root.id, 'missing.hnb.md')).rejects.toThrow('File or folder not found: missing.hnb.md');
  });

  it('rejects writes based on a stale content hash without overwriting', async () => {
    const project = await tempDir();
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const root = service.listRoots()[0]!;
    await writeFile(path.join(project, 'note.md'), '# old');
    const opened = await service.read(root.id, 'note.md');
    expect(opened.hash).toBeTruthy();
    await writeFile(path.join(project, 'note.md'), '# external change');
    await expect(service.write(root.id, 'note.md', '# stale save', { expectedHash: opened.hash })).rejects.toBeInstanceOf(HcFileConflictError);
    expect(await readFile(path.join(project, 'note.md'), 'utf8')).toBe('# external change');
    const fresh = await service.read(root.id, 'note.md');
    const written = await service.write(root.id, 'note.md', '# fresh save', { expectedHash: fresh.hash });
    expect(written.hash).toBeTruthy();
    expect((await service.read(root.id, 'note.md')).content).toBe('# fresh save');
  });

  it('supports multiple roots and rejects path escapes', async () => {
    const project = await tempDir();
    const extra = await tempDir();
    await writeFile(path.join(extra, 'outside.md'), '# outside');
    const escapePath = path.join(extra, '..', path.basename(extra) + '-escape.md');
    await writeFile(escapePath, '# escape');
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const added = await service.addRoot(extra);
    expect(service.listRoots().map(root => root.id)).toContain(added.id);
    expect((await service.list(added.id)).map(entry => entry.name)).toContain('outside.md');
    await expect(service.read(added.id, '../' + path.basename(extra) + '-escape.md')).rejects.toThrow(/escapes workspace/);
    await rm(escapePath, { force: true });
    await service.removeRoot(added.id);
    expect(service.listRoots().map(root => root.id)).not.toContain(added.id);
  });

  it('creates, renames, searches and deletes workspace entries', async () => {
    const project = await tempDir();
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const root = service.listRoots()[0]!;
    await service.create(root.id, 'notes', 'directory');
    await service.create(root.id, 'notes/readme.md', 'file');
    expect((await service.read(root.id, 'notes/readme.md')).content).toBe('');
    await service.renameEntry(root.id, 'notes/readme.md', 'guide.md');
    expect(await readFile(path.join(project, 'notes', 'guide.md'), 'utf8')).toBe('');
    const results = await service.searchAll('guide');
    expect(results.some(entry => entry.path === 'notes/guide.md')).toBe(true);
    await expect(service.renameEntry(root.id, 'notes/guide.md', '../escape.md')).rejects.toThrow(/Invalid file name/);
    await service.deleteEntry(root.id, 'notes');
    expect((await service.list(root.id)).some(entry => entry.name === 'notes')).toBe(false);
  });

  it('rejects binary files but opens oversized text as preview metadata', async () => {
    const project = await tempDir();
    const service = new HcFileService(path.join(project, '.hcanvas'));
    await service.init();
    const root = service.listRoots()[0]!;
    await writeFile(path.join(project, 'bin.dat'), Buffer.from([0, 1, 2]));
    expect((await service.read(root.id, 'bin.dat')).binary).toBe(true);
    // Files above the 4 MB inline-editor limit still open: metadata is returned
    // and the UI streams the raw file (HTML preview), instead of failing the read.
    await writeFile(path.join(project, 'big.txt'), 'x'.repeat(5 * 1024 * 1024));
    const oversized = await service.read(root.id, 'big.txt');
    expect(oversized.oversized).toBe(true);
    expect(oversized.content).toBe('');
    expect(oversized.preview).toBe('text');
    expect(oversized.size).toBe(5 * 1024 * 1024);
    expect(oversized.hash).toBeUndefined();
    await writeFile(path.join(project, 'big.html'), '<!doctype html><p>' + 'y'.repeat(5 * 1024 * 1024) + '</p>');
    const preview = await service.read(root.id, 'big.html');
    expect(preview.oversized).toBe(true);
    expect(preview.language).toBe('html');
    const served = await service.serve(root.id, 'big.html');
    expect(served.type).toContain('text/html');
    await served.stream.destroy();
  });
});
