import type { HcBlock } from './types.js';

const MAX_SVG_MARKUP_BYTES = 512 * 1024;

const ALLOWED_SVG_TAGS = new Set([
  'svg', 'g', 'defs', 'title', 'desc',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath', 'use', 'symbol',
  'marker', 'linearGradient', 'radialGradient', 'stop',
  'clipPath', 'mask', 'pattern',
  'filter', 'feGaussianBlur', 'feDropShadow', 'feOffset', 'feMerge', 'feMergeNode',
  'feColorMatrix', 'feFlood', 'feComposite', 'feBlend', 'feMorphology',
  'feTurbulence', 'feDisplacementMap', 'feComponentTransfer',
  'feFuncR', 'feFuncG', 'feFuncB', 'feFuncA',
]);

const ALLOWED_SVG_TAG_NAMES = new Map([...ALLOWED_SVG_TAGS].map(tag => [tag.toLowerCase(), tag]));

const BLOCKED_ATTRIBUTES = new Set([
  'style', 'src', 'srcdoc', 'formaction', 'action', 'poster', 'data',
  'background', 'codebase', 'archive', 'manifest', 'ping',
]);

export class HcSvgMarkupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HcSvgMarkupError';
  }
}

function escapeAttributeValue(value: string): string {
  return value
    .replace(/&(?!(?:[a-zA-Z][a-zA-Z0-9]+|#\d+|#x[0-9a-fA-F]+);)/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function assertSafeAttributeValue(name: string, value: string): void {
  const lower = value.trim().toLowerCase();
  if (/javascript\s*:/i.test(lower)) throw new HcSvgMarkupError('Attribute ' + name + ' contains a javascript URL.');
  if (/^data\s*:/i.test(lower)) throw new HcSvgMarkupError('Attribute ' + name + ' cannot embed data URLs.');
  if (name === 'href' || name === 'xlink:href') {
    if (!lower.startsWith('#') && lower !== '') throw new HcSvgMarkupError('Attribute ' + name + ' must reference a local id (#...).');
  }
  if (/url\s*\(/i.test(value)) {
    const refs = value.match(/url\s*\(([^)]*)\)/gi) || [];
    for (const ref of refs) {
      const inner = ref.replace(/^url\s*\(/i, '').replace(/\)$/i, '').trim().replace(/^['"]|['"]$/g, '');
      if (!inner.startsWith('#')) throw new HcSvgMarkupError('Attribute ' + name + ' may only reference local gradient/filter ids.');
    }
  }
}

function parseAttributes(source: string): Array<{ name: string; value: string }> {
  const attributes: Array<{ name: string; value: string }> = [];
  let cursor = 0;
  while (cursor < source.length) {
    while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
    if (cursor >= source.length) break;
    const nameMatch = /^[a-zA-Z_:][a-zA-Z0-9_:.\-]*/.exec(source.slice(cursor));
    if (!nameMatch) throw new HcSvgMarkupError('Invalid SVG attribute syntax.');
    const rawName = nameMatch[0];
    cursor += rawName.length;
    while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
    let value = '';
    if (source[cursor] === '=') {
      cursor += 1;
      while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
      const quote = source[cursor];
      if (quote === '"' || quote === "'") {
        cursor += 1;
        const end = source.indexOf(quote, cursor);
        if (end < 0) throw new HcSvgMarkupError('Unterminated SVG attribute value.');
        value = source.slice(cursor, end);
        cursor = end + 1;
      } else {
        const valueMatch = /^[^\s"'=<>\x60]+/.exec(source.slice(cursor));
        if (!valueMatch) throw new HcSvgMarkupError('Invalid SVG attribute value.');
        value = valueMatch[0];
        cursor += value.length;
      }
    }
    const lowerName = rawName.toLowerCase();
    if (lowerName.startsWith('on')) throw new HcSvgMarkupError('Event handler attribute ' + rawName + ' is not allowed.');
    if (BLOCKED_ATTRIBUTES.has(lowerName)) throw new HcSvgMarkupError('Attribute ' + rawName + ' is not allowed in SVG graphics.');
    assertSafeAttributeValue(lowerName, value);
    attributes.push({ name: rawName, value });
  }
  return attributes;
}

/**
 * Sanitizes author-supplied SVG markup for the SVG graphic component.
 * Runs identically in Node (export/render) and the browser (live canvas).
 * Any script, event handler, external resource or non-vector element is rejected.
 */
export function sanitizeSvgMarkup(markup: string): string {
  const source = String(markup ?? '').trim();
  if (!source) throw new HcSvgMarkupError('SVG code is empty.');
  const bytes = typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(source).length : source.length * 2;
  if (bytes > MAX_SVG_MARKUP_BYTES) throw new HcSvgMarkupError('SVG code exceeds 512 KiB.');
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new HcSvgMarkupError('SVG doctypes and entities are not allowed.');

  let cursor = 0;
  let output = '';
  let rootSeen = false;
  while (cursor < source.length) {
    const tagStart = source.indexOf('<', cursor);
    if (tagStart < 0) {
      output += source.slice(cursor);
      break;
    }
    output += source.slice(cursor, tagStart);
    if (source.startsWith('<!--', tagStart)) {
      const commentEnd = source.indexOf('-->', tagStart + 4);
      if (commentEnd < 0) throw new HcSvgMarkupError('Unterminated SVG comment.');
      cursor = commentEnd + 3;
      continue;
    }
    if (source.startsWith('<![CDATA[', tagStart)) throw new HcSvgMarkupError('SVG CDATA sections are not supported.');
    if (source.startsWith('<!', tagStart) || source.startsWith('<?', tagStart)) {
      const declEnd = source.indexOf('>', tagStart + 2);
      if (declEnd < 0) throw new HcSvgMarkupError('Unterminated SVG declaration.');
      cursor = declEnd + 1;
      continue;
    }
    let end = tagStart + 1;
    let quote = '';
    for (; end < source.length; end += 1) {
      const char = source[end]!;
      if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'") {
        quote = char;
      } else if (char === '>') {
        break;
      }
    }
    if (end >= source.length) throw new HcSvgMarkupError('Unterminated SVG tag.');
    const rawTag = source.slice(tagStart + 1, end).trim();
    cursor = end + 1;
    if (!rawTag) throw new HcSvgMarkupError('Empty SVG tag.');
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim();
      const canonicalClose = /^[a-zA-Z][a-zA-Z0-9:_.-]*$/.test(closeName)
        ? ALLOWED_SVG_TAG_NAMES.get(closeName.toLowerCase())
        : '';
      if (!canonicalClose) throw new HcSvgMarkupError('Unsupported SVG closing tag </' + closeName + '>.');
      output += '</' + canonicalClose + '>';
      continue;
    }
    const selfClosing = rawTag.endsWith('/');
    const tagBody = selfClosing ? rawTag.slice(0, -1).trim() : rawTag;
    const nameMatch = /^([a-zA-Z][a-zA-Z0-9:_.-]*)/.exec(tagBody);
    if (!nameMatch) throw new HcSvgMarkupError('Invalid SVG tag name.');
    const tagName = nameMatch[1]!;
    const canonicalName = ALLOWED_SVG_TAG_NAMES.get(tagName.toLowerCase()) || '';
    if (!canonicalName) throw new HcSvgMarkupError('Unsupported SVG element <' + tagName + '>.');
    if (!rootSeen) {
      if (canonicalName !== 'svg') throw new HcSvgMarkupError('SVG code must start with a root <svg> element.');
      rootSeen = true;
    }
    const attributes = parseAttributes(tagBody.slice(tagName.length));
    const attrText = attributes.map(attribute => ' ' + attribute.name + '="' + escapeAttributeValue(attribute.value) + '"').join('');
    output += '<' + canonicalName + attrText + (selfClosing ? '/>' : '>');
  }
  if (!rootSeen) throw new HcSvgMarkupError('SVG code must start with a root <svg> element.');
  return output.trim();
}

export function svgMarkupTextSummary(block: HcBlock): string {
  const data = block.data || {};
  const title = String(data.title || '').trim();
  if (title) return title;
  const svg = String(data.svg || '');
  const text = svg.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text.slice(0, 80) || 'SVG graphic';
}
