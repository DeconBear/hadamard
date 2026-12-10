import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { backlinksForContent, buildDocumentEntries, buildNotebookFileEntries, searchContentEntries, type HcContentEntry, type HcContentKind, type HcContentSearchResult } from './contentIndex.js';
import type { HcFileService } from './fileWorkspace.js';
import type { HcStore } from './store.js';

async function readWorkspaceProject(root: string): Promise<string | null> {
  try {
    const workspace = JSON.parse(await readFile(path.join(root, 'workspace.json'), 'utf8')) as { project?: unknown };
    return typeof workspace.project === 'string' && workspace.project ? workspace.project : null;
  } catch { return null; }
}

export interface HcanvasContentService {
  entries(): Promise<HcContentEntry[]>;
  search(input: { query: string; kind?: HcContentKind | 'all'; limit?: number; docId?: string }): Promise<HcContentSearchResult[]>;
  backlinks(target: string, limit?: number): Promise<HcContentSearchResult[]>;
}

export async function createHcanvasContentService(deps: { store: HcStore; files: HcFileService }): Promise<HcanvasContentService> {
  const project = await readWorkspaceProject(deps.store.root);
  const scanFileRoots = Boolean(project) || path.basename(deps.store.root) !== '.hcanvas';
  let cache: { at: number; entries: Promise<HcContentEntry[]> } | null = null;
  const invalidate = (): void => { cache = null; };
  for (const event of ['doc.changed', 'doc.created', 'doc.deleted', 'master.changed'] as const) deps.store.events.on(event, invalidate);
  const compute = async (): Promise<HcContentEntry[]> => {
    const summaries = await deps.store.listDocs();
    const documents = await Promise.all(summaries.map(async summary => {
      try { return buildDocumentEntries(await deps.store.readDoc(summary.id)); } catch { return []; }
    }));
    const native = documents.flat();
    if (!scanFileRoots) return native;
    const notebooks = await Promise.all((await deps.files.listNotebookFiles()).map(async file => {
      try {
        const content = await deps.files.read(file.rootId, file.path);
        return buildNotebookFileEntries({ rootId: file.rootId, rootName: file.rootName, path: file.path, content: content.content, modified: content.mtime });
      } catch { return []; }
    }));
    return [...native, ...notebooks.flat()];
  };
  const entries = async (): Promise<HcContentEntry[]> => {
    const now = Date.now();
    if (!cache || now - cache.at > 1500) {
      const pending = compute();
      cache = { at: now, entries: pending };
      pending.catch(() => { if (cache?.entries === pending) cache = null; });
    }
    return cache.entries;
  };
  return {
    entries,
    async search(input) {
      const scoped = (await entries()).filter(entry => !input.docId || entry.target.includes('doc/' + input.docId) || entry.target.includes('docId=' + input.docId) || entry.target.includes(input.docId));
      return searchContentEntries(scoped, input.query, input.kind || 'all', input.limit || 50);
    },
    async backlinks(target, limit = 100) { return backlinksForContent(await entries(), target, limit); },
  };
}
