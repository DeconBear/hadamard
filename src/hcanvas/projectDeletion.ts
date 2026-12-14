import { lstat, rm } from 'node:fs/promises';
import path from 'node:path';

export interface DeletableProject {
  name: string;
  projectPath: string;
  workspacePath: string;
}

export interface ProjectDeletionDependencies {
  listProjects(): Promise<DeletableProject[]>;
  removeProject(projectPath: string): Promise<void>;
  closeProjectWindows(projectPath: string): Promise<void> | void;
  homeDir: string;
  dataRoot: string;
  deleteDirectory?(target: string): Promise<void>;
}

export interface ProjectDeletionResult {
  ok: true;
  name: string;
  deletedPath: string;
}

function normalized(value: string): string {
  return path.resolve(value).toLowerCase();
}

export async function deleteRegisteredProject(
  projectPath: string,
  confirmName: string,
  deps: ProjectDeletionDependencies,
): Promise<ProjectDeletionResult> {
  if (!projectPath || !path.isAbsolute(projectPath)) throw new Error('A registered absolute project path is required.');
  const resolved = path.resolve(projectPath);
  const projects = await deps.listProjects();
  const project = projects.find(item => normalized(item.projectPath) === normalized(resolved));
  if (!project) throw new Error('Project is not registered: ' + resolved);
  if (confirmName.trim() !== project.name) throw new Error('The project name does not match. Type the exact project name to confirm deletion.');

  const root = path.parse(resolved).root;
  const protectedPaths = [deps.homeDir, deps.dataRoot].filter(Boolean).map(value => path.resolve(value));
  if (normalized(resolved) === normalized(root) || protectedPaths.some(value => normalized(value) === normalized(resolved))) {
    throw new Error('Refusing to delete a protected directory: ' + resolved);
  }
  for (const value of protectedPaths) {
    if (normalized(value).startsWith(normalized(resolved) + path.sep)) {
      throw new Error('Refusing to delete a project that contains Hcanvas application data: ' + resolved);
    }
  }

  await deps.closeProjectWindows(resolved);

  let exists = true;
  try {
    const info = await lstat(resolved);
    if (!info.isDirectory() && !info.isSymbolicLink()) throw new Error('The registered project path is not a directory: ' + resolved);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    exists = false;
  }
  if (exists) await (deps.deleteDirectory ?? (target => rm(target, { recursive: true, force: true })))(resolved);
  await deps.removeProject(resolved);
  return { ok: true, name: project.name, deletedPath: resolved };
}
