import { realpath } from 'node:fs/promises';
import path from 'node:path';

/** Resolve the nearest existing ancestor and append the missing tail. */
async function resolveExistingPrefix(target: string): Promise<string> {
  let current = target;
  const tail: string[] = [];
  for (;;) {
    try {
      const resolved = await realpath(current);
      return tail.length ? path.join(resolved, ...tail.reverse()) : resolved;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = path.dirname(current);
      if (parent === current) return target;
      tail.push(path.basename(current));
      current = parent;
    }
  }
}

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  if (!relative) return true;
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) return false;
  return true;
}

export async function assertWorkspaceFilePath(workspace: string, value: unknown, toolName: string): Promise<void> {
  if (typeof value !== 'string' || !value.trim()) throw new Error(toolName + ' requires a non-empty file_path.');
  if (!path.isAbsolute(value)) throw new Error(toolName + ' requires an absolute file_path inside the workspace.');
  const root = await resolveExistingPrefix(path.resolve(workspace));
  const target = await resolveExistingPrefix(path.resolve(value));
  const caseFold = process.platform === 'win32'
    ? (segment: string) => segment.toLowerCase()
    : (segment: string) => segment;
  if (!isInside(caseFold(root), caseFold(target))) {
    throw new Error(toolName + ' cannot access a path outside the workspace: ' + value);
  }
}

export async function assertWorkspaceSearchPath(workspace: string, value: unknown, toolName: string): Promise<void> {
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string') throw new Error(toolName + ' path must be a string.');
  if (!path.isAbsolute(value)) throw new Error(toolName + ' path must be absolute.');
  await assertWorkspaceFilePath(workspace, value, toolName);
}
