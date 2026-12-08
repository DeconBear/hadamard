import { randomUUID } from 'node:crypto';
import { rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

export async function hasDeletionMarker(deletedDir: string, docId: string): Promise<boolean> {
  try {
    await stat(path.join(deletedDir, docId + '.json'));
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

export async function persistDeletionMarker(deletedDir: string, docId: string, deletedAt: string): Promise<void> {
  const marker = path.join(deletedDir, docId + '.json');
  const temp = marker + '.' + randomUUID() + '.tmp';
  await writeFile(temp, JSON.stringify({ schema: 'hadamard-canvas-deletion/1', id: docId, deletedAt }, null, 2), 'utf8');
  await rename(temp, marker);
}
