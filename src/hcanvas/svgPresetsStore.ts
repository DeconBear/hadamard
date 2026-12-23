import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { HcNotFoundError, HcValidationError } from './store.js';
import { sanitizeSvgMarkup } from './svgMarkup.js';
import { hcId, nowIso } from './types.js';
import type { HcSvgPresetRecord } from './svgPresets.js';

const PRESET_SCHEMA = 'hadamard-canvas-svg-presets/1';
const MAX_PRESETS = 100;

interface PresetFile {
  schema: typeof PRESET_SCHEMA;
  presets: HcSvgPresetRecord[];
}

function clone<T>(value: T): T {
  if (value === undefined) return value;
  return JSON.parse(JSON.stringify(value)) as T;
}

function safeName(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new HcValidationError('A preset name is required.');
  return value.trim().slice(0, 120);
}

function safeDescription(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, 280) : '';
}

function safeDimension(value: unknown, fallback: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.max(8, Math.min(4000, Math.round(numeric)));
}

function safeId(value: unknown): string | null {
  return typeof value === 'string' && /^svgpreset_[A-Za-z0-9_-]{1,80}$/u.test(value) ? value : null;
}

export class HcSvgPresetStore {
  readonly filePath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly directory: string) {
    this.filePath = path.join(directory, 'svg-presets.json');
  }

  private async read(): Promise<PresetFile> {
    let raw: string;
    try { raw = await readFile(this.filePath, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schema: PRESET_SCHEMA, presets: [] };
      throw error;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<PresetFile>;
      if (parsed.schema !== PRESET_SCHEMA || !Array.isArray(parsed.presets)) return { schema: PRESET_SCHEMA, presets: [] };
      return { schema: PRESET_SCHEMA, presets: parsed.presets.filter(item => item && typeof item.id === 'string' && typeof item.name === 'string' && typeof item.svg === 'string') };
    } catch { return { schema: PRESET_SCHEMA, presets: [] }; }
  }

  private async write(value: PresetFile): Promise<void> {
    await mkdir(this.directory, { recursive: true });
    const payload = JSON.stringify(value, null, 2) + '\n';
    const temporary = this.filePath + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
    await writeFile(temporary, payload, 'utf8');
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try { await rename(temporary, this.filePath); return; }
      catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
        await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    await writeFile(this.filePath, payload, 'utf8');
    await rm(temporary, { force: true }).catch(() => undefined);
  }

  private update<T>(task: (file: PresetFile) => T | Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      const file = await this.read();
      const result = await task(file);
      await this.write(file);
      return clone(result);
    }, async () => {
      const file = await this.read();
      const result = await task(file);
      await this.write(file);
      return clone(result);
    });
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async list(): Promise<HcSvgPresetRecord[]> {
    await this.queue;
    return clone((await this.read()).presets);
  }

  async save(input: { id?: unknown; name?: unknown; description?: unknown; width?: unknown; height?: unknown; svg?: unknown }): Promise<HcSvgPresetRecord> {
    const name = safeName(input.name);
    const description = safeDescription(input.description);
    let svg: string;
    try { svg = sanitizeSvgMarkup(String(input.svg ?? '')); }
    catch (error) { throw new HcValidationError(error instanceof Error ? error.message : 'Invalid SVG markup.'); }
    const width = safeDimension(input.width, 160);
    const height = safeDimension(input.height, 100);
    return this.update(file => {
      const id = safeId(input.id) || hcId('svgpreset');
      const existing = file.presets.find(item => item.id === id);
      const timestamp = nowIso();
      const preset: HcSvgPresetRecord = {
        id, name, description, width, height, svg,
        createdAt: existing?.createdAt || timestamp,
        updatedAt: timestamp,
      };
      file.presets = existing ? file.presets.map(item => item.id === id ? preset : item) : [preset, ...file.presets];
      file.presets = file.presets.slice(0, MAX_PRESETS);
      return preset;
    });
  }

  async delete(id: string): Promise<void> {
    const target = safeId(id);
    if (!target) throw new HcValidationError('Invalid preset id.');
    await this.update(file => {
      if (!file.presets.some(item => item.id === target)) throw new HcNotFoundError('Preset not found: ' + target);
      file.presets = file.presets.filter(item => item.id !== target);
    });
  }
}
