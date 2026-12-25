import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

import { buildComponentPack, normalizeComponentPack, type HcComponentPack } from './componentPack.js';
import { isHcanvasComponentDraftSubmissionV1 } from '../integrations/hcanvas/componentDrafts.js';
import { HcNotFoundError, HcValidationError } from './store.js';
import { nowIso, type HcBlock } from './types.js';

export interface HcComponentDraft {
  id: string;
  status: 'pending';
  source: 'hadamard';
  requestId?: string;
  summary: string;
  pack: HcComponentPack;
  createdAt: string;
  updatedAt: string;
}

interface ComponentDraftFile {
  schema: 'hadamard-canvas-component-drafts/1';
  drafts: HcComponentDraft[];
}

const DRAFT_SCHEMA = 'hadamard-canvas-component-drafts/1';
const MAX_PENDING_DRAFTS = 20;
const EMPTY_DRAFTS = (): ComponentDraftFile => ({ schema: DRAFT_SCHEMA, drafts: [] });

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

function validDraft(value: unknown): value is HcComponentDraft {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const draft = value as Partial<HcComponentDraft>;
  return typeof draft.id === 'string' && Boolean(draft.id)
    && draft.status === 'pending'
    && Boolean(draft.pack && typeof draft.pack === 'object')
    && typeof draft.summary === 'string';
}

export function buildPackFromDraftSubmission(input: unknown): { requestId?: string; summary: string; pack: HcComponentPack } {
  if (!isHcanvasComponentDraftSubmissionV1(input)) throw new HcValidationError('Component draft requires version 1 plus either a pack or name and svg.');
  const body = input;
  const requestId = typeof body.requestId === 'string' && body.requestId.trim() ? body.requestId.trim().slice(0, 128) : undefined;
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 2000) : '';
  let pack: HcComponentPack;
  if (body.pack) {
    pack = normalizeComponentPack(body.pack);
  } else {
    const name = String(body.name || '').trim().slice(0, 160);
    const svg = String(body.svg || '').trim();
    if (!name || !svg) throw new HcValidationError('Provide a complete pack or both name and svg.');
    if (svg.length > 1024 * 1024) throw new HcValidationError('AI component SVG is limited to 1 MiB.');
    const width = typeof body.width === 'number' && Number.isFinite(body.width) ? Math.max(16, Math.min(10000, body.width)) : 480;
    const height = typeof body.height === 'number' && Number.isFinite(body.height) ? Math.max(16, Math.min(10000, body.height)) : 270;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'component';
    const block: HcBlock = {
      id: 'block_ai_component', type: 'svg', name, x: 0, y: 0, w: width, h: height, z: 1,
      data: { title: name, background: 'transparent', svg },
    };
    pack = buildComponentPack([block], [block.id], {
      id: 'ai/' + slug,
      version: '1.0.0',
      name,
      description: summary || 'AI component draft',
      author: typeof body.author === 'string' && body.author.trim() ? body.author.trim().slice(0, 160) : 'Hadamard',
      license: typeof body.license === 'string' && body.license.trim() ? body.license.trim() : 'LicenseRef-Proprietary',
      tags: Array.isArray(body.tags) ? body.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 12) : [],
    });
  }
  return { ...(requestId ? { requestId } : {}), summary: summary || pack.description || pack.name, pack };
}

export class HcComponentDraftStore {
  readonly filePath: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(workspaceDir: string) {
    this.filePath = path.join(workspaceDir, 'component-drafts.json');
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

  private async read(): Promise<ComponentDraftFile> {
    let raw: string;
    try { raw = await readFile(this.filePath, 'utf8'); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return EMPTY_DRAFTS();
      throw error;
    }
    let parsed: Partial<ComponentDraftFile>;
    try { parsed = JSON.parse(raw) as Partial<ComponentDraftFile>; } catch { await this.backupCorrupt(); return EMPTY_DRAFTS(); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) { await this.backupCorrupt(); return EMPTY_DRAFTS(); }
    if (parsed.schema !== undefined && parsed.schema !== DRAFT_SCHEMA) throw new HcValidationError('Unsupported component drafts schema: ' + String(parsed.schema));
    if (!Array.isArray(parsed.drafts)) { await this.backupCorrupt(); return EMPTY_DRAFTS(); }
    return { schema: DRAFT_SCHEMA, drafts: parsed.drafts.filter(validDraft).map(draft => ({ ...draft, summary: typeof draft.summary === 'string' ? draft.summary : '', createdAt: draft.createdAt || nowIso(), updatedAt: draft.updatedAt || nowIso() })) };
  }

  private async write(value: ComponentDraftFile): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const payload = JSON.stringify(value, null, 2) + '\n';
    const temporary = this.filePath + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
    await writeFile(temporary, payload, 'utf8');
    if (await renameWithRetry(temporary, this.filePath)) return;
    await writeFile(this.filePath, payload, 'utf8');
    await rm(temporary, { force: true }).catch(() => undefined);
  }

  private update<T>(task: (file: ComponentDraftFile) => T | Promise<T>): Promise<T> {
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

  async list(): Promise<HcComponentDraft[]> {
    await this.queue;
    return clone((await this.read()).drafts);
  }

  async get(id: string): Promise<HcComponentDraft> {
    const draft = (await this.list()).find(item => item.id === id);
    if (!draft) throw new HcNotFoundError('Component draft not found: ' + id);
    return draft;
  }

  async createFromSubmission(input: unknown): Promise<HcComponentDraft> {
    const parsed = buildPackFromDraftSubmission(input);
    return this.update(file => {
      const timestamp = nowIso();
      const existing = parsed.requestId ? file.drafts.find(draft => draft.requestId === parsed.requestId) : undefined;
      if (existing) {
        existing.pack = parsed.pack;
        existing.summary = parsed.summary;
        existing.updatedAt = timestamp;
        if (parsed.requestId) existing.requestId = parsed.requestId;
        return existing;
      }
      if (file.drafts.length >= MAX_PENDING_DRAFTS) throw new HcValidationError('Too many pending AI component drafts. Review or discard existing drafts in Hcanvas first.');
      const draft: HcComponentDraft = {
        id: 'cdraft_' + randomUUID().replace(/-/g, '').slice(0, 16),
        status: 'pending',
        source: 'hadamard',
        ...(parsed.requestId ? { requestId: parsed.requestId } : {}),
        summary: parsed.summary,
        pack: parsed.pack,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      file.drafts = [draft, ...file.drafts];
      return draft;
    });
  }

  async remove(id: string): Promise<void> {
    await this.update(file => {
      if (!file.drafts.some(draft => draft.id === id)) throw new HcNotFoundError('Component draft not found: ' + id);
      file.drafts = file.drafts.filter(draft => draft.id !== id);
      return null;
    });
  }
}
