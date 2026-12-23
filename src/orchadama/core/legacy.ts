import { assertValidOrchadama } from './dsl.js';
import { ORCHADAMA_LAYOUT_VERSION, type JsonValue, type OrchadamaDocument, type OrchadamaEdge, type OrchadamaLayoutMetadata, type OrchadamaNode, type OrchadamaNodeKind } from './types.js';

export interface LegacyImportResult {
  readonly document: OrchadamaDocument;
  readonly layout: OrchadamaLayoutMetadata;
  readonly warnings: readonly string[];
}
export class LegacyImportError extends Error {
  constructor(readonly code: 'UNSUPPORTED_SCRIPT' | 'INVALID_JSON' | 'UNSUPPORTED_DOCUMENT', message: string) { super(message); this.name = 'LegacyImportError'; }
}
function text(value: unknown): string | undefined { return typeof value === 'string' && value.trim() ? value.trim() : undefined; }
function safeId(value: string, fallback: string): string {
  let id = value.replace(/[^A-Za-z0-9_-]+/gu, '_').replace(/^[^A-Za-z_]+/u, '_');
  if (!id || !/^[A-Za-z_]/u.test(id)) id = '_' + id;
  if (['__proto__', 'prototype', 'constructor'].includes(id)) id = '_' + id;
  return id.slice(0, 80) || fallback;
}
function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  let suffix = 2;
  while (used.has(id)) id = `${base}_${suffix++}`;
  used.add(id);
  return id;
}
function singleAgent(name: string, description?: string, prompt?: string, model?: string): LegacyImportResult {
  const id = safeId(name, 'legacy_agent');
  const properties: Record<string, JsonValue> = { label: name };
  if (description) properties.description = description;
  if (prompt) properties.prompt = prompt;
  if (model) properties.legacyModel = model;
  const document: OrchadamaDocument = {
    version: 1, entry: 'legacy_input',
    nodes: [
      { id: 'legacy_input', kind: 'input', properties: { label: 'Input' } },
      { id, kind: 'agent', properties },
      { id: 'legacy_output', kind: 'output', properties: { label: 'Output' } },
    ],
    edges: [
      { id: 'legacy_edge_input', from: 'legacy_input', to: id },
      { id: 'legacy_edge_output', from: id, to: 'legacy_output' },
    ],
  };
  assertValidOrchadama(document);
  return { document, layout: { version: ORCHADAMA_LAYOUT_VERSION, nodes: {}, edges: {} }, warnings: [] };
}
function scalar(value: string): string { const trimmed = value.trim(); return /^(['"]).*\1$/u.test(trimmed) ? trimmed.slice(1, -1) : trimmed; }

export function importLegacyAgentMarkdown(source: string, fileName = 'agent.md'): LegacyImportResult {
  if (!source.startsWith('---')) return singleAgent(fileName.replace(/\.[^.]+$/u, '') || 'Imported Agent', undefined, source);
  const lines = source.split(/\r?\n/u);
  let end = 1;
  const fields = new Map<string, string>();
  for (; end < lines.length; end += 1) {
    const line = lines[end] ?? '';
    if (line.trim() === '---') { end += 1; break; }
    const match = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/u.exec(line);
    if (match) fields.set(match[1] as string, scalar(match[2] as string));
  }
  if (end > lines.length) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'Agent Markdown has an unterminated frontmatter block.');
  const name = fields.get('name') || fileName.replace(/\.[^.]+$/u, '') || 'Imported Agent';
  const result = singleAgent(name, fields.get('description'), lines.slice(end).join('\n').trim(), fields.get('model'));
  const ignored = [...fields.keys()].filter(key => !['name', 'description', 'model'].includes(key));
  return { ...result, warnings: ignored.map(key => `Ignored Agent frontmatter field: ${key}.`) };
}

function graphImport(record: Record<string, unknown>): LegacyImportResult {
  if (!Array.isArray(record.nodes) || record.nodes.length === 0) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'The legacy graph has no declarative nodes to import.');
  const warnings = new Set<string>();
  const used = new Set<string>();
  const aliases = new Map<string, string>();
  const identities = new Map<Record<string, unknown>, { id: string; rawName: string }>();
  for (const [index, value] of record.nodes.entries()) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', `Legacy graph node ${index + 1} is not an object.`);
    const raw = value as Record<string, unknown>;
    const rawName = text(raw.id) || text(raw.name) || text(raw.role) || text(raw.model) || `node_${index + 1}`;
    const id = uniqueId(safeId(rawName, `node_${index + 1}`), used);
    identities.set(raw, { id, rawName });
    for (const key of ['id', 'name', 'role', 'model']) {
      const alias = text(raw[key]);
      if (!alias) continue;
      if (aliases.has(alias) && aliases.get(alias) !== id) warnings.add(`Ambiguous legacy node reference was left to the first match: ${alias}.`);
      else aliases.set(alias, id);
    }
    for (const key of ['apiKey', 'baseURL', 'bridgeConfig', 'allowedTools', 'targetRef', 'teamRef', 'payloadTemplate', 'permissionMode', 'runtime']) {
      if (raw[key] !== undefined) warnings.add(`Ignored legacy runtime/credential field: ${key}.`);
    }
  }
  const resolve = (value: unknown): string | undefined => typeof value === 'string' ? aliases.get(value) : undefined;
  const edges: OrchadamaEdge[] = [];
  if (Array.isArray(record.edges)) {
    for (const [index, value] of record.edges.entries()) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) { warnings.add(`Skipped malformed legacy edge ${index + 1}.`); continue; }
      const raw = value as Record<string, unknown>;
      const from = resolve(raw.from);
      const to = resolve(raw.to);
      if (!from || !to) { warnings.add(`Skipped legacy edge ${index + 1} with an unresolved endpoint.`); continue; }
      if (raw.loop === true) { warnings.add(`Skipped legacy loop edge ${index + 1}; mock loop semantics require explicit DSL review.`); continue; }
      if (raw.condition !== undefined) warnings.add(`Dropped legacy edge condition on ${from} → ${to}; restricted DSL conversion is required.`);
      if (raw.trigger !== undefined && raw.trigger !== 'on_complete') warnings.add(`Imported non-completion trigger ${String(raw.trigger)} as an unconditional edge.`);
      if (raw.direction === 'undirected') warnings.add(`Imported an undirected legacy edge as forward-only ${from} → ${to}.`);
      edges.push({ id: `legacy_edge_${edges.length + 1}`, from, to });
    }
  }
  const nodes: OrchadamaNode[] = [];
  const layoutNodes: OrchadamaLayoutMetadata['nodes'] = {};
  for (const [raw, identity] of identities) {
    const legacyKind = text(raw.kind);
    let kind: OrchadamaNodeKind = legacyKind === 'task' ? 'input' : legacyKind === 'return' ? 'output' : 'agent';
    if (kind === 'agent' && edges.filter(edge => edge.from === identity.id).length > 1) {
      kind = 'parallel';
      warnings.add(`Mapped multi-outgoing Agent ${identity.id} to a parallel control node; review mock semantics.`);
    }
    const properties: Record<string, JsonValue> = { label: text(raw.role) || text(raw.name) || identity.rawName };
    if (text(raw.description)) properties.description = text(raw.description) as string;
    if (text(raw.prompt)) properties.prompt = text(raw.prompt) as string;
    if (text(raw.model)) properties.legacyModel = text(raw.model) as string;
    nodes.push({ id: identity.id, kind, properties });
    const ui = raw.ui && typeof raw.ui === 'object' && !Array.isArray(raw.ui) ? raw.ui as Record<string, unknown> : undefined;
    if (typeof ui?.x === 'number' && Number.isFinite(ui.x) && typeof ui.y === 'number' && Number.isFinite(ui.y)) {
      Object.defineProperty(layoutNodes, identity.id, { value: { position: { x: ui.x, y: ui.y } }, enumerable: true, configurable: true, writable: true });
    }
  }
  let entry = nodes.find(node => node.kind === 'input')?.id;
  if (!entry && Array.isArray(record.entryNodeIds)) entry = resolve(record.entryNodeIds[0]);
  if (!entry) entry = nodes[0]?.id;
  if (!entry) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'Cannot determine a legacy graph entry.');
  if (!nodes.some(node => node.kind === 'input')) {
    const inputId = uniqueId('legacy_input', used);
    nodes.unshift({ id: inputId, kind: 'input', properties: { label: 'Legacy Input' } });
    edges.unshift({ id: `legacy_edge_${edges.length + 1}`, from: inputId, to: entry });
    entry = inputId;
  }
  if (!nodes.some(node => node.kind === 'output')) {
    const terminals = nodes.filter(node => node.kind !== 'input' && !edges.some(edge => edge.from === node.id));
    if (terminals.length) {
      const outputId = uniqueId('legacy_output', used);
      nodes.push({ id: outputId, kind: 'output', properties: { label: 'Legacy Output' } });
      for (const terminal of terminals) edges.push({ id: `legacy_edge_${edges.length + 1}`, from: terminal.id, to: outputId });
    } else warnings.add('No terminal legacy node was available for an explicit output port.');
  }
  if (record.uiGroups !== undefined) warnings.add('Ignored legacy visual groups; explicit parallel/loop DSL nodes are required.');
  const document: OrchadamaDocument = { version: 1, entry, nodes, edges };
  assertValidOrchadama(document);
  return { document, layout: { version: ORCHADAMA_LAYOUT_VERSION, nodes: layoutNodes, edges: {} }, warnings: [...warnings].sort() };
}

export function importLegacyOrchadamaJson(source: string): LegacyImportResult {
  let value: unknown;
  try { value = JSON.parse(source); }
  catch { throw new LegacyImportError('INVALID_JSON', 'Legacy import contains invalid JSON.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'Legacy JSON must be an Agent or Graph object.');
  const record = value as Record<string, unknown>;
  if (record.script !== undefined || record.code !== undefined) throw new LegacyImportError('UNSUPPORTED_SCRIPT', 'Dynamic JavaScript workflows are not imported or executed.');
  if (record.nodes !== undefined) return graphImport(record);
  if (record.profiles !== undefined) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'Profile collections must be split so each Agent can be reviewed individually.');
  const name = text(record.name);
  if (!name) throw new LegacyImportError('UNSUPPORTED_DOCUMENT', 'The legacy Agent has no name.');
  const result = singleAgent(name, text(record.description), text(record.systemPromptAppend) || text(record.systemPrompt) || text(record.prompt), text(record.model));
  const ignored = ['apiKey', 'bridgeConfig', 'allowedTools', 'runtime', 'permissionMode', 'targetRef'].filter(key => record[key] !== undefined);
  return { ...result, warnings: ignored.map(key => `Ignored legacy runtime/credential field: ${key}.`) };
}

export function importLegacyOrchadamaContent(source: string, fileName: string): LegacyImportResult {
  if (/\.(?:[cm]?js|ts|tsx)$/iu.test(fileName)) throw new LegacyImportError('UNSUPPORTED_SCRIPT', 'Executable workflow sources are rejected; only declarative JSON and Agent Markdown are imported.');
  if (/\.md$/iu.test(fileName)) return importLegacyAgentMarkdown(source, fileName);
  return importLegacyOrchadamaJson(source);
}
