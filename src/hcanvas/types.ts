import { randomUUID } from 'node:crypto';

export const HCANVAS_SCHEMA = 'hadamard-canvas/1';

export type HcPageMode = 'canvas' | 'html' | 'infinite' | 'extension';
export type HcBlockType = 'html' | 'text' | 'markdown' | 'code' | 'image' | 'shape' | 'freehand' | 'arrow' | 'curve' | 'svg' | 'notebook-ref' | (string & {});
export type HcShape =
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'triangle'
  | 'rightTriangle'
  | 'diamond'
  | 'parallelogram'
  | 'trapezoid'
  | 'pentagon'
  | 'hexagon'
  | 'octagon'
  | 'cross'
  | 'plus'
  | 'minus'
  | 'multiply'
  | 'divide'
  | 'equal'
  | 'notEqual'
  | 'heart'
  | 'cloud'
  | 'can'
  | 'cube'
  | 'note'
  | 'arrowRight'
  | 'arrowLeft'
  | 'chevron'
  | 'home'
  | 'pie'
  | 'donut'
  | 'arc'
  | 'frame'
  | 'line'
  | 'doubleArrow'
  | 'arcLine'
  | 'polyline'
  | 'elbow'
  | 'curveLine'
  | 'process'
  | 'decision'
  | 'terminator'
  | 'data'
  | 'document'
  | 'database'
  | 'manualInput'
  | 'preparation'
  | 'star'
  | 'star4'
  | 'star5'
  | 'star6'
  | 'star8'
  | 'star12'
  | 'star16'
  | 'star24'
  | 'star32'
  | 'ribbon'
  | 'explosion'
  | 'rectCallout'
  | 'roundCallout'
  | 'cloudCallout'
  | 'thought'
  | 'buttonPlay'
  | 'buttonNext'
  | 'buttonPrev'
  | 'buttonHome'
  | 'buttonInfo'
  | 'buttonHelp'
  | 'polygon'
  | (string & {});

export interface HcPoint {
  x: number;
  y: number;
}

export interface HcBlockStyle {
  fill?: string;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  fontSize?: number;
  fontFamily?: string;
  fontWeight?: number;
  align?: 'left' | 'center' | 'right';
  opacity?: number;
  strokeStyle?: 'solid' | 'dashed' | 'dotted';
  fillStyle?: 'solid' | 'hachure' | 'cross-hatch' | 'zigzag';
  [key: string]: unknown;
}

export type HcConnectorPort = 'auto' | 'top' | 'right' | 'bottom' | 'left' | 'center';
export type HcConnectorRoute = 'straight' | 'orthogonal';

export interface HcConnectorFields {
  /** optional smart-connector anchor and route metadata */
  startPort?: HcConnectorPort;
  endPort?: HcConnectorPort;
  connectorRoute?: HcConnectorRoute;
  /** optional connector label */
  label?: string;
}

export interface HcBlock extends HcConnectorFields {
  id: string;
  type: HcBlockType;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  rotation?: number;
  locked?: boolean;
  name?: string;
  /** owning user layer; omitted blocks belong to the default layer */
  layerId?: string;
  /** closed vector paths can receive fill */
  closed?: boolean;
  /** optional gradient paint; overrides style.fill for closed/vector elements */
  fillGradient?: HcGradient | null;
  /** html block / page block source */
  html?: string;
  /** plain text block source */
  text?: string;
  /** markdown block source */
  markdown?: string;
  /** code block source */
  code?: string;
  language?: string;
  /** image block source */
  src?: string;
  alt?: string;
  /** shape block */
  shape?: HcShape;
  /** plugin-defined payload; validated by the block plugin's fields/schema */
  data?: Record<string, unknown>;
  /** freehand/arrow points in block-local coordinates */
  points?: HcPoint[];
  /** arrow end decoration */
  arrowhead?: 'arrow' | 'none';
  /** optional binding ids, reserved for native arrow-to-shape connections */
  startBinding?: string | null;
  endBinding?: string | null;
  /** native selection group; null clears the group */
  groupId?: string | null;
  /** native frame containment; null clears the frame link */
  frameId?: string | null;
  style?: HcBlockStyle;
}

export interface HcGradientStop { offset: number; color: string; opacity?: number }
export interface HcGradient { type: 'linear'; angle: number; stops: HcGradientStop[] }
export interface HcLayer {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  color?: string;
}

/** Content for a page rendered by an extension viewer (SPEC-12.3). */
export interface HcExtensionPageContent {
  format: string;
  data: unknown;
}

export interface HcComponentFolder {
  id: string;
  name: string;
  parentId?: string | null;
  /** component block ids stored directly in this folder */
  blockIds?: string[];
}

export interface HcPage {
  id: string;
  name: string;
  mode: HcPageMode;
  width: number;
  height: number;
  background: string;
  /** full page HTML source when mode === 'html' */
  html?: string;
  /** Markdown source when this HTML page is a Markdown document; html is the rendered snapshot. */
  markdown?: string;
  /** blocks when mode === 'canvas' or 'infinite' */
  blocks?: HcBlock[];
  /** extension-owned page content when mode === 'extension' */
  extension?: HcExtensionPageContent;
  /** user layers ordered bottom → top; omitted means one implicit default layer */
  layers?: HcLayer[];
  /** folder-style organization for SVG components and frame groups shown in the Components panel */
  componentFolders?: HcComponentFolder[];
  notes?: string;
  hidden?: boolean;
}

/** Reusable page layout saved from any page; workspace-scoped. */
export interface HcMaster {
  id: string;
  name: string;
  mode: HcPageMode;
  width: number;
  height: number;
  background: string;
  html?: string;
  markdown?: string;
  blocks?: HcBlock[];
  extension?: HcExtensionPageContent;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface HcAnnotation {
  id: string;
  text: string;
  actor: string;
  /** note = general comment; todo = completable action item. Legacy annotations default to note. */
  kind?: 'note' | 'todo';
  status: 'open' | 'resolved';
  target: { kind: 'document' } | { kind: 'page'; pageId: string; pageName?: string } | { kind: 'selection'; pageId?: string; pageName?: string; text: string; hcId?: string };
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface HcProposalFeedback {
  id: string;
  actor: string;
  text: string;
  createdAt: string;
}

export interface HcProposal {
  id: string;
  actor: string;
  intent: string;
  baseRevision: number;
  ops: HcOp[];
  status: 'pending' | 'accepted' | 'rejected' | 'conflicted';
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: string;
  conflict?: string;
  feedback?: HcProposalFeedback[];
}

export interface HcHistoryEntry {
  revision: number;
  actor: string;
  summary: string;
  createdAt: string;
  opCount: number;
}

export interface HcDocument {
  schema: typeof HCANVAS_SCHEMA;
  id: string;
  title: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  pages: HcPage[];
  proposals: HcProposal[];
  history: HcHistoryEntry[];
  annotations?: HcAnnotation[];
  /** Document-level notes / description in Markdown. Agents can read this to understand the document's purpose, conventions and structure. */
  notes?: string;
}

export interface HcHtmlPatch {
  op: 'set_text' | 'set_html' | 'set_style' | 'set_attr' | 'remove_attr' | 'insert_html' | 'remove_node';
  /** stable data-hc-id */
  target?: string;
  /** CSS selector fallback */
  selector?: string;
  text?: string;
  html?: string;
  styles?: Record<string, string | number>;
  name?: string;
  value?: string;
  position?: 'beforebegin' | 'afterbegin' | 'beforeend' | 'afterend';
}

export type HcOp =
  | { op: 'update_doc_notes'; notes: string }
  | { op: 'add_page'; page: HcPage; index?: number }
  | { op: 'update_page'; pageId: string; patch: Partial<Pick<HcPage, 'name' | 'mode' | 'width' | 'height' | 'background' | 'html' | 'notes' | 'hidden' | 'extension' | 'componentFolders'>> }
  | { op: 'delete_page'; pageId: string }
  | { op: 'add_block'; pageId: string; block: HcBlock; index?: number }
  | { op: 'update_block'; pageId: string; blockId: string; patch: Partial<Omit<HcBlock, 'id' | 'type'>> }
  | { op: 'delete_block'; pageId: string; blockId: string }
  | { op: 'set_page_html'; pageId: string; html: string }
  | { op: 'set_page_markdown'; pageId: string; markdown: string }
  | { op: 'set_block_html'; pageId: string; blockId: string; html: string }
  | { op: 'set_block_text'; pageId: string; blockId: string; text: string }
  | { op: 'set_block_markdown'; pageId: string; blockId: string; markdown: string }
  | { op: 'set_block_code'; pageId: string; blockId: string; code: string; language?: string }
  | { op: 'html_patch'; pageId: string; blockId?: string; patches: HcHtmlPatch[] }
  | { op: 'reorder_block'; pageId: string; blockId: string; direction: 'up' | 'down' }
  | { op: 'reorder_page'; pageId: string; direction: 'up' | 'down' };

export interface HcPagePreset {
  id: string;
  title: string;
  width: number;
  height: number;
  background: string;
  mode?: HcPageMode;
  html?: string;
  markdown?: string;
  blocks?: HcBlock[];
}

export const HCANVAS_PAGE_PRESETS: HcPagePreset[] = [
  { id: 'slide', title: 'Slide · 16:9', width: 1280, height: 720, background: '#ffffff' },
  { id: 'a4', title: 'A4 portrait', width: 794, height: 1123, background: '#ffffff' },
  { id: 'poster', title: 'Poster · 4:5', width: 1080, height: 1350, background: '#ffffff' },
  { id: 'square', title: 'Square · 1:1', width: 1080, height: 1080, background: '#ffffff' },
  { id: 'wide', title: 'Wide · 1920×1080', width: 1920, height: 1080, background: '#ffffff' },
];

export function hcId(prefix = 'hc'): string {
  return prefix + '_' + randomUUID().replace(/-/g, '').slice(0, 12);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export const DEMO_SLIDE_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; }
  body {
    font-family: Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    color: #1f2430;
    background: #f6f4ef;
    overflow: hidden;
  }
  .slide { position: relative; width: 100%; height: 100%; padding: 64px 72px; display: flex; flex-direction: column; }
  .grain { position: absolute; inset: 0; background-image: radial-gradient(rgba(0,0,0,.055) 1px, transparent 1px); background-size: 22px 22px; opacity: .5; pointer-events: none; }
  .top { display: flex; align-items: center; justify-content: space-between; position: relative; z-index: 1; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: -.02em; font-size: 18px; }
  .mark { width: 32px; height: 32px; flex: 0 0 32px; }
  .mark svg { display: block; width: 100%; height: 100%; }
  .tag { font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: #7a7468; border: 1px solid #d9d3c7; border-radius: 999px; padding: 6px 10px; background: rgba(255,255,255,.55); }
  h1 { position: relative; z-index: 1; font-family: Georgia, "Times New Roman", serif; font-weight: 500; font-size: 62px; line-height: 1.02; letter-spacing: -.045em; margin: 42px 0 18px; max-width: 760px; }
  h1 em { color: #6d28d9; font-style: italic; }
  .lede { position: relative; z-index: 1; font-size: 18px; line-height: 1.55; color: #5d584e; max-width: 560px; margin: 0; }
  .cards { position: relative; z-index: 1; margin-top: auto; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
  .card { background: rgba(255,255,255,.8); border: 1px solid #d9d3c7; border-radius: 16px; padding: 15px 16px; box-shadow: 0 1px 0 rgba(255,255,255,.8) inset; }
  .card b { display: block; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: #8a8276; margin-bottom: 6px; }
  .card span { font-size: 14px; color: #2c313c; line-height: 1.45; }
  .dot { color: #7c3aed; }
  .foot { position: absolute; right: 72px; bottom: 28px; font-size: 11px; letter-spacing: .1em; color: #a39b8c; text-transform: uppercase; }
</style>
</head>
<body>
  <div class="slide">
    <div class="grain"></div>
    <div class="top">
      <div class="brand"><span class="mark"><svg viewBox="0 0 1024 1024" fill="none" aria-hidden="true"><rect x="64" y="64" width="896" height="896" rx="216" fill="#6657D9"/><path d="M334 310V714M690 310V714M334 512H690" stroke="#FFFFFF" stroke-width="76" stroke-linecap="round" stroke-linejoin="round"/></svg></span> Hadamard Canvas</div>
      <span class="tag">HTML page · editable</span>
    </div>
    <h1>An <em>AI-native</em> canvas for serious visual work.</h1>
    <p class="lede">Double-click any text to edit it in place. Toggle source mode to change HTML and CSS. The agent reads and patches the same document through the hcanvas CLI.</p>
    <div class="cards">
      <div class="card"><b>For humans</b><span>Direct manipulation, real typography, HTML/CSS.</span></div>
      <div class="card"><b>For agents</b><span>Stable data-hc-id, structured patches, revisions.</span></div>
      <div class="card"><b>For everyone</b><span>One document, visual and textual, no lock-in.</span></div>
    </div>
    <div class="foot">hcanvas · 2026</div>
  </div>
</body>
</html>`;
