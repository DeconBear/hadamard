import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { deleteFileDurably } from '../src/hcanvas/fileDeletion.js';

const dirs: string[] = [];
afterEach(async () => { await Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });

describe('hcanvas platform file deletion', () => {
  it('deletes a file directly and verifies that it is gone', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-delete-'));
    dirs.push(dir);
    const file = path.join(dir, 'doc_test.json');
    await writeFile(file, '{"schema":"test"}', 'utf8');
    await deleteFileDurably(file);
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('treats an already missing file as deleted', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-delete-'));
    dirs.push(dir);
    await expect(deleteFileDurably(path.join(dir, 'missing.json'))).resolves.toBeUndefined();
  });
});
