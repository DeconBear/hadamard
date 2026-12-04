import type { IncomingMessage, ServerResponse } from 'node:http';

import { backlinksForContent, buildDocumentEntries, buildNotebookFileEntries, searchContentEntries, type HcContentKind, type HcContentEntry } from './contentIndex.js';
import { contentTargetLink, parseContentLink } from './contentLinks.js';
import type { HcFileService } from './fileWorkspace.js';
import { HcLibraryStore } from './libraryStore.js';
import { HcValidationError, type HcStore } from './store.js';
import type { HcDocument } from './types.js';

interface ContentRouteDeps {
  store: HcStore;
  files: HcFileService;
  json(res: ServerResponse, status: number, payload: unknown): void;
  readBody(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>>;
}

export async function createContentRoutes(deps: ContentRouteDeps): Promise<(pathname: string, req: IncomingMessage, url: URL, res: ServerResponse) => Promise<boolean>> {
  const library = new HcLibraryStore(deps.store.root);
  await library.init();
  const readContentEntries = async (): Promise<HcContentEntry[]> => {
    const summaries = await deps.store.listDocs();
    const documents = await Promise.all(summaries.map(summary => deps.store.readDoc(summary.id).catch(() => null)));
    const native = documents.filter((doc): doc is HcDocument => Boolean(doc)).flatMap(buildDocumentEntries);
    const notebookFiles = await deps.files.listNotebookFiles();
    const notebooks = await Promise.all(notebookFiles.map(async file => {
      try {
        const content = await deps.files.read(file.rootId, file.path);
        return buildNotebookFileEntries({ rootId: file.rootId, rootName: file.rootName, path: file.path, content: content.content, modified: content.mtime });
      } catch { return []; }
    }));
    return [...native, ...notebooks.flat()];
  };
  return async (pathname, req, url, res) => {
    if (pathname === '/api/content/search' && req.method === 'GET') {
      const query = (url.searchParams.get('q') || '').trim().slice(0, 500);
      const requestedKind = url.searchParams.get('kind') || 'all';
      const allowedKinds = new Set(['all', 'document', 'page', 'block', 'cell', 'figure', 'file']);
      if (!allowedKinds.has(requestedKind)) throw new HcValidationError('Unknown content kind: ' + requestedKind);
      const requestedLimit = Number(url.searchParams.get('limit') || 50);
      const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, Math.floor(requestedLimit))) : 50;
      const results = searchContentEntries(await readContentEntries(), query, requestedKind as HcContentKind | 'all', limit);
      deps.json(res, 200, { ok: true, query, kind: requestedKind, count: results.length, results });
      return true;
    }
    if (pathname === '/api/content/backlinks' && req.method === 'GET') {
      const requestedTarget = url.searchParams.get('target') || '';
      const parsed = parseContentLink(requestedTarget);
      if (!parsed) throw new HcValidationError('A valid internal content target is required');
      const target = contentTargetLink(parsed);
      const results = backlinksForContent(await readContentEntries(), target, 100);
      deps.json(res, 200, { ok: true, target, count: results.length, results });
      return true;
    }
    if (pathname === '/api/library' && req.method === 'GET') {
      deps.json(res, 200, { ok: true, ...(await library.list()) });
      return true;
    }
    if (pathname === '/api/library/components' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const component = await library.saveComponent({ id: body.id, name: body.name, blocks: body.blocks });
      deps.json(res, 201, { ok: true, component });
      return true;
    }
    const componentMatch = pathname.match(/^\/api\/library\/components\/(component_[A-Za-z0-9_-]+)$/);
    if (componentMatch && req.method === 'DELETE') {
      await library.deleteComponent(componentMatch[1]!);
      deps.json(res, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/library/agent-actions' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const action = await library.saveAgentAction({ id: body.id, name: body.name, prompt: body.prompt });
      deps.json(res, 201, { ok: true, action });
      return true;
    }
    const actionMatch = pathname.match(/^\/api\/library\/agent-actions\/(action_[A-Za-z0-9_-]+)$/);
    if (actionMatch && req.method === 'DELETE') {
      await library.deleteAgentAction(actionMatch[1]!);
      deps.json(res, 200, { ok: true });
      return true;
    }
    return false;
  };
}
