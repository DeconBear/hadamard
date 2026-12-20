import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HCANVAS_AGENT_SKILL_NAME = 'hcanvas';
export const HCANVAS_AGENT_SKILL_RELATIVE_DIR = path.join('.agents', 'skills', HCANVAS_AGENT_SKILL_NAME);

export interface HcanvasSkillInstallOptions {
  projectDir?: string;
  destDir?: string;
  force?: boolean;
  dryRun?: boolean;
}

export interface HcanvasSkillInstallResult {
  ok: true;
  skill: typeof HCANVAS_AGENT_SKILL_NAME;
  scope: 'global' | 'project' | 'custom';
  directory: string;
  skillFile: string;
  files: string[];
  status: 'installed' | 'already-installed' | 'would-install' | 'would-replace';
  dryRun: boolean;
}

/** Locate the skill shipped beside the compiled CLI or in the source checkout. */
export function findHcanvasAgentSkillSourceDir(): string | null {
  const candidates = new Set<string>();
  let cursor = path.dirname(fileURLToPath(import.meta.url));
  for (let depth = 0; depth < 6; depth += 1) {
    candidates.add(path.join(cursor, HCANVAS_AGENT_SKILL_RELATIVE_DIR));
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  candidates.add(path.join(process.cwd(), HCANVAS_AGENT_SKILL_RELATIVE_DIR));
  for (const candidate of candidates) {
    if (existsSync(path.join(candidate, 'SKILL.md'))) return candidate;
  }
  return null;
}

export function hcanvasAgentSkillSourceDir(): string {
  const source = findHcanvasAgentSkillSourceDir();
  if (!source) {
    throw new Error(
      'Hcanvas agent skill assets are missing from this installation. '
      + 'Reinstall the hadamard-canvas package (or run from a repository checkout).',
    );
  }
  return source;
}

function listFiles(root: string, relative = ''): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
    const child = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) files.push(...listFiles(root, child));
    else files.push(child);
  }
  return files.sort();
}

function sameContent(sourceDir: string, targetDir: string, files: readonly string[]): boolean {
  for (const file of files) {
    const target = path.join(targetDir, file);
    if (!existsSync(target)) return false;
    if (Buffer.compare(readFileSync(path.join(sourceDir, file)), readFileSync(target)) !== 0) return false;
  }
  return true;
}

export function hcanvasAgentSkillInstallDirectory(options: Pick<HcanvasSkillInstallOptions, 'projectDir' | 'destDir'>): {
  scope: HcanvasSkillInstallResult['scope'];
  directory: string;
} {
  if (options.destDir) return { scope: 'custom', directory: path.resolve(options.destDir) };
  if (options.projectDir) {
    return { scope: 'project', directory: path.join(path.resolve(options.projectDir), HCANVAS_AGENT_SKILL_RELATIVE_DIR) };
  }
  return { scope: 'global', directory: path.join(os.homedir(), HCANVAS_AGENT_SKILL_RELATIVE_DIR) };
}

/**
 * Install the bundled Hcanvas Agent Skill without touching other skills.
 * Identical copies are a no-op; a differing copy requires explicit --force.
 */
export function installHcanvasAgentSkill(options: HcanvasSkillInstallOptions = {}): HcanvasSkillInstallResult {
  if (options.destDir && options.projectDir) {
    throw new Error('Use either --project <dir> or --dest <dir>, not both.');
  }
  const source = hcanvasAgentSkillSourceDir();
  const files = listFiles(source);
  const { scope, directory } = hcanvasAgentSkillInstallDirectory(options);
  const skillFile = path.join(directory, 'SKILL.md');
  const exists = existsSync(skillFile);
  if (exists && sameContent(source, directory, files)) {
    return { ok: true, skill: HCANVAS_AGENT_SKILL_NAME, scope, directory, skillFile, files, status: 'already-installed', dryRun: Boolean(options.dryRun) };
  }
  if (exists && !options.force) {
    throw new Error(
      'Hcanvas agent skill already exists at ' + directory
      + ' with different content. Re-run with --force to replace it.',
    );
  }
  if (options.dryRun) {
    return { ok: true, skill: HCANVAS_AGENT_SKILL_NAME, scope, directory, skillFile, files, status: exists ? 'would-replace' : 'would-install', dryRun: true };
  }
  mkdirSync(directory, { recursive: true });
  cpSync(source, directory, { recursive: true, force: true });
  return { ok: true, skill: HCANVAS_AGENT_SKILL_NAME, scope, directory, skillFile, files, status: 'installed', dryRun: false };
}
