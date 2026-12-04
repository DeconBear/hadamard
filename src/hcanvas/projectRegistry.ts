import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { resolveDataRootSync } from './dataRoot.js';

export interface HcProjectRecord {
  id: string;
  name: string;
  projectPath: string;
  workspacePath: string;
  createdAt: string;
  lastOpenedAt: string;
  favorite?: boolean;
}

interface RegistryFile {
  schema: 'hadamard-canvas-projects/1';
  projects: HcProjectRecord[];
}

const REGISTRY_SCHEMA = 'hadamard-canvas-projects/1';
let registryQueue: Promise<unknown> = Promise.resolve();

function registryRoot(): string {
  return resolveDataRootSync();
}

function registryPath(): string {
  return path.join(registryRoot(), 'projects.json');
}

function projectId(projectPath: string): string {
  return 'project_' + createHash('sha1').update(projectPath).digest('hex').slice(0, 12);
}

async function renameWithRetry(from: string, to: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try { await rename(from, to); return true; } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') return false;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  return false;
}

async function readRegistry(): Promise<RegistryFile> {
  const target = registryPath();
  let raw: string;
  try { raw = await readFile(target, 'utf8'); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { schema: REGISTRY_SCHEMA, projects: [] };
    throw error;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<RegistryFile>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.projects)) throw new Error('invalid registry');
    return { schema: REGISTRY_SCHEMA, projects: parsed.projects };
  } catch {
    // Preserve a corrupted registry instead of silently replacing it on the next write.
    await rename(target, target + '.corrupt-' + new Date().toISOString().replace(/[:.]/gu, '-')).catch(error => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    });
    return { schema: REGISTRY_SCHEMA, projects: [] };
  }
}

async function writeRegistry(registry: RegistryFile): Promise<void> {
  await mkdir(registryRoot(), { recursive: true });
  const target = registryPath();
  const payload = JSON.stringify(registry, null, 2) + '\n';
  const temporary = target + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
  await writeFile(temporary, payload, 'utf8');
  if (await renameWithRetry(temporary, target)) return;
  // Windows can transiently lock the destination (indexer/antivirus).
  await writeFile(target, payload, 'utf8');
  await rm(temporary, { force: true }).catch(() => undefined);
}

/** Serialize read-modify-write cycles so concurrent windows cannot lose favorites/timestamps. */
function mutateRegistry<T>(task: () => Promise<T>): Promise<T> {
  const run = registryQueue.then(task, task);
  registryQueue = run.then(() => undefined, () => undefined);
  return run;
}

export async function listProjects(): Promise<Array<HcProjectRecord & { workspaceExists: boolean; runningUrl: string | null }>> {
  await registryQueue;
  const registry = await readRegistry();
  return registry.projects.map(project => {
    const daemonPath = path.join(project.workspacePath, 'daemon.json');
    let runningUrl: string | null = null;
    try {
      const daemon = JSON.parse(readFileSync(daemonPath, 'utf8')) as { url?: string };
      runningUrl = daemon.url || null;
    } catch { /* not running */ }
    return { ...project, workspaceExists: existsSync(project.workspacePath), runningUrl };
  }).sort((left, right) => Number(Boolean(right.favorite)) - Number(Boolean(left.favorite)) || right.lastOpenedAt.localeCompare(left.lastOpenedAt));
}

export function registerProject(projectPath: string, name?: string): Promise<HcProjectRecord> {
  const resolvedProject = path.resolve(projectPath);
  const resolvedWorkspace = path.join(resolvedProject, '.hcanvas');
  return mutateRegistry(async () => {
    const now = new Date().toISOString();
    const registry = await readRegistry();
    const existing = registry.projects.find(project => project.projectPath === resolvedProject);
    if (existing) {
      existing.lastOpenedAt = now;
      if (name?.trim()) existing.name = name.trim();
      await writeRegistry(registry);
      return existing;
    }
    const record: HcProjectRecord = {
      id: projectId(resolvedProject),
      name: name?.trim() || path.basename(resolvedProject) || 'Project',
      projectPath: resolvedProject,
      workspacePath: resolvedWorkspace,
      createdAt: now,
      lastOpenedAt: now,
    };
    registry.projects = [record, ...registry.projects].slice(0, 100);
    await writeRegistry(registry);
    return record;
  });
}

export function touchProject(projectPath: string): Promise<void> {
  const resolved = path.resolve(projectPath);
  return mutateRegistry(async () => {
    const registry = await readRegistry();
    const project = registry.projects.find(item => item.projectPath === resolved);
    if (!project) return;
    project.lastOpenedAt = new Date().toISOString();
    await writeRegistry(registry);
  });
}

export function setProjectFavorite(projectPath: string, favorite: boolean): Promise<HcProjectRecord> {
  const resolved = path.resolve(projectPath);
  return mutateRegistry(async () => {
    const registry = await readRegistry();
    const project = registry.projects.find(item => item.projectPath === resolved);
    if (!project) throw new Error('Project is not registered: ' + resolved);
    project.favorite = favorite;
    await writeRegistry(registry);
    return { ...project };
  });
}

export function removeProject(projectPath: string): Promise<void> {
  const resolved = path.resolve(projectPath);
  return mutateRegistry(async () => {
    const registry = await readRegistry();
    registry.projects = registry.projects.filter(project => project.projectPath !== resolved);
    await writeRegistry(registry);
  });
}

export function registryFilePath(): string {
  return registryPath();
}
