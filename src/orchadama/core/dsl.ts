import { ExpressionParseError, OrchadamaParseError, OrchadamaValidationError } from './diagnostics.js';
import { parseExpression } from './expression.js';
import { canonicalJson, isJsonValue } from './json.js';
import { ORCHADAMA_DOCUMENT_VERSION, type Diagnostic, type JsonValue, type OrchadamaDocument, type OrchadamaEdge, type OrchadamaNode, type OrchadamaNodeKind, type ValidationResult } from './types.js';

const kinds = new Set<OrchadamaNodeKind>(['input', 'agent', 'tool', 'decision', 'parallel', 'loop', 'output']);
const idPattern = /^[A-Za-z_][A-Za-z0-9_-]*$/u;
const propertyPattern = /^[A-Za-z_][A-Za-z0-9_-]*$/u;
const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor']);

function diagnostic(code: string, message: string, line?: number, column?: number, path?: string): Diagnostic {
  return { severity: 'error', code, message, ...(line === undefined ? {} : { line }), ...(column === undefined ? {} : { column }), ...(path ? { path } : {}) };
}
function parseFailure(code: string, message: string, line: number, column = 1): never {
  throw new OrchadamaParseError([diagnostic(code, message, line, column)]);
}
function safeSet(target: Record<string, JsonValue>, key: string, value: JsonValue): void {
  Object.defineProperty(target, key, { value, enumerable: true, configurable: true, writable: true });
}
function readJson(source: string, start: number, line: number): { value: JsonValue; end: number } {
  let end = start;
  const first = source[start];
  if (first === '"') {
    end += 1;
    let escaped = false;
    while (end < source.length) {
      const character = source[end++];
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') break;
    }
  } else if (first === '{' || first === '[') {
    const stack = [first === '{' ? '}' : ']'];
    end += 1;
    let inString = false;
    let escaped = false;
    while (end < source.length && stack.length) {
      const character = source[end++];
      if (inString) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') inString = false;
        continue;
      }
      if (character === '"') { inString = true; continue; }
      if (character === '{') stack.push('}');
      else if (character === '[') stack.push(']');
      else if (character === '}' || character === ']') {
        if (stack.pop() !== character) parseFailure('PROPERTY_JSON_INVALID', 'Mismatched JSON brackets in node property', line, end);
      }
    }
    if (stack.length) parseFailure('PROPERTY_JSON_INVALID', 'Unterminated JSON object/array in node property', line, start + 1);
  } else {
    while (end < source.length && !/\s/u.test(source[end] as string)) end += 1;
  }
  const text = source.slice(start, end);
  try {
    const value = JSON.parse(text) as unknown;
    if (!isJsonValue(value)) parseFailure('PROPERTY_JSON_INVALID', 'Property values must be finite JSON data', line, start + 1);
    return { value, end };
  } catch (error) {
    if (error instanceof OrchadamaParseError) throw error;
    return parseFailure('PROPERTY_JSON_INVALID', `Invalid JSON property value ${JSON.stringify(text)}`, line, start + 1);
  }
}
function parseProperties(source: string, line: number): Record<string, JsonValue> {
  const properties: Record<string, JsonValue> = {};
  let index = 0;
  while (index < source.length) {
    while (/\s/u.test(source[index] ?? '')) index += 1;
    if (index >= source.length) break;
    const keyMatch = /^[A-Za-z_][A-Za-z0-9_-]*/u.exec(source.slice(index));
    if (!keyMatch) parseFailure('PROPERTY_NAME_INVALID', 'Expected a property name', line, index + 1);
    const key = keyMatch[0];
    if (forbiddenKeys.has(key)) parseFailure('PROPERTY_NAME_FORBIDDEN', `Property ${key} is forbidden`, line, index + 1);
    index += key.length;
    if (source[index] !== '=') parseFailure('PROPERTY_EQUALS_EXPECTED', `Expected = after ${key}`, line, index + 1);
    index += 1;
    const parsed = readJson(source, index, line);
    if (Object.hasOwn(properties, key)) parseFailure('PROPERTY_DUPLICATE', `Duplicate property ${key}`, line, index + 1);
    safeSet(properties, key, parsed.value);
    index = parsed.end;
    if (index < source.length && !/\s/u.test(source[index] as string)) parseFailure('PROPERTY_SPACE_EXPECTED', 'Expected whitespace between properties', line, index + 1);
  }
  return properties;
}

export function parseOrchadama(source: string): OrchadamaDocument {
  if (typeof source !== 'string') throw new OrchadamaParseError([diagnostic('SOURCE_INVALID', 'DSL source must be a string', 1, 1)]);
  const lines = source.split(/\r?\n/u);
  let sawHeader = false;
  let entry: string | undefined;
  const nodes: OrchadamaNode[] = [];
  const edges: OrchadamaEdge[] = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineNumber = lineIndex + 1;
    const text = (lines[lineIndex] ?? '').trim();
    if (!text || text.startsWith('#')) continue;
    if (!sawHeader) {
      if (text !== 'orchadama 1') parseFailure('HEADER_INVALID', 'The first statement must be exactly "orchadama 1"', lineNumber);
      sawHeader = true;
      continue;
    }
    if (text.startsWith('entry ')) {
      if (entry) parseFailure('ENTRY_DUPLICATE', 'Only one entry statement is allowed', lineNumber);
      entry = text.slice(6).trim();
      if (!idPattern.test(entry)) parseFailure('ID_INVALID', 'Invalid entry node ID', lineNumber, 7);
      continue;
    }
    if (text.startsWith('node ')) {
      const match = /^node\s+([^\s]+)\s+([^\s]+)(?:\s+([\s\S]*))?$/u.exec(text);
      if (!match) parseFailure('NODE_SYNTAX', 'Expected node <id> <kind> [property=json ...]', lineNumber);
      const id = match[1] as string;
      const kind = match[2] as OrchadamaNodeKind;
      if (!idPattern.test(id) || forbiddenKeys.has(id)) parseFailure('ID_INVALID', `Invalid node ID ${id}`, lineNumber);
      if (!kinds.has(kind)) parseFailure('NODE_KIND_INVALID', `Unknown node kind ${kind}`, lineNumber);
      nodes.push({ id, kind, properties: parseProperties(match[3] ?? '', lineNumber) });
      continue;
    }
    if (text.startsWith('edge ')) {
      const match = /^edge\s+([^\s]+)\s+([^\s]+)\s+->\s+([^\s]+)(?:\s+when\s+([\s\S]+))?$/u.exec(text);
      if (!match) parseFailure('EDGE_SYNTAX', 'Expected edge <id> <from> -> <to> [when expression]', lineNumber);
      const id = match[1] as string;
      if (!idPattern.test(id) || forbiddenKeys.has(id)) parseFailure('ID_INVALID', `Invalid edge ID ${id}`, lineNumber);
      const condition = match[4]?.trim();
      if (condition) {
        try { parseExpression(condition, { position: { line: lineNumber, column: text.indexOf(condition) + 1 } }); }
        catch (error) {
          if (error instanceof ExpressionParseError) throw new OrchadamaParseError([error.diagnostic]);
          throw error;
        }
      }
      edges.push({ id, from: match[2] as string, to: match[3] as string, ...(condition ? { condition } : {}) });
      continue;
    }
    parseFailure('STATEMENT_UNKNOWN', `Unknown statement ${JSON.stringify(text.split(/\s/u)[0])}`, lineNumber);
  }
  if (!sawHeader) parseFailure('HEADER_MISSING', 'Missing "orchadama 1" header', 1);
  const document: OrchadamaDocument = { version: ORCHADAMA_DOCUMENT_VERSION, entry: entry ?? '', nodes, edges };
  const validation = validateOrchadama(document);
  if (!validation.valid) throw new OrchadamaValidationError(validation.diagnostics);
  return document;
}

export function serializeOrchadama(document: OrchadamaDocument): string {
  const validation = validateOrchadama(document);
  if (!validation.valid) throw new OrchadamaValidationError(validation.diagnostics);
  const lines = ['orchadama 1', `entry ${document.entry}`, ''];
  for (const node of document.nodes) {
    const properties = Object.keys(node.properties).sort().map(key => `${key}=${canonicalJson(node.properties[key] as JsonValue)}`);
    lines.push(`node ${node.id} ${node.kind}${properties.length ? ' ' + properties.join(' ') : ''}`);
  }
  lines.push('');
  for (const edge of document.edges) lines.push(`edge ${edge.id} ${edge.from} -> ${edge.to}${edge.condition ? ' when ' + edge.condition : ''}`);
  return lines.join('\n') + '\n';
}

export function validateOrchadama(document: OrchadamaDocument): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  if (!document || document.version !== ORCHADAMA_DOCUMENT_VERSION || !Array.isArray(document.nodes) || !Array.isArray(document.edges)) {
    return { valid: false, diagnostics: [diagnostic('DOCUMENT_INVALID', 'Expected a version 1 document with nodes and edges')] };
  }
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const [index, node] of document.nodes.entries()) {
    const path = `nodes[${index}]`;
    if (!idPattern.test(node.id) || forbiddenKeys.has(node.id)) diagnostics.push(diagnostic('ID_INVALID', `Invalid node ID ${node.id}`, undefined, undefined, path));
    if (nodeIds.has(node.id)) diagnostics.push(diagnostic('NODE_DUPLICATE', `Duplicate node ${node.id}`, undefined, undefined, path));
    nodeIds.add(node.id);
    if (!kinds.has(node.kind)) diagnostics.push(diagnostic('NODE_KIND_INVALID', `Unknown node kind ${node.kind}`, undefined, undefined, path));
    if (!node.properties || typeof node.properties !== 'object' || Array.isArray(node.properties)) diagnostics.push(diagnostic('PROPERTIES_INVALID', 'Node properties must be an object', undefined, undefined, path));
    else for (const [key, value] of Object.entries(node.properties)) {
      if (!propertyPattern.test(key) || forbiddenKeys.has(key)) diagnostics.push(diagnostic('PROPERTY_NAME_INVALID', `Invalid property ${key}`, undefined, undefined, path));
      if (!isJsonValue(value)) diagnostics.push(diagnostic('PROPERTY_JSON_INVALID', `Property ${key} is not finite JSON data`, undefined, undefined, path));
    }
  }
  if (!idPattern.test(document.entry) || !nodeIds.has(document.entry)) diagnostics.push(diagnostic('ENTRY_MISSING', `Entry node ${document.entry || '(empty)'} does not exist`, undefined, undefined, 'entry'));
  for (const [index, edge] of document.edges.entries()) {
    const path = `edges[${index}]`;
    if (!idPattern.test(edge.id) || forbiddenKeys.has(edge.id)) diagnostics.push(diagnostic('ID_INVALID', `Invalid edge ID ${edge.id}`, undefined, undefined, path));
    if (edgeIds.has(edge.id)) diagnostics.push(diagnostic('EDGE_DUPLICATE', `Duplicate edge ${edge.id}`, undefined, undefined, path));
    edgeIds.add(edge.id);
    if (!nodeIds.has(edge.from)) diagnostics.push(diagnostic('EDGE_FROM_MISSING', `Edge ${edge.id} references missing source ${edge.from}`, undefined, undefined, path));
    if (!nodeIds.has(edge.to)) diagnostics.push(diagnostic('EDGE_TO_MISSING', `Edge ${edge.id} references missing target ${edge.to}`, undefined, undefined, path));
    if (edge.condition) {
      try { parseExpression(edge.condition); }
      catch (error) { diagnostics.push(error instanceof ExpressionParseError ? { ...error.diagnostic, path } : diagnostic('EXPRESSION_INVALID', 'Invalid edge expression', undefined, undefined, path)); }
    }
  }
  const byId = new Map(document.nodes.map(node => [node.id, node]));
  for (const node of document.nodes) {
    const outgoing = document.edges.filter(edge => edge.from === node.id);
    if (node.kind === 'output' && outgoing.length) diagnostics.push(diagnostic('OUTPUT_HAS_OUTGOING', `Output ${node.id} cannot have outgoing edges`, undefined, undefined, `nodes.${node.id}`));
    if (!['parallel', 'decision', 'loop', 'output'].includes(node.kind) && outgoing.length > 1) diagnostics.push(diagnostic('OUTGOING_ARITY', `${node.kind} ${node.id} allows at most one outgoing edge`, undefined, undefined, `nodes.${node.id}`));
    if (node.kind === 'decision' && outgoing.length === 0) diagnostics.push(diagnostic('DECISION_EMPTY', `Decision ${node.id} requires an outgoing edge`, undefined, undefined, `nodes.${node.id}`));
    if (node.kind === 'parallel' && outgoing.length === 0) diagnostics.push(diagnostic('PARALLEL_EMPTY', `Parallel ${node.id} requires an outgoing edge`, undefined, undefined, `nodes.${node.id}`));
    if (node.kind === 'loop') {
      const limit = node.properties.maxIterations;
      if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1)) diagnostics.push(diagnostic('LOOP_LIMIT_INVALID', `Loop ${node.id} maxIterations must be a positive integer`, undefined, undefined, `nodes.${node.id}`));
    }
  }
  const reachable = new Set<string>();
  const queue = nodeIds.has(document.entry) ? [document.entry] : [];
  while (queue.length) {
    const id = queue.shift() as string;
    if (reachable.has(id)) continue;
    reachable.add(id);
    for (const edge of document.edges) if (edge.from === id && !reachable.has(edge.to)) queue.push(edge.to);
  }
  for (const node of document.nodes) if (!reachable.has(node.id) && byId.has(node.id)) diagnostics.push(diagnostic('NODE_UNREACHABLE', `Node ${node.id} is unreachable from ${document.entry}`, undefined, undefined, `nodes.${node.id}`));
  return { valid: diagnostics.length === 0, diagnostics };
}

export function assertValidOrchadama(document: OrchadamaDocument): OrchadamaDocument {
  const validation = validateOrchadama(document);
  if (!validation.valid) throw new OrchadamaValidationError(validation.diagnostics);
  return document;
}
