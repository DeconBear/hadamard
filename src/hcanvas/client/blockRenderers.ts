import { renderMarkdownHtml, renderMathHtml } from '../markdown.js';
import { curveSvgMarkup } from '../curves.js';
import { arcSvgMarkup } from '../arcs.js';
import { shapeSvgMarkup, shapeTextMarkup } from '../shapes.js';
import { vectorSvgMarkup } from '../vector.js';
import { pluginBlockMarkup, pluginFallbackMarkup, pluginIframeDocument } from './pluginBlocks.js';
import { renderStoredOutputsHtml } from '../execOutputs.js';
import { esc } from './utils.js';
import { cachedImageElement } from './imageElementCache.js';
import type { HcBlock, HcPage } from '../types.js';

export interface ClientBlockRenderContext {
  editing: boolean;
  wrapHtml(html: string, pageId?: string, blockId?: string): string;
  setupHtmlEditing(iframe: HTMLIFrameElement, pageId: string, blockId?: string): void;
  execCell?(host: HTMLElement, block: HcBlock, page: HcPage): void;
  notebookReference?(host: HTMLElement, block: HcBlock): void;
  imageCacheScope?: string;
}

export interface ClientBlockDefinition {
  type: string;
  render(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement;
}

function renderHtml(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('sandbox', context.editing ? 'allow-same-origin' : 'allow-scripts');
  iframe.setAttribute('title', block.name || 'HTML block');
  iframe.loading = 'lazy';
  iframe.srcdoc = context.wrapHtml(block.html || '', page.id, block.id);
  iframe.addEventListener('load', () => { if (context.editing) context.setupHtmlEditing(iframe, page.id, block.id); });
  return iframe;
}

function renderText(block: HcBlock): HTMLElement {
  const text = document.createElement('div');
  text.className = 'block-text';
  text.style.fontSize = (block.style?.fontSize || 20) + 'px';
  text.style.fontWeight = String(block.style?.fontWeight || 400);
  text.style.color = String(block.style?.color || '#1d232e');
  text.style.fontFamily = String(block.style?.fontFamily || 'Inter, sans-serif');
  text.style.textAlign = String(block.style?.align || 'left');
  text.style.lineHeight = String(block.style?.lineHeight || 1.25);
  text.textContent = block.text || '';
  return text;
}

function renderMarkdown(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement {
  const md = document.createElement('div');
  md.className = 'block-md';
  md.style.background = String(block.style?.fill || '#ffffff');
  if (block.style?.fontFamily) md.style.setProperty('--hc-md-font', String(block.style.fontFamily));
  md.style.borderRadius = String(block.style?.radius || 16) + 'px';
  md.style.border = '1px solid #e7e0d2';
  md.innerHTML = renderMarkdownHtml(block.markdown || '');
  const scope = context.imageCacheScope || 'canvas';
  Array.from(md.querySelectorAll<HTMLImageElement>('img[src]')).forEach((image, index) => {
    const cached = cachedImageElement(scope + ':' + page.id + ':' + block.id + ':md:' + index + ':' + image.src, image.src, image.alt);
    for (const attribute of ['width', 'height', 'title', 'class', 'style']) {
      const value = image.getAttribute(attribute);
      if (value === null) cached.removeAttribute(attribute);
      else cached.setAttribute(attribute, value);
    }
    image.replaceWith(cached);
  });
  return md;
}

function renderCode(block: HcBlock): HTMLElement {
  const code = document.createElement('div');
  code.className = 'block-code';
  code.style.background = String(block.style?.fill || '#171923');
  code.style.borderRadius = String(block.style?.radius || 14) + 'px';
  code.innerHTML = '<span class="lang">' + esc(block.language || 'code') + '</span><pre style="color:' + esc(String(block.style?.color || '#e2e8f0')) + '"><code>' + esc(block.code || '') + '</code></pre>';
  return code;
}

function renderImage(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement {
  const img = document.createElement('div');
  img.className = 'block-image';
  img.style.borderRadius = String(block.style?.radius || 14) + 'px';
  img.style.overflow = 'hidden';
  if (block.src) {
    const key = (context.imageCacheScope || 'canvas') + ':' + page.id + ':' + block.id + ':' + block.src;
    img.appendChild(cachedImageElement(key, block.src, block.alt || ''));
  } else img.innerHTML = '<div style="display:grid;place-items:center;height:100%;background:#f1eee7;color:#8a8276;font-size:12px">Image block — set a URL in Inspector</div>';
  return img;
}

function renderShape(block: HcBlock): HTMLElement {
  const shape = document.createElement('div');
  shape.className = 'block-shape-host' + (block.shape === 'frame' ? ' shape-frame' : '');
  shape.innerHTML = shapeSvgMarkup(block) + (block.shape === 'frame' ? '' : shapeTextMarkup(block));
  if (block.shape === 'frame') {
    const label = document.createElement('span');
    label.className = 'block-frame-label';
    label.textContent = block.name || 'Frame';
    shape.appendChild(label);
  }
  if (block.shape === 'frame' && block.style?.frameChrome === 'hidden') {
    shape.classList.add('shape-frame-invisible');
    if (!block.frameId) shape.classList.add('shape-frame-root');
  }
  return shape;
}

function renderVector(block: HcBlock): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = vectorSvgMarkup(block);
  const rendered = host.firstElementChild as HTMLElement || host;
  if (block.type === 'arrow' && block.label) {
    const wrapper = document.createElement('div');
    wrapper.className = 'block-vector-wrap';
    wrapper.style.cssText = 'position:relative;width:100%;height:100%';
    wrapper.appendChild(rendered);
    const label = document.createElement('span');
    label.className = 'block-arrow-label';
    label.textContent = block.label;
    wrapper.appendChild(label);
    return wrapper;
  }
  return rendered;
}

function renderMath(block: HcBlock): HTMLElement {
  const host = document.createElement('div');
  host.className = 'block-math';
  host.innerHTML = renderMathHtml(String(block.data?.tex || ''), true);
  return host;
}

function renderCurve(block: HcBlock): HTMLElement {
  const host = document.createElement('div');
  host.className = 'block-vector-host';
  host.innerHTML = curveSvgMarkup(block);
  return host;
}

function renderArc(block: HcBlock): HTMLElement {
  const host = document.createElement('div');
  host.className = 'block-vector-host';
  host.innerHTML = arcSvgMarkup(block);
  return host;
}

function renderExec(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement {
  const host = document.createElement('div');
  host.className = 'exec-cell';
  if (context.execCell) {
    context.execCell(host, block, page);
    return host;
  }
  host.innerHTML = '<pre class="exec-code">' + esc(block.code || '') + '</pre><div class="exec-outputs">' + renderStoredOutputsHtml(block.data?.outputs as never) + '</div>';
  return host;
}

function renderNotebookReference(block: HcBlock, context: ClientBlockRenderContext): HTMLElement {
  const host = document.createElement('div');
  host.className = 'notebook-reference';
  if (context.notebookReference) context.notebookReference(host, block);
  else host.innerHTML = '<div class="notebook-ref-error"><strong>Notebook references are unavailable</strong></div>';
  return host;
}

function renderPlugin(block: HcBlock): HTMLElement {
  const host = document.createElement('div');
  host.className = 'block-plugin';
  const iframeDoc = pluginIframeDocument(block);
  if (iframeDoc !== null) {
    const iframe = document.createElement('iframe');
    iframe.className = 'block-plugin-iframe';
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('title', block.name || block.type);
    iframe.srcdoc = iframeDoc;
    host.appendChild(iframe);
    return host;
  }
  const markup = pluginBlockMarkup(block);
  host.innerHTML = markup !== null ? markup : pluginFallbackMarkup(block);
  return host;
}

const definitions: ClientBlockDefinition[] = [
  { type: 'html', render: renderHtml },
  { type: 'text', render: block => renderText(block) },
  { type: 'markdown', render: (block, page, context) => renderMarkdown(block, page, context) },
  { type: 'code', render: block => renderCode(block) },
  { type: 'exec', render: renderExec },
  { type: 'notebook-ref', render: (block, _page, context) => renderNotebookReference(block, context) },
  { type: 'image', render: (block, page, context) => renderImage(block, page, context) },
  { type: 'math', render: block => renderMath(block) },
  { type: 'curve', render: block => renderCurve(block) },
  { type: 'arc', render: block => renderArc(block) },
  { type: 'shape', render: block => renderShape(block) },
  { type: 'freehand', render: block => renderVector(block) },
  { type: 'arrow', render: block => renderVector(block) },
];

const byType = new Map(definitions.map(definition => [definition.type, definition]));

export function renderCanvasBlockContent(block: HcBlock, page: HcPage, context: ClientBlockRenderContext): HTMLElement {
  const definition = byType.get(block.type);
  if (definition) return definition.render(block, page, context);
  return renderPlugin(block);
}