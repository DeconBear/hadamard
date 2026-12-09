import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HcanvasCliJournal } from '../src/hcanvas/audit/cliJournal.js';

const temps: string[] = [];
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true }))); });
async function temp(): Promise<string> { const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-cli-journal-')); temps.push(dir); return dir; }

describe('HcanvasCliJournal', () => {
  it('records every invocation lifecycle without raw argument values or secrets', async () => {
    const dir = await temp();
    const journal = new HcanvasCliJournal(dir);
    const started = await journal.start(['read', 'doc_private', '--token', 'secret-token', '--pretty'], path.join(dir, 'workspace'));
    await journal.settle(started, 'succeeded');
    const entries = await journal.list();
    expect(entries.map(entry => entry.phase)).toEqual(['started', 'settled']);
    const raw = await readFile(path.join(dir, 'logs', 'cli-' + new Date().toISOString().slice(0, 10) + '.jsonl'), 'utf8');
    const filesRaw = JSON.stringify(entries);
    expect(filesRaw).not.toContain('secret-token');
    expect(filesRaw).not.toContain('doc_private');
    expect(filesRaw).not.toContain('token');
    expect(raw).not.toContain('secret-token');
  });

  it('requires an audit intent before local mutations but not before read-only commands', async () => {
    const dir = await temp();
    const blocked = path.join(dir, 'not-a-directory');
    await writeFile(blocked, 'file', 'utf8');
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await expect(new HcanvasCliJournal(blocked).start(['workspace', 'init', dir])).rejects.toThrow('no local changes');
    await expect(new HcanvasCliJournal(blocked).start(['guide'])).resolves.toMatchObject({ status: 'running' });
  });
});
