import { spawn } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';

import { htmlOutline } from './html.js';
import { exportFile, handleHcanvasSitePreviewRoute, type HcExportFormat } from './export.js';
import {
  HcNotFoundError,
  HcRevisionConflictError,
  HcStore,
  HcValidationError,
} from './store.js';
import type { HcBlock, HcDocument, HcOp, HcPage, HcPagePreset } from './types.js';
import { cloudSyncFolder, workspaceInfo } from './workspace.js';
import { discoverPlugins, readPluginSource, setPluginEnabled } from './pluginLoader.js';
import { installPluginManifest, listGallerySamples, uninstallProjectPlugin } from './pluginGallery.js';
import { blockAgentSummary } from './builtinBlocks.js';
import { createPluginScaffold } from './pluginScaffold.js';
import { validatePluginManifest } from './pluginManifest.js';
import { HcJobManager } from './jobs.js';
import { listProjects, setProjectFavorite } from './projectRegistry.js';
import { HcFileConflictError, HcFileService } from './fileWorkspace.js';
import { HcAssetService } from './assets.js';
import { hcanvasConfigDir, hcanvasSettingsPath, readHcanvasLanguageSync, readHcanvasSettings, readHcanvasSettingsSync, updateHcanvasSettings, writeHcanvasLanguage } from './dataRoot.js';
import { isHcanvasAppearance, normalizeHcanvasAppearance } from './appearance.js';
import { createContentRoutes } from './contentRoutes.js';
import { createHcanvasContentService } from './contentService.js';
import { detectAllRuntimes, detectRuntime, probeRuntime } from './runtimes.js';
import { buildLayoutRead, buildLintReport } from './agentLayout.js';
import { compactApplyResult } from './agentApply.js';
import { createExtensionHost } from './extensionHost.js';
import { HCANVAS_VERSION } from './version.js';
import { scanHcanvasSkills } from './skillsCatalog.js';
import { handleHcSkillFilesRoute } from './skillFiles.js';
import { buildSkillsGuideDocument, buildSkillsGuidePayload, legacyGlobalSkillsGuideCells, projectCellsAfterSkillsGuideMigration, skillsGuideCells, skillsGuideTitle, withSkillsGuideCells } from './skillsGuide.js';
import { HCANVAS_SKILLS_DOC_ID, HCANVAS_SKILLS_GLOBAL_DOC_ID } from './skillsShared.js';
import { createHcanvasIntegrationRoutes, HCANVAS_INTEGRATION_CAPABILITIES } from './integrationRoutes.js';
import { HcComponentDraftStore } from './componentDraftStore.js';
import { removePeerManifest, writePeerManifest } from '../integrations/peers.js';
import { HcAgentRequestBroker, HcAgentRequestError } from './agent/requestBroker.js';
import { handleHcanvasBridgeRoutes } from './agent/bridgeRoutes.js';
import { HcanvasAuditStore } from './audit/store.js';
import { beginHcanvasHttpAudit, captureHcanvasHttpAuditResponse, enrichHcanvasHttpAuditBody, rejectHcanvasHttpAudit } from './audit/http.js';
import { handleHcanvasAuditRoutes } from './audit/routes.js';
import { handleHcanvasAgentRoutes } from './agent/routes.js';
import { handleHcanvasAgentProviderRoutes } from './agent/providerRoutes.js';
import { HcanvasAgentStorage } from './agent/storage.js';
import { createHcanvasAgentEngine, type HcanvasAgentEngine } from './agent/runtimeEngine.js';
import { HcanvasAgentTaskService } from './agent/taskService.js';
import { createHcGitRoutes } from './git/routes.js';
import { HcGitError } from './git/errors.js';
import type { ModelProvider } from '../providers-v2/index.js';
export interface HcServerOptions {
  workspace: string;
  host?: string;
  port?: number;
  staticDir?: string;
  token?: string;
  runtimeConfigHome?: string;
  globalSkillsGuideRoot?: string;
  agentProvider?: ModelProvider;
  agentProviderModel?: string;
}

export interface HcServer {
  url: string;
  token: string;
  port: number;
  accessUrls: string[];
  requiresUiToken: boolean;
  store: HcStore;
  files: HcFileService;
  audit: HcanvasAuditStore;
  agentTasks: HcanvasAgentTaskService;
  agentEngine: HcanvasAgentEngine;
  close(): Promise<void>;
}

const MAX_BODY = 8 * 1024 * 1024;
let exportQueue: Promise<unknown> = Promise.resolve();

function enqueueExport<T>(task: () => Promise<T>): Promise<T> {
  const next = exportQueue.then(task, task);
  exportQueue = next.then(() => undefined, () => undefined);
  return next;
}

function json(res: ServerResponse, status: number, payload: unknown): void {
  captureHcanvasHttpAuditResponse(res, status, payload);
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

function text(res: ServerResponse, status: number, body: string, type = 'text/plain; charset=utf-8'): void {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

async function readBody(req: IncomingMessage, limit = MAX_BODY): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HcValidationError('Request body too large');
    chunks.push(chunk as Buffer);
  }
  if (!chunks.length) return {};
  const raw = Buffer.concat(chunks).toString('utf8');
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
    const body = parsed as Record<string, unknown>;
    enrichHcanvasHttpAuditBody(req, body);
    return body;
  } catch {
    throw new HcValidationError('Invalid JSON body');
  }
}

function openFolderInFileManager(folder: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const child = spawn(command, [folder], { detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

function blockLine(block: HcBlock): string {
  const label = blockAgentSummary(block) || '(no label)';
  return '- block ' + block.id + ' [' + block.type + '] ' + String(label).slice(0, 100) +
    ' at ' + block.x + ',' + block.y + ' ' + block.w + '脳' + block.h + ' z=' + block.z;
}

function outlineDocument(doc: HcDocument, pageId?: string): string {
  const lines: string[] = [];
  lines.push('# Canvas: ' + doc.title + ' (id=' + doc.id + ', revision=' + doc.revision + ')');
  lines.push('');
  const pages = pageId ? doc.pages.filter(page => page.id === pageId) : doc.pages;
  for (const page of pages) {
    lines.push('## Page: ' + page.name + ' [' + page.mode + '] ' + page.width + '脳' + page.height + ' (id=' + page.id + ')');
    if (page.notes) lines.push('Notes: ' + page.notes);
    if (page.mode === 'html') {
      const rows = htmlOutline(page.html || '');
      for (const row of rows.slice(0, 120)) {
        lines.push('  '.repeat(Math.min(6, row.depth)) + '- <' + row.tag + '>' + (row.hcId ? ' #' + row.hcId : '') + (row.text ? ' ' + row.text : '') + (row.classes ? ' .' + row.classes.split(/\s+/).join('.') : ''));
      }
      if (rows.length > 120) lines.push('  ... ' + (rows.length - 120) + ' more elements');
    } else {
      for (const block of [...(page.blocks || [])].sort((left, right) => left.z - right.z)) {
        lines.push(' ' + blockLine(block));
        if (block.type === 'html') {
          for (const row of htmlOutline(block.html || '').slice(0, 40)) {
            lines.push('   ' + '  '.repeat(Math.min(4, row.depth)) + '- <' + row.tag + '>' + (row.hcId ? ' #' + row.hcId : '') + (row.text ? ' ' + row.text : ''));
          }
        }
      }
      if (!(page.blocks || []).length) lines.push('- (empty canvas page)');
    }
    lines.push('');
  }
  if (doc.proposals.filter(proposal => proposal.status === 'pending').length) {
    lines.push('## Pending proposals');
    for (const proposal of doc.proposals.filter(item => item.status === 'pending')) {
      lines.push('- ' + proposal.id + ' by ' + proposal.actor + ': ' + proposal.intent + ' (' + proposal.ops.length + ' ops, base rev ' + proposal.baseRevision + ')');
      for (const feedback of proposal.feedback || []) lines.push('  - feedback from ' + feedback.actor + ': ' + feedback.text);
    }
  }
  const openAnnotations = (doc.annotations || []).filter(annotation => annotation.status === 'open');
  if (openAnnotations.length) {
    lines.push('## Open annotations');
    for (const annotation of openAnnotations) {
      const target = annotation.target.kind === 'selection'
        ? 'selection "' + annotation.target.text.slice(0, 120) + '"' + (annotation.target.pageName ? ' on ' + annotation.target.pageName : '')
        : annotation.target.kind === 'page' ? 'page ' + annotation.target.pageId + (annotation.target.pageName ? ' (' + annotation.target.pageName + ')' : '') : 'whole document';
      lines.push('- ' + annotation.id + ' [' + (annotation.kind === 'todo' ? 'todo' : 'note') + ' · ' + target + '] by ' + annotation.actor + ': ' + annotation.text);
    }
  }
  lines.push('Edit with: hcanvas apply <doc> --ops-file ops.json --base-revision ' + doc.revision + ' --actor <name>');
  return lines.join('\n');
}

function readHtmlFor(doc: HcDocument, pageId?: string, blockId?: string): { page: HcPage; block?: HcBlock; html: string } {
  const page = pageId ? doc.pages.find(item => item.id === pageId) : doc.pages[0];
  if (!page) throw new HcValidationError('Page not found: ' + (pageId || '(first)'));
  if (blockId) {
    const block = (page.blocks || []).find(item => item.id === blockId);
    if (!block) throw new HcValidationError('Block not found: ' + blockId);
    return { page, block, html: block.html || '' };
  }
  return { page, html: page.html || '' };
}

function contentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'text/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.woff2') return 'font/woff2';
  if (ext === '.woff') return 'font/woff';
  return 'application/octet-stream';
}

function escapeJsonForHtml(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function isLoopbackHostname(value: string): boolean {
  const host = value.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0:0:0:0:0:0:0:1';
}

function isWildcardListenHost(host: string): boolean {
  const value = host.trim().toLowerCase();
  return value === '' || value === '0.0.0.0' || value === '::' || value === '[::]';
}

function urlHost(host: string): string {
  const value = host.trim();
  if (value === '' || value === '0.0.0.0') return '127.0.0.1';
  if (value === '::' || value === '[::]') return '[::1]';
  return value.includes(':') && !value.startsWith('[') ? '[' + value + ']' : value;
}

/** Base URLs that can reach a server bound to host:port. First URL is loopback when wildcard-bound. */
export function hcanvasAccessUrls(host: string, port: number): string[] {
  const base = urlHost(host) + ':' + port + '/';
  const urls = ['http://' + base];
  if (!isWildcardListenHost(host)) return urls;
  const wantIpv6 = host.trim() === '::' || host.trim() === '[::]';
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.internal) continue;
      const ipv6 = entry.family === 'IPv6' || Number(entry.family) === 6;
      if (ipv6 !== wantIpv6) continue;
      if (ipv6 && entry.address.toLowerCase().startsWith('fe80:')) continue;
      urls.push('http://' + urlHost(entry.address) + ':' + port + '/');
    }
  }
  return [...new Set(urls)];
}

function hostnameFromHostHeader(hostHeader: string | undefined): string {
  const value = String(hostHeader || '').trim();
  if (!value) return '';
  try { return new URL('http://' + value).hostname.replace(/^\[|\]$/g, ''); }
  catch { return value.replace(/:\d+$/, '').replace(/^\[|\]$/g, ''); }
}

/** Whether GET / must carry the tokenized access URL/cookie for this bind host and Host header. */
export function hcanvasUiRequiresToken(bindHost: string, hostHeader?: string): boolean {
  if (!isLoopbackHostname(bindHost)) return true;
  const requestHost = hostnameFromHostHeader(hostHeader);
  return Boolean(requestHost) && !isLoopbackHostname(requestHost);
}

function cookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  for (const part of String(cookieHeader || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const raw = part.slice(separator + 1).trim();
    try { return decodeURIComponent(raw); } catch { return raw; }
  }
  return undefined;
}

function htmlEscape(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function remoteUiLoginPage(params: URLSearchParams, invalid: boolean, language: 'zh' | 'en'): string {
  const hidden: string[] = [];
  for (const [name, value] of params) {
    if (name === 'token') continue;
    hidden.push('<input type="hidden" name="' + htmlEscape(name) + '" value="' + htmlEscape(value) + '">');
  }
  const zh = language === 'zh';
  return '<!doctype html><html lang="' + (zh ? 'zh-CN' : 'en') + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hcanvas · remote access</title>' +
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f1efe9;color:#1d232e;font:15px/1.5 Inter,system-ui,sans-serif}main{width:min(420px,calc(100vw - 48px));background:#fff;border:1px solid #e4dfd4;border-radius:14px;padding:28px;box-shadow:0 16px 48px rgba(29,35,46,.12)}h1{margin:0 0 8px;font-size:20px}p{margin:8px 0;color:#6b6458}code{font-family:Consolas,monospace;background:#f6f3ec;border-radius:4px;padding:1px 4px}form{display:flex;gap:8px;margin-top:18px}input[type=password]{flex:1;min-width:0;padding:9px 10px;border:1px solid #cfc7b8;border-radius:8px;font:inherit}button{padding:9px 14px;border:0;border-radius:8px;background:#6d5bd0;color:#fff;font:inherit;cursor:pointer}.err{color:#b42318;margin-top:10px}small{display:block;margin-top:14px;color:#827b6e}</style></head><body><main>' +
    '<h1>Hcanvas · remote access</h1>' +
    '<p>' + (zh ? '这是由 hcanvas serve 提供的 Hcanvas 页面。请输入服务启动时输出的访问 token。' : 'This Hcanvas page is served by hcanvas serve. Enter the access token printed when the server started.') + '</p>' +
    (invalid ? '<div class="err">' + (zh ? 'token 无效，请重试。' : 'That token is not valid. Try again.') + '</div>' : '') +
    '<form method="get" action="' + htmlEscape(params.get('hub') === '1' ? '/?hub=1' : '/') + '">' + hidden.join('') + '<input type="password" name="token" autofocus autocomplete="off" placeholder="' + (zh ? '访问 token' : 'Access token') + '" aria-label="Access token"><button type="submit">' + (zh ? '打开' : 'Open') + '</button></form>' +
    '<small>' + (zh ? '也可以在浏览器打开 hcanvas serve 输出的完整 accessUrl（已含 ?token=...）。' : 'You can also open an accessUrl printed by hcanvas serve (it already includes ?token=...).') + '</small>' +
    '</main></body></html>';
}

export async function startHcanvasServer(options: HcServerOptions): Promise<HcServer> {
  const store = new HcStore(options.workspace);
  await store.init();
  const globalSkillsGuideStore = new HcStore(options.globalSkillsGuideRoot || path.join(hcanvasConfigDir(), 'skills-guide-global'), { createDemoDocument: false });
  await globalSkillsGuideStore.init();
  const storeForDocument = (docId: string): HcStore => docId === HCANVAS_SKILLS_GLOBAL_DOC_ID ? globalSkillsGuideStore : store;
  const audit = await HcanvasAuditStore.open({
    workspace: options.workspace,
    ...(options.runtimeConfigHome || process.env.VITEST ? { configHome: options.runtimeConfigHome || path.join(options.workspace, '.runtime-config') } : {}),
  });
  const files = new HcFileService(options.workspace);
  await files.init();
  const content = await createHcanvasContentService({ store, files });
  // Agent state has its own schema lifecycle. Sharing runtime.sqlite's
  // PRAGMA user_version with the audit store makes either migration reject the
  // other one; keep the two databases independent and migrate legacy rows once.
  const agentStorage = await HcanvasAgentStorage.open({
    filePath: path.join(path.dirname(audit.filePath), 'agent.sqlite'),
    legacyFilePath: audit.filePath,
  });
  const agentEngine = await createHcanvasAgentEngine({
    workspace: options.workspace, store, audit, storage: agentStorage, files, content,
    ...(options.agentProvider ? { provider: options.agentProvider, providerModel: options.agentProviderModel } : {}),
  });
  const agentTasks = new HcanvasAgentTaskService({ storage: agentStorage, engine: agentEngine, workspace: options.workspace, store });
  await agentTasks.recover();
  const assets = new HcAssetService(options.workspace);
  await assets.init();
  const jobs = new HcJobManager({ store, workspace: options.workspace });
  await jobs.start();
  const componentDrafts = new HcComponentDraftStore(options.workspace);
  await componentDrafts.init();
  const contentRoutes = await createContentRoutes({ store, files, content, json, readBody, componentDrafts });
  const gitRoutes = createHcGitRoutes({ workspace: options.workspace, json, readBody });
  const extensionHost = createExtensionHost({
    workspace: options.workspace,
    version: HCANVAS_VERSION,
    json,
    readBody,
    saveKernelOutput: async input => {
      const asset = await assets.save({ name: input.name, mime: input.mime, data: input.data });
      return { id: asset.id, url: '/api/assets/raw/' + assets.urlToken + '/' + asset.id, mime: asset.mime, size: asset.size };
    },
  });
  const idempotency = new Map<string, { fingerprint: string; doc: HcDocument; ops: HcOp[]; dryRun: boolean; changed: boolean; summary?: string }>();
  const agentRequests = new HcAgentRequestBroker();
  const integrationRoutes = createHcanvasIntegrationRoutes({
    workspace: options.workspace,
    version: HCANVAS_VERSION,
    store,
    componentDrafts,
    json,
    readBody,
  });
  const host = options.host || '127.0.0.1';
  const token = options.token || randomBytes(18).toString('hex');
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const staticCandidates = options.staticDir
    ? [options.staticDir]
    : [
        path.resolve(process.cwd(), 'dist/hcanvas'),
        path.resolve(moduleDir, '..', '..', 'hcanvas'),
        path.resolve(moduleDir, '..', '..', 'dist', 'hcanvas'),
      ];
  const staticDir = staticCandidates.find(candidate => existsSync(path.join(candidate, 'index.html'))) || staticCandidates[0]!;
  const indexPath = path.join(staticDir, 'index.html');
  const bootHtml = (html: string): string => {
    const boot = {
      token,
      workspace: options.workspace,
      syncHint: cloudSyncFolder(options.workspace),
      mode: 'standalone',
      version: HCANVAS_VERSION,
      language: readHcanvasLanguageSync(),
      appearance: normalizeHcanvasAppearance(readHcanvasSettingsSync().appearance),
      agentUiEnabled: process.env.HCANVAS_AGENT_UI === '1',
    };
    return html
      .replace('__HCANVAS_BOOT_JSON__', escapeJsonForHtml(boot))
      .replace('<html lang="en">', '<html lang="' + (boot.language === 'zh' ? 'zh-CN' : 'en') + '" data-hcanvas-theme="' + boot.appearance + '">');
  };
  const scanSkills = async () => {
    const workspace = await workspaceInfo(store.root);
    return scanHcanvasSkills({ workspace: store.root, projectRoot: workspace.project || store.root });
  };
  const ensureSkillsGuides = async (scan: Awaited<ReturnType<typeof scanSkills>>) => {
    const language = readHcanvasLanguageSync();
    const previousProject = await store.readSkillsGuideDoc();
    const legacyGlobal = previousProject ? legacyGlobalSkillsGuideCells(previousProject) : [];
    const globalResult = await globalSkillsGuideStore.ensureSkillsGuideDoc(() => {
      const generated = buildSkillsGuideDocument(scan, { language, scope: 'global' });
      const overview = skillsGuideCells(generated)[0]!;
      return legacyGlobal.length ? withSkillsGuideCells(generated, [overview, ...legacyGlobal]) : generated;
    }, HCANVAS_SKILLS_GLOBAL_DOC_ID);
    let globalDoc = globalResult.doc;
    if (!globalResult.created && legacyGlobal.length) {
      const existing = skillsGuideCells(globalDoc);
      const ids = new Set(existing.map(cell => cell.id));
      const sources = new Set(existing.map(cell => cell.source));
      const additions = legacyGlobal.filter(cell => !sources.has(cell.source)).map(cell => {
        let id = cell.id;
        while (ids.has(id)) id += '_migrated';
        ids.add(id);
        sources.add(cell.source);
        return { ...cell, id };
      });
      if (additions.length) {
        const next = withSkillsGuideCells(globalDoc, [...existing, ...additions]);
        globalDoc = (await globalSkillsGuideStore.applyOps(HCANVAS_SKILLS_GLOBAL_DOC_ID, {
          baseRevision: globalDoc.revision,
          actor: 'hcanvas',
          source: 'skills-guide-migration',
          ops: [{ op: 'update_page', pageId: next.pages[0]!.id, patch: { extension: next.pages[0]!.extension } }],
        })).doc;
      }
    }
    let projectResult = await store.ensureSkillsGuideDoc(() => buildSkillsGuideDocument(scan, { language, scope: 'project' }));
    if (previousProject && legacyGlobal.length) {
      const generated = buildSkillsGuideDocument(scan, { language, scope: 'project' });
      const next = withSkillsGuideCells(previousProject, projectCellsAfterSkillsGuideMigration(previousProject, skillsGuideCells(generated)[0]!));
      const projectDoc = (await store.applyOps(HCANVAS_SKILLS_DOC_ID, {
        baseRevision: previousProject.revision,
        actor: 'hcanvas',
        source: 'skills-guide-migration',
        ops: [{ op: 'update_page', pageId: next.pages[0]!.id, patch: { name: generated.pages[0]!.name, extension: next.pages[0]!.extension } }],
      })).doc;
      projectResult = { ...projectResult, doc: projectDoc };
      const legacyTitle = previousProject.title === skillsGuideTitle('zh') || previousProject.title === skillsGuideTitle('en');
      if (legacyTitle && projectDoc.title !== generated.title) {
        projectResult = { ...projectResult, doc: await store.updateTitle(HCANVAS_SKILLS_DOC_ID, generated.title, 'skills-guide-migration') };
      }
    }
    return { projectDoc: projectResult.doc, globalDoc, language };
  };
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://' + host);
      const pathname = decodeURIComponent(url.pathname);
      if (pathname.startsWith('/api/')) {
        const provided = req.headers['x-hcanvas-token'] || url.searchParams.get('token');
        const cookie = String(req.headers.cookie || '');
        const cookieToken = cookie.split(';').map(part => part.trim()).find(part => part.startsWith('hc_files_token='))?.slice('hc_files_token='.length);
        const rawPathToken = pathname.match(/^\/api\/files\/raw\/root_[A-Za-z0-9]+\/([^/]+)\//)?.[1];
        const rawAssetPathToken = pathname.match(/^\/api\/assets\/raw\/([^/]+)\//)?.[1];
        const isViewerInstancePath = /^\/api\/extension-views\/[^/]+\/(entry|assets)(?:\/|$)/.test(pathname);
        if (provided !== token && rawPathToken !== token && rawAssetPathToken !== assets.urlToken && !(pathname.startsWith('/api/files/raw/') && cookieToken === token) && !(pathname.startsWith('/api/assets/raw/') && cookieToken === assets.urlToken) && !isViewerInstancePath) {
          rejectHcanvasHttpAudit({ req, store: audit, workspace: options.workspace, url });
          json(res, 401, { error: 'Unauthorized' });
          return;
        }
        beginHcanvasHttpAudit({ req, res, store: audit, workspace: options.workspace, url });
      }
      if (pathname === '/' || pathname === '/index.html') {
        // Local loopback access keeps the historical zero-friction flow. A
        // wildcard/LAN bind or a reverse-proxy Host requires the tokenized
        // access URL (or the cookie it sets), because boot HTML embeds the API token.
        const gateUi = hcanvasUiRequiresToken(host, req.headers.host);
        if (gateUi) {
          const queryToken = url.searchParams.get('token');
          const cookieToken = cookieValue(req.headers.cookie, 'hc_ui_token');
          if (queryToken !== null) {
            if (queryToken !== token) {
              text(res, 401, remoteUiLoginPage(url.searchParams, true, readHcanvasLanguageSync()), 'text/html; charset=utf-8');
              return;
            }
            const cleaned = new URLSearchParams(url.searchParams);
            cleaned.delete('token');
            const location = pathname + (cleaned.toString() ? '?' + cleaned.toString() : '');
            res.writeHead(302, {
              location,
              'set-cookie': 'hc_ui_token=' + encodeURIComponent(token) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800',
              'cache-control': 'no-store',
            });
            res.end();
            return;
          }
          if (cookieToken !== token) {
            text(res, 401, remoteUiLoginPage(url.searchParams, false, readHcanvasLanguageSync()), 'text/html; charset=utf-8');
            return;
          }
        }
        let html: string;
        try {
          html = await readFile(indexPath, 'utf8');
        } catch {
          text(res, 503, 'Hadamard Canvas UI is not built. Run: npm run build:hcanvas');
          return;
        }
        text(res, 200, bootHtml(html), 'text/html; charset=utf-8');
        return;
      }
      if (pathname.startsWith('/assets/')) {
        const relative = pathname.slice('/assets/'.length);
        const filePath = path.resolve(staticDir, 'assets', relative);
        if (!filePath.startsWith(path.resolve(staticDir, 'assets') + path.sep)) {
          json(res, 403, { error: 'Forbidden' });
          return;
        }
        try {
          const info = await stat(filePath);
          if (!info.isFile()) throw new Error('not a file');
          res.writeHead(200, { 'content-type': contentType(filePath), 'cache-control': 'no-cache' });
          createReadStream(filePath).pipe(res);
        } catch {
          json(res, 404, { error: 'Asset not found' });
        }
        return;
      }
      if (pathname === '/api/files/roots' && req.method === 'GET') {
        json(res, 200, { ok: true, roots: files.listRoots() });
        return;
      }
      if (pathname === '/api/files/roots' && req.method === 'POST') {
        const body = await readBody(req);
        const root = await files.addRoot(String(body.path || ''));
        json(res, 201, { ok: true, root });
        return;
      }
      const rootMatch = pathname.match(/^\/api\/files\/roots\/(root_[A-Za-z0-9]+)$/);
      if (rootMatch && req.method === 'DELETE') {
        await files.removeRoot(rootMatch[1]!);
        json(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/files/list' && req.method === 'GET') {
        const rootId = url.searchParams.get('root') || '';
        const relative = url.searchParams.get('path') || '';
        json(res, 200, { ok: true, entries: await files.list(rootId, relative) });
        return;
      }
      if (pathname === '/api/files/stat' && req.method === 'GET') { json(res, 200, { ok: true, ...await files.stat(url.searchParams.get('root') || '', url.searchParams.get('path') || '') }); return; }
      if (pathname === '/api/files/read' && req.method === 'GET') {
        const rootId = url.searchParams.get('root') || '';
        const relative = url.searchParams.get('path') || '';
        json(res, 200, { ok: true, file: await files.read(rootId, relative) });
        return;
      }
      if (pathname === '/api/files/write' && req.method === 'POST') {
        // The inline edit limit is 4 MB of UTF-8; JSON escaping needs headroom.
        const body = await readBody(req, 16 * 1024 * 1024);
        const expectedHash = typeof body.expectedHash === 'string' ? body.expectedHash : undefined;
        const expectedMtime = typeof body.expectedMtime === 'number' && Number.isFinite(body.expectedMtime) ? body.expectedMtime : undefined;
        const written = await files.write(String(body.root || ''), String(body.path || ''), String(body.content ?? ''), {
          ...(expectedHash === undefined ? {} : { expectedHash }),
          ...(expectedMtime === undefined ? {} : { expectedMtime }),
        });
        json(res, 200, { ok: true, file: written });
        return;
      }
      if (pathname === '/api/files/create' && req.method === 'POST') {
        const body = await readBody(req);
        await files.create(String(body.root || ''), String(body.path || ''), body.kind === 'directory' ? 'directory' : 'file');
        json(res, 201, { ok: true });
        return;
      }
      if (pathname === '/api/files/rename' && req.method === 'POST') {
        const body = await readBody(req);
        await files.renameEntry(String(body.root || ''), String(body.path || ''), String(body.name || ''));
        json(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/files/delete' && req.method === 'POST') {
        const body = await readBody(req);
        await files.deleteEntry(String(body.root || ''), String(body.path || ''));
        json(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/files/search' && req.method === 'GET') {
        json(res, 200, { ok: true, results: await files.searchAll(url.searchParams.get('q') || '') });
        return;
      }
      if (pathname === '/api/assets' && req.method === 'GET') {
        json(res, 200, { ok: true, assets: assets.list().map(asset => ({ ...asset, url: '/api/assets/raw/' + assets.urlToken + '/' + asset.id })) });
        return;
      }
      if (pathname === '/api/assets' && req.method === 'POST') {
        const body = await readBody(req, 48 * 1024 * 1024);
        const data = Buffer.from(String(body.data || ''), 'base64');
        const asset = await assets.save({ name: String(body.name || 'asset'), mime: typeof body.mime === 'string' ? body.mime : undefined, data });
        json(res, 201, { ok: true, asset: { ...asset, url: '/api/assets/raw/' + assets.urlToken + '/' + asset.id } });
        return;
      }
      const assetDuplicateMatch = pathname.match(/^\/api\/assets\/(asset_[A-Za-z0-9]+)\/duplicate$/);
      if (assetDuplicateMatch && req.method === 'POST') {
        const asset = await assets.duplicate(assetDuplicateMatch[1]!);
        json(res, 201, { ok: true, asset: { ...asset, url: '/api/assets/raw/' + assets.urlToken + '/' + asset.id } });
        return;
      }
      const assetMatch = pathname.match(/^\/api\/assets\/(asset_[A-Za-z0-9]+)$/);
      if (assetMatch && req.method === 'DELETE') {
        await assets.remove(assetMatch[1]!);
        json(res, 200, { ok: true });
        return;
      }
      const rawAssetMatch = pathname.match(/^\/api\/assets\/raw\/([^/]+)\/(asset_[A-Za-z0-9]+)$/);
      if (rawAssetMatch && req.method === 'GET') {
        if (rawAssetMatch[1] !== assets.urlToken) throw new HcNotFoundError('Asset not found');
        const served = await assets.serve(rawAssetMatch[2]!);
        res.writeHead(200, {
          'content-type': served.type,
          'content-length': served.size,
          'cache-control': 'public, max-age=31536000, immutable',
        });
        served.stream.pipe(res);
        return;
      }
      if (pathname === '/api/files/pdf-preview' && req.method === 'GET') {
        const rootId = url.searchParams.get('root') || '';
        const filePath = url.searchParams.get('path') || '';
        const preview = await files.pdfPreview(rootId, filePath);
        json(res, 200, {
          ok: true,
          pages: preview.pages.map(page => ({
            ...page,
            url: '/api/files/pdf-page?root=' + encodeURIComponent(rootId) + '&path=' + encodeURIComponent(filePath) + '&page=' + page.page + '&token=' + encodeURIComponent(token),
          })),
        });
        return;
      }
      if (pathname === '/api/files/pdf-page' && req.method === 'GET') {
        const rootId = url.searchParams.get('root') || '';
        const filePath = url.searchParams.get('path') || '';
        const page = Number(url.searchParams.get('page') || '1');
        const served = await files.pdfPage(rootId, filePath, page);
        res.writeHead(200, { 'content-type': served.type, 'content-length': served.size, 'cache-control': 'public, max-age=3600' });
        served.stream.pipe(res);
        return;
      }
      const rawMatch = pathname.match(/^\/api\/files\/raw\/(root_[A-Za-z0-9]+)\/([^/]+)\/(.+)$/);
      if (rawMatch && rawMatch[2] === token && req.method === 'GET') {
        const served = url.searchParams.get('office') === '1'
          ? await files.officePreviewPdf(rawMatch[1]!, rawMatch[3]!)
          : await files.serve(rawMatch[1]!, rawMatch[3]!);
        res.writeHead(200, {
          'content-type': served.type,
          'content-length': served.size,
          'cache-control': 'no-store',
          'set-cookie': 'hc_files_token=' + token + '; Path=/api/files/raw/; SameSite=Strict',
        });
        served.stream.pipe(res);
        return;
      }
      if (pathname === '/api/health') {
        json(res, 200, { ok: true, workspace: options.workspace, version: HCANVAS_VERSION });
        return;
      }
      if (await integrationRoutes.handle(req, res, pathname)) return;
      if (pathname === '/api/state' && req.method === 'GET') {
        const context = await store.getContext(typeof url.searchParams.get('session') === 'string' ? url.searchParams.get('session')! : undefined);
        json(res, 200, { ok: true, ...context });
        return;
      }
      if (await handleHcSkillFilesRoute(req, res, pathname, url, scanSkills)) return;
      if (pathname === '/api/skills' && req.method === 'GET') {
        const scan = await scanSkills();
        const guides = await ensureSkillsGuides(scan);
        const documents = {
          global: buildSkillsGuidePayload(scan, guides.globalDoc, guides.language, 'global'),
          project: buildSkillsGuidePayload(scan, guides.projectDoc, guides.language, 'project'),
        };
        json(res, 200, {
          ok: true,
          scannedAt: scan.scannedAt,
          workspace: store.root,
          projectRoot: scan.projectRoot,
          roots: scan.roots,
          counts: scan.counts,
          duplicates: scan.duplicates,
          diagnostics: scan.diagnostics,
          skills: scan.skills,
          document: documents.project.document,
          coverage: documents.project.coverage,
          documents,
        });
        return;
      }
      if (pathname === '/api/skills/guide' && req.method === 'GET') {
        const scan = await scanSkills();
        const guides = await ensureSkillsGuides(scan);
        const documents = {
          global: buildSkillsGuidePayload(scan, guides.globalDoc, guides.language, 'global'),
          project: buildSkillsGuidePayload(scan, guides.projectDoc, guides.language, 'project'),
        };
        json(res, 200, { ...documents.project, documents });
        return;
      }
      if (pathname === '/api/docs' && req.method === 'GET') {
        json(res, 200, { ok: true, docs: await store.listDocs() });
        return;
      }
      if (pathname === '/api/docs' && req.method === 'POST') {
        const body = await readBody(req);
        const preset = body.preset as HcPagePreset | undefined;
        const doc = await store.createDoc({
          title: typeof body.title === 'string' ? body.title : undefined,
          preset: preset && Number.isFinite(preset.width) && Number.isFinite(preset.height)
            ? {
                ...preset,
                id: typeof preset.id === 'string' && preset.id ? preset.id : 'custom',
                title: preset.title || 'Custom',
                width: preset.width,
                height: preset.height,
                background: preset.background || '#ffffff',
              }
            : undefined,
        });
        json(res, 201, { ok: true, doc });
        return;
      }
      const docDuplicateMatch = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/duplicate$/);
      if (docDuplicateMatch && req.method === 'POST') {
        const doc = await storeForDocument(docDuplicateMatch[1]!).duplicateDoc(docDuplicateMatch[1]!);
        json(res, 201, { ok: true, doc });
        return;
      }
      let match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)$/);
      if (match) {
        const docId = match[1]!;
        if (req.method === 'GET') {
          json(res, 200, { ok: true, doc: await storeForDocument(docId).readDoc(docId) });
          return;
        }
        if (req.method === 'DELETE') {
          await storeForDocument(docId).deleteDoc(docId);
          json(res, 200, { ok: true });
          return;
        }
        if (req.method === 'PATCH') {
          const body = await readBody(req);
          if (typeof body.title !== 'string') throw new HcValidationError('title is required');
          json(res, 200, { ok: true, doc: await storeForDocument(docId).updateTitle(docId, body.title, typeof body.source === 'string' ? body.source : undefined) });
          return;
        }

      }
      const notesMatch = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/notes$/);
      if (notesMatch && req.method === 'PATCH') {
        const docId = notesMatch[1]!;
        const body = await readBody(req);
        if (typeof body.notes !== 'string') throw new HcValidationError('notes is required');
        json(res, 200, { ok: true, doc: await storeForDocument(docId).updateNotes(docId, body.notes, typeof body.source === 'string' ? body.source : undefined) });
        return;
      }
      const revisionsMatch = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/revisions$/);
      if (revisionsMatch && req.method === 'GET') {
        json(res, 200, { ok: true, revisions: await storeForDocument(revisionsMatch[1]!).listRevisions(revisionsMatch[1]!) });
        return;
      }
      const revisionMatch = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/revisions\/(\d+)$/);
      if (revisionMatch && req.method === 'GET') {
        json(res, 200, { ok: true, doc: await storeForDocument(revisionMatch[1]!).readRevision(revisionMatch[1]!, Number(revisionMatch[2])) });
        return;
      }
      const restoreMatch = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/restore$/);
      if (restoreMatch && req.method === 'POST') {
        const body = await readBody(req);
        const revision = Number(body.revision);
        if (!Number.isInteger(revision) || revision < 0) throw new HcValidationError('revision is required');
        const doc = await storeForDocument(restoreMatch[1]!).restoreRevision(restoreMatch[1]!, revision, {
          baseRevision: Number.isFinite(Number(body.baseRevision)) ? Number(body.baseRevision) : undefined,
          actor: typeof body.actor === 'string' ? body.actor : 'human',
        });
        json(res, 200, { ok: true, doc });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/read$/);
      if (match && req.method === 'GET') {
        const doc = await storeForDocument(match[1]!).readDoc(match[1]!);
        const format = url.searchParams.get('format') || 'outline';
        const pageId = url.searchParams.get('pageId') || undefined;
        const blockId = url.searchParams.get('blockId') || undefined;
        const limit = url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined;
        if (format === 'layout') {
          json(res, 200, buildLayoutRead(doc, { pageId, limit }));
          return;
        }
        if (format === 'lint') {
          json(res, 200, buildLintReport(doc, { pageId, limit }));
          return;
        }
        if (format === 'outline' || format === 'markdown') {
          json(res, 200, { ok: true, format, content: outlineDocument(doc, pageId), docId: doc.id, revision: doc.revision });
          return;
        }
        if (format === 'html') {
          const html = readHtmlFor(doc, pageId, blockId);
          json(res, 200, { ok: true, format, ...html, docId: doc.id, revision: doc.revision });
          return;
        }
        if (format === 'page') {
          const page = pageId ? doc.pages.find(item => item.id === pageId) : doc.pages[0];
          if (!page) throw new HcValidationError('Page not found');
          json(res, 200, { ok: true, format, page, docId: doc.id, revision: doc.revision });
          return;
        }
        if (format === 'json') {
          json(res, 200, { ok: true, format, doc });
          return;
        }
        throw new HcValidationError('Unknown format: ' + format);
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/apply$/);
      if (match && req.method === 'POST') {
        const docId = match[1]!;
        const body = await readBody(req);
        const ops = Array.isArray(body.ops) ? body.ops as HcOp[] : [];
        const dryRun = body.dryRun === true;
        const summary = typeof body.summary === 'string' ? body.summary : undefined;
        const basePageTokens = body.basePageTokens && typeof body.basePageTokens === 'object' && !Array.isArray(body.basePageTokens)
          ? Object.fromEntries(Object.entries(body.basePageTokens as Record<string, unknown>).filter((entry): entry is [string, string] => Boolean(entry[0]) && typeof entry[1] === 'string'))
          : undefined;
        const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '';
        const compact = body.compact === true || url.searchParams.get('compact') === '1';
        const fingerprint = JSON.stringify({ baseRevision: body.baseRevision, basePageTokens, ops, dryRun, summary });
        const cacheKey = idempotencyKey ? docId + ':' + idempotencyKey : '';
        if (cacheKey) {
          const cached = idempotency.get(cacheKey);
          if (cached) {
            if (cached.fingerprint !== fingerprint) {
              json(res, 409, {
                error: 'Idempotency key was reused with a different request',
                code: 'idempotency_conflict',
                hint: 'Use a new idempotency key for a different payload, or retry the original request.',
              });
              return;
            }
            const replay = compact
              ? compactApplyResult(cached.doc, cached.ops, { dryRun: cached.dryRun, summary: cached.summary })
              : { ok: true, doc: cached.doc, dryRun: cached.dryRun, changed: cached.changed, revision: cached.doc.revision };
            json(res, 200, { ...replay, idempotent: true });
            return;
          }
        }
        const result = await storeForDocument(docId).applyOps(docId, {
          baseRevision: typeof body.baseRevision === 'number' ? body.baseRevision : undefined,
          basePageTokens,
          actor: typeof body.actor === 'string' ? body.actor : 'cli',
          ops,
          dryRun,
          summary,
          source: typeof body.source === 'string' ? body.source : undefined,
        });
        if (cacheKey && !dryRun) {
          idempotency.set(cacheKey, { fingerprint, doc: result.doc, ops, dryRun: false, changed: result.changed, summary });
          while (idempotency.size > 200) {
            const oldest = idempotency.keys().next().value;
            if (oldest === undefined) break;
            idempotency.delete(oldest);
          }
        }
        const response = compact
          ? compactApplyResult(result.doc, ops, { dryRun: result.dryRun, summary })
          : { ok: true, doc: result.doc, dryRun: result.dryRun, changed: result.changed, revision: result.doc.revision };
        json(res, 200, response);
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/annotations$/);
      if (match) {
        const docId = match[1]!;
        if (req.method === 'GET') {
          json(res, 200, { ok: true, annotations: await storeForDocument(docId).listAnnotations(docId) });
          return;
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          const result = await storeForDocument(docId).addAnnotation(docId, {
            text: String(body.text || ''),
            actor: typeof body.actor === 'string' ? body.actor : 'human',
            pageId: typeof body.pageId === 'string' && body.pageId ? body.pageId : undefined,
            kind: body.kind === 'todo' ? 'todo' : 'note',
            selectionText: typeof body.selectionText === 'string' ? body.selectionText : undefined,
            hcId: typeof body.hcId === 'string' ? body.hcId : undefined,
          });
          json(res, 201, { ok: true, ...result });
          return;
        }
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/annotations\/(annotation_[A-Za-z0-9]+)\/resolve$/);
      if (match && req.method === 'POST') {
        const body = await readBody(req);
        const result = await storeForDocument(match[1]!).resolveAnnotation(match[1]!, match[2]!, body.resolved !== false, typeof body.actor === 'string' ? body.actor : 'human');
        json(res, 200, { ok: true, ...result });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/annotations\/(annotation_[A-Za-z0-9]+)$/);
      if (match && req.method === 'PATCH') {
        const body = await readBody(req);
        if (body.kind !== undefined && body.kind !== 'note' && body.kind !== 'todo') throw new HcValidationError('kind must be note or todo');
        const result = await storeForDocument(match[1]!).updateAnnotation(match[1]!, match[2]!, {
          text: typeof body.text === 'string' ? body.text : undefined,
          kind: body.kind === 'note' || body.kind === 'todo' ? body.kind : undefined,
          actor: typeof body.actor === 'string' ? body.actor : 'human',
        });
        json(res, 200, { ok: true, ...result });
        return;
      }
      if (match && req.method === 'DELETE') {
        json(res, 200, { ok: true, ...await storeForDocument(match[1]!).deleteAnnotation(match[1]!, match[2]!) });
        return;
      }
      if (pathname === '/api/jobs') {
        if (req.method === 'GET') {
          json(res, 200, { ok: true, jobs: jobs.list(), history: jobs.history(url.searchParams.get('jobId') || undefined) });
          return;
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          const target = body.target as { docId?: unknown; pageId?: unknown; mode?: unknown } | undefined;
          if (!target || typeof target.docId !== 'string' || typeof target.pageId !== 'string') throw new HcValidationError('target.docId and target.pageId are required');
          const job = await jobs.create({
            name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : 'HTTP job',
            url: String(body.url || ''),
            format: body.format === 'json' ? 'json' : 'text',
            ...(typeof body.jsonPath === 'string' && body.jsonPath.trim() ? { jsonPath: body.jsonPath.trim() } : {}),
            intervalSeconds: Number(body.intervalSeconds) || 60,
            allowPrivate: body.allowPrivate === true,
            enabled: body.enabled !== false,
            target: { docId: target.docId, pageId: target.pageId, mode: target.mode === 'replace' ? 'replace' : 'append' },
          });
          json(res, 201, { ok: true, job });
          return;
        }
      }
      const jobRunMatch = pathname.match(new RegExp('^/api/jobs/(job_[A-Za-z0-9]+)/run$'));
      if (jobRunMatch && req.method === 'POST') {
        json(res, 200, { ok: true, run: await jobs.runNow(jobRunMatch[1]!) });
        return;
      }
      const jobToggleMatch = pathname.match(new RegExp('^/api/jobs/(job_[A-Za-z0-9]+)/toggle$'));
      if (jobToggleMatch && req.method === 'POST') {
        const body = await readBody(req);
        json(res, 200, { ok: true, job: await jobs.setEnabled(jobToggleMatch[1]!, body.enabled !== false) });
        return;
      }
      const jobDeleteMatch = pathname.match(new RegExp('^/api/jobs/(job_[A-Za-z0-9]+)$'));
      if (jobDeleteMatch && req.method === 'DELETE') {
        await jobs.remove(jobDeleteMatch[1]!);
        json(res, 200, { ok: true });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/proposals$/);
      if (match) {
        const docId = match[1]!;
        if (req.method === 'GET') {
          const doc = await storeForDocument(docId).readDoc(docId);
          json(res, 200, { ok: true, proposals: doc.proposals });
          return;
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          const proposal = await storeForDocument(docId).createProposal(docId, {
            baseRevision: Number(body.baseRevision),
            actor: typeof body.actor === 'string' ? body.actor : 'agent',
            intent: typeof body.intent === 'string' ? body.intent : 'Agent proposal',
            ops: Array.isArray(body.ops) ? body.ops as never[] : [],
          });
          json(res, 201, { ok: true, proposal });
          return;
        }
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/proposals\/(proposal_[A-Za-z0-9]+)\/preview$/);
      if (match && req.method === 'GET') {
        const result = await storeForDocument(match[1]!).previewProposal(match[1]!, match[2]!);
        json(res, 200, { ok: true, ...result });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/proposals\/(proposal_[A-Za-z0-9]+)\/feedback$/);
      if (match && req.method === 'POST') {
        const body = await readBody(req);
        const result = await storeForDocument(match[1]!).addProposalFeedback(match[1]!, match[2]!, String(body.text || ''), typeof body.actor === 'string' ? body.actor : 'human');
        json(res, 200, { ok: true, ...result });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/proposals\/(proposal_[A-Za-z0-9]+)\/accept$/);
      if (match && req.method === 'POST') {
        const body = await readBody(req);
        const result = await storeForDocument(match[1]!).resolveProposal(match[1]!, match[2]!, 'accept', typeof body.actor === 'string' ? body.actor : 'human');
        json(res, result.conflict ? 409 : 200, { ok: !result.conflict, doc: result.doc, proposal: result.proposal, conflict: result.conflict });
        return;
      }
      match = pathname.match(/^\/api\/docs\/(doc_[A-Za-z0-9]+)\/proposals\/(proposal_[A-Za-z0-9]+)\/reject$/);
      if (match && req.method === 'POST') {
        const body = await readBody(req);
        const result = await storeForDocument(match[1]!).resolveProposal(match[1]!, match[2]!, 'reject', typeof body.actor === 'string' ? body.actor : 'human');
        json(res, 200, { ok: true, doc: result.doc, proposal: result.proposal });
        return;
      }
      if (pathname === '/api/context' && req.method === 'GET') {
        const session = url.searchParams.get('session') || undefined;
        const context = await store.getContext(session);
        if (url.searchParams.get('brief') === '1' || url.searchParams.get('brief') === 'true') {
          const docs = Array.isArray(context.docs)
            ? (context.docs as Array<{ updatedAt?: string }>).slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, 5)
            : [];
          json(res, 200, { ok: true, brief: true, workspace: context.workspace, active: context.active, session: context.session, sessions: context.sessions, docs });
          return;
        }
        json(res, 200, { ok: true, ...context });
        return;
      }
      if (pathname === '/api/context/activate' && req.method === 'POST') {
        const body = await readBody(req);
        const active = await store.activate({
          docId: typeof body.docId === 'string' ? body.docId : undefined,
          pageId: typeof body.pageId === 'string' ? body.pageId : undefined,
          blockId: typeof body.blockId === 'string' ? body.blockId : undefined,
          actor: typeof body.actor === 'string' ? body.actor : 'human',
          sessionId: typeof body.sessionId === 'string' ? body.sessionId : undefined,
        });
        json(res, 200, { ok: true, active });
        return;
      }
      if (await contentRoutes(pathname, req, url, res)) return;
      if (pathname === '/api/settings' && req.method === 'GET') {
        const settings = await readHcanvasSettings();
        json(res, 200, { ok: true, settings, configPath: hcanvasSettingsPath() });
        return;
      }
      if (pathname === '/api/settings' && (req.method === 'POST' || req.method === 'PUT')) {
        const body = await readBody(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HcValidationError('Settings payload must be an object');
        const settings = await updateHcanvasSettings({
          ...(body.language === 'zh' || body.language === 'en' ? { language: body.language } : {}),
          ...(isHcanvasAppearance(body.appearance) ? { appearance: body.appearance } : {}),
          ...(body.runtimes && typeof body.runtimes === 'object' && !Array.isArray(body.runtimes) ? { runtimes: body.runtimes } : {}),
          ...(body.notebook && typeof body.notebook === 'object' && !Array.isArray(body.notebook) ? { notebook: body.notebook } : {}),
          ...(body.updates && typeof body.updates === 'object' && !Array.isArray(body.updates) ? { updates: body.updates } : {}),
        } as Parameters<typeof updateHcanvasSettings>[0]);
        store.emit({ type: 'settings.changed', settings });
        json(res, 200, { ok: true, settings, configPath: hcanvasSettingsPath() });
        return;
      }
      if (pathname === '/api/runtimes' && req.method === 'GET') {
        const settings = await readHcanvasSettings();
        json(res, 200, { ok: true, runtimes: detectAllRuntimes(settings) });
        return;
      }
      if ((pathname === '/api/runtimes/test' || pathname === '/api/runtimes/detect') && req.method === 'POST') {
        const body = await readBody(req);
        const kind = body.kind;
        if (kind !== 'python' && kind !== 'octave' && kind !== 'cpp') throw new HcValidationError('kind must be python, octave or cpp');
        const settings = await readHcanvasSettings();
        const pathOverride = typeof body.path === 'string' ? body.path.trim() : '';
        const probe = pathOverride ? probeRuntime(kind, pathOverride, 'configured') : detectRuntime(kind, settings);
        json(res, 200, { ok: true, runtime: probe });
        return;
      }
      if (pathname === '/api/settings/language' && req.method === 'POST') {
        const body = await readBody(req);
        const language = await writeHcanvasLanguage(body.language === 'zh' ? 'zh' : 'en');
        json(res, 200, { ok: true, language });
        return;
      }
      if (pathname === '/api/workspace' && req.method === 'GET') {
        json(res, 200, { ok: true, ...(await workspaceInfo(store.root)) });
        return;
      }
      if (pathname === '/api/projects' && req.method === 'GET') {
        const workspace = await workspaceInfo(store.root);
        json(res, 200, { ok: true, current: { workspace: workspace.workspace, project: workspace.project }, projects: await listProjects() });
        return;
      }
      if (pathname === '/api/projects/favorite' && req.method === 'POST') {
        const body = await readBody(req);
        if (typeof body.projectPath !== 'string' || typeof body.favorite !== 'boolean') throw new HcValidationError('projectPath and favorite are required');
        const project = await setProjectFavorite(body.projectPath, body.favorite);
        json(res, 200, { ok: true, project });
        return;
      }
      if (pathname === '/api/projects/reveal' && req.method === 'POST') {
        const body = await readBody(req);
        const workspace = await workspaceInfo(store.root);
        const projects = await listProjects();
        const documentsDir = path.join(workspace.workspace, 'docs');
        const allowed = new Set<string>();
        for (const value of [workspace.project, workspace.workspace, documentsDir, ...projects.flatMap(project => [project.projectPath, project.workspacePath])]) {
          if (value) allowed.add(path.resolve(value));
        }
        const kind = String(body.kind || 'project');
        const defaultTarget = kind === 'documents' ? documentsDir : kind === 'workspace' ? workspace.workspace : workspace.project || workspace.workspace;
        const requested = String(body.projectPath || body.path || defaultTarget);
        const target = path.resolve(requested);
        if (!allowed.has(target)) { json(res, 403, { error: 'Only registered project folders can be opened' }); return; }
        try {
          const info = await stat(target);
          if (!info.isDirectory()) throw new HcValidationError('Not a folder: ' + target);
          await openFolderInFileManager(target);
          json(res, 200, { ok: true, path: target });
        } catch (error) {
          if (error instanceof HcValidationError) throw error;
          throw new HcNotFoundError('Folder not found: ' + target);
        }
        return;
      }
      if (handleHcanvasAuditRoutes({ pathname, req, url, res, audit, json })) return;
      if (await gitRoutes(pathname, req, url, res)) return;
      if (await handleHcanvasAgentProviderRoutes(pathname, req, res, { json, readBody })) return;
      if (await handleHcanvasAgentRoutes(pathname, req, res, { store, service: agentTasks, engine: agentEngine, json, readBody })) return;
      if (pathname === '/api/masters' && req.method === 'GET') {
        json(res, 200, { ok: true, masters: await store.listMasters() });
        return;
      }
      if (pathname === '/api/masters' && req.method === 'POST') {
        const body = await readBody(req);
        const master = await store.saveMaster({
          docId: String(body.docId || ''),
          pageId: String(body.pageId || ''),
          name: typeof body.name === 'string' ? body.name : undefined,
        });
        json(res, 201, { ok: true, master });
        return;
      }
      let masterMatch = pathname.match(/^\/api\/masters\/(master_[A-Za-z0-9]+)\/pages$/);
      if (masterMatch && req.method === 'POST') {
        const body = await readBody(req);
        const result = await store.addPageFromMaster(String(body.docId || ''), masterMatch[1]!, {
          baseRevision: Number.isFinite(Number(body.baseRevision)) ? Number(body.baseRevision) : undefined,
          actor: typeof body.actor === 'string' ? body.actor : 'human',
          name: typeof body.name === 'string' ? body.name : undefined,
        });
        json(res, 201, { ok: true, doc: result.doc, page: result.page });
        return;
      }
      masterMatch = pathname.match(/^\/api\/masters\/(master_[A-Za-z0-9]+)$/);
      if (masterMatch && req.method === 'DELETE') {
        await store.deleteMaster(masterMatch[1]!);
        json(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/sessions' && req.method === 'GET') {
        json(res, 200, { ok: true, sessions: await store.listSessions() });
        return;
      }
      if (pathname === '/api/sessions' && req.method === 'POST') {
        const body = await readBody(req);
        const session = await store.createSession(String(body.docId), String(body.actor || 'agent'));
        json(res, 201, { ok: true, session });
        return;
      }
      let sessionMatch = pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9]+)\/heartbeat$/);
      if (sessionMatch && req.method === 'POST') {
        const body = await readBody(req);
        const session = await store.touchSession(sessionMatch[1]!, {
          docId: typeof body.docId === 'string' ? body.docId : undefined,
          pageId: typeof body.pageId === 'string' ? body.pageId : undefined,
          selection: Array.isArray(body.selection) ? body.selection as string[] : undefined,
          actor: typeof body.actor === 'string' ? body.actor : undefined,
        });
        json(res, 200, { ok: true, session });
        return;
      }
      sessionMatch = pathname.match(/^\/api\/sessions\/(session_[A-Za-z0-9]+)$/);
      if (sessionMatch && req.method === 'DELETE') {
        await store.deleteSession(sessionMatch[1]!);
        json(res, 200, { ok: true });
        return;
      }
      if (pathname === '/api/resolve' && req.method === 'GET') {
        const query = url.searchParams.get('q') || '';
        json(res, 200, { ok: true, ...(await store.resolve(query)) });
        return;
      }
      if (pathname === '/api/plugins' && req.method === 'GET') {
        const discovery = await discoverPlugins(options.workspace);
        json(res, 200, { ok: true, plugins: discovery.plugins, errors: discovery.errors });
        return;
      }
      if (pathname === '/api/plugins/source' && req.method === 'GET') {
        const id = url.searchParams.get('id') || '';
        if (!id) throw new HcValidationError('id is required');
        const source = await readPluginSource(options.workspace, id);
        json(res, 200, { ok: true, source });
        return;
      }
      if (pathname === '/api/plugins/validate' && req.method === 'POST') {
        const body = await readBody(req);
        const manifest = validatePluginManifest(body.manifest);
        json(res, 200, { ok: true, manifest });
        return;
      }
      if (pathname === '/api/plugins/gallery' && req.method === 'GET') {
        json(res, 200, { ok: true, samples: listGallerySamples() });
        return;
      }
      if (pathname === '/api/plugins/scaffold' && req.method === 'POST') {
        const body = await readBody(req);
        const scaffold = await createPluginScaffold(options.workspace, body.kind === 'page' ? 'page' : 'block');
        json(res, 201, { ok: true, ...scaffold });
        return;
      }
      if (pathname === '/api/plugins/install' && req.method === 'POST') {
        const body = await readBody(req);
        const result = await installPluginManifest(options.workspace, body.manifest, body.overwrite === true);
        json(res, 201, { ok: true, plugin: result.plugin, discovery: result.discovery });
        return;
      }
      if (pathname === '/api/plugins/uninstall' && req.method === 'POST') {
        const body = await readBody(req);
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) throw new HcValidationError('id is required');
        const discovery = await uninstallProjectPlugin(options.workspace, id);
        json(res, 200, { ok: true, discovery });
        return;
      }
      if (pathname === '/api/plugins/toggle' && req.method === 'POST') {
        const body = await readBody(req);
        const id = String(body.id || '');
        if (!id) throw new HcValidationError('id is required');
        const discovery = await setPluginEnabled(options.workspace, id, body.enabled !== false);
        json(res, 200, { ok: true, plugins: discovery.plugins, errors: discovery.errors });
        return;
      }
      if (await handleHcanvasSitePreviewRoute(pathname, req, url, res, { storeForDocument, assetReader: id => assets.read(id), exportFile, enqueueExport, readBody, json })) return; if (pathname === '/api/export' && req.method === 'POST') {
        const body = await readBody(req);
        const documentStore = storeForDocument(String(body.docId));
        const doc = await documentStore.readDoc(String(body.docId));
        const format = String(body.format || 'html') as HcExportFormat;
        if (!['html', 'site', 'pdf', 'png', 'pptx', 'pptx-editable', 'docx'].includes(format)) throw new HcValidationError('format must be html, site, pdf, png, pptx, pptx-editable or docx');
        const singleFile = body.singleFile === true;
        const result = await enqueueExport(() => exportFile(doc, format, documentStore.exportsDir, {
          pageId: typeof body.pageId === 'string' ? body.pageId : undefined,
          outPath: typeof body.outPath === 'string' ? body.outPath : undefined,
          bleedMm: Number.isFinite(Number(body.bleedMm)) ? Number(body.bleedMm) : undefined,
          cropMarks: body.cropMarks === true,
          singleFile,
          assetReader: id => assets.read(id),
        }));
        const isDirectorySite = format === 'site' && !singleFile;
        json(res, 200, { ok: true, ...result, ...(isDirectorySite ? {} : { downloadUrl: '/api/export/download?name=' + encodeURIComponent(path.basename(result.path)) }) });
        return;
      }
      if (pathname === '/api/export/download' && req.method === 'GET') {
        const name = url.searchParams.get('name') || '';
        const filePath = path.resolve(store.exportsDir, name);
        if (!filePath.startsWith(path.resolve(store.exportsDir) + path.sep)) {
          json(res, 403, { error: 'Forbidden' });
          return;
        }
        try {
          const info = await stat(filePath);
          if (!info.isFile()) throw new Error('not a file');
          res.writeHead(200, { 'content-type': contentType(filePath), 'content-disposition': 'attachment; filename="' + path.basename(filePath) + '"' });
          createReadStream(filePath).pipe(res);
        } catch {
          json(res, 404, { error: 'File not found' });
        }
        return;
      }
      if (await handleHcanvasBridgeRoutes(pathname, req, url, res, { broker: agentRequests, json, readBody })) return;
      if (pathname === '/api/events' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write('event: hello\ndata: ' + JSON.stringify({ ok: true }) + '\n\n');
        const unsubscribe = store.subscribe(event => {
          res.write('event: canvas\ndata: ' + JSON.stringify(event) + '\n\n');
        });
        const timer = setInterval(() => res.write(': ping\n\n'), 25000);
        req.on('close', () => { clearInterval(timer); unsubscribe(); });
        return;
      }
      if (await extensionHost.handle(req, res, url, pathname, req.method || 'GET', 'http://' + (req.headers.host || (host + ':' + boundPort)))) return;
      json(res, 404, { error: 'Not found: ' + pathname });
    } catch (error) {
      if (error instanceof HcGitError) {
        json(res, error.status, {
          ok: false,
          error: error.message,
          code: error.code,
          ...(error.hint ? { hint: error.hint } : {}),
        });
        return;
      }
      if (error instanceof HcAgentRequestError) {
        json(res, error.status, { error: error.message, code: error.code, ...error.details });
        return;
      }
      if (error instanceof HcRevisionConflictError) {
        json(res, 409, { error: error.message, code: 'revision_conflict', latestRevision: error.latest.revision, latestDoc: error.latest, hint: 'Re-read the document or page, then retry the same operation with latestRevision as baseRevision.' });
        return;
      }
      if (error instanceof HcFileConflictError) {
        json(res, 409, {
          error: error.message,
          code: 'file_conflict',
          currentHash: error.current.hash,
          currentMtime: error.current.mtime,
          hint: 'Re-read the file and retry, or explicitly overwrite after reviewing the newer content.',
        });
        return;
      }
      if (error instanceof HcNotFoundError) {
        json(res, 404, { error: error.message, code: 'not_found', hint: 'Run hcanvas read or hcanvas docs list to refresh the document/page identifiers.' });
        return;
      }
      if (error instanceof HcValidationError) {
        json(res, 400, { error: error.message, code: 'validation_error', hint: 'Check hcanvas schema scene and hcanvas schema ops, then retry with a valid payload.' });
        return;
      }
      json(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
  const requested = options.port === 0 ? 0 : Number.isFinite(options.port) && (options.port || 0) > 0 ? options.port! : 4319;
  const attempts = requested === 0 ? 1 : 40;
  let boundPort = 0;
  for (let offset = 0; offset < attempts; offset += 1) {
    try {
      await new Promise<void>((resolve, reject) => {
        const onError = (error: NodeJS.ErrnoException): void => { server.removeListener('listening', onListening); reject(error); };
        const onListening = (): void => { server.removeListener('error', onError); resolve(); };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(requested + offset, host);
      });
      const address = server.address();
      if (address && typeof address === 'object') { boundPort = address.port; break; }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || offset === attempts - 1) throw error;
    }
  }
  const accessUrls = hcanvasAccessUrls(host, boundPort);
  const url = accessUrls[0]!;
  const requiresUiToken = !isLoopbackHostname(host);
  await mkdir(store.exportsDir, { recursive: true });
  await writeFile(path.join(store.root, 'daemon.json'), JSON.stringify({ url, token, accessUrls, workspace: store.root, pid: process.pid, startedAt: new Date().toISOString() }, null, 2), 'utf8');
  let integrationPeerId: string | undefined;
  await writePeerManifest({ app: 'hcanvas', appVersion: HCANVAS_VERSION, url, token, workspace: options.workspace, capabilities: HCANVAS_INTEGRATION_CAPABILITIES }).then(peer => {
    integrationPeerId = peer.instanceId;
  }).catch(error => {
    console.warn('hcanvas integration peer manifest:', error instanceof Error ? error.message : String(error));
  });
  let closePromise: Promise<void> | null = null;
  return {
    url,
    token,
    port: boundPort,
    accessUrls,
    requiresUiToken,
    store,
    files,
    audit,
    agentTasks,
    agentEngine,
    close() {
      if (closePromise) return closePromise;
      closePromise = (async () => {
        try {
          jobs.stop();
          await agentTasks.close();
          agentRequests.close();
          await extensionHost.close();
          if (integrationPeerId) await removePeerManifest('hcanvas', process.pid, integrationPeerId);
          await rm(path.join(store.root, 'daemon.json'), { force: true }).catch(() => undefined);
          const closing = new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
          server.closeAllConnections();
          await closing;
        } finally {
          await agentEngine.close().catch(() => undefined);
          agentStorage.close();
          audit.close();
        }
      })();
      return closePromise;
    },
  };
}
