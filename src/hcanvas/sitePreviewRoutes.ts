import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { hcSiteUrls } from './siteServer.js';
import { listHcSiteDaemons, startHcSiteDaemon, stopHcSiteDaemon, type HcSiteDaemonStatusRecord } from './siteDaemon.js';
import { HcValidationError } from './store.js';
import type { HcDocument } from './types.js';

interface SitePreviewDocumentStore {
  exportsDir: string;
  readDoc(id: string): Promise<HcDocument>;
}

type SiteAsset = { data: Buffer | Uint8Array; mime?: string };
type SiteAssetReader = (id: string) => Promise<SiteAsset | null> | SiteAsset | null;
type SiteExportFile = (doc: HcDocument, format: 'site', outDir: string, options: { assetReader: SiteAssetReader }) => Promise<{ path: string }>;

interface SitePreviewRouteContext {
  storeForDocument(docId: string): SitePreviewDocumentStore;
  assetReader: SiteAssetReader;
  exportFile: SiteExportFile;
  enqueueExport<T>(task: () => Promise<T>): Promise<T>;
  readBody(req: IncomingMessage): Promise<Record<string, unknown>>;
  json(res: ServerResponse, status: number, payload: unknown): void;
}

interface SitePreviewOptions {
  host: string;
  port: number;
  auth: boolean;
  password: string;
  secureCookie: boolean;
}

function sitePayload(site: HcSiteDaemonStatusRecord): Record<string, unknown> {
  return {
    id: site.id,
    host: site.host,
    port: site.port,
    url: site.url,
    urls: hcSiteUrls(site.host, site.port),
    status: site.status,
    alive: site.alive,
    healthy: site.healthy,
    auth: site.auth,
    secureCookie: site.secureCookie,
    startedAt: site.startedAt,
    lastError: site.lastError,
  };
}

function optionsFrom(body: Record<string, unknown>): SitePreviewOptions {
  const host = body.host === undefined ? '127.0.0.1' : String(body.host);
  if (host !== '127.0.0.1' && host !== '0.0.0.0') throw new HcValidationError('Website host must be 127.0.0.1 or 0.0.0.0.');
  const port = body.port === undefined ? 4320 : Number(body.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new HcValidationError('Website port must be an integer between 0 and 65535.');
  const auth = body.auth === true;
  const password = typeof body.password === 'string' ? body.password : '';
  if (auth && password.length > 0 && password.length < 8) throw new HcValidationError('Website password must contain at least 8 characters.');
  const secureCookie = body.secureCookie === true;
  if (secureCookie && !auth) throw new HcValidationError('Secure cookies require password authentication.');
  return { host, port, auth, password, secureCookie };
}

function targetFor(doc: HcDocument, exportsDir: string): string {
  return path.resolve(exportsDir, doc.id + '-site');
}

function documentId(value: unknown): string {
  const docId = String(value || '');
  if (!docId) throw new HcValidationError('docId is required');
  return docId;
}

export async function handleHcanvasSitePreviewRoute(
  pathname: string,
  req: IncomingMessage,
  url: URL,
  res: ServerResponse,
  context: SitePreviewRouteContext,
): Promise<boolean> {
  if (pathname !== '/api/site-preview') return false;
  const method = req.method || 'GET';
  if (method === 'GET') {
    const docId = documentId(url.searchParams.get('docId'));
    const store = context.storeForDocument(docId);
    const doc = await store.readDoc(docId);
    const records = await listHcSiteDaemons({ target: targetFor(doc, store.exportsDir) });
    context.json(res, 200, { ok: true, site: records[0] ? sitePayload(records[0]) : null });
    return true;
  }
  if (method === 'POST') {
    const body = await context.readBody(req);
    const docId = documentId(body.docId);
    const store = context.storeForDocument(docId);
    const doc = await store.readDoc(docId);
    const options = optionsFrom(body);
    const active = (await listHcSiteDaemons({ target: targetFor(doc, store.exportsDir) })).find(record => record.alive);
    if (active && (active.host !== options.host || active.port !== options.port || active.auth !== options.auth || active.secureCookie !== options.secureCookie)) {
      throw new HcValidationError('Stop the current website before changing its host, port or authentication settings.');
    }
    if (!active && options.auth && options.password.length < 8) throw new HcValidationError('Website password must contain at least 8 characters.');
    const exported = await context.enqueueExport(() => context.exportFile(doc, 'site', store.exportsDir, { assetReader: context.assetReader }));
    const started = active ? { site: active, alreadyRunning: true } : await startHcSiteDaemon({
      target: exported.path,
      host: options.host,
      port: options.port,
      auth: options.auth,
      password: options.password,
      secureCookie: options.secureCookie,
    });
    context.json(res, 200, { ok: true, ...exported, alreadyRunning: started.alreadyRunning, site: sitePayload(started.site) });
    return true;
  }
  if (method === 'DELETE') {
    const body = await context.readBody(req);
    const docId = documentId(body.docId);
    const store = context.storeForDocument(docId);
    const doc = await store.readDoc(docId);
    const records = await listHcSiteDaemons({ target: targetFor(doc, store.exportsDir) });
    if (!records.length) {
      context.json(res, 200, { ok: true, site: null, alreadyStopped: true });
      return true;
    }
    const stopped = await stopHcSiteDaemon({ id: records[0]!.id });
    context.json(res, 200, { ok: true, site: sitePayload(stopped), alreadyStopped: !records[0]!.alive });
    return true;
  }
  context.json(res, 405, { ok: false, error: 'Method Not Allowed' });
  return true;
}
