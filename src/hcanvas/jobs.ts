import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import path from 'node:path';

import type { HcStore } from './store.js';
import { hcId, nowIso } from './types.js';

export type HcJobFormat = 'text' | 'json';
export type HcJobWriteMode = 'append' | 'replace';

export interface HcJob {
  id: string;
  name: string;
  url: string;
  format: HcJobFormat;
  jsonPath?: string;
  intervalSeconds: number;
  target: { docId: string; pageId: string; mode: HcJobWriteMode };
  allowPrivate: boolean;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  nextRunAt: string;
  lastRunAt?: string;
  lastStatus: 'idle' | 'success' | 'error' | 'skipped';
  lastMessage?: string;
  lastHash?: string;
  runCount: number;
}

export interface HcJobRun {
  id: string;
  jobId: string;
  startedAt: string;
  finishedAt: string;
  status: 'success' | 'error' | 'skipped';
  message: string;
  changed: boolean;
  revision?: number;
}

const HISTORY_LIMIT = 100;
const OUTPUT_LIMIT = 20_000;
const BODY_LIMIT = 2 * 1024 * 1024;
const REQUEST_TIMEOUT_MS = 30_000;

function clone<T>(value: T): T { return structuredClone(value); }

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function readJson(file: string): Promise<unknown> {
  try { return JSON.parse(await readFile(file, 'utf8')) as unknown; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

async function writeAtomic(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = file + '.' + process.pid + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8');
  let lastError: unknown;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await rename(temporary, file);
      return;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  await rm(temporary, { force: true }).catch(() => undefined);
  throw lastError;
}

function hostnameOf(url: URL): string {
  let host = url.hostname.toLowerCase().replace(/\.$/u, '');
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  return host;
}

function ipv4IsPrivate(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const a = parts[0]!;
  const b = parts[1]!;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19));
}

function privateAddress(address: string): boolean {
  const host = address.toLowerCase().split('%')[0]!;
  if (isIP(host) === 4) return ipv4IsPrivate(host);
  if (isIP(host) !== 6) return false;
  const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/u)?.[1];
  if (mapped) return ipv4IsPrivate(mapped);
  const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/u);
  if (mappedHex) {
    const high = Number.parseInt(mappedHex[1]!, 16);
    const low = Number.parseInt(mappedHex[2]!, 16);
    return ipv4IsPrivate([high >> 8, high & 255, low >> 8, low & 255].join('.'));
  }
  return host === '::' || host === '::1' || host.startsWith('ff')
    || /^f[cd]/u.test(host) || /^fe[89ab]/u.test(host);
}

function parseHttpUrl(raw: string, allowPrivate: boolean): URL {
  let url: URL;
  try { url = new URL(raw); }
  catch { throw new Error('Job URL must be an absolute http(s) URL.'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('Job URL must use http or https.');
  if (url.username || url.password) throw new Error('Job URL must not contain credentials.');
  const host = hostnameOf(url);
  if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || privateAddress(host))) {
    throw new Error('Private and loopback job URLs require allowPrivate=true.');
  }
  return url;
}

async function assertSafeUrl(job: HcJob): Promise<void> {
  const url = parseHttpUrl(job.url, job.allowPrivate);
  if (job.allowPrivate) return;
  const host = hostnameOf(url);
  if (isIP(host)) return;
  const addresses = await lookup(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some(entry => privateAddress(entry.address))) {
    throw new Error('Job URL resolves to a private or invalid network address; set allowPrivate=true to permit it.');
  }
}

function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/giu, (entity, code: string) => {
    const lower = code.toLowerCase();
    if (!lower.startsWith('#')) return named[lower] ?? entity;
    const radix = lower.startsWith('#x') ? 16 : 10;
    const value = Number.parseInt(lower.slice(radix === 16 ? 2 : 1), radix);
    if (!Number.isFinite(value) || value < 0 || value > 0x10ffff) return entity;
    try { return String.fromCodePoint(value); } catch { return entity; }
  });
}

function limitOutput(text: string): string {
  return [...text].slice(0, OUTPUT_LIMIT).join('');
}

function jsonPathTokens(raw: string): string[] {
  const input = raw.trim();
  if (!input || input === '$') return [];
  const tokens: string[] = [];
  let index = input.startsWith('$') ? 1 : 0;
  const readKey = (): void => {
    const start = index;
    while (index < input.length && input[index] !== '.' && input[index] !== '[') index += 1;
    if (index === start) throw new Error('Invalid JSON path: ' + raw);
    tokens.push(input.slice(start, index));
  };
  if (index < input.length && input[index] !== '.' && input[index] !== '[') readKey();
  while (index < input.length) {
    if (input[index] === '.') {
      index += 1;
      readKey();
      continue;
    }
    if (input[index] !== '[') throw new Error('Invalid JSON path: ' + raw);
    index += 1;
    while (input[index] === ' ') index += 1;
    const quote = input[index] === '"' || input[index] === "'" ? input[index] : undefined;
    if (quote) {
      index += 1;
      let value = '';
      let closed = false;
      while (index < input.length) {
        const char = input[index++]!;
        if (char === quote) { closed = true; break; }
        if (char === '\\') {
          const escaped = input[index++];
          if (!escaped) throw new Error('Invalid JSON path: ' + raw);
          value += escaped === 'n' ? '\n' : escaped === 't' ? '\t' : escaped;
        } else value += char;
      }
      if (!closed) throw new Error('Invalid JSON path: ' + raw);
      tokens.push(value);
    } else {
      const start = index;
      while (index < input.length && input[index] !== ']') index += 1;
      const value = input.slice(start, index).trim();
      if (!/^\d+$/u.test(value)) throw new Error('Invalid JSON path: ' + raw);
      tokens.push(value);
    }
    while (input[index] === ' ') index += 1;
    if (input[index] !== ']') throw new Error('Invalid JSON path: ' + raw);
    index += 1;
  }
  return tokens;
}

function extractJson(body: string, rawPath?: string): string {
  let value = JSON.parse(body) as unknown;
  if (rawPath?.trim()) {
    for (const token of jsonPathTokens(rawPath)) {
      if (!value || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, token)) {
        throw new Error('JSON path did not match: ' + rawPath);
      }
      value = (value as Record<string, unknown>)[token];
    }
  }
  return limitOutput(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
}

function extractText(body: string): string {
  const withoutScripts = body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/giu, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/giu, ' ')
    .replace(/<!--[\s\S]*?-->/gu, ' ');
  return limitOutput(decodeEntities(withoutScripts.replace(/<[^>]*>/gu, ' ')).replace(/\s+/gu, ' ').trim());
}

async function fetchBody(job: HcJob): Promise<string> {
  await assertSafeUrl(job);
  const controller = new AbortController();
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(job.url, {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
      headers: { accept: job.format === 'json' ? 'application/json' : 'text/html,text/plain;q=0.9', 'user-agent': 'Hadamard-Hcanvas-Jobs/1.0' },
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('HTTP ' + response.status + ' ' + response.statusText);
    }
    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > BODY_LIMIT) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error('Response body exceeds the 2 MB limit.');
    }
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks: Buffer[] = [];
    let size = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > BODY_LIMIT) {
        await reader.cancel().catch(() => undefined);
        throw new Error('Response body exceeds the 2 MB limit.');
      }
      chunks.push(Buffer.from(part.value));
    }
    return Buffer.concat(chunks, size).toString('utf8');
  } catch (error) {
    if (timedOut) throw new Error('Job request timed out after 30 seconds.');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

function appendBlock(markdown: string, block: string): string {
  return markdown.trim() ? markdown.trimEnd() + '\n\n' + block + '\n' : block + '\n';
}

function escapeJobHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderJobMarkdown(job: HcJob, markdown: string, content: string, timestamp: string): string {
  const heading = [
    '## ' + escapeJobHtml(job.name),
    '',
    'Source: ' + escapeJobHtml(job.url),
    'Fetched: ' + timestamp,
    '',
    escapeJobHtml(content),
  ].join(String.fromCharCode(10));
  if (job.target.mode === 'append') return appendBlock(markdown, heading);
  const start = '<!-- hcanvas:job:' + job.id + ':start -->';
  const end = '<!-- hcanvas:job:' + job.id + ':end -->';
  const block = start + '\n' + heading + '\n' + end;
  const startAt = markdown.indexOf(start);
  const endAt = markdown.indexOf(end);
  if (startAt === -1 && endAt === -1) return appendBlock(markdown, block);
  if (startAt === -1 || endAt === -1 || endAt < startAt) throw new Error('Target has invalid or incomplete job markers.');
  return markdown.slice(0, startAt) + block + markdown.slice(endAt + end.length);
}

function persistedJobs(value: unknown): HcJob[] {
  const list = Array.isArray(value) ? value : (value as { jobs?: unknown } | undefined)?.jobs;
  if (!Array.isArray(list)) return [];
  return list.filter((job): job is HcJob => {
    if (!job || typeof job !== 'object') return false;
    const item = job as Partial<HcJob>;
    return typeof item.id === 'string' && typeof item.url === 'string' && typeof item.name === 'string'
      && typeof item.intervalSeconds === 'number' && Number.isFinite(item.intervalSeconds)
      && typeof item.nextRunAt === 'string' && typeof item.runCount === 'number'
      && typeof item.target?.docId === 'string' && typeof item.target.pageId === 'string';
  }).slice(-1000);
}

function persistedRuns(value: unknown): HcJobRun[] {
  const list = Array.isArray(value) ? value : (value as { runs?: unknown } | undefined)?.runs;
  if (!Array.isArray(list)) return [];
  return list.filter((run): run is HcJobRun => {
    if (!run || typeof run !== 'object') return false;
    const item = run as Partial<HcJobRun>;
    return typeof item.id === 'string' && typeof item.jobId === 'string' && typeof item.startedAt === 'string'
      && typeof item.finishedAt === 'string' && typeof item.message === 'string' && typeof item.changed === 'boolean';
  }).slice(-HISTORY_LIMIT);
}

export class HcJobManager {
  private readonly jobsPath: string;
  private readonly historyPath: string;
  private readonly jobs = new Map<string, HcJob>();
  private readonly running = new Set<string>();
  private runs: HcJobRun[] = [];
  private timer?: NodeJS.Timeout;
  private loading?: Promise<void>;
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: { store: HcStore; workspace: string }) {
    this.jobsPath = path.join(options.workspace, 'jobs.json');
    this.historyPath = path.join(options.workspace, 'job-history.json');
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loading) {
      this.loading = Promise.all([readJson(this.jobsPath), readJson(this.historyPath)]).then(([jobs, runs]) => {
        for (const job of persistedJobs(jobs)) this.jobs.set(job.id, job);
        this.runs = persistedRuns(runs);
      }).catch(error => {
        this.loading = undefined;
        throw error;
      });
    }
    return this.loading;
  }

  private enqueue<T>(work: () => T | Promise<T>): Promise<T> {
    const run = this.queue.then(work, work);
    this.queue = run.then(() => undefined, () => undefined);
    return run;
  }

  private async persistJobs(): Promise<void> {
    await writeAtomic(this.jobsPath, { jobs: [...this.jobs.values()] });
  }

  private async persistHistory(): Promise<void> {
    await writeAtomic(this.historyPath, { runs: this.runs.slice(-HISTORY_LIMIT) });
  }

  async start(): Promise<void> {
    await this.ensureLoaded();
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), 1000);
    this.timer.unref?.();
    this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  list(): HcJob[] { return clone([...this.jobs.values()]); }

  history(jobId?: string): HcJobRun[] {
    return clone(this.runs.filter(run => !jobId || run.jobId === jobId).slice().reverse());
  }

  async create(input: Partial<HcJob> & { url: string; target: HcJob['target'] }): Promise<HcJob> {
    if (!input || typeof input.url !== 'string') throw new Error('Job URL is required.');
    const allowPrivate = input.allowPrivate === true;
    const url = parseHttpUrl(input.url.trim(), allowPrivate);
    const format = input.format ?? 'text';
    if (format !== 'text' && format !== 'json') throw new Error('Job format must be text or json.');
    const intervalSeconds = input.intervalSeconds ?? 300;
    if (!Number.isFinite(intervalSeconds) || intervalSeconds < 5) throw new Error('Job intervalSeconds must be at least 5.');
    if (!input.target || typeof input.target.docId !== 'string' || !input.target.docId.trim()
      || typeof input.target.pageId !== 'string' || !input.target.pageId.trim()) {
      throw new Error('Job target docId and pageId are required.');
    }
    const mode = input.target.mode ?? 'append';
    if (mode !== 'append' && mode !== 'replace') throw new Error('Job target mode must be append or replace.');
    if (input.jsonPath !== undefined && typeof input.jsonPath !== 'string') throw new Error('Job jsonPath must be a string.');
    const jsonPath = input.jsonPath?.trim() || undefined;
    if (jsonPath) jsonPathTokens(jsonPath);
    await this.ensureLoaded();
    return this.enqueue(async () => {
      const now = nowIso();
      const job: HcJob = {
        id: hcId('job'),
        name: input.name?.trim() || url.hostname || 'Scheduled HTTP job',
        url: input.url.trim(),
        format,
        ...(jsonPath ? { jsonPath } : {}),
        intervalSeconds,
        target: { docId: input.target.docId.trim(), pageId: input.target.pageId.trim(), mode },
        allowPrivate,
        enabled: input.enabled !== false,
        createdAt: now,
        updatedAt: now,
        nextRunAt: new Date(Date.now() + intervalSeconds * 1000).toISOString(),
        lastStatus: 'idle',
        runCount: 0,
      };
      this.jobs.set(job.id, job);
      await this.persistJobs();
      return clone(job);
    });
  }

  private async updateJob(id: string, update: (job: HcJob) => HcJob, required = true): Promise<HcJob | null> {
    const job = this.jobs.get(id);
    if (!job) {
      if (required) throw new Error('Job not found: ' + id);
      return null;
    }
    const updated = update(job);
    this.jobs.set(id, updated);
    await this.persistJobs();
    return clone(updated);
  }

  async setEnabled(id: string, enabled: boolean): Promise<HcJob> {
    await this.ensureLoaded();
    return this.enqueue(async () => {
      return (await this.updateJob(id, job => ({
        ...job,
        enabled,
        updatedAt: nowIso(),
        nextRunAt: new Date(Date.now() + job.intervalSeconds * 1000).toISOString(),
      })))!;
    });
  }

  async remove(id: string): Promise<void> {
    await this.ensureLoaded();
    await this.enqueue(async () => {
      if (!this.jobs.delete(id)) throw new Error('Job not found: ' + id);
      await this.persistJobs();
    });
  }

  private defer(id: string): Promise<void> {
    return this.enqueue(async () => {
      await this.updateJob(id, job => ({
        ...job,
        updatedAt: nowIso(),
        nextRunAt: new Date(Date.now() + job.intervalSeconds * 1000).toISOString(),
      }), false);
    });
  }

  private complete(id: string, run: HcJobRun, hash?: string): Promise<void> {
    return this.enqueue(async () => {
      await this.updateJob(id, job => job ? ({
          ...job,
          updatedAt: run.finishedAt,
          nextRunAt: new Date(Date.parse(run.finishedAt) + job.intervalSeconds * 1000).toISOString(),
          lastRunAt: run.finishedAt,
          lastStatus: run.status,
          lastMessage: run.message,
          ...(run.status === 'success' && hash !== undefined ? { lastHash: hash } : {}),
          runCount: job.runCount + 1,
        }) : job, false);
      this.runs = [...this.runs, run].slice(-HISTORY_LIMIT);
      await this.persistHistory();
    });
  }

  private async skipped(job: HcJob, message: string): Promise<HcJobRun> {
    const now = nowIso();
    const run: HcJobRun = {
      id: hcId('run'), jobId: job.id, startedAt: now, finishedAt: now,
      status: 'skipped', message, changed: false,
    };
    await this.complete(job.id, run);
    return clone(run);
  }

  private tick(): void {
    const now = Date.now();
    for (const job of this.jobs.values()) {
      if (!job.enabled) continue;
      const next = Date.parse(job.nextRunAt);
      if (Number.isFinite(next) && next > now) continue;
      if (this.running.has(job.id)) {
        void this.defer(job.id).catch(() => undefined);
        continue;
      }
      void this.execute(job.id, true).catch(() => undefined);
    }
  }

  async runNow(id: string): Promise<HcJobRun> { return this.execute(id, false); }

  private async execute(id: string, scheduled: boolean): Promise<HcJobRun> {
    await this.ensureLoaded();
    const job = this.jobs.get(id);
    if (!job) throw new Error('Job not found: ' + id);
    if (scheduled && !job.enabled) return this.skipped(job, 'Job is disabled.');
    if (this.running.has(id)) return this.skipped(job, 'Job is already running.');
    this.running.add(id);
    const startedAt = nowIso();
    let run: HcJobRun;
    let hash: string | undefined;
    try {
      try {
        await this.defer(id);
        const body = await fetchBody(job);
        const content = job.format === 'json' ? extractJson(body, job.jsonPath) : extractText(body);
        hash = createHash('sha256').update(content).digest('hex');
        let changed = false;
        let revision: number | undefined;
        let message = 'Content unchanged; no document revision created.';
        if (this.jobs.get(id)?.lastHash !== hash) {
          const doc = await this.options.store.readDoc(job.target.docId);
          const page = doc.pages.find(item => item.id === job.target.pageId);
          if (!page) throw new Error('Target page not found: ' + job.target.pageId);
          const markdown = renderJobMarkdown(job, page.markdown ?? '', content, nowIso());
          const result = await this.options.store.applyOps(doc.id, {
            baseRevision: doc.revision,
            actor: 'hcanvas-job:' + job.id,
            source: 'scheduled-http-job',
            summary: 'HTTP job: ' + job.name,
            ops: [{ op: 'set_page_markdown', pageId: page.id, markdown }],
          });
          changed = true;
          revision = result.doc.revision;
          message = 'Document updated at revision ' + revision + '.';
        }
        run = {
          id: hcId('run'), jobId: id, startedAt, finishedAt: nowIso(), status: 'success',
          message, changed, ...(revision !== undefined ? { revision } : {}),
        };
      } catch (error) {
        run = {
          id: hcId('run'), jobId: id, startedAt, finishedAt: nowIso(), status: 'error',
          message: errorMessage(error), changed: false,
        };
      }
      await this.complete(id, run, hash);
      return clone(run);
    } finally {
      this.running.delete(id);
    }
  }
}
