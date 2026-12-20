// Git diff workspace tabs: commit detail, compare, and working-tree file diffs.
import type { HcDocument } from '../types.js';
import type { HcGitCompareFile, HcGitCompareResponse, HcGitDiffResponse, HcGitLogCommit } from '../git/types.js';
import type { WorkspaceViewTab } from './fileBrowser.js';
import type { GitApi, GitWrite } from './gitApi.js';
import { esc } from './utils.js';
import {
  buildGitSplitRows, gitBaseName, gitDateTime, gitKindClass, gitKindLetter, gitKindLabel,
  gitLimitHunks, gitRefBadgesHtml, gitShortRef, gitShortSha, gitT,
  parseGitPatch, parseHcDocument, type GitPatchHunk, type GitPatchLine,
} from './gitFormat.js';
import { renderRevisionDiff } from './historyPanel.js';
import { renderMarkdownHtml } from '../markdown.js';
import { sanitizeMarkdownHtml } from './markdownSanitize.js';

export interface GitDiffViewOptions {
  api: GitApi;
  write: GitWrite;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): Promise<boolean>;
  copyText(text: string, message?: string): Promise<void>;
  openViewTab(tab: WorkspaceViewTab): void;
}

export interface GitDiffOpener {
  openCommit(commit: HcGitLogCommit): void;
  openCompare(base: string, head: string): void;
  openWorktreeFile(path: string): void;
}

type DiffSpec =
  | { kind: 'commit'; commit: HcGitLogCommit }
  | { kind: 'compare'; base: string; head: string }
  | { kind: 'worktree'; path: string };

type DiffFormat = 'semantic' | 'raw' | 'diff' | 'preview';
type DiffView = 'unified' | 'split';

const SPLIT_MIN_WIDTH = 620;
const RENDER_LINE_CAP = 3000;

function emptyHcDocument(): HcDocument {
  return { schema: 'hadamard-canvas/1', id: '', title: '', revision: 0, createdAt: '', updatedAt: '', pages: [], proposals: [], history: [] } as unknown as HcDocument;
}

function safeImageUrl(value: string | undefined): string {
  const url = value || '';
  return /^data:image\/[a-z0-9.+-]+;base64,/i.test(url) ? url : '';
}

function canSemantic(diff: HcGitDiffResponse): boolean {
  if (!diff.isHcanvasDocument || diff.binary || diff.contentTruncated) return false;
  if (diff.oldExists && !parseHcDocument(diff.oldText)) return false;
  if (diff.newExists && !parseHcDocument(diff.newText)) return false;
  return Boolean(parseHcDocument(diff.oldText) || parseHcDocument(diff.newText));
}

function specTitle(spec: DiffSpec): string {
  if (spec.kind === 'commit') return gitT('Commit ', '提交 ') + gitShortSha(spec.commit.sha, 10);
  if (spec.kind === 'compare') return gitT('Compare ', '比较 ') + gitShortRef(spec.base) + ' → ' + (spec.head === 'WORKTREE' ? gitT('working tree', '工作区') : gitShortRef(spec.head));
  return gitT('Working tree diff', '工作区差异') + ' · ' + gitBaseName(spec.path);
}

function specId(spec: DiffSpec): string {
  if (spec.kind === 'commit') return 'git-diff:commit:' + spec.commit.sha;
  if (spec.kind === 'compare') return 'git-diff:compare:' + spec.base + '..' + spec.head;
  return 'git-diff:worktree:' + spec.path;
}

export function createGitDiffOpener(options: GitDiffViewOptions): GitDiffOpener {
  const open = (spec: DiffSpec): void => {
    options.openViewTab({
      id: specId(spec),
      title: specTitle(spec),
      icon: 'Δ',
      mount: host => mountGitDiffTab(spec, host, options),
    });
  };
  return {
    openCommit: commit => open({ kind: 'commit', commit }),
    openCompare: (base, head) => open({ kind: 'compare', base, head }),
    openWorktreeFile: path => open({ kind: 'worktree', path }),
  };
}

interface DiffLocal {
  disposed: boolean;
  listSeq: number;
  diffSeq: number;
  files: HcGitCompareFile[];
  compare: HcGitCompareResponse | null;
  selected: string;
  listing: boolean;
  listError: string;
  diff: HcGitDiffResponse | null;
  diffLoading: boolean;
  diffError: string;
  view: DiffView;
  formats: Map<string, DiffFormat>;
  full: boolean;
  showAllLines: boolean;
  narrow: boolean;
  mutating: boolean;
  base: string;
  head: string;
}

function mountGitDiffTab(spec: DiffSpec, host: HTMLElement, options: GitDiffViewOptions): { dispose(): void } {
  host.classList.add('git-diff-host');
  const local: DiffLocal = {
    disposed: false, listSeq: 0, diffSeq: 0, files: [], compare: null, selected: '',
    listing: true, listError: '', diff: null, diffLoading: false, diffError: '',
    view: 'unified', formats: new Map(), full: false, showAllLines: false,
    narrow: false, mutating: false,
    base: spec.kind === 'compare' ? spec.base : '',
    head: spec.kind === 'compare' ? spec.head : '',
  };
  local.narrow = host.clientWidth > 0 ? host.clientWidth < SPLIT_MIN_WIDTH : window.innerWidth < 1000;

  const effectiveView = (): DiffView => local.view === 'split' && !local.narrow ? 'split' : 'unified';

  function defaultFormat(diff: HcGitDiffResponse): DiffFormat {
    if (diff.isHcanvasDocument) return canSemantic(diff) ? 'semantic' : 'raw';
    if (diff.isNotebook) return 'diff';
    return 'raw';
  }

  function currentFormat(diff: HcGitDiffResponse): DiffFormat {
    const chosen = local.formats.get(diff.path);
    if (chosen === 'semantic') return canSemantic(diff) ? 'semantic' : 'raw';
    if (chosen === 'preview') return diff.isNotebook ? 'preview' : 'raw';
    if (chosen === 'diff') return 'diff';
    if (chosen === 'raw') return 'raw';
    return defaultFormat(diff);
  }

  function diffQueryFor(path: string): { mode: 'commit' | 'range' | 'worktree'; path: string; commit?: string; base?: string; head?: string; full: boolean } {
    if (spec.kind === 'commit') return { mode: 'commit', path, commit: spec.commit.sha, full: local.full };
    if (spec.kind === 'compare') {
      if (local.head === 'WORKTREE') return { mode: 'worktree', path, base: local.base, head: 'WORKTREE', full: local.full };
      return { mode: 'range', path, base: local.base, head: local.head, full: local.full };
    }
    return { mode: 'worktree', path, full: local.full };
  }

  function summaryHtml(): string {
    const compare = local.compare;
    if (!compare) return spec.kind === 'worktree' ? esc(spec.path) : '';
    const count = compare.files.length;
    const filesLabel = count === 1 ? gitT('1 file', '1 个文件') : gitT(count + ' files', count + ' 个文件');
    return esc(filesLabel) + ' · <span class="git-stat-add">+' + compare.additions + '</span> <span class="git-stat-del">−' + compare.deletions + '</span>' +
      (compare.truncated ? ' · ' + esc(gitT('file list truncated', '文件列表已截断')) : '');
  }

  function commitBody(message: string): string {
    const lines = (message || '').replace(/\r\n/g, '\n').split('\n');
    lines.shift();
    return lines.join('\n').trim();
  }

  function commitDetailHtml(): string {
    if (spec.kind !== 'commit') return '';
    const commit = spec.commit;
    const body = commitBody(commit.message);
    const parent = commit.parents.length
      ? esc(gitT('parent', '父提交')) + ' ' + commit.parents.map(p => '<code>' + esc(gitShortSha(p)) + '</code>').join(' ')
      : esc(gitT('root commit', '根提交'));
    return '<div class="git-commit-detail">' +
      '<div class="git-commit-subjectline"><h2 class="git-commit-subject">' + esc(commit.subject) + '</h2>' + gitRefBadgesHtml(commit) + '</div>' +
      (body ? '<pre class="git-commit-message">' + esc(body) + '</pre>' : '') +
      '<div class="git-commit-meta">' +
      '<button type="button" class="git-sha-copy" data-git-copy-sha="' + esc(commit.sha) + '" title="' + esc(gitT('Copy full SHAs', '复制完整 SHA')) + '">' + esc(commit.sha) + '</button>' +
      '<span>' + esc(commit.author) + ' &lt;' + esc(commit.email) + '&gt;</span>' +
      '<span>' + esc(gitDateTime(commit.date)) + '</span>' +
      '<span class="git-commit-parent">' + parent + '</span>' +
      '</div></div>';
  }

  function filesHtml(): string {
    if (local.listing) return '<aside class="git-diff-files" aria-label="Changed files"><div class="git-diff-files-note">' + esc(gitT('Loading files…', '正在加载文件…')) + '</div></aside>';
    if (local.listError) return '<aside class="git-diff-files" aria-label="Changed files"><div class="git-diff-files-note git-error-text">' + esc(local.listError) + '</div></aside>';
    if (!local.files.length) return '<aside class="git-diff-files" aria-label="Changed files"><div class="git-diff-files-note">' + esc(gitT('No changed files.', '没有变更的文件。')) + '</div></aside>';
    const items = local.files.map(file => {
      const active = file.path === local.selected;
      const old = file.oldPath && file.oldPath !== file.path
        ? '<small class="git-diff-file-old">' + esc(gitT('from ', '来自 ')) + esc(file.oldPath) + '</small>'
        : '';
      return '<button type="button" class="git-diff-file' + (active ? ' active' : '') + '" data-git-file="' + esc(file.path) + '" aria-pressed="' + (active ? 'true' : 'false') + '" title="' + esc(file.path) + '">' +
        '<span class="git-file-badge ' + gitKindClass(file.status) + '" title="' + esc(gitKindLabel(file.status)) + '">' + esc(gitKindLetter(file.status)) + '</span>' +
        '<span class="git-diff-file-copy"><span class="git-diff-file-path">' + esc(file.path) + '</span>' + old + '</span>' +
        '<span class="git-diff-file-stats"><span class="git-stat-add">+' + file.additions + '</span><span class="git-stat-del">−' + file.deletions + '</span></span>' +
        '</button>';
    }).join('');
    return '<aside class="git-diff-files" aria-label="' + esc(gitT('Changed files', '变更文件')) + '">' +
      '<div class="git-diff-files-head">' + esc(gitT('Changed files', '变更文件')) + ' <span class="git-count-badge">' + local.files.length + '</span></div>' +
      items + '</aside>';
  }

  function fmtButton(value: DiffFormat, label: string, format: DiffFormat, disabled: boolean): string {
    const active = value === format;
    return '<button type="button" class="git-toolbtn' + (active ? ' active' : '') + '" data-git-diff-format="' + value + '" aria-pressed="' + (active ? 'true' : 'false') + '"' + (disabled ? ' disabled' : '') + '>' + esc(label) + '</button>';
  }

  function toolbarHtml(diff: HcGitDiffResponse): string {
    const format = currentFormat(diff);
    let left = '';
    if (diff.isHcanvasDocument) {
      left += fmtButton('semantic', gitT('Semantic', '语义'), format, !canSemantic(diff));
      left += fmtButton('raw', gitT('Raw JSON', '原始 JSON'), format, false);
    } else if (diff.isNotebook) {
      left += fmtButton('diff', gitT('Line diff', '行差异'), format, false);
      left += fmtButton('preview', gitT('Rendered preview', '渲染预览'), format, false);
    }
    let viewToggle = '';
    if (format === 'raw' || format === 'diff') {
      const view = effectiveView();
      viewToggle = '<div class="git-diff-viewtoggle" role="group" aria-label="' + esc(gitT('Diff layout', '差异布局')) + '">' +
        '<button type="button" class="git-toolbtn' + (view === 'unified' ? ' active' : '') + '" data-git-diff-view="unified" aria-pressed="' + (view === 'unified' ? 'true' : 'false') + '">' + esc(gitT('Unified', '统一')) + '</button>' +
        '<button type="button" class="git-toolbtn' + (view === 'split' ? ' active' : '') + '" data-git-diff-view="split" aria-pressed="' + (view === 'split' ? 'true' : 'false') + '">' + esc(gitT('Side by side', '并排')) + '</button>' +
        '</div>';
    }
    let right = '';
    if (diff.patchTruncated && !local.full) right += '<button type="button" class="btn tiny" data-git-diff-action="full"' + (local.diffLoading ? ' disabled' : '') + '>' + esc(gitT('Load full patch', '加载完整补丁')) + '</button>';
    if (spec.kind === 'commit' && diff.newExists && diff.status !== 'deleted') right += '<button type="button" class="btn tiny" data-git-diff-action="restore"' + (local.mutating ? ' disabled' : '') + '>' + esc(gitT('Restore file to this version', '恢复文件到此版本')) + '</button>';
    const groups = (left ? '<div class="git-diff-toolgroup">' + left + '</div>' : '') + viewToggle;
    return '<div class="git-diff-toolbar">' + groups + '<span class="git-diff-toolspacer"></span>' + right + '</div>';
  }

  function splitSide(line: GitPatchLine | null, side: 'old' | 'new'): string {
    if (!line) return '<div class="git-diff-split-side git-diff-split-empty"></div>';
    const number = side === 'old' ? line.oldNo : line.newNo;
    const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : line.kind === 'meta' ? '' : ' ';
    return '<div class="git-diff-split-side git-diff-' + line.kind + '"><span class="git-diff-num">' + (number === null ? '' : number) + '</span><span class="git-diff-sign">' + sign + '</span><span class="git-diff-code">' + esc(line.text) + '</span></div>';
  }

  function renderUnified(hunks: GitPatchHunk[]): string {
    let html = '<div class="git-diff-lines git-diff-unified" data-git-diff-render="unified">';
    for (const hunk of hunks) {
      html += '<div class="git-diff-hunk">' + esc(hunk.header) + '</div>';
      for (const line of hunk.lines) {
        const sign = line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : line.kind === 'meta' ? '' : ' ';
        html += '<div class="git-diff-line git-diff-' + line.kind + '"><span class="git-diff-num">' + (line.oldNo === null ? '' : line.oldNo) + '</span><span class="git-diff-num">' + (line.newNo === null ? '' : line.newNo) + '</span><span class="git-diff-sign">' + sign + '</span><span class="git-diff-code">' + esc(line.text) + '</span></div>';
      }
    }
    return html + '</div>';
  }

  function renderSplit(hunks: GitPatchHunk[]): string {
    let html = '<div class="git-diff-lines git-diff-split" data-git-diff-render="split">';
    html += '<div class="git-diff-split-cols"><span>' + esc(gitT('Before', '修改前')) + '</span><span>' + esc(gitT('After', '修改后')) + '</span></div>';
    for (const hunk of hunks) {
      html += '<div class="git-diff-split-hunk">' + esc(hunk.header) + '</div>';
      for (const row of buildGitSplitRows([hunk])) {
        html += '<div class="git-diff-split-row">' + splitSide(row.old, 'old') + splitSide(row.new, 'new') + '</div>';
      }
    }
    return html + '</div>';
  }

  function lineDiffHtml(diff: HcGitDiffResponse): string {
    const hunks = parseGitPatch(diff.patch || '');
    if (!hunks.length) {
      if ((diff.patch || '').trim()) return '<pre class="git-diff-rawpatch">' + esc(diff.patch) + '</pre>';
      return '<div class="git-diff-empty">' + esc(gitT('No textual changes in this file.', '此文件没有文本差异。')) + '</div>';
    }
    let rendered = hunks;
    let omitted = 0;
    if (!local.showAllLines) {
      const limited = gitLimitHunks(hunks, RENDER_LINE_CAP);
      rendered = limited.hunks;
      omitted = limited.omitted;
    }
    const linesHtml = effectiveView() === 'split' ? renderSplit(rendered) : renderUnified(rendered);
    if (!omitted) return linesHtml;
    return linesHtml +
      '<div class="git-diff-truncnote"><span>' + esc(gitT(omitted + ' more lines are hidden.', '还有 ' + omitted + ' 行未显示。')) + '</span>' +
      '<button type="button" class="btn tiny" data-git-diff-action="show-all">' + esc(gitT('Show all lines', '显示全部行')) + '</button></div>';
  }

  function semanticHtml(diff: HcGitDiffResponse): string {
    const before = parseHcDocument(diff.oldText) || (diff.oldExists ? null : emptyHcDocument());
    const after = parseHcDocument(diff.newText) || (diff.newExists ? null : emptyHcDocument());
    if (!before || !after) {
      return '<div class="git-diff-empty">' + esc(gitT('Semantic diff is unavailable for this document; showing the line diff.', '无法为该文档生成语义差异，改为显示行差异。')) + '</div>' + lineDiffHtml(diff);
    }
    try { return '<div class="git-semantic-diff history-diff">' + renderRevisionDiff(before, after) + '</div>'; }
    catch { return lineDiffHtml(diff); }
  }

  function markdownHtml(text: string): string {
    try { return sanitizeMarkdownHtml(renderMarkdownHtml(text)); }
    catch { return '<pre>' + esc(text) + '</pre>'; }
  }

  function notebookPreviewHtml(diff: HcGitDiffResponse): string {
    const pane = (label: string, text: string, exists: boolean): string => '<section class="git-md-pane" data-git-md-pane="' + (label === gitT('Before', '修改前') ? 'before' : 'after') + '"><h4>' + esc(label) + '</h4>' +
      (exists ? '<div class="git-md-rendered">' + markdownHtml(text) + '</div>' : '<p class="git-empty-small">' + esc(gitT('Not present in this version.', '此版本中不存在。')) + '</p>') + '</section>';
    return '<div class="git-md-compare">' +
      pane(gitT('Before', '修改前'), diff.oldText || '', diff.oldExists) +
      pane(gitT('After', '修改后'), diff.newText || '', diff.newExists) +
      '</div>';
  }

  function imageFigure(image: { mime: string; dataUrl: string } | undefined, label: string, exists: boolean): string {
    let inner = '<div class="git-image-missing">' + esc(exists ? gitT('Image preview unavailable', '图片预览不可用') : gitT('Not present', '不存在')) + '</div>';
    if (image) {
      const url = safeImageUrl(image.dataUrl);
      if (url) inner = '<img src="' + esc(url) + '" alt="' + esc(label) + '" loading="lazy">';
    }
    return '<figure class="git-image-figure"><figcaption>' + esc(label) + '</figcaption>' + inner + '</figure>';
  }

  function binaryHtml(diff: HcGitDiffResponse): string {
    if (diff.oldImage || diff.newImage) {
      return '<div class="git-image-compare">' +
        imageFigure(diff.oldImage, gitT('Before', '修改前'), diff.oldExists) +
        imageFigure(diff.newImage, gitT('After', '修改后'), diff.newExists) +
        '</div>' +
        '<p class="git-hint git-binary-note">' + esc(gitT('Image binary comparison · no text diff.', '图片二进制比较 · 无文本差异。')) + '</p>';
    }
    const existsText = (value: boolean): string => value ? gitT('present', '存在') : gitT('absent', '不存在');
    return '<div class="git-binary-meta">' +
      '<div class="git-binary-icon" aria-hidden="true">BIN</div>' +
      '<div class="git-binary-copy"><strong>' + esc(gitT('Binary file', '二进制文件')) + '</strong>' +
      '<p>' + esc(gitT('A text diff is not available for this file. Showing metadata only.', '此文件无法显示文本差异，仅显示元数据。')) + '</p>' +
      '<dl class="git-binary-facts">' +
      '<div><dt>' + esc(gitT('Path', '路径')) + '</dt><dd><code>' + esc(diff.path) + '</code></dd></div>' +
      '<div><dt>' + esc(gitT('Status', '状态')) + '</dt><dd>' + esc(gitKindLabel(diff.status)) + '</dd></div>' +
      '<div><dt>' + esc(gitT('Before / after', '变更前后')) + '</dt><dd>' + esc(existsText(diff.oldExists) + ' → ' + existsText(diff.newExists)) + '</dd></div>' +
      '<div><dt>' + esc(gitT('Text stats', '文本统计')) + '</dt><dd>+' + diff.additions + ' / −' + diff.deletions + '</dd></div>' +
      '</dl></div></div>';
  }

  function bodyHtml(diff: HcGitDiffResponse): string {
    const format = currentFormat(diff);
    const notes: string[] = [];
    if (diff.contentTruncated) notes.push(gitT('File content was truncated; only part of the diff is shown.', '文件内容已截断，仅显示部分差异。'));
    if (diff.patchTruncated && local.full) notes.push(gitT('The patch is still truncated after loading the full content.', '加载完整内容后补丁仍被截断。'));
    if (local.view === 'split' && local.narrow) notes.push(gitT('The pane is too narrow for side-by-side view; showing the unified diff.', '窗格过窄，无法并排显示，改为统一差异。'));
    const notesHtml = notes.length ? '<div class="git-diff-notes">' + notes.map(note => '<p>' + esc(note) + '</p>').join('') + '</div>' : '';
    if (diff.binary) return notesHtml + binaryHtml(diff);
    if (format === 'semantic') return notesHtml + semanticHtml(diff);
    if (format === 'preview') return notesHtml + notebookPreviewHtml(diff);
    return notesHtml + lineDiffHtml(diff);
  }

  function contentHtml(): string {
    if (local.listing) return '<div class="git-diff-placeholder">' + esc(gitT('Loading…', '正在加载…')) + '</div>';
    if (local.listError) return '<div class="git-diff-placeholder git-error-text">' + esc(local.listError) + '</div>';
    if (!local.selected) return '<div class="git-diff-placeholder">' + esc(gitT('No changed files to show.', '没有可显示的变更文件。')) + '</div>';
    const diff = local.diff;
    const file = local.files.find(item => item.path === local.selected || item.oldPath === local.selected) || null;
    const path = diff?.path || local.selected;
    const status = diff?.status || file?.status || 'modified';
    const additions = diff?.additions ?? file?.additions ?? 0;
    const deletions = diff?.deletions ?? file?.deletions ?? 0;
    const oldPath = diff?.oldPath || file?.oldPath;
    let html = '<div class="git-diff-filehead">' +
      '<div class="git-diff-filetitle">' +
      '<span class="git-file-badge ' + gitKindClass(status) + '" title="' + esc(gitKindLabel(status)) + '">' + esc(gitKindLetter(status)) + '</span>' +
      '<strong class="git-diff-filepath">' + esc(path) + '</strong>' +
      (oldPath && oldPath !== path ? '<span class="git-diff-renamed">' + esc(gitT('renamed from ', '重命名自 ')) + '<code>' + esc(oldPath) + '</code></span>' : '') +
      '<span class="git-diff-status-label">' + esc(gitKindLabel(status)) + '</span>' +
      '</div>' +
      '<div class="git-diff-filestats"><span class="git-stat-add">+' + additions + '</span> <span class="git-stat-del">−' + deletions + '</span></div>' +
      '</div>';
    if (local.diffLoading && !diff) return html + '<div class="git-diff-body">' + '<div class="git-diff-placeholder">' + esc(gitT('Loading diff…', '正在加载差异…')) + '</div></div>';
    if (local.diffError) return html + '<div class="git-diff-body"><div class="git-diff-placeholder git-error-text">' + esc(local.diffError) + '</div></div>';
    if (!diff) return html;
    return html + toolbarHtml(diff) + '<div class="git-diff-body" data-git-diff-path="' + esc(path) + '">' + bodyHtml(diff) + '</div>';
  }

  function shellHtml(): string {
    const topActions = '<button type="button" class="btn tiny git-diff-refresh" data-git-diff-action="refresh" title="' + esc(gitT('Reload this diff', '重新加载此差异')) + '" aria-label="' + esc(gitT('Reload this diff', '重新加载此差异')) + '">↻</button>' +
      (spec.kind === 'commit' ? '<button type="button" class="btn tiny danger" data-git-diff-action="revert"' + (local.mutating ? ' disabled' : '') + '>' + esc(gitT('Revert commit', '撤销提交')) + '</button>' : '');
    return '<div class="git-diff-shell" data-git-diff-kind="' + spec.kind + '">' +
      '<div class="git-diff-top"><div class="git-diff-heading">' +
      '<div class="git-diff-title">' + esc(specTitle(spec)) + '</div>' +
      '<div class="git-diff-sub">' + summaryHtml() + '</div>' +
      '</div><div class="git-diff-top-actions">' + topActions + '</div></div>' +
      commitDetailHtml() +
      '<div class="git-diff-main' + (spec.kind === 'worktree' ? ' git-diff-main-single' : '') + '">' +
      (spec.kind === 'worktree' ? '' : filesHtml()) +
      '<section class="git-diff-content">' + contentHtml() + '</section>' +
      '</div></div>';
  }

  function render(): void {
    if (local.disposed) return;
    host.innerHTML = shellHtml();
  }

  async function loadDiff(path: string): Promise<void> {
    const seq = ++local.diffSeq;
    local.diffLoading = true;
    local.diffError = '';
    local.diff = null;
    render();
    try {
      const response = await options.api.diff(diffQueryFor(path));
      if (seq !== local.diffSeq || local.disposed) return;
      local.diff = response;
      const entry = local.files.find(file => file.path === response.path || file.path === (response.oldPath || '') || file.oldPath === response.path);
      if (entry) {
        entry.status = response.status;
        entry.additions = response.additions;
        entry.deletions = response.deletions;
        entry.binary = response.binary;
      }
    } catch (error) {
      if (seq !== local.diffSeq || local.disposed) return;
      local.diffError = error instanceof Error ? error.message : String(error);
    } finally {
      if (seq === local.diffSeq && !local.disposed) { local.diffLoading = false; render(); }
    }
  }

  async function loadList(): Promise<void> {
    const seq = ++local.listSeq;
    local.listing = true;
    local.listError = '';
    local.diffError = '';
    local.diffLoading = false;
    local.diff = null;
    render();
    try {
      if (spec.kind === 'commit') {
        const response = await options.api.compare({ commit: spec.commit.sha });
        if (seq !== local.listSeq || local.disposed) return;
        local.compare = response;
        local.files = response.files || [];
        local.listing = false;
        if (!local.files.some(file => file.path === local.selected)) local.selected = local.files[0]?.path || '';
        render();
        if (local.selected) await loadDiff(local.selected);
        return;
      }
      if (spec.kind === 'compare') {
        const response = await options.api.compare({ base: local.base, head: local.head });
        if (seq !== local.listSeq || local.disposed) return;
        local.compare = response;
        local.files = response.files || [];
        local.listing = false;
        if (!local.files.some(file => file.path === local.selected)) local.selected = local.files[0]?.path || '';
        render();
        if (local.selected) await loadDiff(local.selected);
        return;
      }
      if (seq !== local.listSeq || local.disposed) return;
      local.files = [{ path: spec.path, status: 'modified', additions: 0, deletions: 0, binary: false }];
      local.selected = spec.path;
      local.listing = false;
      render();
      await loadDiff(spec.path);
    } catch (error) {
      if (seq !== local.listSeq || local.disposed) return;
      local.listing = false;
      local.listError = error instanceof Error ? error.message : String(error);
      render();
    }
  }

  async function reloadAll(): Promise<void> {
    local.full = false;
    local.showAllLines = false;
    await loadList();
  }

  async function selectFile(path: string): Promise<void> {
    if (!path) return;
    if (path === local.selected && local.diff) return;
    local.selected = path;
    local.full = false;
    local.showAllLines = false;
    await loadDiff(path);
  }

  async function restoreSelected(): Promise<void> {
    const diff = local.diff;
    if (!diff || spec.kind !== 'commit' || local.mutating) return;
    const ok = await options.confirm(gitT(
      'Restore "' + diff.path + '" to this commit\'s version? Your working tree copy will be overwritten. The commit itself is unchanged.',
      '将“' + diff.path + '”恢复到此提交的版本？工作区中的文件会被覆盖，提交本身不变。'
    ));
    if (!ok || local.disposed) return;
    local.mutating = true;
    render();
    try {
      const result = await options.write('restore', { path: diff.path, ref: spec.commit.sha }, { success: gitT('Restored the file to this commit', '已将该文件恢复到此提交') });
      if (result?.conflict || result?.state?.operation?.inProgress) {
        options.toast(gitT('A merge or revert is now in progress. Resolve conflicts in Git → Changes, then Continue or Abort.', '现在有合并或撤销正在进行。请在 Git → 更改 中解决冲突，然后继续或中止。'), 'info');
      }
    } finally {
      local.mutating = false;
      if (!local.disposed) render();
    }
  }

  async function revertCommit(): Promise<void> {
    if (spec.kind !== 'commit' || local.mutating) return;
    const sha = spec.commit.sha;
    const ok = await options.confirm(gitT(
      'Revert commit ' + gitShortSha(sha) + '? This creates a new commit that undoes its changes.',
      '撤销提交 ' + gitShortSha(sha) + '？这会创建一个新提交来抵消其更改。'
    ));
    if (!ok || local.disposed) return;
    local.mutating = true;
    render();
    try {
      const result = await options.write('revert', { commit: sha }, { success: gitT('Reverted commit ', '已撤销提交 ') + gitShortSha(sha) });
      if (result?.conflict || result?.state?.operation?.inProgress) {
        options.toast(gitT('Revert has conflicts. Resolve them in Git → Changes, then Continue or Abort.', '撤销产生了冲突。请在 Git → 更改 中解决，然后继续或中止。'), 'info');
      }
    } finally {
      local.mutating = false;
      if (!local.disposed) render();
    }
  }

  host.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    const copy = target.closest<HTMLElement>('[data-git-copy-sha]');
    if (copy) { void options.copyText(copy.dataset.gitCopySha || '', gitT('Copied commit SHA', '已复制提交 SHA')); return; }
    const fileButton = target.closest<HTMLElement>('[data-git-file]');
    if (fileButton) { void selectFile(fileButton.dataset.gitFile || ''); return; }
    const viewButton = target.closest<HTMLElement>('[data-git-diff-view]');
    if (viewButton) { local.view = viewButton.dataset.gitDiffView === 'split' ? 'split' : 'unified'; render(); return; }
    const formatButton = target.closest<HTMLElement>('[data-git-diff-format]');
    if (formatButton) {
      const value = formatButton.dataset.gitDiffFormat;
      if (local.diff && (value === 'semantic' || value === 'raw' || value === 'diff' || value === 'preview')) {
        local.formats.set(local.diff.path, value);
        local.showAllLines = false;
        render();
      }
      return;
    }
    const action = target.closest<HTMLElement>('[data-git-diff-action]')?.dataset.gitDiffAction || '';
    if (!action) return;
    if (action === 'refresh') { void reloadAll(); return; }
    if (action === 'full') {
      if (!local.full && local.selected && !local.diffLoading) { local.full = true; local.showAllLines = false; void loadDiff(local.selected); }
      return;
    }
    if (action === 'show-all') { local.showAllLines = true; render(); return; }
    if (action === 'restore') { void restoreSelected(); return; }
    if (action === 'revert') { void revertCommit(); return; }
  });

  let lastWidth = host.clientWidth;
  const syncNarrow = (): void => {
    const width = host.clientWidth || lastWidth;
    lastWidth = width;
    const narrow = width < SPLIT_MIN_WIDTH;
    if (narrow !== local.narrow) { local.narrow = narrow; if (!local.disposed) render(); }
  };
  window.addEventListener('resize', syncNarrow);
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => syncNarrow()) : null;
  observer?.observe(host);

  void loadList();

  return {
    dispose: () => {
      local.disposed = true;
      local.listSeq += 1;
      local.diffSeq += 1;
      window.removeEventListener('resize', syncNarrow);
      observer?.disconnect();
    },
  };
}
