import { readFile, readdir, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export type HcanvasSkillScope = 'global' | 'project';
export type HcanvasSkillInvocationMode = 'auto' | 'manual' | 'model-only';

export interface HcanvasSkillSourceInfo {
  label: string;
  url?: string;
  commit?: string;
  version?: string;
  installedAt?: string;
  updatedAt?: string;
  relationship?: 'requested' | 'dependency';
  license?: string;
  sourceType?: string;
}

export interface HcanvasSkillDependencyInfo {
  /** CLI binaries declared through metadata.requires.bins. */
  bins: string[];
  /** Environment variables declared through metadata.requires.env. */
  env: string[];
  /** Installed skills declared through metadata.requires.siblings. */
  siblingSkills: string[];
  /** allowed-tools frontmatter declarations (metadata only, never a permission grant). */
  allowedTools: string[];
  compatibility?: string;
  /** Other installed skills explicitly mentioned in backticks or as /name. */
  relatedSkills: string[];
}

export interface HcanvasSkillInfo {
  id: string;
  name: string;
  directory: string;
  scope: HcanvasSkillScope;
  path: string;
  skillFile: string;
  description: string;
  version?: string;
  invocation: HcanvasSkillInvocationMode;
  disableModelInvocation: boolean;
  userInvocable: boolean;
  argumentHint?: string;
  dependencies: HcanvasSkillDependencyInfo;
  source?: HcanvasSkillSourceInfo;
  relatedSkills: string[];
  modifiedAt?: string;
  warnings: string[];
}

export interface HcanvasSkillsRootInfo {
  path: string;
  exists: boolean;
  skillCount: number;
}

export interface HcanvasSkillsScan {
  scannedAt: string;
  workspace?: string;
  projectRoot: string;
  roots: { global: HcanvasSkillsRootInfo; project: HcanvasSkillsRootInfo };
  skills: HcanvasSkillInfo[];
  counts: { total: number; global: number; project: number; auto: number; manual: number; modelOnly: number };
  /** Names that exist in both scopes. Both entries remain listed. */
  duplicates: string[];
  diagnostics: Array<{ path: string; message: string }>;
}

export interface ScanHcanvasSkillsOptions {
  /** Hcanvas workspace (the .hcanvas dir) used only as a fallback project root. */
  workspace?: string;
  /** Explicit project root; when omitted, workspace is used. */
  projectRoot?: string | null;
  /** OS home used for the global ~/.agents/skills root. */
  homeDir?: string;
  now?: Date;
}

interface FrontmatterData {
  values: Record<string, string>;
  blocks: Record<string, string>;
  body: string;
  valid: boolean;
}

interface SourceFileContext {
  lock: Record<string, Record<string, unknown>>;
  manifests: Array<Record<string, unknown>>;
}

const FRONTMATTER_LIMIT = 64 * 1024;

function normalizeLineEndings(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function parseScalar(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (typeof parsed === 'string') return parsed;
    } catch { /* fall through */ }
    return trimmed.slice(1, -1);
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) return trimmed.slice(1, -1).replace(/''/g, "'");
  return trimmed.replace(/\s+#.*$/u, '').trim();
}

function stripCommonIndent(lines: string[]): string[] {
  const indents = lines.filter(line => line.trim()).map(line => line.match(/^\s*/u)?.[0].length ?? 0);
  const common = indents.length ? Math.min(...indents) : 0;
  return lines.map(line => (line.trim() ? line.slice(common) : ''));
}

function foldBlockLines(lines: string[]): string {
  let result = '';
  let previousBlank = true;
  for (const line of lines) {
    const blank = line.length === 0;
    if (blank) result = result.replace(/[ \t]+$/u, '') + '\n';
    else if (!previousBlank && result) result += ' ' + line;
    else result += line;
    previousBlank = blank;
  }
  return result.replace(/\n+$/u, '').trim();
}

function parseFrontmatter(content: string): FrontmatterData {
  const normalized = normalizeLineEndings(content);
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== '---') return { values: {}, blocks: {}, body: normalized.trim(), valid: true };
  const close = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (close < 0) {
    return { values: {}, blocks: {}, body: normalized.trim(), valid: false };
  }
  const values: Record<string, string> = {};
  const blocks: Record<string, string> = {};
  const fm = lines.slice(1, close);
  for (let index = 0; index < fm.length;) {
    const line = fm[index]!;
    const match = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/u);
    if (!match) { index += 1; continue; }
    const key = match[1]!;
    const raw = match[2]!.trim();
    if (/^[>|][+-]?$/u.test(raw)) {
      const block: string[] = [];
      index += 1;
      while (index < fm.length && (fm[index]!.trim() === '' || /^\s/u.test(fm[index]!))) block.push(fm[index++]!);
      const normalizedBlock = stripCommonIndent(block);
      values[key] = raw.startsWith('|') ? normalizedBlock.join('\n').replace(/\n+$/u, '') : foldBlockLines(normalizedBlock);
      blocks[key] = block.join('\n');
      continue;
    }
    if (raw === '') {
      const block: string[] = [];
      index += 1;
      while (index < fm.length && (fm[index]!.trim() === '' || /^\s/u.test(fm[index]!))) block.push(fm[index++]!);
      blocks[key] = block.join('\n');
      values[key] = block.length ? block.join('\n').trim() : '';
      continue;
    }
    values[key] = parseScalar(raw);
    index += 1;
  }
  return { values, blocks, body: lines.slice(close + 1).join('\n').trim(), valid: true };
}

function parseBoolean(value: string | undefined): boolean {
  return /^(?:true|1|yes|on)$/iu.test((value || '').trim());
}

function parseStringArray(value: string | undefined): string[] {
  const trimmed = (value || '').trim();
  if (!trimmed) return [];
  const body = trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed.slice(1, -1) : trimmed;
  return [...new Set(body.split(',').map(item => parseScalar(item.trim())).filter(Boolean))];
}

function collectRequires(json: unknown, strings: { bins: Set<string>; env: Set<string>; siblings: Set<string> }): void {
  if (!json || typeof json !== 'object') return;
  const record = json as Record<string, unknown>;
  const requires = record.requires;
  if (requires && typeof requires === 'object' && !Array.isArray(requires)) {
    const req = requires as Record<string, unknown>;
    for (const key of ['bins', 'env', 'siblings'] as const) {
      const target = key === 'bins' ? strings.bins : key === 'env' ? strings.env : strings.siblings;
      const value = req[key];
      if (Array.isArray(value)) for (const item of value) if (typeof item === 'string' && item.trim()) target.add(item.trim());
    }
  }
  for (const value of Object.values(record)) if (value && typeof value === 'object') collectRequires(value, strings);
}

function extractYamlArray(raw: string, key: string): string[] {
  const match = raw.match(new RegExp('^\\s+' + key + '\\s*:\\s*(\\[[^\\n]*\\])', 'mu'));
  return match ? parseStringArray(match[1]) : [];
}

function parseMetadata(parsed: FrontmatterData): { bins: string[]; env: string[]; siblings: string[]; homepage?: string; version?: string } {
  const raw = (parsed.blocks.metadata || parsed.values.metadata || '').trim();
  const bins = new Set<string>();
  const env = new Set<string>();
  const siblings = new Set<string>();
  let homepage = '';
  let version = '';
  if (raw.startsWith('{')) {
    try {
      const json = JSON.parse(raw) as unknown;
      collectRequires(json, { bins, env, siblings });
      if (json && typeof json === 'object') {
        const record = json as Record<string, unknown>;
        if (typeof record.homepage === 'string') homepage = record.homepage;
        if (typeof record.version === 'string') version = record.version;
        const clawdbot = record.clawdbot;
        if (clawdbot && typeof clawdbot === 'object') {
          const nested = clawdbot as Record<string, unknown>;
          if (!homepage && typeof nested.homepage === 'string') homepage = nested.homepage;
          if (!version && typeof nested.version === 'string') version = nested.version;
        }
      }
    } catch { /* metadata is optional */ }
  } else if (raw) {
    for (const key of ['bins', 'env', 'siblings'] as const) {
      const target = key === 'bins' ? bins : key === 'env' ? env : siblings;
      for (const value of extractYamlArray(raw, key)) target.add(value);
    }
    const homepageMatch = raw.match(/^\s*homepage\s*:\s*(.+)$/mu);
    if (homepageMatch) homepage = parseScalar(homepageMatch[1]!);
    const versionMatch = raw.match(/^\s*version\s*:\s*(.+)$/mu);
    if (versionMatch) version = parseScalar(versionMatch[1]!);
  }
  return {
    bins: [...bins],
    env: [...env],
    siblings: [...siblings],
    ...(homepage ? { homepage } : {}),
    ...(version ? { version } : {}),
  };
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findRelatedSkills(body: string, ownName: string, allNames: string[]): string[] {
  const related: string[] = [];
  for (const name of allNames) {
    if (name === ownName || name.length < 3) continue;
    const escaped = escapeRegExp(name);
    const pattern = new RegExp('(?:\x60/?' + escaped + '\x60|(?<![A-Za-z0-9_-])/' + escaped + '(?![A-Za-z0-9_-]))', 'u');
    if (pattern.test(body)) related.push(name);
  }
  return related.sort((left, right) => left.localeCompare(right));
}

function isoDate(value: unknown): string | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string' && value.trim()) {
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return date.toISOString();
    return value.trim();
  }
  return undefined;
}

async function readJsonRecord(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const parsed = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

async function loadSourceContext(homeDir: string): Promise<SourceFileContext> {
  const base = path.join(homeDir, '.agents');
  const lockFile = await readJsonRecord(path.join(base, '.skill-lock.json'));
  const lock = (lockFile?.skills && typeof lockFile.skills === 'object' ? lockFile.skills : {}) as Record<string, Record<string, unknown>>;
  const manifests: Array<Record<string, unknown>> = [];
  const sourcesDir = path.join(base, 'skill-sources');
  let entries: string[] = [];
  try { entries = (await readdir(sourcesDir)).filter(name => name.endsWith('.json')).sort(); } catch { /* optional */ }
  for (const entry of entries) {
    const manifest = await readJsonRecord(path.join(sourcesDir, entry));
    if (manifest && Array.isArray(manifest.installed)) manifests.push(manifest);
  }
  return { lock, manifests };
}

function manifestSourceForName(context: SourceFileContext, directory: string, scope: HcanvasSkillScope): HcanvasSkillSourceInfo | undefined {
  if (scope !== 'global') return undefined;
  for (const manifest of context.manifests) {
    const installed = (manifest.installed as Array<Record<string, unknown>>).find(item => String(item.name || '') === directory);
    if (!installed) continue;
    const label = String(installed.source || '').trim();
    if (!label) continue;
    const sources = Array.isArray(manifest.sources) ? manifest.sources as Array<Record<string, unknown>> : [];
    const match = sources.find(source => {
      const repo = String(source.repository || '').toLowerCase();
      const hay = label.toLowerCase();
      return hay.includes('pstack') ? repo.includes('pstack') : repo === hay;
    });
    const source: HcanvasSkillSourceInfo = { label };
    if (match) {
      if (typeof match.url === 'string') source.url = match.url;
      if (typeof match.commit === 'string') source.commit = match.commit;
      if (typeof match.license === 'string') source.license = match.license;
    }
    const installedAt = isoDate(manifest.installedAt);
    if (installedAt) source.installedAt = installedAt;
    if (installed.relationship === 'requested' || installed.relationship === 'dependency') source.relationship = installed.relationship;
    return source;
  }
  return undefined;
}

function lockSourceForName(context: SourceFileContext, name: string, scope: HcanvasSkillScope): HcanvasSkillSourceInfo | undefined {
  const entry = context.lock[name];
  if (!entry) return undefined;
  const label = String(entry.source || '').trim();
  if (!label) return undefined;
  const source: HcanvasSkillSourceInfo = { label };
  if (typeof entry.sourceUrl === 'string' && entry.sourceUrl) source.url = entry.sourceUrl;
  if (typeof entry.sourceType === 'string' && entry.sourceType) source.sourceType = entry.sourceType;
  if (scope === 'global') {
    const installedAt = isoDate(entry.installedAt);
    const updatedAt = isoDate(entry.updatedAt);
    if (installedAt) source.installedAt = installedAt;
    if (updatedAt) source.updatedAt = updatedAt;
  }
  return source;
}

async function metaSourceForSkill(skillDir: string, scope: HcanvasSkillScope): Promise<HcanvasSkillSourceInfo | undefined> {
  const hcanvas = await readJsonRecord(path.join(skillDir, '_hcanvas_meta.json'));
  if (hcanvas && hcanvas.managedBy === 'hcanvas-desktop') {
    const version = typeof hcanvas.version === 'string' ? hcanvas.version : undefined;
    const installedAt = isoDate(hcanvas.installedAt);
    return { label: 'Hcanvas desktop', sourceType: 'bundled', ...(version ? { version } : {}), ...(installedAt ? { installedAt } : {}) };
  }
  const skillhub = await readJsonRecord(path.join(skillDir, '_skillhub_meta.json'));
  const user = await readJsonRecord(path.join(skillDir, '_user_meta.json'));
  const meta = await readJsonRecord(path.join(skillDir, '_meta.json'));
  const rawSource = String(skillhub?.source || user?.source || '').trim().toLowerCase();
  if (rawSource === 'skillhub' || skillhub) {
    const version = typeof skillhub?.version === 'string' ? skillhub.version : (typeof meta?.version === 'string' ? meta.version : undefined);
    const installedAt = isoDate(skillhub?.installedAt);
    return { label: 'SkillHub', ...(version ? { version } : {}), ...(installedAt ? { installedAt: scope === 'global' ? installedAt : installedAt } : {}) };
  }
  if (rawSource === 'userimport' || user) {
    const installedAt = isoDate(user?.installedAt);
    return { label: 'User import', ...(installedAt ? { installedAt } : {}) };
  }
  if (meta) {
    const version = typeof meta.version === 'string' ? meta.version : undefined;
    return { label: 'SkillHub', ...(version ? { version } : {}) };
  }
  return undefined;
}

async function readSkillFolder(root: string, scope: HcanvasSkillScope, context: SourceFileContext, allNames: string[], diagnostics: HcanvasSkillsScan['diagnostics']): Promise<HcanvasSkillInfo[]> {
  let entries: import('node:fs').Dirent[] = [];
  try { entries = await readdir(root, { withFileTypes: true }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') diagnostics.push({ path: root, message: error instanceof Error ? error.message : String(error) });
    return [];
  }
  const result: HcanvasSkillInfo[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) continue;
    const skillDir = path.join(root, entry.name);
    const skillFile = path.join(skillDir, 'SKILL.md');
    let raw: string;
    try { raw = await readFile(skillFile, 'utf8'); } catch { continue; }
    try {
      const parsed = parseFrontmatter(raw);
      if (raw.length > FRONTMATTER_LIMIT) diagnostics.push({ path: skillFile, message: 'SKILL.md is larger than 64 KiB; metadata was scanned from the full file.' });
      const metadata = parseMetadata(parsed);
      const name = (parsed.values.name || entry.name).trim() || entry.name;
      const description = (parsed.values.description || '').trim()
        || parsed.body.split('\n').map(line => line.replace(/^#+\s*/u, '').trim()).find(Boolean)?.slice(0, 240)
        || 'Run the ' + name + ' skill.';
      const disableModelInvocation = parseBoolean(parsed.values['disable-model-invocation']);
      const userInvocable = parsed.values['user-invocable'] === undefined ? true : parseBoolean(parsed.values['user-invocable']);
      const invocation: HcanvasSkillInvocationMode = disableModelInvocation ? 'manual' : userInvocable ? 'auto' : 'model-only';
      const source = manifestSourceForName(context, entry.name, scope)
        || lockSourceForName(context, name, scope)
        || await metaSourceForSkill(skillDir, scope)
        || (metadata.homepage ? { label: metadata.homepage, url: metadata.homepage } : undefined);
      const sourceWithVersion = source && !source.version && (parsed.values.version || metadata.version)
        ? { ...source, version: parsed.values.version || metadata.version }
        : source;
      let modifiedAt: string | undefined;
      try { modifiedAt = isoDate((await stat(skillFile)).mtime.toISOString()); } catch { /* optional */ }
      result.push({
        id: scope + ':' + entry.name,
        name,
        directory: entry.name,
        scope,
        path: skillDir,
        skillFile,
        description,
        ...(parsed.values.version || metadata.version ? { version: parsed.values.version || metadata.version } : {}),
        invocation,
        disableModelInvocation,
        userInvocable,
        ...(parsed.values['argument-hint'] ? { argumentHint: parsed.values['argument-hint'] } : {}),
        dependencies: {
          bins: metadata.bins,
          env: metadata.env,
          siblingSkills: metadata.siblings,
          allowedTools: parseStringArray(parsed.values['allowed-tools']),
          ...(parsed.values.compatibility ? { compatibility: parsed.values.compatibility } : {}),
          relatedSkills: [],
        },
        ...(sourceWithVersion ? { source: sourceWithVersion } : {}),
        relatedSkills: [],
        ...(modifiedAt ? { modifiedAt } : {}),
        warnings: parsed.valid ? [] : ['Frontmatter has an opening delimiter but no closing delimiter.'],
      });
    } catch (error) {
      diagnostics.push({ path: skillFile, message: error instanceof Error ? error.message : String(error) });
    }
  }
  // Related-skill detection runs over all discovered names, including the same name in another scope.
  for (const skill of result) {
    try {
      const body = parseFrontmatter(await readFile(skill.skillFile, 'utf8')).body;
      skill.relatedSkills = findRelatedSkills(body, skill.name, allNames);
      skill.dependencies.relatedSkills = skill.relatedSkills;
    } catch { /* the skill was already read once; ignore */ }
  }
  return result;
}

/**
 * Scan exactly two roots, deliberately nothing else:
 *   ~/.agents/skills (global) and <projectRoot>/.agents/skills (project).
 */
export async function scanHcanvasSkills(options: ScanHcanvasSkillsOptions = {}): Promise<HcanvasSkillsScan> {
  const homeDir = path.resolve(options.homeDir || os.homedir());
  const workspace = options.workspace ? path.resolve(options.workspace) : undefined;
  const projectRoot = path.resolve(options.projectRoot || workspace || process.cwd());
  const globalRoot = path.join(homeDir, '.agents', 'skills');
  const projectSkillsRoot = path.join(projectRoot, '.agents', 'skills');
  const context = await loadSourceContext(homeDir);
  const diagnostics: HcanvasSkillsScan['diagnostics'] = [];

  const probeNames = new Set<string>();
  for (const root of [globalRoot, projectSkillsRoot]) {
    try {
      for (const entry of await readdir(root, { withFileTypes: true })) {
        if (entry.isDirectory()) probeNames.add(entry.name);
      }
    } catch { /* absent root is reported below */ }
  }
  const allNames = [...probeNames].sort((left, right) => left.localeCompare(right));
  const globalSkills = await readSkillFolder(globalRoot, 'global', context, allNames, diagnostics);
  const projectSkills = await readSkillFolder(projectSkillsRoot, 'project', context, allNames, diagnostics);
  const skills = [...globalSkills, ...projectSkills].map(skill => ({ ...skill, name: skill.name }));
  const namesSeen = new Map<string, number>();
  for (const skill of skills) namesSeen.set(skill.name, (namesSeen.get(skill.name) || 0) + 1);
  const duplicates = [...namesSeen.entries()].filter(([, count]) => count > 1).map(([name]) => name).sort();
  const counts = {
    total: skills.length,
    global: globalSkills.length,
    project: projectSkills.length,
    auto: skills.filter(skill => skill.invocation === 'auto').length,
    manual: skills.filter(skill => skill.invocation === 'manual').length,
    modelOnly: skills.filter(skill => skill.invocation === 'model-only').length,
  };
  const rootInfo = async (root: string, count: number): Promise<HcanvasSkillsRootInfo> => {
    let exists = false;
    try { exists = (await stat(root)).isDirectory(); } catch { exists = false; }
    return { path: root, exists, skillCount: count };
  };
  return {
    scannedAt: (options.now || new Date()).toISOString(),
    ...(workspace ? { workspace } : {}),
    projectRoot,
    roots: {
      global: await rootInfo(globalRoot, globalSkills.length),
      project: await rootInfo(projectSkillsRoot, projectSkills.length),
    },
    skills,
    counts,
    duplicates,
    diagnostics,
  };
}
