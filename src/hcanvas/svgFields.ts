export type SvgFieldKind = 'text' | 'color' | 'number' | 'select';

export interface SvgFieldOption {
  value: string;
  label: string;
}

export interface SvgFieldDefinition {
  key: string;
  label: string;
  kind: SvgFieldKind;
  value: string;
  explicit: boolean;
  attr?: string;
  options?: SvgFieldOption[];
  min?: number;
  max?: number;
  step?: number;
}

interface ParsedAttr {
  name: string;
  value: string;
  valueStart: number;
  valueEnd: number;
  quote: string;
}

interface ParsedElement {
  index: number;
  name: string;
  attrs: ParsedAttr[];
  openStart: number;
  openEnd: number;
  contentStart: number;
  contentEnd: number;
  closeStart: number | null;
  selfClosing: boolean;
  parent: number | null;
}

interface FieldBinding {
  fieldKey: string;
  elementIndex: number;
  kind: 'text' | 'attr';
  attrName?: string;
  autoByValue?: string;
}

interface SvgInspection {
  elements: ParsedElement[];
  fields: SvgFieldDefinition[];
  bindings: FieldBinding[];
}

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const COLOR_ATTRS = new Set(['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color']);
const NUMBER_ATTRS = new Set(['stroke-width', 'font-size', 'opacity', 'x', 'y', 'width', 'height', 'rx', 'ry', 'r', 'font-weight', 'stroke-opacity', 'fill-opacity', 'dx', 'dy']);

function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#')) {
      const code = entity[1] === 'x' || entity[1] === 'X' ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      return String.fromCodePoint(code);
    }
    const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
    return named[entity] ?? match;
  });
}

function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeXmlAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function normalizeSvgHexColor(value: string): string | null {
  const trimmed = String(value ?? '').trim();
  if (!HEX_COLOR.test(trimmed)) return null;
  if (trimmed.length === 4) return ('#' + trimmed[1]! + trimmed[1] + trimmed[2]! + trimmed[2] + trimmed[3]! + trimmed[3]).toLowerCase();
  return trimmed.toLowerCase();
}

function parseAttributes(source: string, offset: number): ParsedAttr[] {
  const attrs: ParsedAttr[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
    if (cursor >= source.length) break;
    const nameMatch = /^[^\s=/>]+/.exec(source.slice(cursor));
    if (!nameMatch) { cursor += 1; continue; }
    const name = nameMatch[0]!;
    cursor += name.length;
    while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
    let value = '';
    let valueStart = offset + cursor;
    let valueEnd = valueStart;
    let quote = '';
    if (source[cursor] === '=') {
      cursor += 1;
      while (cursor < source.length && /\s/.test(source[cursor]!)) cursor += 1;
      const q = source[cursor];
      if (q === '"' || q === "'") {
        quote = q;
        cursor += 1;
        valueStart = offset + cursor;
        const end = source.indexOf(q, cursor);
        if (end < 0) { value = source.slice(cursor); valueEnd = offset + source.length; cursor = source.length; }
        else { value = source.slice(cursor, end); valueEnd = offset + end; cursor = end + 1; }
      } else {
        const valueMatch = /^[^\s"'=<>`]+/.exec(source.slice(cursor));
        value = valueMatch ? valueMatch[0] : '';
        valueStart = offset + cursor;
        valueEnd = valueStart + value.length;
        cursor += value.length;
      }
    }
    attrs.push({ name, value: decodeXmlEntities(value), valueStart, valueEnd, quote });
  }
  return attrs;
}

function parseSvgElements(svg: string): ParsedElement[] {
  const elements: ParsedElement[] = [];
  const stack: number[] = [];
  let cursor = 0;
  while (cursor < svg.length) {
    const lt = svg.indexOf('<', cursor);
    if (lt < 0) break;
    if (svg.startsWith('<!--', lt)) {
      const end = svg.indexOf('-->', lt + 4);
      cursor = end < 0 ? svg.length : end + 3;
      continue;
    }
    if (svg.startsWith('<?', lt) || svg.startsWith('<!', lt)) {
      const end = svg.indexOf('>', lt + 2);
      cursor = end < 0 ? svg.length : end + 1;
      continue;
    }
    let end = lt + 1;
    let quote = '';
    for (; end < svg.length; end += 1) {
      const ch = svg[end]!;
      if (quote) { if (ch === quote) quote = ''; }
      else if (ch === '"' || ch === "'") quote = ch;
      else if (ch === '>') break;
    }
    if (end >= svg.length) break;
    const rawTag = svg.slice(lt + 1, end);
    cursor = end + 1;
    if (!rawTag) continue;
    if (rawTag.startsWith('/')) {
      const closeName = rawTag.slice(1).trim().toLowerCase();
      while (stack.length) {
        const index = stack.pop()!;
        const node = elements[index]!;
        if (node.name.toLowerCase() === closeName) {
          node.closeStart = lt;
          node.contentEnd = lt;
          break;
        }
      }
      continue;
    }
    const selfClosing = /\/\s*$/.test(rawTag);
    const body = selfClosing ? rawTag.replace(/\/\s*$/, '') : rawTag;
    const nameMatch = /^([a-zA-Z][\w:.-]*)/.exec(body);
    if (!nameMatch) continue;
    const name = nameMatch[1]!;
    const attrs = parseAttributes(body.slice(name.length), lt + 1 + name.length);
    const index = elements.length;
    const element: ParsedElement = {
      index, name, attrs,
      openStart: lt, openEnd: end + 1,
      contentStart: end + 1, contentEnd: end + 1,
      closeStart: null, selfClosing,
      parent: stack.length ? stack[stack.length - 1]! : null,
    };
    elements.push(element);
    if (!selfClosing) stack.push(index);
  }
  return elements;
}

function attrOf(element: ParsedElement, name: string): ParsedAttr | undefined {
  const lower = name.toLowerCase();
  return element.attrs.find(attr => attr.name.toLowerCase() === lower);
}
function attrValueOf(element: ParsedElement, name: string): string {
  return attrOf(element, name)?.value ?? '';
}
function textContentOf(svg: string, element: ParsedElement): string {
  if (element.selfClosing || element.closeStart === null) return '';
  const raw = svg.slice(element.contentStart, Math.max(element.contentStart, element.contentEnd));
  return decodeXmlEntities(raw.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
}
function isTextElement(element: ParsedElement): boolean {
  const name = element.name.toLowerCase();
  return name === 'text' || name === 'tspan' || name === 'textpath';
}
function prettifyFieldKey(key: string): string {
  const trimmed = key.replace(/^auto-/, '').replace(/[-_]+/g, ' ').trim();
  if (!trimmed) return 'Value';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}
function parseOptions(value: string): SvgFieldOption[] {
  const source = String(value ?? '').trim();
  if (!source) return [];
  const parts = source.includes('|') ? source.split('|') : source.split(',');
  return parts.map(part => part.trim()).filter(Boolean).map(part => {
    const colon = part.indexOf(':');
    if (colon > 0) return { value: part.slice(0, colon).trim(), label: part.slice(colon + 1).trim() || part.slice(0, colon).trim() };
    return { value: part, label: part };
  });
}
function numericValue(value: string): string | null {
  const trimmed = String(value ?? '').trim();
  if (!/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return Number.isFinite(number) ? String(number) : null;
}

function inspectSvg(svg: string): SvgInspection {
  const source = String(svg ?? '');
  const elements = parseSvgElements(source);
  const fields: SvgFieldDefinition[] = [];
  const bindings: FieldBinding[] = [];
  const seenKeys = new Set<string>();

  // Explicit data-field markers
  const explicitAttrBindings: Array<{ elementIndex: number; attrName: string }> = [];
  for (const element of elements) {
    const key = attrValueOf(element, 'data-field').trim();
    if (!key) continue;
    const attrNameRaw = attrValueOf(element, 'data-field-attr').trim().toLowerCase();
    const bindingAttr = attrNameRaw || null;
    const textElement = isTextElement(element) && !bindingAttr;
    if (!bindingAttr && !isTextElement(element)) continue;
    const kindRaw = attrValueOf(element, 'data-field-kind').trim().toLowerCase();
    let kind: SvgFieldKind = kindRaw === 'color' || kindRaw === 'number' || kindRaw === 'select' || kindRaw === 'text'
      ? kindRaw
      : bindingAttr && COLOR_ATTRS.has(bindingAttr) ? 'color'
      : bindingAttr && NUMBER_ATTRS.has(bindingAttr) ? 'number'
      : 'text';
    const rawValue = textElement ? textContentOf(source, element) : attrValueOf(element, bindingAttr || '');
    let value = rawValue;
    let options: SvgFieldOption[] | undefined;
    let min: number | undefined;
    let max: number | undefined;
    let step: number | undefined;
    if (kind === 'color') {
      const hex = normalizeSvgHexColor(rawValue);
      if (hex) value = hex;
      else { kind = 'text'; value = rawValue; }
    } else if (kind === 'number') {
      const numeric = numericValue(rawValue);
      if (numeric !== null) {
        value = numeric;
        const minRaw = attrValueOf(element, 'data-field-min');
        const maxRaw = attrValueOf(element, 'data-field-max');
        const stepRaw = attrValueOf(element, 'data-field-step');
        if (minRaw && Number.isFinite(Number(minRaw))) min = Number(minRaw);
        if (maxRaw && Number.isFinite(Number(maxRaw))) max = Number(maxRaw);
        if (stepRaw && Number.isFinite(Number(stepRaw)) && Number(stepRaw) > 0) step = Number(stepRaw);
      } else { kind = 'text'; value = rawValue; }
    } else if (kind === 'select') {
      options = parseOptions(attrValueOf(element, 'data-field-options'));
      if (options.length && !options.some(option => option.value === rawValue)) options.push({ value: rawValue, label: rawValue || 'Empty' });
    }
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      const label = attrValueOf(element, 'data-field-label').trim() || prettifyFieldKey(key);
      fields.push({ key, label, kind, value, explicit: true, ...(bindingAttr ? { attr: bindingAttr } : {}), ...(options ? { options } : {}), ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}), ...(step !== undefined ? { step } : {}) });
    }
    bindings.push(textElement ? { fieldKey: key, elementIndex: element.index, kind: 'text' } : { fieldKey: key, elementIndex: element.index, kind: 'attr', attrName: bindingAttr! });
    if (bindingAttr) explicitAttrBindings.push({ elementIndex: element.index, attrName: bindingAttr });
  }

  const explicitAttrNames = new Set(explicitAttrBindings.map(item => item.attrName));

  // Auto text fields for unmarked <text> elements
  const explicitTextOwner = new Set<number>();
  for (const binding of bindings) {
    if (binding.kind !== 'text') continue;
    const element = elements[binding.elementIndex]!;
    // mark ancestor text elements as explicitly owned so auto text does not duplicate
    let current: ParsedElement | undefined = element;
    while (current) {
      if (current.name.toLowerCase() === 'text') explicitTextOwner.add(current.index);
      current = current.parent !== null ? elements[current.parent] : undefined;
    }
  }
  const autoTextElements = elements.filter(element => {
    if (element.name.toLowerCase() !== 'text') return false;
    if (explicitTextOwner.has(element.index)) return false;
    const hasMarkedDescendant = elements.some(other => other.index !== element.index && other.openStart > element.openStart && other.openStart < element.contentEnd && attrValueOf(other, 'data-field').trim() !== '');
    return !hasMarkedDescendant;
  });
  autoTextElements.forEach((element, index) => {
    const key = autoTextElements.length === 1 ? 'auto-text' : 'auto-text-' + (index + 1);
    const value = textContentOf(source, element);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      fields.push({ key, label: autoTextElements.length === 1 ? 'Text' : 'Text ' + (index + 1), kind: 'text', value, explicit: false });
    }
    bindings.push({ fieldKey: key, elementIndex: element.index, kind: 'text' });
  });

  const explicitNameSet = new Set(explicitAttrNames);

  // Auto primary fill / stroke / stroke-width by frequency
  const helperAutoColor = (attrName: 'fill' | 'stroke', key: string, label: string) => {
    if (explicitNameSet.has(attrName)) return;
    const counts = new Map<string, number>();
    for (const element of elements) {
      const attr = attrOf(element, attrName);
      if (!attr) continue;
      if (element.attrs.some(item => item.name.toLowerCase() === 'data-field-attr' && item.value.trim().toLowerCase() === attrName)) continue;
      const hex = normalizeSvgHexColor(attr.value);
      if (!hex) continue;
      counts.set(hex, (counts.get(hex) || 0) + 1);
    }
    if (!counts.size) return;
    let best = ''; let bestCount = -1;
    for (const [color, count] of counts) { if (count > bestCount) { best = color; bestCount = count; } }
    fields.push({ key, label, kind: 'color', value: best, explicit: false, attr: attrName });
    bindings.push({ fieldKey: key, elementIndex: -1, kind: 'attr', attrName, autoByValue: best });
  };
  helperAutoColor('fill', 'auto-fill', 'Primary fill');
  helperAutoColor('stroke', 'auto-stroke', 'Primary stroke');

  if (!explicitNameSet.has('stroke-width')) {
    const counts = new Map<string, number>();
    for (const element of elements) {
      const attr = attrOf(element, 'stroke-width');
      if (!attr) continue;
      if (element.attrs.some(item => item.name.toLowerCase() === 'data-field-attr' && item.value.trim().toLowerCase() === 'stroke-width')) continue;
      const numeric = numericValue(attr.value);
      if (numeric === null || Number(numeric) <= 0) continue;
      counts.set(numeric, (counts.get(numeric) || 0) + 1);
    }
    if (counts.size) {
      let best = ''; let bestCount = -1;
      for (const [value, count] of counts) { if (count > bestCount) { best = value; bestCount = count; } }
      fields.push({ key: 'auto-stroke-width', label: 'Stroke width', kind: 'number', value: best, explicit: false, attr: 'stroke-width', min: 0, max: 50, step: 0.5 });
      bindings.push({ fieldKey: 'auto-stroke-width', elementIndex: -1, kind: 'attr', attrName: 'stroke-width', autoByValue: best });
    }
  }

  // Auto gradient stop colors (first distinct colors)
  if (!explicitNameSet.has('stop-color')) {
    const stops: string[] = [];
    for (const element of elements) {
      if (element.name.toLowerCase() !== 'stop') continue;
      if (element.attrs.some(item => item.name.toLowerCase() === 'data-field-attr' && item.value.trim().toLowerCase() === 'stop-color')) continue;
      const hex = normalizeSvgHexColor(attrValueOf(element, 'stop-color'));
      if (hex && !stops.includes(hex)) stops.push(hex);
    }
    stops.slice(0, 3).forEach((color, index) => {
      const key = 'auto-stop-color-' + (index + 1);
      fields.push({ key, label: stops.length === 1 ? 'Gradient color' : 'Gradient color ' + (index + 1), kind: 'color', value: color, explicit: false, attr: 'stop-color' });
      bindings.push({ fieldKey: key, elementIndex: -1, kind: 'attr', attrName: 'stop-color', autoByValue: color });
    });
  }

  return { elements, fields, bindings };
}

export function inspectSvgFields(svg: string): SvgFieldDefinition[] {
  try { return inspectSvg(svg).fields; } catch { return []; }
}

export function applySvgFieldValue(svg: string, key: string, rawValue: string): string {
  const source = String(svg ?? '');
  let inspection: SvgInspection;
  try { inspection = inspectSvg(source); } catch { return source; }
  const field = inspection.fields.find(item => item.key === key);
  if (!field) return source;
  const targetBindings = inspection.bindings.filter(binding => binding.fieldKey === key);
  if (!targetBindings.length) return source;
  const raw = String(rawValue ?? '');
  let normalized: string;
  if (field.kind === 'color') {
    const hex = normalizeSvgHexColor(raw);
    if (!hex) return source;
    normalized = hex;
  } else if (field.kind === 'number') {
    const numeric = numericValue(raw);
    if (numeric === null) return source;
    const number = Number(numeric);
    if (field.min !== undefined && number < field.min) return source;
    if (field.max !== undefined && number > field.max) return source;
    normalized = numeric;
  } else if (field.kind === 'select') {
    if (field.options?.length && !field.options.some(option => option.value === raw)) return source;
    normalized = raw;
  } else {
    normalized = raw;
  }
  const edits: Array<{ start: number; end: number; text: string }> = [];
  const addAttrEdit = (element: ParsedElement, attrName: string, expectedValue?: string) => {
    const attr = attrOf(element, attrName);
    if (!attr) return;
    if (expectedValue !== undefined) {
      if (field.kind === 'color') {
        if (normalizeSvgHexColor(attr.value) !== expectedValue) return;
      } else if (field.kind === 'number') {
        if (numericValue(attr.value) !== expectedValue) return;
      } else if (attr.value !== expectedValue) return;
    }
    const replacement = attr.quote ? escapeXmlAttribute(normalized) : escapeXmlAttribute(normalized);
    edits.push({ start: attr.valueStart, end: attr.valueEnd, text: replacement });
  };
  for (const binding of targetBindings) {
    if (binding.kind === 'text') {
      const element = inspection.elements[binding.elementIndex];
      if (!element || element.selfClosing || element.closeStart === null) continue;
      edits.push({ start: element.contentStart, end: element.contentEnd, text: escapeXmlText(normalized) });
    } else if (binding.kind === 'attr' && binding.attrName) {
      if (binding.autoByValue !== undefined) {
        for (const element of inspection.elements) addAttrEdit(element, binding.attrName, binding.autoByValue);
      } else {
        const element = inspection.elements[binding.elementIndex];
        if (element) addAttrEdit(element, binding.attrName);
      }
    }
  }
  if (!edits.length) return source;
  const unique = new Map<string, { start: number; end: number; text: string }>();
  for (const edit of edits) unique.set(edit.start + ':' + edit.end, edit);
  const sorted = [...unique.values()].sort((a, b) => b.start - a.start);
  let result = source;
  for (const edit of sorted) result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  return result;
}

export function svgFieldKindLabel(kind: SvgFieldKind): string {
  return kind === 'color' ? 'Color' : kind === 'number' ? 'Number' : kind === 'select' ? 'Choice' : 'Text';
}
