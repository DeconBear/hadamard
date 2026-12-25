import { EventEmitter } from 'node:events';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { summarizeHistoryOps } from './historySummary.js';
import { HcFileDeleteError, deleteFileDurably } from './fileDeletion.js';
import { hasDeletionMarker, persistDeletionMarker } from './deletionMarkers.js';
import { pageContentToken } from './pageVersion.js';
import { HCANVAS_SKILLS_DOC_ID, isHcanvasSkillsDocId } from './skillsShared.js';

import { excalidrawSceneToNativePage } from './sceneBridge.js';
import { applyHtmlPatches, normalizeHtml } from './html.js';
import { markdownPageHtml } from './markdownPage.js';
import { normalizeComponentFolders } from './componentFolders.js';
import {
  DEMO_SLIDE_HTML,
  HCANVAS_SCHEMA,
  hcId,
  nowIso,
  type HcBlock,
  type HcDocument,
  type HcHistoryEntry,
  type HcMaster,
  type HcOp,
  type HcPage,
  type HcProposal,
  type HcPagePreset,
} from './types.js';

export class HcNotFoundError extends Error {}
export class HcRevisionConflictError extends Error {
  constructor(public readonly latest: HcDocument) {
    super('Revision conflict: latest revision is ' + latest.revision);
    this.name = 'HcRevisionConflictError';
  }
}
export class HcValidationError extends Error {}

export interface HcActiveState {
  docId: string | null;
  pageId: string | null;
  blockId: string | null;
  actor: string;
  updatedAt: string;
}

export interface HcSession {
  id: string;
  docId: string;
  pageId?: string;
  selection?: string[];
  actor: string;
  createdAt: string;
  updatedAt: string;
}

interface HcStateFile {
  active: HcActiveState;
  sessions: Record<string, HcSession>;
}

export interface HcApplyResult {
  doc: HcDocument;
  dryRun: boolean;
  changed: boolean;
}

export interface HcDocSummary {
  id: string;
  title: string;
  revision: number;
  pages: number;
  updatedAt: string;
  pendingProposals: number;
}

export interface HcRevisionSummary {
  revision: number;
  actor: string;
  summary: string;
  createdAt: string;
  opCount: number;
  bytes: number;
}

export interface HcResolveCandidate {
  docId: string;
  title: string;
  revision: number;
  confidence: number;
  reason: string;
}

function cleanTitle(title: string | undefined, fallback: string): string {
  return (title || '').trim() || fallback;
}

interface LegacyWhiteboardPage extends Omit<HcPage, 'mode'> {
  mode: string;
  scene?: {
    elements?: unknown[];
    appState?: Record<string, unknown>;
    files?: Record<string, unknown>;
  };
}

/** Convert a legacy stored Excalidraw whiteboard page into an editable native Infinite page. */
function migrateLegacyWhiteboardPage(page: HcPage): HcPage {
  const legacy = page as LegacyWhiteboardPage;
  if (legacy.mode !== 'whiteboard') return page;
  const elements = Array.isArray(legacy.scene?.elements) ? legacy.scene!.elements! : [];
  if (elements.length) {
    const native = excalidrawSceneToNativePage({
      elements: elements as never[],
      appState: legacy.scene?.appState,
      files: legacy.scene?.files,
    }, page.name || 'Whiteboard');
    native.id = page.id;
    native.name = page.name || native.name;
    native.notes = page.notes;
    native.hidden = page.hidden;
    return native;
  }
  const empty: HcPage = { ...page, mode: 'infinite', blocks: [], width: 4800, height: 3200 };
  delete (empty as LegacyWhiteboardPage).scene;
  return empty;
}

function clearLegacyScene(page: HcPage): void {
  delete (page as HcPage & { scene?: unknown }).scene;
}

function ensurePage(input: HcPage): HcPage {
  let page = migrateLegacyWhiteboardPage(input);
  if (!page.id) page.id = hcId('page');
  if (!page.name) page.name = 'Page';
  if (page.mode !== 'canvas' && page.mode !== 'html' && page.mode !== 'infinite' && page.mode !== 'extension') page.mode = 'canvas';
  if (!Number.isFinite(page.width) || page.width <= 0) page.width = 1280;
  if (!Number.isFinite(page.height) || page.height <= 0) page.height = 720;
  if (!page.background) page.background = '#ffffff';
  if (page.mode === 'extension') {
    delete page.html;
    delete page.markdown;
    delete page.blocks;
    delete page.componentFolders;
    clearLegacyScene(page);
    page.blocks = [];
    const extension = page.extension;
    if (!extension || typeof extension !== 'object' || typeof (extension as { format?: unknown }).format !== 'string' || !(extension as { format?: string }).format) {
      page.mode = 'canvas';
      page.blocks = [];
      delete page.extension;
    }
  } else if (page.mode === 'html') {
    delete page.blocks;
    delete page.extension;
    delete page.componentFolders;
    clearLegacyScene(page);
    if (typeof page.markdown === 'string') page.html = normalizeHtml(markdownPageHtml(page.markdown, page));
    else { delete page.markdown; page.html = normalizeHtml(page.html || '<div style="padding:48px;font-family:Inter,sans-serif"><h1>Untitled page</h1><p>Double-click to edit.</p></div>'); }
  } else {
    delete page.html;
    delete page.markdown;
    delete page.extension;
    clearLegacyScene(page);
    page.blocks = (page.blocks || []).map(block => ensureBlock(block));
    const normalizedFolders = normalizeComponentFolders(page.componentFolders, new Set(page.blocks.map(block => block.id))); if (normalizedFolders === undefined) delete page.componentFolders; else page.componentFolders = normalizedFolders;
    if (page.mode === 'infinite') {
      if (!Number.isFinite(page.width) || page.width < 1280) page.width = 4800;
      if (!Number.isFinite(page.height) || page.height < 720) page.height = 3200;
    }
  }
  return page;
}

function normalizeDocumentPages(doc: HcDocument): HcDocument {
  doc.pages = doc.pages.map(page => ensurePage(page));
  return doc;
}

function ensureBlock(block: HcBlock): HcBlock {
  if (!block.id) block.id = hcId('block');
  if (!block.type) block.type = 'html';
  block.x = Number.isFinite(block.x) ? block.x : 80;
  block.y = Number.isFinite(block.y) ? block.y : 80;
  block.w = Number.isFinite(block.w) && block.w > 0 ? block.w : 320;
  block.h = Number.isFinite(block.h) && block.h > 0 ? block.h : 200;
  block.z = Number.isFinite(block.z) ? block.z : 0;
  if (block.type === 'html') block.html = normalizeHtml(block.html || '<div style="padding:16px;font-family:Inter,sans-serif;color:#1f2937">Edit me</div>');
  if (block.type === 'text' && typeof block.text !== 'string') block.text = 'Double-click to edit';
  if (block.type === 'markdown' && typeof block.markdown !== 'string') block.markdown = '## Markdown block\n\nWrite **markdown** here.';
  if (block.type === 'code' && typeof block.code !== 'string') block.code = 'const answer = 42;';
  if (block.type === 'image' && !block.src) block.src = '';
  if (block.type === 'shape' && !block.shape) block.shape = 'rect';
  if (block.type === 'freehand' || block.type === 'arrow') {
    block.points = Array.isArray(block.points)
      ? block.points.slice(0, 5000).map(point => ({ x: Number(point.x) || 0, y: Number(point.y) || 0 }))
      : block.type === 'arrow' ? [{ x: 0, y: 0 }, { x: block.w, y: block.h }] : [{ x: 0, y: 0 }];
    if (block.type === 'arrow') block.arrowhead = block.arrowhead === 'none' ? 'none' : 'arrow';
  }
  return block;
}

const STARTER_HTML = [
  '<style>',
  '  .hc-starter { box-sizing: border-box; width: 100%; height: 100%; padding: 72px 80px; background: #f7f5f0; color: #1f2430; font-family: Inter, ui-sans-serif, system-ui, sans-serif; }',
  '  .hc-starter h1 { margin: 0 0 14px; font-family: Georgia, serif; font-size: 58px; letter-spacing: -.04em; line-height: 1.05; }',
  '  .hc-starter p { margin: 0; max-width: 560px; font-size: 18px; line-height: 1.6; color: #5d584e; }',
  '  .hc-starter .tag { display: inline-block; margin-bottom: 28px; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: #7c3aed; }',
  '</style>',
  '<div class="hc-starter">',
  '  <div class="tag">HTML page · editable</div>',
  '  <h1>Start with a beautiful page.</h1>',
  '  <p>Double-click text to edit in place. Toggle source mode to change HTML/CSS. Agent tools patch the same document with stable data-hc-id selectors.</p>',
  '</div>',
].join('\n');

export function createDocument(title = 'Untitled canvas', preset: HcPagePreset | undefined = undefined): HcDocument {
  const now = nowIso();
  const width = preset?.width ?? 1280;
  const height = preset?.height ?? 720;
  const mode = preset?.mode ?? 'html';
  return {
    schema: HCANVAS_SCHEMA,
    id: hcId('doc'),
    title: cleanTitle(title, 'Untitled canvas'),
    revision: 0,
    createdAt: now,
    updatedAt: now,
    pages: [ensurePage({
      id: hcId('page'),
      name: cleanTitle(preset?.title, 'Page 1'),
      mode,
      width,
      height,
      background: preset?.background ?? '#ffffff',
      html: preset?.markdown !== undefined ? markdownPageHtml(preset.markdown, { background: preset?.background ?? '#ffffff' }) : preset?.html ?? STARTER_HTML,
      markdown: preset?.markdown,
      blocks: preset?.blocks ? structuredClone(preset.blocks) : [],
    })],
    proposals: [],
    history: [],
  };
}

export function createDemoDocument(): HcDocument {
  const now = nowIso();
  const slidePage = ensurePage({
    id: hcId('page'),
    name: 'Welcome',
    mode: 'html',
    width: 1280,
    height: 720,
    background: '#f6f4ef',
    html: DEMO_SLIDE_HTML,
  });
  const playground = ensurePage({
    id: hcId('page'),
    name: 'Canvas playground',
    mode: 'canvas',
    width: 1280,
    height: 720,
    background: '#fbfaf7',
    blocks: [
      ensureBlock({
        id: hcId('block'), type: 'text', x: 72, y: 64, w: 520, h: 120,
        text: 'A page is a canvas.\nDouble-click this text.', z: 0,
        style: { fontSize: 34, fontWeight: 600, color: '#1f2430', fontFamily: 'Georgia, serif' },
      }),
      ensureBlock({
        id: hcId('block'), type: 'markdown', x: 72, y: 216, w: 470, h: 250, z: 1,
        markdown: '## Markdown block\n\nRender **markdown** directly on the canvas.\n\n- headings, lists, links\n- inline code\n- agent-readable source',
        style: { fill: '#ffffff', radius: 18, fontSize: 16, color: '#334155' },
      }),
      ensureBlock({
        id: hcId('block'), type: 'html', x: 590, y: 216, w: 590, h: 250, z: 2,
        html: '<div style="box-sizing:border-box;height:100%;padding:28px 30px;border:1px solid #e7e0d2;border-radius:18px;background:#fffdf8;font-family:Inter,sans-serif;color:#2e2a24"><div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#a16207;margin-bottom:14px">HTML block</div><h2 style="margin:0 0 10px;font-family:Georgia,serif;font-weight:500;font-size:30px;letter-spacing:-.03em">Editable HTML, in place.</h2><p style="margin:0;font-size:15px;line-height:1.65;color:#655e52">Click text to edit. Use the source tab for HTML/CSS. AI patches target data-hc-id.</p></div>',
        style: { fill: 'transparent' },
      }),
      ensureBlock({
        id: hcId('block'), type: 'code', x: 72, y: 500, w: 470, h: 160, z: 3,
        code: "const canvas = await hcanvas.open('demo');\nawait canvas.apply({ baseRevision, ops });",
        language: 'ts', style: { fill: '#171923', radius: 16, color: '#e2e8f0', fontSize: 13 },
      }),
      ensureBlock({
        id: hcId('block'), type: 'shape', x: 590, y: 500, w: 590, h: 160, z: 4,
        shape: 'rect', style: { fill: '#f3e8ff', stroke: '#a855f7', strokeWidth: 1, radius: 18 },
      }),
    ],
  });
  const infinitePage = ensurePage({
    id: hcId('page'),
    name: 'Infinite canvas',
    mode: 'infinite',
    width: 4800,
    height: 3200,
    background: '#f8f6f1',
    blocks: [
      ensureBlock({
        id: hcId('block'), type: 'text', x: 160, y: 140, w: 620, h: 120, z: 0,
        text: 'An infinite canvas.\nPan, zoom, think.',
        style: { fontSize: 46, fontWeight: 600, color: '#1f2430', fontFamily: 'Georgia, serif' },
      }),
      ensureBlock({
        id: hcId('block'), type: 'html', x: 900, y: 180, w: 560, h: 230, z: 1,
        html: '<div style="box-sizing:border-box;height:100%;padding:28px 30px;border:1px solid #e7e0d2;border-radius:18px;background:#fffdf8;font-family:Inter,sans-serif;color:#2e2a24"><div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#7c3aed;margin-bottom:12px">Infinite · HTML</div><h2 style="margin:0 0 8px;font-family:Georgia,serif;font-weight:500;font-size:28px;letter-spacing:-.03em">Everything is a block.</h2><p style="margin:0;font-size:15px;line-height:1.6;color:#655e52">Drop HTML, markdown, code or shapes anywhere on the infinite canvas.</p></div>',
        style: { fill: 'transparent' },
      }),
      ensureBlock({
        id: hcId('block'), type: 'markdown', x: 200, y: 420, w: 520, h: 230, z: 2,
        markdown: '## Why infinite?\n\nBecause thinking is not a 16:9 slide.\n\n- sketch ideas anywhere\n- zoom in for detail\n- present pages when ready',
        style: { fill: '#ffffff', radius: 18 },
      }),
      ensureBlock({
        id: hcId('block'), type: 'shape', x: 1000, y: 500, w: 360, h: 220, z: 3,
        shape: 'ellipse', style: { fill: '#efe9ff', stroke: '#8b5cf6', strokeWidth: 1, radius: 18 },
      }),
    ],
  });
  const doc: HcDocument = {
    schema: HCANVAS_SCHEMA,
    id: hcId('doc'),
    title: 'Hadamard Canvas — Welcome',
    revision: 0,
    createdAt: now,
    updatedAt: now,
    pages: [slidePage, playground, infinitePage],
    proposals: [],
    history: [],
  };
  return doc;
}

function clone<T>(value: T): T { return structuredClone(value); }

function pageOrThrow(doc: HcDocument, pageId: string): HcPage {
  const page = doc.pages.find(item => item.id === pageId);
  if (!page) throw new HcValidationError('Page not found: ' + pageId);
  return page;
}

function blockOrThrow(page: HcPage, blockId: string): HcBlock {
  const block = (page.blocks || []).find(item => item.id === blockId);
  if (!block) throw new HcValidationError('Block not found: ' + blockId + ' in page ' + page.id);
  return block;
}

export function applyOpsToDocument(doc: HcDocument, ops: HcOp[]): HcDocument {
  const next = clone(doc);
  for (const op of ops) {
    switch (op.op) {
      case 'update_doc_notes': {
        next.notes = op.notes;
        break;
      }
      case 'add_page': {
        const page = ensurePage(clone(op.page));
        if (next.pages.some(item => item.id === page.id)) throw new HcValidationError('Duplicate page id: ' + page.id);
        const index = op.index === undefined ? next.pages.length : Math.max(0, Math.min(next.pages.length, op.index));
        next.pages.splice(index, 0, page);
        break;
      }
      case 'update_page': {
        const page = pageOrThrow(next, op.pageId);
        Object.assign(page, op.patch);
        ensurePage(page);
        break;
      }
      case 'delete_page': {
        if (next.pages.length <= 1) throw new HcValidationError('Cannot delete the last page');
        const index = next.pages.findIndex(item => item.id === op.pageId);
        if (index < 0) throw new HcValidationError('Page not found: ' + op.pageId);
        next.pages.splice(index, 1);
        break;
      }
      case 'add_block': {
        const page = pageOrThrow(next, op.pageId);
        if (page.mode === 'html' || page.mode === 'extension') throw new HcValidationError('Blocks require a canvas or infinite page');
        const block = ensureBlock(clone(op.block));
        if (block.id && (page.blocks || []).some(item => item.id === block.id)) throw new HcValidationError('Duplicate block id: ' + block.id);
        page.blocks = page.blocks || [];
        const index = op.index === undefined ? page.blocks.length : Math.max(0, Math.min(page.blocks.length, op.index));
        page.blocks.splice(index, 0, block);
        break;
      }
      case 'update_block': {
        const page = pageOrThrow(next, op.pageId);
        const block = blockOrThrow(page, op.blockId);
        Object.assign(block, op.patch);
        ensureBlock(block);
        break;
      }
      case 'delete_block': {
        const page = pageOrThrow(next, op.pageId);
        page.blocks = (page.blocks || []).filter(item => item.id !== op.blockId);
        break;
      }
      case 'set_page_html': {
        const page = pageOrThrow(next, op.pageId);
        page.mode = 'html';
        page.html = normalizeHtml(op.html);
        delete page.markdown;
        delete page.blocks;
        delete page.extension;
        clearLegacyScene(page);
        break;
      }
      case 'set_page_markdown': {
        const page = pageOrThrow(next, op.pageId);
        page.mode = 'html';
        page.markdown = op.markdown;
        page.html = normalizeHtml(markdownPageHtml(op.markdown, page));
        delete page.blocks;
        delete page.extension;
        clearLegacyScene(page);
        break;
      }
      case 'set_block_html': {
        const page = pageOrThrow(next, op.pageId);
        const block = blockOrThrow(page, op.blockId);
        block.html = normalizeHtml(op.html);
        break;
      }
      case 'set_block_text': {
        const page = pageOrThrow(next, op.pageId);
        const block = blockOrThrow(page, op.blockId);
        block.text = op.text;
        break;
      }
      case 'set_block_markdown': {
        const page = pageOrThrow(next, op.pageId);
        blockOrThrow(page, op.blockId).markdown = op.markdown;
        break;
      }
      case 'set_block_code': {
        const page = pageOrThrow(next, op.pageId);
        const block = blockOrThrow(page, op.blockId);
        block.code = op.code;
        if (op.language !== undefined) block.language = op.language;
        break;
      }
      case 'html_patch': {
        const page = pageOrThrow(next, op.pageId);
        if (op.blockId) {
          const block = blockOrThrow(page, op.blockId);
          block.html = applyHtmlPatches(block.html || '', op.patches);
        } else if (page.mode === 'html') {
          page.html = applyHtmlPatches(page.html || '', op.patches);
        } else {
          throw new HcValidationError('html_patch requires blockId on a canvas page');
        }
        break;
      }
      case 'reorder_block': {
        const page = pageOrThrow(next, op.pageId);
        const blocks = page.blocks || [];
        const index = blocks.findIndex(item => item.id === op.blockId);
        if (index < 0) throw new HcValidationError('Block not found: ' + op.blockId);
        const target = op.direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= blocks.length) break;
        const currentBlock = blocks[index]!;
        blocks[index] = blocks[target]!;
        blocks[target] = currentBlock;
        blocks.forEach((block, order) => { block.z = order; });
        break;
      }
      case 'reorder_page': {
        const index = next.pages.findIndex(item => item.id === op.pageId);
        if (index < 0) throw new HcValidationError('Page not found: ' + op.pageId);
        const target = op.direction === 'up' ? index - 1 : index + 1;
        if (target < 0 || target >= next.pages.length) break;
        const currentPage = next.pages[index]!;
        next.pages[index] = next.pages[target]!;
        next.pages[target] = currentPage;
        break;
      }
      default:
        throw new HcValidationError('Unknown op: ' + String((op as { op?: string }).op));
    }
  }
  return next;
}

export class HcStore {
  readonly docsDir: string;
  readonly exportsDir: string;
  readonly statePath: string;
  readonly mastersPath: string;
  readonly historyDir: string;
  readonly deletedDir: string;
  readonly events = new EventEmitter();
  private masters: HcMaster[] = [];
  private state: HcStateFile = {
    active: { docId: null, pageId: null, blockId: null, actor: 'human', updatedAt: nowIso() },
    sessions: {},
  };
  private locks = new Map<string, Promise<unknown>>();

  constructor(public readonly root: string, private readonly options: { createDemoDocument?: boolean } = {}) {
    this.docsDir = path.join(root, 'docs');
    this.exportsDir = path.join(root, 'exports');
    this.statePath = path.join(root, 'state.json');
    this.mastersPath = path.join(root, 'masters.json');
    this.historyDir = path.join(root, 'history');
    this.deletedDir = path.join(root, 'deleted');
  }

  async init(): Promise<void> {
    await mkdir(this.docsDir, { recursive: true });
    await mkdir(this.exportsDir, { recursive: true });
    await mkdir(this.historyDir, { recursive: true });
    await mkdir(this.deletedDir, { recursive: true });
    const legacyMarkers = await readdir(this.deletedDir).catch(() => [] as string[]);
    for (const marker of legacyMarkers) {
      if (!/^doc_[A-Za-z0-9]+\.json$/u.test(marker)) continue;
      const docId = marker.slice(0, -5);
      await rm(this.docPath(docId), { force: true, maxRetries: 6, retryDelay: 50 }).catch(() => undefined);
      await rm(this.revisionDir(docId), { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }).catch(() => undefined);
    }
    await this.cleanupDocArtifacts();
    let initializedBefore = false;
    try {
      const parsed = JSON.parse(await readFile(this.statePath, 'utf8')) as Partial<HcStateFile>;
      initializedBefore = true;
      if (parsed.active) this.state.active = { ...this.state.active, ...parsed.active };
      if (parsed.sessions) this.state.sessions = parsed.sessions;
    } catch { /* first run */ }
    try {
      const parsedMasters = JSON.parse(await readFile(this.mastersPath, 'utf8')) as { masters?: HcMaster[] };
      this.masters = Array.isArray(parsedMasters.masters) ? parsedMasters.masters : [];
    } catch { /* first run */ }
    const docs = await this.listDocs();
    if (this.options.createDemoDocument === false) return;
    if (docs.length === 0) {
      if (initializedBefore) {
        // Deleting the last document leaves an intentionally empty workspace.
        // Do not resurrect the demo document when the server restarts.
        this.state.active = { docId: null, pageId: null, blockId: null, actor: 'human', updatedAt: nowIso() };
        await this.saveState();
      } else {
        const demo = createDemoDocument();
        await this.saveDocument(demo);
        await this.saveRevisionSnapshot(demo);
        this.state.active = { docId: demo.id, pageId: demo.pages[0]!.id, blockId: null, actor: 'human', updatedAt: nowIso() };
        await this.saveState();
      }
    } else {
      const activeExists = this.state.active.docId && docs.some(doc => doc.id === this.state.active.docId);
      if (!activeExists) {
        const latest = docs[0]!;
        const full = await this.readDoc(latest.id);
        this.state.active = { docId: full.id, pageId: full.pages[0]?.id ?? null, blockId: null, actor: 'human', updatedAt: nowIso() };
        await this.saveState();
      }
    }
  }

  private docPath(docId: string): string {
    if (!/^doc_[A-Za-z0-9]+$/.test(docId)) throw new HcNotFoundError('Invalid document id: ' + docId);
    return path.join(this.docsDir, docId + '.json');
  }

  private async assertNotDeleted(docId: string): Promise<void> {
    this.docPath(docId);
    if (await hasDeletionMarker(this.deletedDir, docId)) throw new HcNotFoundError('Document not found: ' + docId);
  }

  /** Remove crash/failed-delete leftovers without touching document JSON files. */
  private async cleanupDocArtifacts(docId?: string): Promise<void> {
    const entries = await readdir(this.docsDir).catch(() => [] as string[]);
    for (const entry of entries) {
      if (!/\.json\.(?:deleted\.|[^.]+?\.tmp$)/u.test(entry)) continue;
      if (docId && !entry.startsWith(docId + '.json.')) continue;
      await rm(path.join(this.docsDir, entry), { force: true, maxRetries: 6, retryDelay: 50 }).catch(() => undefined);
    }
  }

  private async saveState(): Promise<void> {
    await writeFile(this.statePath, JSON.stringify(this.state, null, 2), 'utf8');
  }

  private async saveMasters(): Promise<void> {
    await writeFile(this.mastersPath, JSON.stringify({ schema: 'hadamard-canvas-masters/1', masters: this.masters }, null, 2), 'utf8');
  }

  async listMasters(): Promise<HcMaster[]> {
    return JSON.parse(JSON.stringify(this.masters)) as HcMaster[];
  }

  async saveMaster(input: { docId: string; pageId: string; name?: string }): Promise<HcMaster> {
    const doc = await this.readDoc(input.docId);
    const page = doc.pages.find(item => item.id === input.pageId);
    if (!page) throw new HcNotFoundError('Page not found: ' + input.pageId);
    const name = cleanTitle(input.name, page.name || 'Master');
    const master: HcMaster = {
      id: hcId('master'),
      name,
      mode: page.mode,
      width: page.width,
      height: page.height,
      background: page.background,
      html: page.html,
      markdown: page.markdown,
      blocks: page.blocks ? JSON.parse(JSON.stringify(page.blocks)) as HcBlock[] : undefined,
      extension: page.extension ? JSON.parse(JSON.stringify(page.extension)) : undefined,
      notes: page.notes,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.masters = [master, ...this.masters].slice(0, 100);
    await this.saveMasters();
    this.emit({ type: 'master.changed', masterId: master.id, action: 'created' });
    return master;
  }

  async deleteMaster(masterId: string): Promise<void> {
    if (!this.masters.some(master => master.id === masterId)) throw new HcNotFoundError('Master not found: ' + masterId);
    this.masters = this.masters.filter(master => master.id !== masterId);
    await this.saveMasters();
    this.emit({ type: 'master.changed', masterId, action: 'deleted' });
  }

  async addPageFromMaster(docId: string, masterId: string, options: { baseRevision?: number; actor?: string; name?: string } = {}): Promise<{ doc: HcDocument; page: HcPage }> {
    const master = this.masters.find(item => item.id === masterId);
    if (!master) throw new HcNotFoundError('Master not found: ' + masterId);
    const page: HcPage = {
      id: hcId('page'),
      name: cleanTitle(options.name, master.name),
      mode: master.mode,
      width: master.width,
      height: master.height,
      background: master.background,
      html: master.html,
      markdown: master.markdown,
      blocks: master.blocks ? master.blocks.map(block => ({ ...JSON.parse(JSON.stringify(block)) as HcBlock, id: hcId('block') })) : undefined,
      extension: master.extension ? JSON.parse(JSON.stringify(master.extension)) : undefined,
      notes: master.notes,
    };
    const result = await this.applyOps(docId, {
      baseRevision: options.baseRevision,
      actor: options.actor || 'human',
      ops: [{ op: 'add_page', page }],
      summary: 'Add page from master "' + master.name + '"',
    });
    const created = result.doc.pages.find(item => item.id === page.id)!;
    return { doc: result.doc, page: created };
  }

  async listDocs(): Promise<HcDocSummary[]> {
    const entries = await readdir(this.docsDir).catch(() => [] as string[]);
    const summaries: HcDocSummary[] = [];
    for (const entry of entries) {
      if (!entry.endsWith('.json')) continue;
      const docId = entry.slice(0, -5);
      if (/^doc_[A-Za-z0-9]+$/.test(docId) && await hasDeletionMarker(this.deletedDir, docId)) continue;
      try {
        const doc = JSON.parse(await readFile(path.join(this.docsDir, entry), 'utf8')) as HcDocument;
        if (doc.schema !== HCANVAS_SCHEMA) continue;
        if (isHcanvasSkillsDocId(doc.id)) continue;
        summaries.push({
          id: doc.id, title: doc.title, revision: doc.revision, pages: doc.pages.length,
          updatedAt: doc.updatedAt,
          pendingProposals: doc.proposals.filter(proposal => proposal.status === 'pending').length,
        });
      } catch { /* skip corrupt */ }
    }
    return summaries.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async readDoc(docId: string): Promise<HcDocument> {
    await this.assertNotDeleted(docId);
    try {
      const raw = await readFile(this.docPath(docId), 'utf8');
      const doc = JSON.parse(raw) as HcDocument;
      if (doc.schema !== HCANVAS_SCHEMA) throw new HcValidationError('Unsupported document schema');
      return normalizeDocumentPages(doc);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HcNotFoundError('Document not found: ' + docId);
      throw error;
    }
  }

  async saveDocument(doc: HcDocument): Promise<void> {
    await this.assertNotDeleted(doc.id);
    const file = this.docPath(doc.id);
    const temp = file + '.' + randomUUID() + '.tmp';
    const payload = JSON.stringify(doc, null, 2);
    await writeFile(temp, payload, 'utf8');
    let lastError: unknown;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        await rename(temp, file);
        return;
      } catch (error) {
        lastError = error;
        const code = (error as NodeJS.ErrnoException).code;
        if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
        await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
      }
    }
    // Windows can transiently lock the destination (indexer/antivirus). Keep a
    // best-effort fallback so a single rename race cannot lose a user edit.
    await writeFile(file, payload, 'utf8');
    await rm(temp, { force: true });
    if (lastError && !(await readFile(file, 'utf8').catch(() => '')).includes(doc.id)) throw lastError;
  }

  private revisionDir(docId: string): string {
    if (!/^doc_[A-Za-z0-9]+$/.test(docId)) throw new HcNotFoundError('Invalid document id: ' + docId);
    return path.join(this.historyDir, docId);
  }

  private revisionPath(docId: string, revision: number): string {
    if (!Number.isInteger(revision) || revision < 0) throw new HcValidationError('Invalid revision: ' + revision);
    return path.join(this.revisionDir(docId), 'rev-' + revision + '.json');
  }

  private async saveRevisionSnapshot(doc: HcDocument): Promise<void> {
    const dir = this.revisionDir(doc.id);
    await mkdir(dir, { recursive: true });
    const file = this.revisionPath(doc.id, doc.revision);
    const data = JSON.stringify(doc, null, 2);
    await writeFile(file, data, 'utf8');
    const entries = (await readdir(dir).catch(() => [] as string[])).filter(name => /^rev-\d+\.json$/.test(name));
    const numbers = entries.map(name => Number(name.slice(4, -5))).sort((a, b) => a - b);
    for (const old of numbers.slice(0, Math.max(0, numbers.length - 120))) await rm(this.revisionPath(doc.id, old), { force: true });
  }

  async listRevisions(docId: string): Promise<HcRevisionSummary[]> {
    const doc = await this.readDoc(docId);
    const dir = this.revisionDir(docId);
    const entries = (await readdir(dir).catch(() => [] as string[])).filter(name => /^rev-\d+\.json$/.test(name));
    const metadata = new Map(doc.history.map(item => [item.revision, item]));
    const result = await Promise.all(entries.map(async (name): Promise<HcRevisionSummary | null> => {
      const revision = Number(name.slice(4, -5));
      const meta = metadata.get(revision);
      const [info, snapshot] = await Promise.all([
        stat(this.revisionPath(docId, revision)).catch(() => null),
        meta ? Promise.resolve(null) : this.readRevision(docId, revision).catch(() => null),
      ]);
      if (!info || (!meta && !snapshot)) return null;
      return {
        revision,
        actor: meta?.actor || 'human',
        summary: meta?.summary || (revision === 0 ? 'Initial revision' : 'Revision ' + revision),
        createdAt: meta?.createdAt || snapshot?.updatedAt || info.mtime.toISOString(),
        opCount: meta?.opCount || 0,
        bytes: info.size,
      };
    }));
    return result.filter((item): item is HcRevisionSummary => item !== null).sort((a, b) => b.revision - a.revision);
  }

  async readRevision(docId: string, revision: number): Promise<HcDocument> {
    await this.assertNotDeleted(docId);
    const raw = await readFile(this.revisionPath(docId, revision), 'utf8');
    const doc = JSON.parse(raw) as HcDocument;
    if (doc.id !== docId || doc.revision !== revision) throw new HcNotFoundError('Revision not found: ' + revision);
    return normalizeDocumentPages(doc);
  }

  async restoreRevision(docId: string, revision: number, input: { baseRevision?: number; actor?: string } = {}): Promise<HcDocument> {
    return this.withLock(docId, async () => {
      const current = await this.readDoc(docId);
      if (input.baseRevision !== undefined && input.baseRevision !== current.revision) throw new HcRevisionConflictError(current);
      const snapshot = await this.readRevision(docId, revision);
      const next = clone(current);
      next.title = snapshot.title;
      next.pages = clone(snapshot.pages);
      next.revision = current.revision + 1;
      next.updatedAt = nowIso();
      next.history = [...next.history, {
        revision: next.revision,
        actor: input.actor || 'human',
        summary: 'Restore revision ' + revision,
        createdAt: next.updatedAt,
        opCount: 0,
      } satisfies HcHistoryEntry].slice(-200);
      if (this.state.active.docId === docId && !next.pages.some(page => page.id === this.state.active.pageId)) {
        this.state.active.pageId = next.pages[0]?.id ?? null;
        this.state.active.blockId = null;
        await this.saveState();
      }
      await this.saveDocument(next);
      await this.saveRevisionSnapshot(next);
      this.emit({ type: 'doc.changed', docId, revision: next.revision, actor: input.actor || 'human', source: 'restore' });
      return next;
    });
  }

  async createDoc(input: { title?: string; preset?: HcPagePreset } = {}): Promise<HcDocument> {
    const doc = createDocument(input.title, input.preset);
    await this.saveDocument(doc);
    await this.saveRevisionSnapshot(doc);
    this.state.active = { docId: doc.id, pageId: doc.pages[0]?.id ?? null, blockId: null, actor: 'human', updatedAt: nowIso() };
    await this.saveState();
    this.emit({ type: 'doc.created', docId: doc.id });
    return doc;
  }

  async readSkillsGuideDoc(docId = HCANVAS_SKILLS_DOC_ID): Promise<HcDocument | null> {
    try { return await this.readDoc(docId); }
    catch (error) { if (error instanceof HcNotFoundError) return null; throw error; }
  }

  /** Lazily create the dedicated Skills guide without making it the active document. */
  async ensureSkillsGuideDoc(build: () => HcDocument, docId = HCANVAS_SKILLS_DOC_ID): Promise<{ doc: HcDocument; created: boolean }> {
    return this.withLock(docId, async () => {
      const existing = await this.readSkillsGuideDoc(docId);
      if (existing) return { doc: existing, created: false };
      const doc = build();
      doc.id = docId;
      doc.revision = 0;
      await this.saveDocument(doc);
      await this.saveRevisionSnapshot(doc);
      this.emit({ type: 'doc.created', docId: doc.id, skillsGuide: true });
      return { doc, created: true };
    });
  }

  async duplicateDoc(docId: string): Promise<HcDocument> {
    if (isHcanvasSkillsDocId(docId)) throw new HcValidationError('The Skills guide is managed by Hcanvas and cannot be duplicated.');
    const source = await this.readDoc(docId);
    const now = nowIso();
    const doc = clone(source);
    doc.id = hcId('doc');
    doc.title = source.title + ' copy';
    doc.revision = 0;
    doc.createdAt = now;
    doc.updatedAt = now;
    doc.proposals = [];
    doc.history = [];
    await this.saveDocument(doc);
    await this.saveRevisionSnapshot(doc);
    this.state.active = { docId: doc.id, pageId: doc.pages[0]?.id ?? null, blockId: null, actor: 'human', updatedAt: nowIso() };
    await this.saveState();
    this.emit({ type: 'doc.created', docId: doc.id, duplicatedFrom: docId });
    return doc;
  }

  async deleteDoc(docId: string): Promise<void> {
    if (isHcanvasSkillsDocId(docId)) throw new HcValidationError('The Skills guide is managed by Hcanvas and cannot be deleted.');
    await this.withLock(docId, async () => {
      await this.readDoc(docId);
      await persistDeletionMarker(this.deletedDir, docId, nowIso());
      const file = this.docPath(docId);
      // Unlink the document path directly. Renaming to a temporary name first
      // can be observed by cloud-sync clients as a move, leaving the original
      // remote file alive and allowing it to be downloaded again. The helper
      // handles Windows/macOS lock quirks and verifies that the path is gone.
      try {
        await deleteFileDurably(file);
      } catch (error) {
        if (error instanceof HcFileDeleteError) throw new HcValidationError(error.message);
        throw error;
      }
      await this.cleanupDocArtifacts(docId);
      await rm(this.revisionDir(docId), { recursive: true, force: true, maxRetries: 6, retryDelay: 80 }).catch(() => undefined);
      const docs = await this.listDocs();
      if (this.state.active.docId === docId) {
        const next = docs[0];
        const nextDoc = next ? await this.readDoc(next.id) : null;
        this.state.active = { docId: nextDoc?.id ?? null, pageId: nextDoc?.pages[0]?.id ?? null, blockId: null, actor: 'human', updatedAt: nowIso() };
        await this.saveState();
      }
      this.emit({ type: 'doc.deleted', docId });
    });
  }

  async updateTitle(docId: string, title: string, source?: string): Promise<HcDocument> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      doc.title = cleanTitle(title, doc.title);
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'doc.changed', docId, revision: doc.revision, source });
      return doc;
    });
  }

  async updateNotes(docId: string, notes: string, source?: string): Promise<HcDocument> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      doc.notes = notes;
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'doc.changed', docId, revision: doc.revision, source });
      return doc;
    });
  }

  private async withLock<T>(docId: string, work: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(docId) ?? Promise.resolve();
    const next = previous.then(work, work);
    this.locks.set(docId, next.catch(() => undefined));
    return next;
  }

  async applyOps(docId: string, input: { baseRevision?: number; basePageTokens?: Record<string, string>; actor?: string; ops: HcOp[]; dryRun?: boolean; summary?: string; source?: string }): Promise<HcApplyResult> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      if (input.baseRevision !== undefined && input.baseRevision !== doc.revision) throw new HcRevisionConflictError(doc);
      for (const [pageId, token] of Object.entries(input.basePageTokens || {})) {
        const page = doc.pages.find(item => item.id === pageId);
        if (!page || pageContentToken(page) !== token) throw new HcRevisionConflictError(doc);
      }
      if (!Array.isArray(input.ops) || input.ops.length === 0) throw new HcValidationError('ops must be a non-empty array');
      const next = applyOpsToDocument(doc, input.ops);
      if (input.dryRun) return { doc: next, dryRun: true, changed: true };
      next.revision = doc.revision + 1;
      next.updatedAt = nowIso();
      next.history = [...next.history, {
        revision: next.revision, actor: input.actor || 'human',
        summary: input.summary || summarizeHistoryOps(doc, input.ops),
        createdAt: next.updatedAt, opCount: input.ops.length,
      } satisfies HcHistoryEntry].slice(-200);
      await this.saveDocument(next);
      await this.saveRevisionSnapshot(next);
      if (this.state.active.docId === docId) {
        const actor = input.actor || this.state.active.actor;
        const actorChanged = actor !== this.state.active.actor;
        this.state.active.actor = actor;
        this.state.active.updatedAt = nowIso();
        if (actorChanged) await this.saveState();
      }
      this.emit({ type: 'doc.changed', docId, revision: next.revision, actor: input.actor || 'human', source: input.source });
      return { doc: next, dryRun: false, changed: true };
    });
  }

  async createProposal(docId: string, input: { baseRevision: number; actor?: string; intent: string; ops: HcOp[] }): Promise<HcProposal> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      if (input.baseRevision !== doc.revision) throw new HcRevisionConflictError(doc);
      if (!input.ops.length) throw new HcValidationError('proposal requires at least one op');
      applyOpsToDocument(doc, input.ops);
      const proposal: HcProposal = {
        id: hcId('proposal'), actor: input.actor || 'agent', intent: input.intent || 'Agent proposal',
        baseRevision: input.baseRevision, ops: input.ops, status: 'pending', createdAt: nowIso(),
      };
      doc.proposals.push(proposal);
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'proposal.created', docId, proposalId: proposal.id });
      return proposal;
    });
  }

  async listAnnotations(docId: string): Promise<NonNullable<HcDocument['annotations']>> {
    const doc = await this.readDoc(docId);
    return doc.annotations || [];
  }

  async addAnnotation(docId: string, input: { text: string; actor?: string; pageId?: string; kind?: 'note' | 'todo'; selectionText?: string; hcId?: string }): Promise<{ doc: HcDocument; annotation: NonNullable<HcDocument['annotations']>[number] }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const text = typeof input.text === 'string' ? input.text.trim() : '';
      if (!text) throw new HcValidationError('Annotation text is required');
      if (text.length > 4000) throw new HcValidationError('Annotation is limited to 4000 characters');
      let target: NonNullable<HcDocument['annotations']>[number]['target'] = { kind: 'document' };
      const selectionText = typeof input.selectionText === 'string' ? input.selectionText.trim() : '';
      if (selectionText.length > 2000) throw new HcValidationError('Selected text is limited to 2000 characters');
      if (input.pageId) {
        const page = doc.pages.find(item => item.id === input.pageId);
        if (!page) throw new HcValidationError('Page not found: ' + input.pageId);
        if (selectionText) target = { kind: 'selection', pageId: page.id, pageName: page.name, text: selectionText, ...(input.hcId ? { hcId: input.hcId } : {}) };
        else target = { kind: 'page', pageId: page.id, pageName: page.name };
      } else if (selectionText) {
        target = { kind: 'selection', text: selectionText, ...(input.hcId ? { hcId: input.hcId } : {}) };
      }
      const annotation: NonNullable<HcDocument['annotations']>[number] = {
        id: hcId('annotation'), text, actor: input.actor || 'human', kind: input.kind === 'todo' ? 'todo' : 'note', status: 'open', target, createdAt: nowIso(),
      };
      doc.annotations = [...(doc.annotations || []), annotation];
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'annotations.changed', docId, annotationId: annotation.id });
      return { doc, annotation };
    });
  }

  async updateAnnotation(docId: string, annotationId: string, input: { text?: string; kind?: 'note' | 'todo'; actor?: string }): Promise<{ doc: HcDocument; annotation: NonNullable<HcDocument['annotations']>[number] }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const annotation = (doc.annotations || []).find(item => item.id === annotationId);
      if (!annotation) throw new HcNotFoundError('Annotation not found: ' + annotationId);
      if (input.text !== undefined) {
        const text = input.text.trim();
        if (!text) throw new HcValidationError('Annotation text is required');
        if (text.length > 4000) throw new HcValidationError('Annotation is limited to 4000 characters');
        annotation.text = text;
      }
      if (input.kind !== undefined) annotation.kind = input.kind;
      annotation.updatedAt = nowIso();
      annotation.updatedBy = input.actor || 'human';
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'annotations.changed', docId, annotationId });
      return { doc, annotation };
    });
  }

  async resolveAnnotation(docId: string, annotationId: string, resolved: boolean, actor = 'human'): Promise<{ doc: HcDocument; annotation: NonNullable<HcDocument['annotations']>[number] }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const annotation = (doc.annotations || []).find(item => item.id === annotationId);
      if (!annotation) throw new HcNotFoundError('Annotation not found: ' + annotationId);
      annotation.status = resolved ? 'resolved' : 'open';
      if (resolved) {
        annotation.resolvedAt = nowIso();
        annotation.resolvedBy = actor;
      } else {
        delete annotation.resolvedAt;
        delete annotation.resolvedBy;
      }
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'annotations.changed', docId, annotationId });
      return { doc, annotation };
    });
  }

  async deleteAnnotation(docId: string, annotationId: string): Promise<{ doc: HcDocument }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const before = (doc.annotations || []).length;
      doc.annotations = (doc.annotations || []).filter(item => item.id !== annotationId);
      if (doc.annotations.length === before) throw new HcNotFoundError('Annotation not found: ' + annotationId);
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'annotations.changed', docId, annotationId });
      return { doc };
    });
  }

  async previewProposal(docId: string, proposalId: string): Promise<{ proposal: HcProposal; proposed: HcDocument; stale: boolean }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const proposal = doc.proposals.find(item => item.id === proposalId);
      if (!proposal) throw new HcNotFoundError('Proposal not found: ' + proposalId);
      let proposed: HcDocument;
      try {
        proposed = applyOpsToDocument(doc, proposal.ops);
      } catch (error) {
        throw new HcValidationError('Proposal preview failed: ' + (error instanceof Error ? error.message : String(error)));
      }
      return { proposal, proposed, stale: proposal.baseRevision !== doc.revision };
    });
  }

  async addProposalFeedback(docId: string, proposalId: string, text: string, actor = 'human'): Promise<{ doc: HcDocument; proposal: HcProposal }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const proposal = doc.proposals.find(item => item.id === proposalId);
      if (!proposal) throw new HcNotFoundError('Proposal not found: ' + proposalId);
      const body = typeof text === 'string' ? text.trim() : '';
      if (!body) throw new HcValidationError('Proposal feedback text is required');
      if (body.length > 4000) throw new HcValidationError('Proposal feedback is limited to 4000 characters');
      proposal.feedback = [...(proposal.feedback || []), { id: hcId('feedback'), actor: actor || 'human', text: body, createdAt: nowIso() }];
      doc.updatedAt = nowIso();
      await this.saveDocument(doc);
      this.emit({ type: 'proposal.feedback', docId, proposalId });
      return { doc, proposal };
    });
  }

  async resolveProposal(docId: string, proposalId: string, action: 'accept' | 'reject', actor = 'human'): Promise<{ doc: HcDocument; proposal: HcProposal; conflict?: string }> {
    return this.withLock(docId, async () => {
      const doc = await this.readDoc(docId);
      const proposal = doc.proposals.find(item => item.id === proposalId);
      if (!proposal) throw new HcNotFoundError('Proposal not found: ' + proposalId);
      if (proposal.status !== 'pending') throw new HcValidationError('Proposal already ' + proposal.status);
      if (action === 'reject') {
        proposal.status = 'rejected';
        proposal.resolvedAt = nowIso();
        proposal.resolvedBy = actor;
        doc.updatedAt = nowIso();
        await this.saveDocument(doc);
        this.emit({ type: 'proposal.resolved', docId, proposalId, status: 'rejected' });
        return { doc, proposal };
      }
      let next: HcDocument;
      try {
        if (proposal.baseRevision !== doc.revision) throw new HcRevisionConflictError(doc);
        next = applyOpsToDocument(doc, proposal.ops);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        proposal.status = 'conflicted';
        proposal.conflict = message;
        proposal.resolvedAt = nowIso();
        proposal.resolvedBy = actor;
        await this.saveDocument(doc);
        this.emit({ type: 'proposal.resolved', docId, proposalId, status: 'conflicted' });
        return { doc, proposal, conflict: message };
      }
      next.revision = doc.revision + 1;
      next.updatedAt = nowIso();
      const resolved = next.proposals.find(item => item.id === proposalId);
      if (resolved) {
        resolved.status = 'accepted';
        resolved.resolvedAt = nowIso();
        resolved.resolvedBy = actor;
      }
      next.history = [...next.history, {
        revision: next.revision, actor, summary: 'accepted proposal: ' + proposal.intent,
        createdAt: next.updatedAt, opCount: proposal.ops.length,
      } satisfies HcHistoryEntry].slice(-200);
      await this.saveDocument(next);
      await this.saveRevisionSnapshot(next);
      this.emit({ type: 'proposal.resolved', docId, proposalId, status: 'accepted' });
      this.emit({ type: 'doc.changed', docId, revision: next.revision, actor });
      return { doc: next, proposal: resolved ?? proposal };
    });
  }

  async listSessions(): Promise<Array<HcSession & { docTitle: string; pageName: string; stale: boolean }>> {
    const docs = await this.listDocs();
    const docTitles = new Map(docs.map(doc => [doc.id, doc.title]));
    const pageNames = new Map<string, string>();
    for (const doc of docs) {
      try {
        const full = await this.readDoc(doc.id);
        for (const page of full.pages) pageNames.set(page.id, page.name);
      } catch { /* ignore */ }
    }
    const now = Date.now();
    return Object.values(this.state.sessions)
      .map(session => ({
        ...session,
        docTitle: docTitles.get(session.docId) || session.docId,
        pageName: session.pageId ? pageNames.get(session.pageId) || session.pageId : '',
        stale: now - new Date(session.updatedAt).getTime() > 10 * 60 * 1000,
      }))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async touchSession(sessionId: string, patch: { docId?: string; pageId?: string; selection?: string[]; actor?: string } = {}): Promise<HcSession> {
    const session = this.state.sessions[sessionId];
    if (!session) throw new HcNotFoundError('Session not found: ' + sessionId);
    if (patch.docId) session.docId = patch.docId;
    if (patch.pageId) session.pageId = patch.pageId;
    if (patch.selection) session.selection = patch.selection;
    if (patch.actor) session.actor = patch.actor;
    session.updatedAt = nowIso();
    this.state.sessions[sessionId] = session;
    await this.saveState();
    this.emit({ type: 'session.changed', sessionId, actor: session.actor, docId: session.docId });
    return session;
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!this.state.sessions[sessionId]) throw new HcNotFoundError('Session not found: ' + sessionId);
    delete this.state.sessions[sessionId];
    await this.saveState();
    this.emit({ type: 'session.changed', sessionId, actor: 'human', removed: true });
  }

  async getState(): Promise<HcStateFile> { return clone(this.state); }

  async activate(input: { docId?: string; pageId?: string; blockId?: string; actor?: string; sessionId?: string }): Promise<HcActiveState> {
    const docId = input.docId ?? (input.sessionId ? this.state.sessions[input.sessionId]?.docId : undefined) ?? this.state.active.docId;
    if (!docId) throw new HcValidationError('No active document');
    let pageId = input.pageId;
    if (!pageId) {
      const doc = await this.readDoc(docId);
      pageId = doc.pages[0]?.id;
    }
    this.state.active = { docId, pageId: pageId ?? null, blockId: input.blockId ?? null, actor: input.actor || 'human', updatedAt: nowIso() };
    if (input.sessionId) {
      const existing = this.state.sessions[input.sessionId];
      this.state.sessions[input.sessionId] = {
        id: input.sessionId, docId, pageId: pageId ?? undefined,
        selection: this.state.active.blockId ? [this.state.active.blockId] : [],
        actor: input.actor || existing?.actor || 'human',
        createdAt: existing?.createdAt ?? nowIso(), updatedAt: nowIso(),
      };
    }
    await this.saveState();
    this.emit({ type: 'active.changed', docId, pageId: pageId ?? null });
    if (input.sessionId) this.emit({ type: 'session.changed', sessionId: input.sessionId, docId, pageId: pageId ?? null });
    return this.state.active;
  }

  async createSession(docId: string, actor: string): Promise<HcSession> {
    const doc = await this.readDoc(docId);
    const session: HcSession = {
      id: hcId('session'), docId, pageId: doc.pages[0]?.id, selection: [], actor,
      createdAt: nowIso(), updatedAt: nowIso(),
    };
    this.state.sessions[session.id] = session;
    await this.saveState();
    this.emit({ type: 'session.changed', sessionId: session.id, actor: session.actor, docId: session.docId });
    return session;
  }

  async getContext(sessionId?: string): Promise<Record<string, unknown>> {
    const session = sessionId ? this.state.sessions[sessionId] : undefined;
    const activeDocId = session?.docId ?? this.state.active.docId;
    const activeDoc = activeDocId ? await this.readDoc(activeDocId).catch(() => null) : null;
    const pageId = session?.pageId ?? this.state.active.pageId;
    const page = activeDoc?.pages.find(item => item.id === pageId) ?? activeDoc?.pages[0] ?? null;
    const docs = await this.listDocs();
    return {
      workspace: this.root,
      active: activeDoc ? {
        docId: activeDoc.id, title: activeDoc.title, revision: activeDoc.revision,
        pageId: page?.id ?? null, pageName: page?.name ?? null, pageMode: page?.mode ?? null,
        blockId: this.state.active.blockId, selection: session?.selection ?? [],
        actor: session?.actor ?? this.state.active.actor,
      } : null,
      session: session ?? null,
      sessions: Object.values(this.state.sessions),
      presence: await this.listSessions(),
      docs,
    };
  }

  async resolve(query: string): Promise<{ query: string; matches: HcResolveCandidate[]; ambiguous: boolean }> {
    const normalized = query.trim().toLowerCase();
    const docs = await this.listDocs();
    const matches: HcResolveCandidate[] = [];
    for (const doc of docs) {
      const title = doc.title.toLowerCase();
      let confidence = 0;
      let reason = '';
      if (normalized === doc.id.toLowerCase()) { confidence = 1; reason = 'exact id'; }
      else if (normalized === title) { confidence = 0.98; reason = 'exact title'; }
      else if (title.includes(normalized)) { confidence = 0.75; reason = 'title contains query'; }
      else if (normalized.split(/\s+/).filter(Boolean).every(part => title.includes(part))) { confidence = 0.6; reason = 'all query terms in title'; }
      if (confidence > 0) matches.push({ docId: doc.id, title: doc.title, revision: doc.revision, confidence, reason });
    }
    matches.sort((left, right) => right.confidence - left.confidence);
    const near = matches.slice(0, 5);
    return { query, matches: near, ambiguous: near.length !== 1 };
  }

  emit(event: Record<string, unknown>): void { this.events.emit('event', event); }

  subscribe(listener: (event: Record<string, unknown>) => void): () => void {
    this.events.on('event', listener);
    return () => this.events.off('event', listener);
  }

  async ensureActiveDoc(): Promise<HcDocument | null> {
    return this.state.active.docId ? this.readDoc(this.state.active.docId).catch(() => null) : null;
  }
}
