// Shared helpers for the Hcanvas Git browser UI (formatting, parsing, error shapes).
import type { HcDocument } from '../types.js';
import type { HcGitErrorBody, HcGitFileStatus, HcGitLogCommit, HcGitState } from '../git/types.js';
import { getLanguage } from './i18n.js';

export function gitIsZh(): boolean { return getLanguage() === 'zh'; }
/** Tiny localised-string helper for Git UI text. English is the source; zh is written inline. */
export function gitT(en: string, zh: string): string { return gitIsZh() ? zh : en; }

export function gitShortSha(value: string | null | undefined, length = 7): string {
  if (!value) return '';
  return value.length > length ? value.slice(0, length) : value;
}

export function gitShortRef(ref: string | null | undefined): string {
  if (!ref) return '';
  return ref.replace(/^refs\/heads\//, '').replace(/^refs\/remotes\//, '').replace(/^refs\/tags\//, '');
}

export function gitBaseName(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? path : path.slice(index + 1);
}

export function gitDirName(path: string): string {
  const index = path.lastIndexOf('/');
  return index < 0 ? '' : path.slice(0, index);
}

export function gitExtension(path: string): string {
  const name = gitBaseName(path);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot) : '';
}

export function gitDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const pad = (part: number): string => String(part).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

export function gitDateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try { return date.toLocaleString(gitIsZh() ? 'zh-CN' : 'en-US', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }); }
  catch { return value; }
}

const KIND_LETTER: Record<string, string> = {
  added: 'A', modified: 'M', deleted: 'D', renamed: 'R', copied: 'C',
  typechange: 'T', untracked: 'U', conflicted: '!', unknown: '?',
};

export function gitKindLetter(kind: string): string { return KIND_LETTER[kind] || '?'; }

export function gitKindClass(kind: string): string { return 'git-kind-' + (KIND_LETTER[kind] ? kind : 'unknown'); }

export function gitKindLabel(kind: string): string {
  switch (kind) {
    case 'added': return gitT('Added', '新增');
    case 'modified': return gitT('Modified', '修改');
    case 'deleted': return gitT('Deleted', '删除');
    case 'renamed': return gitT('Renamed', '重命名');
    case 'copied': return gitT('Copied', '复制');
    case 'typechange': return gitT('Type changed', '类型变更');
    case 'untracked': return gitT('Untracked', '未跟踪');
    case 'conflicted': return gitT('Conflicted', '冲突');
    default: return gitT('Changed', '已变更');
  }
}

export function gitFileKind(file: HcGitFileStatus): string {
  if (file.conflicted) return 'conflicted';
  if (file.untracked) return 'untracked';
  return file.kind && file.kind !== 'unknown' ? file.kind : 'modified';
}

export function gitStateChangeCount(state: HcGitState | null | undefined): number {
  if (!state || !state.counts) return 0;
  return (state.counts.staged || 0) + (state.counts.unstaged || 0) + (state.counts.untracked || 0) + (state.counts.conflicted || 0);
}

export interface GitErrorInfo {
  message: string;
  code?: string;
  hint?: string;
  state?: HcGitState;
}

/** Extract the structured /api/git error (the shared api() wrapper throws an error with a payload). */
export function gitErrorInfo(error: unknown): GitErrorInfo {
  const candidate = error as { message?: unknown; payload?: unknown } | null;
  const payload = candidate && candidate.payload && typeof candidate.payload === 'object'
    ? candidate.payload as Partial<HcGitErrorBody> & { error?: string }
    : null;
  const message = payload?.error || (candidate?.message ? String(candidate.message) : gitT('Git operation failed', 'Git 操作失败'));
  return { message, ...(payload?.code ? { code: payload.code } : {}), ...(payload?.hint ? { hint: payload.hint } : {}), ...(payload?.state ? { state: payload.state } : {}) };
}

export function gitErrorText(error: unknown): string {
  const info = gitErrorInfo(error);
  return info.hint ? info.message + ' — ' + info.hint : info.message;
}

export interface GitRefBadge { label: string; kind: 'head' | 'branch' | 'remote' | 'tag'; }

export function gitRefBadges(commit: HcGitLogCommit): GitRefBadge[] {
  const badges: GitRefBadge[] = [];
  if (commit.refs?.head) badges.push({ label: 'HEAD', kind: 'head' });
  for (const branch of commit.refs?.branches || []) badges.push({ label: branch, kind: 'branch' });
  for (const remote of commit.refs?.remoteBranches || []) badges.push({ label: remote, kind: 'remote' });
  for (const tag of commit.refs?.tags || []) badges.push({ label: tag, kind: 'tag' });
  return badges;
}

export function gitRefBadgesHtml(commit: HcGitLogCommit): string {
  const badges = gitRefBadges(commit);
  if (!badges.length) return '';
  return badges.map(badge => '<span class="git-ref-badge git-ref-' + badge.kind + '" title="' + (badge.kind === 'head' ? 'HEAD' : badge.label.replace(/"/g, '&quot;')) + '">' + badge.label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</span>').join('');
}

/* ---- Unified patch parsing (rendered by the diff tab) ---- */

export type GitPatchLineKind = 'ctx' | 'add' | 'del' | 'meta';

export interface GitPatchLine {
  kind: GitPatchLineKind;
  text: string;
  oldNo: number | null;
  newNo: number | null;
}

export interface GitPatchHunk {
  header: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: GitPatchLine[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

export function parseGitPatch(patch: string): GitPatchHunk[] {
  const raw = patch.replace(/\r\n/g, '\n').split('\n');
  if (raw.length && raw[raw.length - 1] === '') raw.pop();
  const hunks: GitPatchHunk[] = [];
  let current: GitPatchHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  for (const line of raw) {
    const match = HUNK_HEADER.exec(line);
    if (match) {
      const oldStart = Number(match[1]);
      const oldCount = match[2] === undefined ? 1 : Number(match[2]);
      const newStart = Number(match[3]);
      const newCount = match[4] === undefined ? 1 : Number(match[4]);
      current = { header: line, oldStart, oldCount, newStart, newCount, lines: [] };
      hunks.push(current);
      oldNo = oldStart;
      newNo = newStart;
      continue;
    }
    if (!current) continue;
    if (line.startsWith('diff --git ')) { current = null; continue; }
    if (line.startsWith('\\')) { current.lines.push({ kind: 'meta', text: line, oldNo: null, newNo: null }); continue; }
    if (line.startsWith('+')) { current.lines.push({ kind: 'add', text: line.slice(1), oldNo: null, newNo: newNo++ }); continue; }
    if (line.startsWith('-')) { current.lines.push({ kind: 'del', text: line.slice(1), oldNo: oldNo++, newNo: null }); continue; }
    if (line.startsWith(' ')) { current.lines.push({ kind: 'ctx', text: line.slice(1), oldNo: oldNo++, newNo: newNo++ }); continue; }
    if (line === '') { current.lines.push({ kind: 'ctx', text: '', oldNo: oldNo++, newNo: newNo++ }); continue; }
    current = null;
  }
  return hunks;
}

export interface GitSplitRow {
  kind: 'ctx' | 'change' | 'meta';
  old: GitPatchLine | null;
  new: GitPatchLine | null;
}

/** Group a hunk's -/+ runs into aligned side-by-side rows. */
export function buildGitSplitRows(hunks: GitPatchHunk[]): GitSplitRow[] {
  const rows: GitSplitRow[] = [];
  for (const hunk of hunks) {
    let index = 0;
    const lines = hunk.lines;
    while (index < lines.length) {
      const line = lines[index]!;
      if (line.kind === 'ctx') { rows.push({ kind: 'ctx', old: line, new: line }); index += 1; continue; }
      if (line.kind === 'meta') { rows.push({ kind: 'meta', old: line, new: line }); index += 1; continue; }
      const removed: GitPatchLine[] = [];
      const added: GitPatchLine[] = [];
      while (index < lines.length && lines[index]!.kind === 'del') { removed.push(lines[index]!); index += 1; }
      while (index < lines.length && lines[index]!.kind === 'add') { added.push(lines[index]!); index += 1; }
      if (!removed.length && !added.length) { rows.push({ kind: 'meta', old: line, new: line }); index += 1; continue; }
      const count = Math.max(removed.length, added.length);
      for (let i = 0; i < count; i += 1) rows.push({ kind: 'change', old: removed[i] || null, new: added[i] || null });
    }
  }
  return rows;
}

export function gitPatchLineCount(hunks: GitPatchHunk[]): number {
  let total = 0;
  for (const hunk of hunks) total += hunk.lines.length;
  return total;
}

export function gitLimitHunks(hunks: GitPatchHunk[], maxLines: number): { hunks: GitPatchHunk[]; omitted: number } {
  let used = 0;
  let omitted = 0;
  const kept: GitPatchHunk[] = [];
  for (const hunk of hunks) {
    if (used >= maxLines) { omitted += hunk.lines.length; continue; }
    const remaining = maxLines - used;
    if (hunk.lines.length <= remaining) { kept.push(hunk); used += hunk.lines.length; continue; }
    kept.push({ ...hunk, lines: hunk.lines.slice(0, remaining) });
    omitted += hunk.lines.length - remaining;
    used = maxLines;
  }
  return { hunks: kept, omitted };
}

/** Parse HcDocument JSON for semantic diffs; returns null on malformed/truncated content. */
export function parseHcDocument(text: string | undefined | null): HcDocument | null {
  if (!text) return null;
  try {
    const value = JSON.parse(text) as unknown;
    if (!value || typeof value !== 'object') return null;
    const doc = value as Partial<HcDocument>;
    return Array.isArray(doc.pages) ? doc as HcDocument : null;
  } catch { return null; }
}

export function gitDocumentBasename(path: string): string { return gitBaseName(path); }
