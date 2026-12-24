import { createHash, randomBytes } from 'node:crypto';
import { lstat, open, readFile, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { HcanvasSkillInfo, HcanvasSkillScope, HcanvasSkillsScan } from './skillsCatalog.js';

export const HCANVAS_SKILL_FILE_LIST_LIMIT = 3000;
export const HCANVAS_SKILL_FILE_TEXT_LIMIT = 1024 * 1024;
export const HCANVAS_SKILL_FILE_IMAGE_LIMIT = 4 * 1024 * 1024;
const MAX_SKILL_FILE_DEPTH = 32;

export type HcanvasSkillFileKind = 'file' | 'directory' | 'symlink' | 'other';

export interface HcanvasSkillFileEntry {
  /** Forward-slash relative path from the skill directory. */
  path: string;
  name: string;
  kind: HcanvasSkillFileKind;
  depth: number;
  size?: number;
}

export interface HcanvasSkillFileDiagnostic {
  path: string;
  message: string;
}

export interface HcanvasSkillFileListing {
  ok: true;
  skillId: string;
  skillName: string;
  scope: HcanvasSkillScope;
  directory: string;
  path: string;
  entries: HcanvasSkillFileEntry[];
  fileCount: number;
  directoryCount: number;
  totalBytes: number;
  truncated: boolean;
  limit: number;
  diagnostics: HcanvasSkillFileDiagnostic[];
}

export type HcanvasSkillFileContentKind = 'text' | 'image' | 'binary';

export interface HcanvasSkillFileContent {
  ok: true;
  skillId: string;
  path: string;
  name: string;
  kind: HcanvasSkillFileContentKind;
  mime: string;
  size: number;
  truncated: boolean;
  content?: string;
  dataUrl?: string;
  lineCount?: number;
  /** SHA-256 of the complete unmodified file, required for optimistic-concurrency writes. */
  hash?: string;
  message?: string;
}

export class HcSkillFileError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'HcSkillFileError';
    this.status = status;
    this.code = code;
  }
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.md': 'text/markdown', '.markdown': 'text/markdown', '.txt': 'text/plain', '.text': 'text/plain',
  '.json': 'application/json', '.jsonc': 'application/json', '.json5': 'application/json',
  '.yaml': 'application/yaml', '.yml': 'application/yaml', '.toml': 'application/toml',
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.cjs': 'text/javascript', '.jsx': 'text/javascript',
  '.ts': 'text/typescript', '.tsx': 'text/typescript', '.mts': 'text/typescript', '.cts': 'text/typescript',
  '.py': 'text/x-python', '.rb': 'text/x-ruby', '.go': 'text/x-go', '.rs': 'text/x-rust', '.java': 'text/x-java',
  '.sh': 'text/x-shellscript', '.bash': 'text/x-shellscript', '.zsh': 'text/x-shellscript', '.ps1': 'text/x-powershell',
  '.bat': 'text/x-batch', '.cmd': 'text/x-batch', '.sql': 'text/x-sql',
  '.html': 'text/html', '.htm': 'text/html', '.css': 'text/css', '.scss': 'text/css', '.less': 'text/css',
  '.xml': 'application/xml', '.svg': 'image/svg+xml', '.csv': 'text/csv', '.tsv': 'text/tab-separated-values',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.avif': 'image/avif', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.pdf': 'application/pdf', '.zip': 'application/zip', '.gz': 'application/gzip', '.wasm': 'application/wasm',
};

export function skillFileMime(name: string): string {
  return MIME_BY_EXTENSION[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

function isInsideDirectory(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

/** Normalize a user-supplied relative path; reject absolute, dot, dot-dot, empty segments and NUL. */
function normalizeRelativePath(input: string): string {
  if (typeof input !== 'string' || !input.trim()) throw new HcSkillFileError(400, 'invalid_path', 'A skill-relative file path is required.');
  if (input.includes('\0')) throw new HcSkillFileError(400, 'invalid_path', 'The path contains a NUL byte.');
  const slashed = input.replace(/\\/g, '/');
  if (slashed.startsWith('/') || /^[A-Za-z]:/.test(slashed)) throw new HcSkillFileError(400, 'invalid_path', 'The path must be relative to the skill directory.');
  const parts = slashed.split('/');
  if (parts.some(part => part === '' || part === '.' || part === '..')) throw new HcSkillFileError(400, 'invalid_path', 'The path must not contain empty, "." or ".." segments.');
  return parts.join('/');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function listSkillFiles(skill: HcanvasSkillInfo): Promise<HcanvasSkillFileListing> {
  const entries: HcanvasSkillFileEntry[] = [];
  const diagnostics: HcanvasSkillFileDiagnostic[] = [];
  let truncated = false;
  let fileCount = 0;
  let directoryCount = 0;
  let totalBytes = 0;

  async function walk(absoluteDir: string, relativeDir: string, depth: number): Promise<void> {
    if (truncated) return;
    let dirents;
    try { dirents = await readdir(absoluteDir, { withFileTypes: true }); }
    catch (error) { diagnostics.push({ path: relativeDir || '.', message: errorMessage(error) }); return; }
    dirents.sort((left, right) => {
      if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? -1 : 1;
      return left.name.localeCompare(right.name);
    });
    for (const dirent of dirents) {
      if (entries.length >= HCANVAS_SKILL_FILE_LIST_LIMIT) { truncated = true; return; }
      const relative = relativeDir ? relativeDir + '/' + dirent.name : dirent.name;
      const absolute = path.join(absoluteDir, dirent.name);
      let kind: HcanvasSkillFileKind = 'other';
      if (dirent.isDirectory()) kind = 'directory';
      else if (dirent.isFile()) kind = 'file';
      else if (dirent.isSymbolicLink()) kind = 'symlink';
      let size: number | undefined;
      if (kind === 'file') {
        try {
          const info = await lstat(absolute);
          size = info.size;
          totalBytes += info.size;
          fileCount += 1;
        } catch (error) { diagnostics.push({ path: relative, message: errorMessage(error) }); }
      } else if (kind === 'directory') directoryCount += 1;
      entries.push({ path: relative, name: dirent.name, kind, depth, ...(size === undefined ? {} : { size }) });
      if (kind === 'directory') {
        if (depth >= MAX_SKILL_FILE_DEPTH) { truncated = true; diagnostics.push({ path: relative, message: 'Directory depth limit reached.' }); continue; }
        await walk(absolute, relative, depth + 1);
      }
    }
  }

  await walk(skill.path, '', 0);
  return {
    ok: true,
    skillId: skill.id,
    skillName: skill.name,
    scope: skill.scope,
    directory: skill.directory,
    path: skill.path,
    entries,
    fileCount,
    directoryCount,
    totalBytes,
    truncated,
    limit: HCANVAS_SKILL_FILE_LIST_LIMIT,
    diagnostics,
  };
}

function looksBinary(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  let control = 0;
  for (let index = 0; index < sampleLength; index += 1) {
    const byte = buffer[index]!;
    if (byte === 0) return true;
    if (byte < 7 || (byte > 13 && byte < 32)) control += 1;
  }
  return sampleLength > 0 && control / sampleLength > 0.02;
}

function decodeUtf8(buffer: Buffer, truncated: boolean): string | null {
  try { return new TextDecoder('utf-8', { fatal: !truncated }).decode(buffer); }
  catch { return null; }
}

async function readPrefix(absolute: string, maxBytes: number): Promise<Buffer> {
  const handle = await open(absolute, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes);
    const { bytesRead } = await handle.read(buffer, 0, maxBytes, 0);
    return buffer.subarray(0, bytesRead);
  } finally { await handle.close(); }
}

export async function readSkillFile(skill: HcanvasSkillInfo, rawPath: string): Promise<HcanvasSkillFileContent> {
  const relative = normalizeRelativePath(rawPath);
  const absolute = path.resolve(skill.path, ...relative.split('/'));
  if (!isInsideDirectory(skill.path, absolute)) throw new HcSkillFileError(400, 'invalid_path', 'The path leaves the skill directory.');
  let info;
  try { info = await lstat(absolute); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new HcSkillFileError(code === 'ENOENT' ? 404 : 403, code === 'ENOENT' ? 'file_not_found' : 'file_not_readable', 'Could not read ' + relative + ': ' + errorMessage(error));
  }
  if (info.isSymbolicLink()) throw new HcSkillFileError(400, 'symlink_not_followed', 'Symbolic links are not followed for skill files.');
  if (info.isDirectory()) throw new HcSkillFileError(400, 'path_is_directory', 'The path is a directory.');
  if (!info.isFile()) throw new HcSkillFileError(400, 'not_a_file', 'The path is not a regular file.');
  let realRoot = '';
  let realTarget = '';
  try { realRoot = await realpath(skill.path); realTarget = await realpath(absolute); }
  catch (error) { throw new HcSkillFileError(404, 'file_not_found', 'Could not resolve ' + relative + ': ' + errorMessage(error)); }
  if (!isInsideDirectory(realRoot, realTarget)) throw new HcSkillFileError(400, 'invalid_path', 'The resolved path leaves the skill directory.');

  const mime = skillFileMime(relative);
  const size = info.size;
  const base = { ok: true as const, skillId: skill.id, path: relative, name: path.posix.basename(relative), mime, size };
  if (mime.startsWith('image/') && size <= HCANVAS_SKILL_FILE_IMAGE_LIMIT) {
    try {
      const image = await readPrefix(realTarget, size);
      return { ...base, kind: 'image', truncated: false, dataUrl: 'data:' + mime + ';base64,' + image.toString('base64') };
    } catch (error) { throw new HcSkillFileError(403, 'file_not_readable', 'Could not read ' + relative + ': ' + errorMessage(error)); }
  }

  const maxTextBytes = Math.min(size, HCANVAS_SKILL_FILE_TEXT_LIMIT);
  if (size === 0) return { ...base, kind: 'text', truncated: false, content: '', lineCount: 0, hash: createHash('sha256').update(Buffer.alloc(0)).digest('hex') };
  let buffer: Buffer;
  try { buffer = await readPrefix(realTarget, maxTextBytes); }
  catch (error) { throw new HcSkillFileError(403, 'file_not_readable', 'Could not read ' + relative + ': ' + errorMessage(error)); }
  const truncated = size > buffer.length;
  if (mime.startsWith('image/')) return { ...base, kind: 'binary', truncated, message: 'Image preview is limited to 4 MiB.' };
  if (looksBinary(buffer)) return { ...base, kind: 'binary', truncated, message: 'Binary file — no text preview.' };
  const text = decodeUtf8(buffer, truncated);
  if (text === null || text.includes('\uFFFD')) return { ...base, kind: 'binary', truncated, message: 'Binary file — no text preview.' };
  const normalized = text.replace(/\r\n?/g, '\n');
  return { ...base, kind: 'text', truncated, content: text, lineCount: normalized.length === 0 ? 0 : normalized.split('\n').length, ...(truncated ? {} : { hash: createHash('sha256').update(buffer).digest('hex') }) };
}

export async function writeSkillFile(skill: HcanvasSkillInfo, rawPath: string, content: string, baseHash: string): Promise<HcanvasSkillFileContent & { saved: true }> {
  const relative = normalizeRelativePath(rawPath);
  const extension = path.posix.extname(relative).toLowerCase();
  if (extension !== '.md' && extension !== '.markdown') throw new HcSkillFileError(400, 'markdown_only', 'Only Markdown skill files can be edited.');
  if (typeof content !== 'string') throw new HcSkillFileError(400, 'invalid_content', 'Markdown content must be a string.');
  if (content.includes('\0')) throw new HcSkillFileError(400, 'invalid_content', 'Markdown content must not contain NUL bytes.');
  const nextBytes = Buffer.byteLength(content, 'utf8');
  if (nextBytes > HCANVAS_SKILL_FILE_TEXT_LIMIT) throw new HcSkillFileError(413, 'content_too_large', 'Markdown content is limited to 1 MiB.');
  if (typeof baseHash !== 'string' || !/^[a-f0-9]{64}$/u.test(baseHash)) throw new HcSkillFileError(400, 'invalid_base_hash', 'A SHA-256 base hash is required for saving.');

  const absolute = path.resolve(skill.path, ...relative.split('/'));
  if (!isInsideDirectory(skill.path, absolute)) throw new HcSkillFileError(400, 'invalid_path', 'The path leaves the skill directory.');
  let info;
  try { info = await lstat(absolute); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new HcSkillFileError(code === 'ENOENT' ? 404 : 403, code === 'ENOENT' ? 'file_not_found' : 'file_not_readable', 'Could not read ' + relative + ': ' + errorMessage(error));
  }
  if (info.isSymbolicLink()) throw new HcSkillFileError(400, 'symlink_not_followed', 'Symbolic links are not followed for skill files.');
  if (info.isDirectory()) throw new HcSkillFileError(400, 'path_is_directory', 'The path is a directory.');
  if (!info.isFile()) throw new HcSkillFileError(400, 'not_a_file', 'The path is not a regular file.');
  let realRoot = '';
  let realTarget = '';
  try { realRoot = await realpath(skill.path); realTarget = await realpath(absolute); }
  catch (error) { throw new HcSkillFileError(404, 'file_not_found', 'Could not resolve ' + relative + ': ' + errorMessage(error)); }
  if (!isInsideDirectory(realRoot, realTarget)) throw new HcSkillFileError(400, 'invalid_path', 'The resolved path leaves the skill directory.');

  const current = await readFile(realTarget);
  const currentHash = createHash('sha256').update(current).digest('hex');
  if (currentHash !== baseHash) throw new HcSkillFileError(409, 'revision_conflict', 'This file changed on disk after it was opened. Reload it and review your changes before saving again.');
  const temporary = absolute + '.' + process.pid + '.' + randomBytes(6).toString('hex') + '.tmp';
  await writeFile(temporary, content, 'utf8');
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await rename(temporary, realTarget);
      return { ...(await readSkillFile(skill, relative)), saved: true };
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if ((code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') || attempt === 7) throw error;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  throw new HcSkillFileError(500, 'write_failed', 'Could not save ' + relative + '.');
}

function sameFilePath(left: string, right: string): boolean {
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

/** Permanently delete one scanned, non-symlink skill directory after the UI's explicit confirmation. */
export async function deleteSkillDirectory(skill: HcanvasSkillInfo): Promise<void> {
  const absolute = path.resolve(skill.path);
  let info;
  try { info = await lstat(absolute); }
  catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    throw new HcSkillFileError(code === 'ENOENT' ? 404 : 403, code === 'ENOENT' ? 'skill_not_found' : 'file_not_readable', 'Could not delete the skill directory: ' + errorMessage(error));
  }
  if (info.isSymbolicLink()) throw new HcSkillFileError(400, 'symlink_not_followed', 'Symbolic links are not followed for skill deletion.');
  if (!info.isDirectory()) throw new HcSkillFileError(400, 'not_a_directory', 'The skill path is not a directory.');
  const parent = path.dirname(absolute);
  const [realRoot, realTarget] = await Promise.all([realpath(parent), realpath(absolute)]);
  if (sameFilePath(realRoot, realTarget) || !sameFilePath(path.dirname(realTarget), realRoot) || !isInsideDirectory(realRoot, realTarget)) {
    throw new HcSkillFileError(400, 'invalid_path', 'Skill deletion is limited to one immediate child of the scanned skills root.');
  }
  const manifest = await lstat(path.join(realTarget, 'SKILL.md')).catch(() => null);
  if (!manifest?.isFile() || manifest.isSymbolicLink()) throw new HcSkillFileError(400, 'invalid_path', 'The deletion target must be a skill directory containing a regular SKILL.md file.');
  await rm(realTarget, { recursive: true, force: false });
}

async function readSkillJsonBody(req: IncomingMessage): Promise<{ content?: unknown; baseHash?: unknown }> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > HCANVAS_SKILL_FILE_TEXT_LIMIT + 64 * 1024) throw new HcSkillFileError(413, 'content_too_large', 'Request body is too large.');
    chunks.push(buffer);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { content?: unknown; baseHash?: unknown };
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('not an object');
    return value;
  } catch { throw new HcSkillFileError(400, 'invalid_json', 'A JSON body with content and baseHash is required.'); }
}

function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}

/**
 * Handle GET /api/skills/files?skill=<id> and GET /api/skills/file?skill=<id>&path=<rel>.
 * Returns false for other paths so the caller can continue its normal dispatch.
 */
export async function handleHcSkillFilesRoute(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
  scanSkills: () => Promise<HcanvasSkillsScan>,
): Promise<boolean> {
  if (pathname === '/api/skills' && (req.method || '') === 'DELETE') {
    try {
      const scan = await scanSkills();
      const skillId = url.searchParams.get('skill') || '';
      const skill = scan.skills.find(candidate => candidate.id === skillId);
      if (!skill) throw new HcSkillFileError(404, 'skill_not_found', 'Unknown skill: ' + skillId);
      await deleteSkillDirectory(skill);
      sendJson(res, 200, { ok: true, deleted: skillId });
    } catch (error) {
      if (error instanceof HcSkillFileError) sendJson(res, error.status, { ok: false, code: error.code, error: error.message });
      else sendJson(res, 500, { ok: false, code: 'skill_files_error', error: errorMessage(error) });
    }
    return true;
  }
  if (pathname !== '/api/skills/files' && pathname !== '/api/skills/file') return false;
  const method = req.method || 'GET';
  if ((pathname === '/api/skills/files' && method !== 'GET') || (pathname === '/api/skills/file' && method !== 'GET' && method !== 'PUT')) {
    sendJson(res, 405, { ok: false, code: 'method_not_allowed', error: 'Method not allowed.' }, { allow: pathname === '/api/skills/file' ? 'GET, PUT' : 'GET' });
    return true;
  }
  try {
    const scan = await scanSkills();
    const skillId = url.searchParams.get('skill') || '';
    const skill = scan.skills.find(candidate => candidate.id === skillId);
    if (!skill) throw new HcSkillFileError(404, 'skill_not_found', 'Unknown skill: ' + skillId);
    if (pathname === '/api/skills/files') {
      sendJson(res, 200, await listSkillFiles(skill));
    } else if (method === 'PUT') {
      const body = await readSkillJsonBody(req);
      if (typeof body.content !== 'string') throw new HcSkillFileError(400, 'invalid_content', 'Markdown content must be a string.');
      if (typeof body.baseHash !== 'string') throw new HcSkillFileError(400, 'invalid_base_hash', 'A SHA-256 base hash is required for saving.');
      sendJson(res, 200, await writeSkillFile(skill, url.searchParams.get('path') || '', body.content, body.baseHash));
    } else {
      sendJson(res, 200, await readSkillFile(skill, url.searchParams.get('path') || ''));
    }
  } catch (error) {
    if (error instanceof HcSkillFileError) sendJson(res, error.status, { ok: false, code: error.code, error: error.message });
    else sendJson(res, 500, { ok: false, code: 'skill_files_error', error: errorMessage(error) });
  }
  return true;
}
