import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HcContentKind } from './contentIndex.js';
import { contentTargetLink, parseContentLink } from './contentLinks.js';
import { createHcanvasContentService, type HcanvasContentService } from './contentService.js';
import type { HcFileService } from './fileWorkspace.js';
import { HcLibraryStore } from './libraryStore.js';
import { hcanvasConfigDir } from './dataRoot.js';
import { HcSvgPresetStore } from './svgPresetsStore.js';
import { HcComponentLibraryStore, nextComponentLibraryVersion } from './componentLibraryStore.js';
import { HcComponentDraftStore } from './componentDraftStore.js';
import { buildComponentFolderPack, buildComponentPack, normalizeComponentPack } from './componentPack.js';
import { normalizeComponentFolders } from './componentFolders.js';
import { hcId, type HcOp } from './types.js';
import { componentPackFromSvgPreset, instantiateComponentPack } from './componentPackStore.js';
import { findBuiltinSvgPreset } from './svgPresets.js';
import { HcValidationError, type HcStore } from './store.js';

interface ContentRouteDeps {
  store: HcStore;
  files: HcFileService;
  content?: HcanvasContentService;
  json(res: ServerResponse, status: number, payload: unknown): void;
  readBody(req: IncomingMessage, limit?: number): Promise<Record<string, unknown>>;
  componentDrafts?: HcComponentDraftStore;
}

export async function createContentRoutes(deps: ContentRouteDeps): Promise<(pathname: string, req: IncomingMessage, url: URL, res: ServerResponse) => Promise<boolean>> {
  const library = new HcLibraryStore(deps.store.root);
  await library.init();
  const projectPresets = new HcSvgPresetStore(deps.store.root);
  const userPresets = new HcSvgPresetStore(hcanvasConfigDir());
  const projectComponentLibrary = new HcComponentLibraryStore(deps.store.root);
  const userComponentLibrary = new HcComponentLibraryStore(hcanvasConfigDir());
  await projectComponentLibrary.init();
  await userComponentLibrary.init();
  const componentDrafts = deps.componentDrafts || new HcComponentDraftStore(deps.store.root);
  await componentDrafts.init();
  const componentLibraryStoreFor = (scope: unknown): HcComponentLibraryStore => {
    if (scope === 'project') return projectComponentLibrary;
    if (scope === 'user') return userComponentLibrary;
    throw new HcValidationError('Component library scope must be project or user.');
  };
  const presetStoreFor = (scope: unknown): HcSvgPresetStore => {
    if (scope === 'project') return projectPresets;
    if (scope === 'user') return userPresets;
    throw new HcValidationError('Preset scope must be project or user.');
  };
  const content = deps.content || await createHcanvasContentService(deps);
  return async (pathname, req, url, res) => {
    if (pathname === '/api/content/search' && req.method === 'GET') {
      const query = (url.searchParams.get('q') || '').trim().slice(0, 500);
      const requestedKind = url.searchParams.get('kind') || 'all';
      const allowedKinds = new Set(['all', 'document', 'page', 'block', 'cell', 'figure', 'file']);
      if (!allowedKinds.has(requestedKind)) throw new HcValidationError('Unknown content kind: ' + requestedKind);
      const requestedLimit = Number(url.searchParams.get('limit') || 50);
      const limit = Number.isFinite(requestedLimit) ? Math.max(1, Math.min(100, Math.floor(requestedLimit))) : 50;
      const results = await content.search({ query, kind: requestedKind as HcContentKind | 'all', limit });
      deps.json(res, 200, { ok: true, query, kind: requestedKind, count: results.length, results });
      return true;
    }
    if (pathname === '/api/content/backlinks' && req.method === 'GET') {
      const requestedTarget = url.searchParams.get('target') || '';
      const parsed = parseContentLink(requestedTarget);
      if (!parsed) throw new HcValidationError('A valid internal content target is required');
      const target = contentTargetLink(parsed);
      const results = await content.backlinks(target, 100);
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
    if (pathname === '/api/svg-presets' && req.method === 'GET') {
      deps.json(res, 200, { ok: true, project: await projectPresets.list(), user: await userPresets.list() });
      return true;
    }
    if (pathname === '/api/svg-presets' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const store = presetStoreFor(body.scope);
      const preset = await store.save({ id: body.id, name: body.name, description: body.description, width: body.width, height: body.height, svg: body.svg });
      deps.json(res, 201, { ok: true, preset });
      return true;
    }
    const presetMatch = pathname.match(/^\/api\/svg-presets\/(project|user)\/(svgpreset_[A-Za-z0-9_-]+)$/);
    if (presetMatch && req.method === 'DELETE') {
      const store = presetStoreFor(presetMatch[1]);
      await store.delete(presetMatch[2]!);
      deps.json(res, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/component-library/drafts' && req.method === 'GET') {
      deps.json(res, 200, { ok: true, drafts: await componentDrafts.list() });
      return true;
    }
    const draftSaveMatch = pathname.match(/^\/api\/component-library\/drafts\/(cdraft_[A-Za-z0-9_-]+)\/save$/);
    if (draftSaveMatch && req.method === 'POST') {
      const body = await deps.readBody(req);
      const store = componentLibraryStoreFor(body.scope);
      const draft = await componentDrafts.get(draftSaveMatch[1]!);
      const existing = (await store.list()).find(entry => entry.id === draft.pack.id);
      const conflicts = existing?.versions.some(version => version.version === draft.pack.version && JSON.stringify(version.pack) !== JSON.stringify(draft.pack));
      const pack = existing && conflicts
        ? normalizeComponentPack({ ...draft.pack, version: nextComponentLibraryVersion(existing) })
        : draft.pack;
      const result = await store.savePack(pack, { activate: true });
      await componentDrafts.remove(draft.id);
      deps.json(res, 200, { ok: true, scope: body.scope, entry: result.entry, addedVersion: result.addedVersion, created: result.created, draftId: draft.id });
      return true;
    }
    const draftDiscardMatch = pathname.match(/^\/api\/component-library\/drafts\/(cdraft_[A-Za-z0-9_-]+)\/discard$/);
    if (draftDiscardMatch && req.method === 'POST') {
      await componentDrafts.remove(draftDiscardMatch[1]!);
      deps.json(res, 200, { ok: true });
      return true;
    }
    if (pathname === '/api/component-library' && req.method === 'GET') {
      deps.json(res, 200, { ok: true, project: await projectComponentLibrary.list(), user: await userComponentLibrary.list() });
      return true;
    }
    if (pathname === '/api/component-library/install' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const store = componentLibraryStoreFor(body.scope);
      const result = await store.savePack(body.pack, { activate: body.activate === true });
      deps.json(res, 200, { ok: true, scope: body.scope, entry: result.entry, addedVersion: result.addedVersion, created: result.created });
      return true;
    }
    if (pathname === '/api/component-library/save' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const store = componentLibraryStoreFor(body.scope);
      const doc = await deps.store.readDoc(String(body.docId || ''));
      const page = doc.pages.find(item => item.id === body.pageId);
      if (!page) throw new HcValidationError('Page not found: ' + String(body.pageId || ''));
      const folderId = typeof body.folderId === 'string' ? body.folderId.trim() : '';
      const blockIds = Array.isArray(body.blockIds) ? body.blockIds.filter((id): id is string => typeof id === 'string') : [];
      const meta = {
        version: typeof body.version === 'string' && body.version.trim() ? body.version.trim() : undefined,
        name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : undefined,
        description: typeof body.description === 'string' ? body.description : undefined,
        author: typeof body.author === 'string' ? body.author : undefined,
        license: typeof body.license === 'string' ? body.license : undefined,
        tags: Array.isArray(body.tags) ? body.tags.filter((tag): tag is string => typeof tag === 'string') : [],
      };
      try {
        let pack = folderId
          ? buildComponentFolderPack(page.blocks || [], page.componentFolders, folderId, meta)
          : buildComponentPack(page.blocks || [], blockIds, meta);
        if (!meta.version) {
          const existing = (await store.list()).find(entry => entry.id === pack.id);
          if (existing) pack = normalizeComponentPack({ ...pack, version: nextComponentLibraryVersion(existing) });
        }
        const result = await store.savePack(pack, { activate: true });
        deps.json(res, 200, { ok: true, scope: body.scope, entry: result.entry, pack, addedVersion: result.addedVersion, created: result.created });
      } catch (error) { throw new HcValidationError(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if (pathname === '/api/component-library/entry' && req.method === 'PATCH') {
      const body = await deps.readBody(req);
      const store = componentLibraryStoreFor(body.scope);
      const id = typeof body.id === 'string' ? body.id : '';
      if (!id) throw new HcValidationError('Component library id is required.');
      let entry = await store.get(id);
      if (body.name !== undefined) entry = await store.rename(id, body.name);
      if (body.activeVersion !== undefined) entry = await store.setActiveVersion(id, body.activeVersion);
      deps.json(res, 200, { ok: true, entry });
      return true;
    }
    if (pathname === '/api/component-library/entry' && req.method === 'DELETE') {
      const store = componentLibraryStoreFor(url.searchParams.get('scope'));
      const id = url.searchParams.get('id') || '';
      if (!id) throw new HcValidationError('Component library id is required.');
      const version = url.searchParams.get('version');
      if (version) {
        const entry = await store.deleteVersion(id, version);
        deps.json(res, 200, { ok: true, entry });
      } else {
        await store.deleteEntry(id);
        deps.json(res, 200, { ok: true, entry: null });
      }
      return true;
    }
    if (pathname === '/api/component-library/pack' && req.method === 'GET') {
      const store = componentLibraryStoreFor(url.searchParams.get('scope'));
      const id = url.searchParams.get('id') || '';
      if (!id) throw new HcValidationError('Component library id is required.');
      const pack = await store.exportPack(id, url.searchParams.get('version') || undefined);
      deps.json(res, 200, { ok: true, pack, filename: pack.id.replace(/^@/u, '').replace(/[^a-zA-Z0-9._-]+/gu, '-') + '.hcanvas-pack' });
      return true;
    }
    if (pathname === '/api/component-pack/validate' && req.method === 'POST') {
      const body = await deps.readBody(req);
      try { deps.json(res, 200, { ok: true, pack: normalizeComponentPack(body.pack) }); }
      catch (error) { throw new HcValidationError(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if (pathname === '/api/component-pack/export' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const doc = await deps.store.readDoc(String(body.docId || ''));
      const page = doc.pages.find(item => item.id === body.pageId);
      if (!page) throw new HcValidationError('Page not found: ' + String(body.pageId || ''));
      const folderId = typeof body.folderId === 'string' ? body.folderId.trim() : '';
      const blockIds = Array.isArray(body.blockIds) ? body.blockIds.filter((id): id is string => typeof id === 'string') : [];
      try {
        const meta = {
          id: typeof body.id === 'string' ? body.id : undefined,
          version: typeof body.version === 'string' ? body.version : undefined,
          name: typeof body.name === 'string' ? body.name : undefined,
          description: typeof body.description === 'string' ? body.description : undefined,
          author: typeof body.author === 'string' ? body.author : undefined,
          license: typeof body.license === 'string' ? body.license : undefined,
          tags: Array.isArray(body.tags) ? body.tags.filter((tag): tag is string => typeof tag === 'string') : [],
        };
        const pack = folderId
          ? buildComponentFolderPack(page.blocks || [], page.componentFolders, folderId, meta)
          : buildComponentPack(page.blocks || [], blockIds, meta);
        deps.json(res, 200, { ok: true, pack, filename: pack.id.replace(/^@/u, '').replace(/[^a-zA-Z0-9._-]+/gu, '-') + '.hcanvas-pack' });
      } catch (error) { throw new HcValidationError(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if (pathname === '/api/component-pack/import' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const doc = await deps.store.readDoc(String(body.docId || ''));
      const page = doc.pages.find(item => item.id === body.pageId);
      if (!page) throw new HcValidationError('Page not found: ' + String(body.pageId || ''));
      if (!Number.isInteger(Number(body.baseRevision))) throw new HcValidationError('baseRevision is required for component import.');
      try {
        const position = body.position && typeof body.position === 'object'
          ? { x: Number((body.position as Record<string, unknown>).x) || 24, y: Number((body.position as Record<string, unknown>).y) || 24 }
          : { x: 24, y: 24 };
        const nextZ = Math.max(0, ...(page.blocks || []).map(block => block.z)) + 1;
        const values: Record<string, Record<string, string>> = {};
        if (body.values && typeof body.values === 'object' && !Array.isArray(body.values)) {
          for (const [componentIdValue, raw] of Object.entries(body.values as Record<string, unknown>)) {
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
            const entries = Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
            if (entries.length) values[componentIdValue] = Object.fromEntries(entries);
          }
        }
        const instance = instantiateComponentPack(body.pack, { position, nextZ, ...(Object.keys(values).length ? { values } : {}) });
        const ops: HcOp[] = instance.blocks.map(block => ({ op: 'add_block', pageId: page.id, block }));
        if (instance.folders.length) {
          const existing = normalizeComponentFolders(page.componentFolders, new Set((page.blocks || []).map(block => block.id))) || [];
          const usedIds = new Set(existing.map(folder => folder.id));
          const idMap = new Map<string, string>();
          for (const folder of instance.folders) {
            let id = hcId('folder');
            while (usedIds.has(id)) id = hcId('folder');
            usedIds.add(id);
            idMap.set(folder.id, id);
          }
          const importedFolders = instance.folders.map(folder => {
            const folderBlockIds = folder.componentIds.map(componentIdValue => instance.componentRoots[componentIdValue]).filter((id): id is string => Boolean(id));
            return {
              id: idMap.get(folder.id)!,
              name: folder.name,
              parentId: folder.parentId ? idMap.get(folder.parentId) || null : null,
              ...(folderBlockIds.length ? { blockIds: folderBlockIds } : {}),
            };
          });
          ops.push({ op: 'update_page', pageId: page.id, patch: { componentFolders: [...existing, ...importedFolders] } });
        }
        const result = await deps.store.applyOps(doc.id, {
          baseRevision: Number(body.baseRevision),
          actor: 'component-pack',
          ...(typeof body.source === 'string' && body.source ? { source: body.source } : {}),
          ops,
        });
        deps.json(res, 200, { ok: true, doc: result.doc, rootBlockIds: instance.rootBlockIds });
      } catch (error) { throw new HcValidationError(error instanceof Error ? error.message : String(error)); }
      return true;
    }
    if (pathname === '/api/component-pack/from-preset' && req.method === 'POST') {
      const body = await deps.readBody(req);
      const scope = body.scope === 'project' || body.scope === 'user' || body.scope === 'builtin' ? body.scope : null;
      if (!scope) throw new HcValidationError('Preset scope must be builtin, project or user.');
      const preset = scope === 'builtin'
        ? findBuiltinSvgPreset(String(body.id || ''))
        : (scope === 'project' ? await projectPresets.list() : await userPresets.list()).find(item => item.id === body.id);
      if (!preset) throw new HcValidationError('Preset not found: ' + String(body.id || ''));
      deps.json(res, 200, { ok: true, pack: componentPackFromSvgPreset(preset, scope) });
      return true;
    }
    return false;
  };
}
