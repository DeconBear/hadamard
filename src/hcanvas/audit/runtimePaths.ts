import { createHash } from 'node:crypto';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { hcanvasConfigDir } from '../dataRoot.js';

export function normalizeHcanvasWorkspacePath(value: string): string {
  const resolved = path.resolve(value);
  const normalized = path.normalize(resolved);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

export async function canonicalHcanvasWorkspacePath(value: string): Promise<string> {
  const resolved = path.resolve(value);
  try { return normalizeHcanvasWorkspacePath(await realpath(resolved)); }
  catch { return normalizeHcanvasWorkspacePath(resolved); }
}

export function hcanvasWorkspaceKey(canonicalPath: string): string {
  return createHash('sha256').update(normalizeHcanvasWorkspacePath(canonicalPath)).digest('hex').slice(0, 24);
}

export async function hcanvasRuntimeDirectory(workspace: string, configHome = hcanvasConfigDir()): Promise<string> {
  const canonical = await canonicalHcanvasWorkspacePath(workspace);
  return path.join(configHome, 'runtime', 'workspaces', hcanvasWorkspaceKey(canonical));
}
