import { execFile } from 'node:child_process';
import { chmod, rm, stat } from 'node:fs/promises';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export class HcFileDeleteError extends Error {
  constructor(
    message: string,
    public readonly file: string,
    public readonly platform: NodeJS.Platform,
    public readonly causeCode?: string,
  ) {
    super(message);
    this.name = 'HcFileDeleteError';
  }
}

export interface DeleteFileOptions {
  /** Injectable for tests; defaults to the running platform. */
  platform?: NodeJS.Platform;
}

function platformHint(platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return 'A cloud-sync client, antivirus or indexer may be holding a Windows file lock. Pause the sync client and retry; Hcanvas retries the unlink before reporting failure.';
  }
  if (platform === 'darwin') {
    return 'macOS may have the file open in Finder or a cloud provider. Close Finder previews, pause the sync client and retry.';
  }
  return 'A cloud-sync client or another process may be holding the file. Pause the sync client and retry.';
}

/**
 * Delete a document path without shelling out to del/rm.
 *
 * Node maps fs.rm to DeleteFileW on Windows and unlink on POSIX, so the
 * operation itself is portable. The platform-specific parts are lock retries,
 * clearing the Windows read-only bit, and clearing the macOS user-immutable
 * flag when a cloud client/finder left it behind.
 */
export async function deleteFileDurably(file: string, options: DeleteFileOptions = {}): Promise<void> {
  const platform = options.platform ?? process.platform;
  if (platform === 'win32') {
    // DeleteFileW can fail with EPERM for a read-only cloud placeholder. The
    // chmod is best effort; rm below still reports a precise error if locked.
    await chmod(file, 0o666).catch(() => undefined);
  } else if (platform === 'darwin') {
    // chflags is present on macOS; ignore failures for non-immutable files.
    await execFileAsync('chflags', ['nouchg', file]).catch(() => undefined);
  }
  try {
    await rm(file, {
      force: true,
      maxRetries: platform === 'win32' ? 12 : 6,
      retryDelay: platform === 'win32' ? 100 : 60,
    });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new HcFileDeleteError('Could not delete ' + file + '. ' + platformHint(platform), file, platform, code);
  }
  try {
    await stat(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  throw new HcFileDeleteError('The file still exists after deletion: ' + file + '. ' + platformHint(platform), file, platform, 'EEXIST');
}
