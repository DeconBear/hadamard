import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { HcNotFoundError, HcValidationError } from './store.js';
import { hcId, nowIso, type HcBlock } from './types.js';

export interface HcLibraryComponent {
  id: string;
  name: string;
  blocks: HcBlock[];
  createdAt: string;
  updatedAt: string;
}

export interface HcAgentAction {
  id: string;
  name: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
}

const LIBRARY_SCHEMA = 'hadamard-canvas-library/1';

interface LibraryFile {
  schema: typeof LIBRARY_SCHEMA;
  components: HcLibraryComponent[];
  agentActions: HcAgentAction[];
}

const EMPTY_LIBRARY = (): LibraryFile => ({ schema: LIBRARY_SCHEMA, components: [], agentActions: [] });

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

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function safeName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new HcValidationError('A name is required');
  return value.trim().slice(0, 200);
}

function safeId(value: unknown, prefix: string): string | null {
  return typeof value === 'string' && value.startsWith(prefix) && /^[A-Za-z0-9_-]{1,120}$/u.test(value) ? value : null;
}

export class HcLibraryStore {
  readonly filePath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly workspace: string) {
    this.filePath = path.join(workspace, 'library.json');
  }

  async init(): Promise<void> {
    await mkdir(this.workspace, { recursive: true });
  }

  private async backupCorrupt(): Promise<void> {
    const backup = this.filePath + '.corrupt-' + new Date().toISOString().replace(/[:.]/gu, '-');
    try { await rename(this.filePath, backup); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  private async read(): Promise<LibraryFile> {
    let raw: string;
    try { raw = await readFile(this.filePath, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_LIBRARY();
      throw error;
    }
    let parsed: Partial<LibraryFile>;
    try { parsed = JSON.parse(raw) as Partial<LibraryFile>; } catch { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    if (!parsed || typeof parsed !== 'object') { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    const schema = (parsed as { schema?: unknown }).schema;
    if (schema !== undefined && schema !== LIBRARY_SCHEMA) throw new HcValidationError('Unsupported library schema: ' + String(schema));
    if (!Array.isArray(parsed.components) || !Array.isArray(parsed.agentActions)) { await this.backupCorrupt(); return EMPTY_LIBRARY(); }
    return { schema: LIBRARY_SCHEMA, components: parsed.components, agentActions: parsed.agentActions };
  }

  private async write(value: LibraryFile): Promise<void> {
    await mkdir(this.workspace, { recursive: true });
    const payload = JSON.stringify(value, null, 2) + '\n';
    const temporary = this.filePath + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
    await writeFile(temporary, payload, 'utf8');
    if (await renameWithRetry(temporary, this.filePath)) return;
    // Windows can transiently lock the destination; keep the previous best-effort fallback.
    await writeFile(this.filePath, payload, 'utf8');
    await rm(temporary, { force: true }).catch(() => undefined);
  }

  private update<T>(task: (library: LibraryFile) => T | Promise<T>): Promise<T> {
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

  async list(): Promise<LibraryFile> {
    await this.queue;
    return clone(await this.read());
  }

  async saveComponent(input: { id?: unknown; name?: unknown; blocks?: unknown }): Promise<HcLibraryComponent> {
    if (!Array.isArray(input.blocks) || !input.blocks.length || input.blocks.length > 200) throw new HcValidationError('A component must contain between 1 and 200 blocks');
    const blocks = clone(input.blocks) as HcBlock[];
    if (blocks.some(block => !block || typeof block !== 'object' || typeof block.id !== 'string' || typeof block.type !== 'string')) throw new HcValidationError('Invalid component block');
    if (JSON.stringify(blocks).length > 2_000_000) throw new HcValidationError('Component data is limited to 2 MB');
    const name = safeName(input.name);
    return this.update(library => {
      const id = safeId(input.id, 'component_') || hcId('component');
      const existing = library.components.find(item => item.id === id);
      const timestamp = nowIso();
      const component: HcLibraryComponent = { id, name, blocks, createdAt: existing?.createdAt || timestamp, updatedAt: timestamp };
      library.components = existing ? library.components.map(item => item.id === id ? component : item) : [component, ...library.components];
      library.components = library.components.slice(0, 100);
      return component;
    });
  }

  async deleteComponent(id: string): Promise<void> {
    await this.update(library => {
      if (!library.components.some(item => item.id === id)) throw new HcNotFoundError('Component not found: ' + id);
      library.components = library.components.filter(item => item.id !== id);
      return null;
    });
  }

  async saveAgentAction(input: { id?: unknown; name?: unknown; prompt?: unknown }): Promise<HcAgentAction> {
    if (typeof input.prompt !== 'string' || !input.prompt.trim()) throw new HcValidationError('An Agent prompt is required');
    if (input.prompt.length > 12000) throw new HcValidationError('Agent prompts are limited to 12,000 characters');
    const name = safeName(input.name);
    const prompt = input.prompt.trim();
    return this.update(library => {
      const id = safeId(input.id, 'action_') || hcId('action');
      const existing = library.agentActions.find(item => item.id === id);
      const timestamp = nowIso();
      const action: HcAgentAction = { id, name, prompt, createdAt: existing?.createdAt || timestamp, updatedAt: timestamp };
      library.agentActions = existing ? library.agentActions.map(item => item.id === id ? action : item) : [action, ...library.agentActions];
      library.agentActions = library.agentActions.slice(0, 100);
      return action;
    });
  }

  async deleteAgentAction(id: string): Promise<void> {
    await this.update(library => {
      if (!library.agentActions.some(item => item.id === id)) throw new HcNotFoundError('Agent action not found: ' + id);
      library.agentActions = library.agentActions.filter(item => item.id !== id);
      return null;
    });
  }
}
