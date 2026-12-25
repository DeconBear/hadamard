import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { normalizeComponentPack, type HcComponentPack } from './componentPack.js';
import { HcNotFoundError, HcValidationError } from './store.js';
import { nowIso } from './types.js';

export type HcComponentLibraryScope = 'project' | 'user';

export interface HcComponentLibraryVersion {
  version: string;
  pack: HcComponentPack;
  addedAt: string;
}

export interface HcComponentLibraryEntry {
  id: string;
  name: string;
  description: string;
  versions: HcComponentLibraryVersion[];
  activeVersion: string;
  createdAt: string;
  updatedAt: string;
}

export interface SaveComponentPackResult {
  entry: HcComponentLibraryEntry;
  addedVersion: boolean;
  created: boolean;
}

interface ComponentLibraryFile {
  schema: 'hadamard-canvas-component-library/1';
  entries: HcComponentLibraryEntry[];
}

const LIBRARY_SCHEMA = 'hadamard-canvas-component-library/1';
const MAX_ENTRIES = 100;
const MAX_VERSIONS = 20;
const EMPTY_LIBRARY = (): ComponentLibraryFile => ({ schema: LIBRARY_SCHEMA, entries: [] });

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

async function renameWithRetry(from: string, to: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try { await rename(from, to); return true; } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') return false;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  return false;
}

function cleanName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new HcValidationError('A name is required.');
  return value.trim().slice(0, 160);
}

function validEntry(value: unknown): value is HcComponentLibraryEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Partial<HcComponentLibraryEntry>;
  return typeof entry.id === 'string' && Boolean(entry.id)
    && typeof entry.name === 'string' && Boolean(entry.name)
    && typeof entry.activeVersion === 'string'
    && Array.isArray(entry.versions) && entry.versions.length > 0
    && entry.versions.every(version => version && typeof version === 'object' && typeof version.version === 'string' && version.pack && typeof version.pack === 'object');
}

export function nextComponentLibraryVersion(entry?: HcComponentLibraryEntry | null): string {
  if (!entry?.versions.length) return '1.0.0';
  const parsed = entry.versions
    .map(version => /^(\d+)\.(\d+)\.(\d+)/u.exec(version.version))
    .filter((match): match is RegExpExecArray => Boolean(match))
    .map(match => match.slice(1, 4).map(Number));
  if (!parsed.length) return '1.0.0';
  const highest = parsed.sort((a, b) => ((a[0] ?? 0) - (b[0] ?? 0)) || ((a[1] ?? 0) - (b[1] ?? 0)) || ((a[2] ?? 0) - (b[2] ?? 0))).at(-1)!;
  return (highest[0] ?? 0) + '.' + (highest[1] ?? 0) + '.' + ((highest[2] ?? 0) + 1);
}

export class HcComponentLibraryStore {
  readonly filePath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(workspaceDir: string) {
    this.filePath = path.join(workspaceDir, 'component-library.json');
  }

  async init(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
  }

  private async backupCorrupt(): Promise<void> {
    const backup = this.filePath + '.corrupt-' + new Date().toISOString().replace(/[:.]/gu, '-');
    try { await rename(this.filePath, backup); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async read(): Promise<ComponentLibraryFile> {
    let raw: string;
    try { raw = await readFile(this.filePath, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_LIBRARY();
      throw error;
    }
    let parsed: Partial<ComponentLibraryFile>;
    try { parsed = JSON.parse(raw) as Partial<ComponentLibraryFile>; } catch { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    const schema = (parsed as { schema?: unknown }).schema;
    if (schema !== undefined && schema !== LIBRARY_SCHEMA) throw new HcValidationError('Unsupported component library schema: ' + String(schema));
    if (!Array.isArray(parsed.entries)) { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    const entries = parsed.entries.filter(validEntry).map(entry => ({
      ...entry,
      description: typeof entry.description === 'string' ? entry.description : '',
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : nowIso(),
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : nowIso(),
      activeVersion: entry.versions.some(version => version.version === entry.activeVersion) ? entry.activeVersion : entry.versions[0]!.version,
    }));
    return { schema: LIBRARY_SCHEMA, entries };
  }

  private async write(value: ComponentLibraryFile): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const payload = JSON.stringify(value, null, 2) + '\n';
    const temporary = this.filePath + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
    await writeFile(temporary, payload, 'utf8');
    if (await renameWithRetry(temporary, this.filePath)) return;
    await writeFile(this.filePath, payload, 'utf8');
    await rm(temporary, { force: true }).catch(() => undefined);
  }

  private update<T>(task: (library: ComponentLibraryFile) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const library = await this.read();
      const result = await task(library);
      await this.write(library);
      return clone(result);
    }, async () => {
      const library = await this.read();
      const result = await task(library);
      await this.write(library);
      return clone(result);
    });
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async list(): Promise<HcComponentLibraryEntry[]> {
    await this.queue;
    return clone((await this.read()).entries);
  }

  async get(id: string): Promise<HcComponentLibraryEntry> {
    const entry = (await this.list()).find(item => item.id === id);
    if (!entry) throw new HcNotFoundError('Library component pack not found: ' + id);
    return entry;
  }

  async savePack(input: unknown, options: { activate?: boolean } = {}): Promise<SaveComponentPackResult> {
    const pack = normalizeComponentPack(input);
    const activate = options.activate === true;
    return this.update(library => {
      const existing = library.entries.find(entry => entry.id === pack.id);
      const timestamp = nowIso();
      if (existing) {
        const sameVersion = existing.versions.find(version => version.version === pack.version);
        if (sameVersion) {
          if (JSON.stringify(sameVersion.pack) !== JSON.stringify(pack)) {
            throw new HcValidationError('Version ' + pack.version + ' of ' + pack.id + ' already exists with different content. Bump the version or use another name.');
          }
          if (activate && existing.activeVersion !== pack.version) {
            existing.activeVersion = pack.version;
            existing.updatedAt = timestamp;
          }
          return { entry: existing, addedVersion: false, created: false };
        }
        if (existing.versions.length >= MAX_VERSIONS) throw new HcValidationError('A component library entry can keep at most ' + MAX_VERSIONS + ' versions.');
        existing.versions = [{ version: pack.version, pack, addedAt: timestamp }, ...existing.versions];
        if (activate) existing.activeVersion = pack.version;
        existing.description = pack.description || existing.description;
        existing.updatedAt = timestamp;
        return { entry: existing, addedVersion: true, created: false };
      }
      if (library.entries.length >= MAX_ENTRIES) throw new HcValidationError('Component library can contain at most ' + MAX_ENTRIES + ' entries.');
      const entry: HcComponentLibraryEntry = {
        id: pack.id,
        name: pack.name,
        description: pack.description,
        versions: [{ version: pack.version, pack, addedAt: timestamp }],
        activeVersion: pack.version,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      library.entries = [entry, ...library.entries];
      return { entry, addedVersion: true, created: true };
    });
  }

  async rename(id: string, name: unknown): Promise<HcComponentLibraryEntry> {
    const nextName = cleanName(name);
    return this.update(library => {
      const entry = library.entries.find(item => item.id === id);
      if (!entry) throw new HcNotFoundError('Library component pack not found: ' + id);
      entry.name = nextName;
      entry.updatedAt = nowIso();
      return entry;
    });
  }

  async setActiveVersion(id: string, version: unknown): Promise<HcComponentLibraryEntry> {
    const target = typeof version === 'string' ? version.trim() : '';
    return this.update(library => {
      const entry = library.entries.find(item => item.id === id);
      if (!entry) throw new HcNotFoundError('Library component pack not found: ' + id);
      if (!entry.versions.some(item => item.version === target)) throw new HcValidationError('Version not found: ' + target);
      entry.activeVersion = target;
      entry.updatedAt = nowIso();
      return entry;
    });
  }

  async deleteVersion(id: string, version?: string): Promise<HcComponentLibraryEntry | null> {
    return this.update(library => {
      const entry = library.entries.find(item => item.id === id);
      if (!entry) throw new HcNotFoundError('Library component pack not found: ' + id);
      const target = version || entry.activeVersion;
      if (!entry.versions.some(item => item.version === target)) throw new HcNotFoundError('Version not found: ' + target);
      const remaining = entry.versions.filter(item => item.version !== target);
      if (!remaining.length) {
        library.entries = library.entries.filter(item => item.id !== id);
        return null;
      }
      entry.versions = remaining;
      if (entry.activeVersion === target) entry.activeVersion = remaining[0]!.version;
      entry.updatedAt = nowIso();
      return entry;
    });
  }

  async deleteEntry(id: string): Promise<void> {
    await this.update(library => {
      const index = library.entries.findIndex(item => item.id === id);
      if (index < 0) throw new HcNotFoundError('Library component pack not found: ' + id);
      library.entries.splice(index, 1);
      return null;
    });
  }

  /** Export pack uses the current entry name; stored versions stay immutable. */
  async exportPack(id: string, version?: string): Promise<HcComponentPack> {
    const entry = await this.get(id);
    const target = version || entry.activeVersion;
    const record = entry.versions.find(item => item.version === target);
    if (!record) throw new HcNotFoundError('Version not found: ' + target);
    return normalizeComponentPack({ ...record.pack, name: entry.name });
  }
}
