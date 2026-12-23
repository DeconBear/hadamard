import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { orchadamaDocumentPath } from './dataRoot.js';

export const ORCHADAMA_STORE_SCHEMA = 1 as const;
export const ORCHADAMA_MAX_SOURCE_BYTES = 512 * 1024;
export const DEFAULT_ORCHADAMA_SOURCE = 'orchadama 1\nentry start\nnode start input\n';

export interface OrchadamaStoredDocument {
  schemaVersion: typeof ORCHADAMA_STORE_SCHEMA;
  revision: number;
  source: string;
  layout: Record<string, unknown>;
}

export type OrchadamaStoreErrorCode = 'CORRUPT_DOCUMENT' | 'REVISION_CONFLICT' | 'INVALID_DOCUMENT';

export class OrchadamaStoreError extends Error {
  constructor(readonly code: OrchadamaStoreErrorCode, message: string) {
    super(message);
    this.name = 'OrchadamaStoreError';
  }
}

function defaultDocument(): OrchadamaStoredDocument {
  return { schemaVersion: ORCHADAMA_STORE_SCHEMA, revision: 1, source: DEFAULT_ORCHADAMA_SOURCE, layout: {} };
}

function cloneLayout(layout: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(layout)) as Record<string, unknown>;
}

function validateJson(value: unknown, pathName = 'layout'): void {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new OrchadamaStoreError('INVALID_DOCUMENT', `${pathName} contains a non-finite number.`);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((entry, index) => validateJson(entry, `${pathName}[${index}]`));
    return;
  }
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new OrchadamaStoreError('INVALID_DOCUMENT', `${pathName} must contain only plain JSON values.`);
  }
  for (const [key, entry] of Object.entries(value)) validateJson(entry, `${pathName}.${key}`);
}

function normalize(value: unknown): OrchadamaStoredDocument {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new OrchadamaStoreError('CORRUPT_DOCUMENT', 'The orchadama document is not a JSON object.');
  }
  const record = value as Record<string, unknown>;
  if (record.schemaVersion !== ORCHADAMA_STORE_SCHEMA
    || typeof record.revision !== 'number' || !Number.isInteger(record.revision) || record.revision < 1
    || typeof record.source !== 'string'
    || !record.layout || typeof record.layout !== 'object' || Array.isArray(record.layout)) {
    throw new OrchadamaStoreError('CORRUPT_DOCUMENT', 'The orchadama document has an invalid schema, revision, source or layout.');
  }
  const layout = record.layout as Record<string, unknown>;
  try {
    validateJson(layout);
  } catch {
    throw new OrchadamaStoreError('CORRUPT_DOCUMENT', 'The orchadama layout is not valid JSON data.');
  }
  return { schemaVersion: ORCHADAMA_STORE_SCHEMA, revision: record.revision, source: record.source, layout: cloneLayout(layout) };
}

export class OrchadamaStore {
  readonly filePath: string;
  private queue: Promise<unknown> = Promise.resolve();
  private temporarySequence = 0;

  constructor(readonly dataRoot: string) {
    this.filePath = orchadamaDocumentPath(dataRoot);
  }

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async write(document: OrchadamaStoredDocument): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    const temporary = `${this.filePath}.${process.pid}.${++this.temporarySequence}.tmp`;
    await writeFile(temporary, JSON.stringify(document, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    await rename(temporary, this.filePath);
  }

  async read(): Promise<OrchadamaStoredDocument> {
    return this.serial(async () => {
      let raw: string;
      try {
        raw = await readFile(this.filePath, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        const initial = defaultDocument();
        await this.write(initial);
        return initial;
      }
      try {
        return normalize(JSON.parse(raw));
      } catch (error) {
        if (error instanceof OrchadamaStoreError) throw error;
        throw new OrchadamaStoreError('CORRUPT_DOCUMENT', 'The orchadama document contains invalid JSON.');
      }
    });
  }

  async update(input: { baseRevision: number; source: string; layout: Record<string, unknown> }): Promise<OrchadamaStoredDocument> {
    if (!Number.isInteger(input.baseRevision) || input.baseRevision < 1
      || typeof input.source !== 'string' || Buffer.byteLength(input.source, 'utf8') > ORCHADAMA_MAX_SOURCE_BYTES) {
      throw new OrchadamaStoreError('INVALID_DOCUMENT', 'A valid baseRevision and source within the size limit are required.');
    }
    validateJson(input.layout);
    return this.serial(async () => {
      let current: OrchadamaStoredDocument;
      try {
        current = normalize(JSON.parse(await readFile(this.filePath, 'utf8')));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') current = defaultDocument();
        else if (error instanceof SyntaxError) throw new OrchadamaStoreError('CORRUPT_DOCUMENT', 'The orchadama document contains invalid JSON.');
        else throw error;
      }
      if (current.revision !== input.baseRevision) {
        throw new OrchadamaStoreError('REVISION_CONFLICT', `Expected revision ${current.revision}, received ${input.baseRevision}.`);
      }
      const next: OrchadamaStoredDocument = {
        schemaVersion: ORCHADAMA_STORE_SCHEMA,
        revision: current.revision + 1,
        source: input.source,
        layout: cloneLayout(input.layout),
      };
      await this.write(next);
      return next;
    });
  }
}
