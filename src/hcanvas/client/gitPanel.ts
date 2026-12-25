// Hcanvas Git sidebar panel: state header, Changes (stage/commit/ignore/discard), History graph,
// branch/remote actions and the topbar branch chip.
import type { HcGitActionResponse, HcGitFileStatus, HcGitLogCommit, HcGitState } from '../git/types.js';
import type { WorkspaceViewTab } from './fileBrowser.js';
import type { GitApi, GitWriteOptions } from './gitApi.js';
import { createGitApi } from './gitApi.js';
import { createGitDiffOpener, type GitDiffOpener } from './gitDiffView.js';
import {
  gitConfirm, openBranchManagerDialog, openCompareDialog, openDeleteRepositoryDialog, openIdentityDialog,
  openIgnoreDialog, openMergeDialog, openPushDialog, type GitDialogHost,
} from './gitDialogs.js';
import {
  gitErrorInfo, gitErrorText, gitKindClass, gitKindLabel,
  gitKindLetter, gitShortSha, gitStateChangeCount, gitT,
} from './gitFormat.js';
import { advanceGitGraph, gitCommitInspectorHtml, gitCommitRowHtml, gitGraphColumns, gitHistoryGraphSvg, type GitGraphRow } from './gitHistoryView.js';
import { esc } from './utils.js';
import { getLanguage } from './i18n.js';
import { uiIcon } from './uiIcons.js';

export interface GitPanelOptions {
  mount: HTMLElement;
  section?: HTMLElement | null;
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): Promise<boolean>;
  openModal(html: string): void;
  closeModal(): void;
  openViewTab(tab: WorkspaceViewTab): void;
  openFile(rootId: string, path: string): Promise<void>;
  copyText(text: string, message?: string): Promise<void>;
  flushBeforeWrite(): Promise<boolean>;
}

export interface GitPanelController {
  refresh(): Promise<void>;
  focusSection(): void;
  getState(): HcGitState | null;
  setTab(tab: 'changes' | 'history'): void;
}

const CHANGES_VISIBLE_CAP = 500;
const HISTORY_PAGE = 200;

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

export function installGitPanel(options: GitPanelOptions): GitPanelController {
  const mount = options.mount;
  const section = options.section || document.querySelector<HTMLElement>('[data-sidebar-section="git"]');
  const chip = byId<HTMLButtonElement>('gitBranchChip');
  const api: GitApi = createGitApi(options.request);

  let state: HcGitState | null = null;
  let loading = true;
  let loadError = '';
  let writing = false;
  let lastError = '';
  let stateSeq = 0;
  let tab: 'changes' | 'history' = 'changes';
  let logScope: 'all' | 'current' = 'all';
  let logCommits: HcGitLogCommit[] = [];
  let graphRows: GitGraphRow[] = [];
  let graphLanes: Array<string | null> = [];
  let selectedSha: string | null = null;
  let logHasMore = false;
  let logLoaded = false;
  let logStale = true;
  let logLoading = false;
  let logError = '';
  let logSeq = 0;
  let examples: HcGitLogCommit[] = [];
  let commitDraft = '';
  let amend = false;
  let guideOpen = false;
  let disposed = false;

  function gitWrite(endpoint: string, body: Record<string, unknown> = {}, writeOptions: GitWriteOptions = {}): Promise<HcGitActionResponse | null> {
    return write(endpoint, body, writeOptions);
  }

  const diff: GitDiffOpener = createGitDiffOpener({
    api,
    write: gitWrite,
    toast: options.toast,
    confirm: options.confirm,
    copyText: options.copyText,
    openViewTab: options.openViewTab,
  });

  const host: GitDialogHost = {
    api,
    write: gitWrite,
    openModal: options.openModal,
    closeModal: options.closeModal,
    toast: options.toast,
    getState: () => state,
    getLastError: () => lastError,
  };

  /* ----------------------------- skeleton ----------------------------- */

  function skeletonHtml(): string {
    return (
      '<div id="gitStateHead" class="git-state-head"></div>' +
      '<div id="gitNotices" class="git-notices"></div>' +
      '<div id="gitErrorState" class="git-empty git-error-state hidden"></div>' +
      '<div id="gitNoRepo" class="git-empty git-no-repo hidden"></div>' +
      '<div id="gitUnavailable" class="git-empty git-unavailable hidden"></div>' +
      '<div id="gitViews" class="git-views hidden">' +
        '<div class="git-tabs" role="tablist" aria-label="' + esc(gitT('Git views', 'Git 视图')) + '">' +
          '<button type="button" role="tab" id="gitChangesTab" class="git-tab active" data-git-tab="changes" aria-controls="gitChangesView" aria-selected="true">' +
            esc(gitT('Changes', '更改')) + '<span id="gitChangesCount" class="git-count-badge"></span>' +
          '</button>' +
          '<button type="button" role="tab" id="gitHistoryTab" class="git-tab" data-git-tab="history" aria-controls="gitHistoryView" aria-selected="false">' +
            esc(gitT('History', '历史')) +
          '</button>' +
        '</div>' +
        '<div id="gitChangesView" class="git-changes-view" role="tabpanel" aria-labelledby="gitChangesTab">' +
          '<div class="git-bulk-row">' +
            '<button type="button" id="gitStageAllBtn" class="btn tiny">' + uiIcon('plus') + '<span>' + esc(gitT('Stage all', '全部暂存')) + '</span></button>' +
            '<button type="button" id="gitUnstageAllBtn" class="btn tiny">' + uiIcon('minus') + '<span>' + esc(gitT('Unstage all', '全部取消暂存')) + '</span></button>' +
          '</div>' +
          '<div id="gitChangesBody" class="git-changes-body"></div>' +
          '<div id="gitCommitComposer" class="git-commit-composer">' +
            '<label for="gitCommitMessage" class="git-composer-label">' + uiIcon('commit') + esc(gitT('Commit message', '提交信息')) + '</label>' +
            '<textarea id="gitCommitMessage" rows="4" spellcheck="true" placeholder="' + esc(gitT('Describe your changes…', '描述你的更改…')) + '"></textarea>' +
            '<label class="git-check git-amend-row"><input type="checkbox" id="gitAmendCheckbox"> <span>' + esc(gitT('Amend previous commit', '修改上一次提交')) + '</span></label>' +
            '<div id="gitAmendWarning" class="git-inline-warning hidden"></div>' +
            '<div class="git-composer-foot">' +
              '<span id="gitCommitHint" class="git-hint"></span>' +
              '<button type="button" id="gitCommitBtn" class="btn tiny primary">' + uiIcon('check') + '<span>' + esc(gitT('Commit', '提交')) + '</span></button>' +
            '</div>' +
          '</div>' +
          '<details id="gitCommitGuide" class="git-commit-guide"' + (guideOpen ? ' open' : '') + '>' +
            '<summary>' + esc(gitT('Commit guidance', '提交说明指南')) + '</summary>' +
            '<div id="gitGuideBody" class="git-guide-body"></div>' +
          '</details>' +
        '</div>' +
        '<div id="gitHistoryView" class="git-history-view hidden" role="tabpanel" aria-labelledby="gitHistoryTab">' +
          '<div class="git-history-tools">' +
            '<div class="git-scope-toggle" role="group" aria-label="' + esc(gitT('History scope', '历史范围')) + '">' +
              '<button type="button" class="git-toolbtn active" data-git-scope="all" aria-pressed="true">' + esc(gitT('All branches', '全部分支')) + '</button>' +
              '<button type="button" class="git-toolbtn" data-git-scope="current" aria-pressed="false">' + esc(gitT('Current branch', '当前分支')) + '</button>' +
            '</div>' +
            '<div class="git-history-actions">' +
              '<button type="button" id="gitCompareBtn" class="git-action-btn" title="' + esc(gitT('Compare two refs or the working tree', '比较两个引用或工作区')) + '">' + esc(gitT('Compare…', '比较…')) + '</button>' +
            '</div>' +
          '</div>' +
          '<div class="git-remote-row">' +
            '<span id="gitRemoteLabel" class="git-remote-label"></span>' +
            '<span class="git-remote-spacer"></span>' +
            '<div class="git-remote-actions">' +
              '<button type="button" id="gitFetchBtn" class="git-sync-btn" title="' + esc(gitT('Fetch from remotes', '从远程获取')) + '">' + esc(gitT('Fetch', '获取')) + '</button>' +
              '<button type="button" id="gitPullBtn" class="git-sync-btn" title="' + esc(gitT('Pull changes', '拉取更改')) + '">' + esc(gitT('Pull', '拉取')) + '</button>' +
              '<button type="button" id="gitPushBtn" class="git-sync-btn" title="' + esc(gitT('Push changes', '推送更改')) + '">' + esc(gitT('Push', '推送')) + '</button>' +
            '</div>' +
          '</div>' +
          '<div id="gitCommitInspector" class="git-commit-inspector hidden" aria-live="polite"></div>' +
          '<div id="gitHistoryList" class="git-history-list" role="list"></div>' +
          '<div class="git-history-foot">' +
            '<button type="button" id="gitLoadMoreBtn" class="btn tiny hidden">' + esc(gitT('Load more commits', '加载更多提交')) + '</button>' +
            '<span id="gitHistoryMeta" class="git-hint"></span>' +
            '<span id="gitHistoryHint" class="git-history-hint"></span>' +
          '</div>' +
        '</div>' +
      '</div>'
    );
  }

  /* ----------------------------- state / rendering ----------------------------- */

  function applyState(next: HcGitState): void {
    const previousHead = state?.repo?.sha ?? null;
    state = next;
    loadError = '';
    loading = false;
    logStale = true;
    if (!next.repo) { selectedSha = null; resetLog(); }
    else if (!selectedSha || (previousHead && selectedSha === previousHead && next.repo.sha !== previousHead)) selectedSha = next.repo.sha;
    if (next.operation?.inProgress && tab === 'history') tab = 'changes';
    renderAll();
    void loadExamples();
    if (tab === 'history' && next.repo && logLoaded && logStale) void loadLog(true);
  }

  function resetLog(): void {
    logCommits = [];
    graphRows = [];
    graphLanes = [];
    selectedSha = null;
    logHasMore = false;
    logLoaded = false;
    logStale = true;
    logError = '';
    logSeq += 1;
    logLoading = false;
  }

  async function refreshState(withLoading = false): Promise<void> {
    if (disposed) return;
    if (withLoading && !state) { loading = true; renderAll(); }
    const seq = ++stateSeq;
    try {
      const next = await api.state();
      if (seq !== stateSeq || disposed) return;
      applyState(next);
    } catch (error) {
      if (seq !== stateSeq || disposed) return;
      loadError = gitErrorText(error);
      loading = false;
      renderAll();
    }
  }

  async function write(endpoint: string, body: Record<string, unknown> = {}, writeOptions: GitWriteOptions = {}): Promise<HcGitActionResponse | null> {
    if (writing) return null;
    const flushed = await options.flushBeforeWrite();
    if (!flushed || writing || disposed) return null;
    writing = true;
    lastError = '';
    renderAll();
    try {
      const response = await api.post<HcGitActionResponse>(endpoint, body);
      stateSeq += 1;
      if (response.state) applyState(response.state);
      if (writeOptions.success) options.toast(writeOptions.success, 'success');
      else if (response.message) options.toast(response.message, response.conflict || response.state?.operation?.inProgress ? 'info' : 'success');
      return response;
    } catch (error) {
      const info = gitErrorInfo(error);
      lastError = info.hint ? info.message + ' — ' + info.hint : info.message;
      if (info.state) { stateSeq += 1; applyState(info.state); }
      options.toast(lastError, 'error');
      return null;
    } finally {
      writing = false;
      if (!disposed) renderAll();
    }
  }

  function showElement(id: string, visible: boolean): void {
    const element = byId(id);
    if (element) element.classList.toggle('hidden', !visible);
  }

  function renderAll(): void {
    if (disposed) return;
    const hasState = Boolean(state);
    const unavailable = hasState && state!.available === false;
    const hasRepo = hasState && state!.available !== false && Boolean(state!.repo);
    const noRepo = hasState && state!.available !== false && !state!.repo;
    showElement('gitErrorState', Boolean(loadError) && !state);
    showElement('gitUnavailable', unavailable);
    showElement('gitNoRepo', noRepo);
    showElement('gitViews', hasRepo);
    renderStateHead();
    renderNotices();
    renderErrorState();
    renderNoRepo();
    renderUnavailable();
    if (hasRepo) {
      renderTabs();
      renderChanges();
      renderCommitControls();
      renderGuide();
      renderHistory();
    }
    updateChip();
    updateNavCount();
    if (mount) mount.setAttribute('aria-busy', writing ? 'true' : 'false');
    mount.classList.toggle('git-busy', writing);
  }

  function renderStateHead(): void {
    const head = byId('gitStateHead');
    if (!head) return;
    if (!state) { head.innerHTML = loading ? '<span class="git-loading">' + esc(gitT('Loading Git status…', '正在加载 Git 状态…')) + '</span>' : ''; return; }
    if (!state.available || !state.repo) { head.innerHTML = ''; return; }
    const repo = state.repo;
    const dirty = gitStateChangeCount(state);
    const branchLabel = repo.branch || (repo.detached ? gitShortSha(repo.sha) : gitT('no commits yet', '尚无提交'));
    const upstreamHtml = repo.upstream
      ? '<span class="git-upstream" title="' + esc(gitT('Upstream branch', '上游分支')) + '">' + esc(repo.upstream) + '</span>' +
        (repo.ahead ? ' <span class="git-ahead" title="' + esc(gitT('Commits to push', '待推送提交')) + '">↑' + repo.ahead + '</span>' : '') +
        (repo.behind ? ' <span class="git-behind" title="' + esc(gitT('Commits to pull', '待拉取提交')) + '">↓' + repo.behind + '</span>' : '')
      : '<span class="git-no-upstream">' + esc(gitT('no upstream', '无上游')) + '</span>';
    const dirtyLabel = gitT(dirty === 1 ? 'change' : 'changes', '处更改');
    head.innerHTML =
      '<div class="git-state-line">' +
        '<span class="git-repo-name" title="' + esc(repo.root) + '">' + esc(repo.name) + '</span>' +
        (repo.detached ? '<span class="git-detached-pill">' + esc(gitT('detached', '游离')) + '</span>' : '') +
        (state.identity.complete ? '' : '<span class="git-identity-inline">' + esc(gitT('identity missing', '未设置身份')) + '</span>') +
        (dirty
          ? '<span class="git-dirty-pill" title="' + esc(gitT('Uncommitted changes', '未提交的更改')) + '">● ' + dirty + ' ' + esc(dirtyLabel) + '</span>'
          : '<span class="git-clean-pill">✓ ' + esc(gitT('clean', '干净')) + '</span>') +
      '</div>' +
      '<div class="git-state-sub">' +
        '<button type="button" id="gitBranchManagerBtn" class="git-branch-pill" title="' + esc(gitT('Manage branches', '管理分支')) + '" aria-label="' + esc(gitT('Current branch', '当前分支') + ': ' + branchLabel + ' — ' + gitT('manage branches', '管理分支')) + '"' + (writing ? ' disabled' : '') + '>' +
          uiIcon('branch', 'git-branch-glyph') + '<span class="git-branch-label">' + esc(branchLabel) + '</span>' + uiIcon('chevron-down', 'git-branch-caret') +
        '</button>' +
        upstreamHtml +
        '<button type="button" id="gitMergeBtn" class="git-state-btn" title="' + esc(gitT('Merge another local branch into the current branch', '将另一个本地分支合并到当前分支')) + '"' + (writing ? ' disabled' : '') + '>' + uiIcon('merge') + esc(gitT('Merge…', '合并…')) + '</button>' +
      '</div>' +
      '<div class="git-repo-footer"><button type="button" id="gitDeleteRepoBtn" class="git-delete-repo-btn" title="' + esc(gitT('Permanently delete local Git history and settings; keep project files', '永久删除本地 Git 历史和配置，保留项目文件')) + '"' + (writing ? ' disabled' : '') + '>' + uiIcon('alert') + '<span>' + esc(gitT('Delete repository…', '删除仓库…')) + '</span></button></div>';
  }

  function operationTitle(kind: string): string {
    if (kind === 'merge') return gitT('Merge in progress', '合并进行中');
    if (kind === 'revert') return gitT('Revert in progress', '撤销进行中');
    if (kind === 'cherry-pick') return gitT('Cherry-pick in progress', '拣选进行中');
    if (kind === 'rebase') return gitT('Rebase in progress', '变基进行中');
    return gitT('Git operation in progress', 'Git 操作进行中');
  }

  function renderNotices(): void {
    const hostElement = byId('gitNotices');
    if (!hostElement) return;
    if (!state || !state.available || !state.repo) { hostElement.innerHTML = ''; return; }
    let html = '';
    const operation = state.operation;
    if (operation?.inProgress) {
      const conflicted = state.counts?.conflicted || 0;
      html += '<div class="git-banner git-operation-banner" id="gitOperationBanner" role="status">' +
        '<div class="git-banner-copy"><strong>' + esc(operationTitle(operation.kind)) + '</strong><p>' +
        esc(conflicted
          ? gitT(conflicted + ' conflicted file(s). Resolve conflicts, stage them, then Continue — or Abort.', conflicted + ' 个冲突文件。请解决冲突并暂存，然后继续——或中止。')
          : gitT('Resolve conflicts or finish the operation, then Continue — or Abort.', '请解决冲突或完成此操作，然后继续——或中止。')) +
        '</p>' + (operation.summary ? '<p class="git-banner-summary">' + esc(operation.summary) + '</p>' : '') + '</div>' +
        '<div class="git-banner-actions">' +
          '<button type="button" id="gitContinueBtn" class="btn tiny primary"' + (writing ? ' disabled' : '') + '>' + esc(gitT('Continue', '继续')) + '</button>' +
          '<button type="button" id="gitAbortBtn" class="btn tiny danger"' + (writing ? ' disabled' : '') + '>' + esc(gitT('Abort', '中止')) + '</button>' +
        '</div></div>';
    }
    if (!state.identity.complete) {
      html += '<div class="git-banner git-identity-banner" id="gitIdentityBanner" role="status">' +
        '<div class="git-banner-copy"><strong>' + esc(gitT('Set your Git identity', '设置你的 Git 身份')) + '</strong><p>' +
        esc(gitT('Commits need a name and email. The identity is stored in this repository only.', '提交需要姓名和邮箱。身份仅保存在此仓库中。')) +
        '</p></div>' +
        '<div class="git-banner-actions"><button type="button" id="gitIdentityBtn" class="btn tiny"' + (writing ? ' disabled' : '') + '>' + esc(gitT('Set identity', '设置身份')) + '</button></div>' +
        '</div>';
    }
    hostElement.innerHTML = html;
  }

  function renderErrorState(): void {
    const element = byId('gitErrorState');
    if (!element) return;
    if (!loadError || state) { element.classList.add('hidden'); element.innerHTML = ''; return; }
    element.classList.remove('hidden');
    element.innerHTML = '<p class="git-empty-title">' + esc(gitT('Could not load Git state', '无法加载 Git 状态')) + '</p>' +
      '<p class="git-empty-copy">' + esc(loadError) + '</p>' +
      '<button type="button" id="gitRetryBtn" class="btn tiny">' + esc(gitT('Retry', '重试')) + '</button>';
  }

  function renderNoRepo(): void {
    const element = byId('gitNoRepo');
    if (!element) return;
    if (!(state && state.available !== false && !state.repo)) { element.classList.add('hidden'); element.innerHTML = ''; return; }
    element.classList.remove('hidden');
    element.innerHTML = '<div class="git-empty-icon" aria-hidden="true">⑂</div>' +
      '<p class="git-empty-title">' + esc(gitT('This project is not a Git repository yet', '此项目还不是 Git 仓库')) + '</p>' +
      '<p class="git-empty-copy">' + esc(gitT('Git tracks commits across the whole project. Initialize Git to start staging and committing changes. Nothing is committed automatically.', 'Git 追踪整个项目的提交历史。初始化 Git 后即可开始暂存和提交更改；不会自动提交任何内容。')) + '</p>' +
      '<button type="button" id="gitInitBtn" class="btn tiny primary"' + (writing ? ' disabled' : '') + '>' + esc(gitT('Initialize Git', '初始化 Git')) + '</button>' +
      '<p class="git-hint git-no-repo-hint">' + esc(gitT('You can also run: hcanvas git init', '也可以运行：hcanvas git init')) + '</p>';
  }

  function renderUnavailable(): void {
    const element = byId('gitUnavailable');
    if (!element) return;
    if (!(state && state.available === false)) { element.classList.add('hidden'); element.innerHTML = ''; return; }
    element.classList.remove('hidden');
    element.innerHTML = '<div class="git-empty-icon" aria-hidden="true">⑂</div>' +
      '<p class="git-empty-title">' + esc(gitT('Git is not available', 'Git 不可用')) + '</p>' +
      '<p class="git-empty-copy">' + esc(state.error || gitT('Git was not found on this machine. Install Git, reopen Hcanvas and try again.', '未找到 Git。请安装 Git，重新打开 Hcanvas 后重试。')) + '</p>' +
      (state.gitVersion ? '<p class="git-hint">git ' + esc(state.gitVersion) + '</p>' : '');
  }

  function renderTabs(): void {
    const changesTab = byId<HTMLButtonElement>('gitChangesTab');
    const historyTab = byId<HTMLButtonElement>('gitHistoryTab');
    const changesView = byId('gitChangesView');
    const historyView = byId('gitHistoryView');
    if (!changesTab || !historyTab || !changesView || !historyView) return;
    changesTab.classList.toggle('active', tab === 'changes');
    changesTab.setAttribute('aria-selected', tab === 'changes' ? 'true' : 'false');
    historyTab.classList.toggle('active', tab === 'history');
    historyTab.setAttribute('aria-selected', tab === 'history' ? 'true' : 'false');
    changesView.classList.toggle('hidden', tab !== 'changes');
    historyView.classList.toggle('hidden', tab !== 'history');
    const count = state ? gitStateChangeCount(state) : 0;
    const badge = byId('gitChangesCount');
    if (badge) { badge.textContent = count ? String(count) : ''; badge.classList.toggle('hidden', !count); }
  }

  function renderChanges(): void {
    const body = byId('gitChangesBody');
    if (!body || !state?.repo) return;
    const files = state.files || [];
    const conflicted = files.filter(file => file.conflicted);
    const staged = files.filter(file => file.staged && !file.conflicted);
    const unstaged = files.filter(file => file.unstaged && !file.conflicted);
    const untracked = files.filter(file => file.untracked);
    const groups: Array<{ key: 'conflicted' | 'staged' | 'unstaged' | 'untracked'; label: string; files: HcGitFileStatus[] }> = [
      { key: 'conflicted', label: gitT('Conflicted', '冲突'), files: conflicted },
      { key: 'staged', label: gitT('Staged', '已暂存'), files: staged },
      { key: 'unstaged', label: gitT('Unstaged', '未暂存'), files: unstaged },
      { key: 'untracked', label: gitT('Untracked', '未跟踪'), files: untracked },
    ];
    let html = '';
    if (!files.length) {
      html += '<p class="git-empty-small git-clean-note">' + esc(gitT('No changes. The working tree is clean.', '没有更改，工作区是干净的。')) + '</p>';
    }
    for (const group of groups) {
      if (!group.files.length) continue;
      html += '<section class="git-change-group" data-git-group="' + group.key + '">' +
        '<div class="git-change-group-head"><span class="git-change-group-title">' + uiIcon(group.key === 'conflicted' ? 'alert' : group.key === 'staged' ? 'check' : group.key === 'unstaged' ? 'file' : 'plus', 'git-group-icon') + esc(group.label) + '</span>' +
        '<span class="git-count-badge">' + group.files.length + '</span></div>' +
        group.files.map(file => changeRowHtml(file, group.key)).join('') +
        '</section>';
    }
    if (files.length >= CHANGES_VISIBLE_CAP) {
      html += '<p class="git-hint git-changes-cap">' + esc(gitT('Showing the first ' + CHANGES_VISIBLE_CAP + ' changed files. Use a terminal for the complete list.', '仅显示前 ' + CHANGES_VISIBLE_CAP + ' 个更改的文件。完整列表请使用终端。')) + '</p>';
    }
    body.innerHTML = html;
    const stageAllBtn = byId<HTMLButtonElement>('gitStageAllBtn');
    const unstageAllBtn = byId<HTMLButtonElement>('gitUnstageAllBtn');
    const canStage = files.some(file => file.conflicted || file.untracked || file.unstaged);
    const canUnstage = files.some(file => file.staged);
    if (stageAllBtn) stageAllBtn.disabled = writing || !canStage;
    if (unstageAllBtn) unstageAllBtn.disabled = writing || !canUnstage;
  }

  function changeRowHtml(file: HcGitFileStatus, group: 'conflicted' | 'staged' | 'unstaged' | 'untracked'): string {
    const kind = file.conflicted ? 'conflicted' : file.untracked ? 'untracked' : (file.kind || 'modified');
    const disabled = writing ? ' disabled' : '';
    let actions = '';
    if (group === 'staged') actions += '<button type="button" class="git-linkbtn" data-git-action="unstage"' + disabled + '>' + esc(gitT('Unstage', '取消暂存')) + '</button>';
    if (group === 'unstaged' || group === 'untracked') actions += '<button type="button" class="git-linkbtn" data-git-action="stage"' + disabled + '>' + esc(gitT('Stage', '暂存')) + '</button>';
    if (group === 'conflicted') actions += '<button type="button" class="git-linkbtn" data-git-action="edit">' + esc(gitT('Edit file', '编辑文件')) + '</button>';
    if (group === 'conflicted') actions += '<button type="button" class="git-linkbtn git-linkbtn-primary" data-git-action="stage"' + disabled + '>' + esc(gitT('Mark resolved', '标记已解决')) + '</button>';
    if ((group === 'staged' || group === 'unstaged') && !file.conflicted && !file.untracked) {
      actions += '<button type="button" class="git-linkbtn git-linkbtn-danger" data-git-action="discard"' + disabled + '>' + esc(gitT('Discard', '放弃')) + '</button>';
    }
    if (group === 'unstaged' || group === 'untracked') {
      actions += '<button type="button" class="git-linkbtn" data-git-action="ignore"' + disabled + '>' + esc(gitT('Ignore', '忽略')) + '</button>';
    }
    return '<div class="git-change-row" data-git-path="' + esc(file.path) + '" data-git-group="' + group + '" data-git-kind="' + esc(kind) + '">' +
      '<div class="git-change-main">' +
        '<span class="git-file-badge ' + gitKindClass(kind) + '" title="' + esc(gitKindLabel(kind)) + '">' + esc(gitKindLetter(kind)) + '</span>' +
        '<button type="button" class="git-change-path" data-git-action="open-diff" title="' + esc(gitT('Open diff', '打开差异')) + '">' + esc(file.path) + '</button>' +
      '</div>' +
      (file.oldPath && file.oldPath !== file.path ? '<div class="git-change-oldpath">' + esc(gitT('from ', '来自 ')) + esc(file.oldPath) + '</div>' : '') +
      '<div class="git-change-actions">' + actions + '</div>' +
      '</div>';
  }

  function renderCommitControls(): void {
    const textarea = byId<HTMLTextAreaElement>('gitCommitMessage');
    const checkbox = byId<HTMLInputElement>('gitAmendCheckbox');
    const button = byId<HTMLButtonElement>('gitCommitBtn');
    const hint = byId('gitCommitHint');
    const warning = byId('gitAmendWarning');
    if (!textarea || !checkbox || !button || !hint || !warning) return;
    if (textarea.value !== commitDraft) textarea.value = commitDraft;
    checkbox.checked = amend;
    checkbox.disabled = writing || !state?.repo?.sha;
    const hasMessage = Boolean(commitDraft.trim());
    const hasStaged = (state?.counts?.staged || 0) > 0;
    button.disabled = writing || !state?.repo || state.available === false;
    button.textContent = amend ? gitT('Amend commit', '修改提交') : gitT('Commit', '提交');
    let hintText = '';
    if (!state?.repo) hintText = '';
    else if (!hasMessage) hintText = gitT('A commit message is required.', '必须填写提交信息。');
    else if (!amend && !hasStaged) hintText = gitT('No staged changes yet. Stage the files you want to commit first.', '还没有已暂存的更改。请先暂存要提交的文件。');
    else if (amend) hintText = gitT('Amends the previous commit instead of creating a new one.', '将修改上一次提交，而不是新建提交。');
    else hintText = gitT('Commits only what is staged. Nothing is committed automatically.', '仅提交已暂存的内容；不会自动提交。');
    hint.textContent = hintText;
    const showWarning = amend && Boolean(state?.repo?.headPushed);
    warning.classList.toggle('hidden', !showWarning);
    warning.textContent = showWarning ? gitT('The previous commit is already on a remote. Amending rewrites history and a normal push will be rejected (force push is not supported).', '上一次提交已在远程分支上。修改提交会改写历史，普通推送将被拒绝（不支持强制推送）。') : '';
  }

  function renderGuide(): void {
    const body = byId('gitGuideBody');
    if (!body) return;
    if (!state?.repo) { body.innerHTML = ''; return; }
    const tips = [
      gitT('Use the imperative mood in the subject: "Add login" rather than "Added login".', '主题使用祈使语气，例如“Add login”而不是“Added login”。'),
      gitT('Keep the subject line under about 72 characters; explain why in the body.', '主题行控制在约 72 个字符以内；在正文中解释原因。'),
      gitT('Make one logical change per commit — stage only the files that belong to it.', '每次提交只包含一个逻辑更改——仅暂存相关的文件。'),
      gitT('Mention the files or pages affected when it helps a reviewer understand the change.', '必要时提及受影响的文件或页面，便于审阅者理解更改。'),
    ];
    const guides = state.guides || [];
    let html = '<ul class="git-guide-list">' + tips.map(tip => '<li>' + esc(tip) + '</li>').join('') + '</ul>';
    if (guides.length) {
      html += '<div class="git-guide-links"><span class="git-guide-label">' + esc(gitT('Repository guides', '仓库指南')) + '</span>' +
        guides.map(guide => '<button type="button" class="git-guide-link" data-git-guide="' + esc(guide) + '" title="' + esc(gitT('Open in the file browser', '在文件浏览器中打开')) + '">' + esc(guide) + ' ↗</button>').join('') +
        '</div>';
    }
    html += '<div class="git-guide-examples"><span class="git-guide-label">' + esc(gitT('Recent commit messages', '最近的提交信息')) + '</span>' +
      (examples.length
        ? examples.map(commit => '<button type="button" class="git-example" data-git-example="' + esc(commit.subject) + '" title="' + esc(commit.message) + '"><code>' + esc(commit.shortSha || gitShortSha(commit.sha)) + '</code> ' + esc(commit.subject) + '</button>').join('')
        : '<span class="git-hint">' + esc(gitT('No commits yet. The first message is yours to write.', '还没有提交，第一条信息由你决定。')) + '</span>') +
      '</div>';
    body.innerHTML = html;
  }

  async function loadExamples(): Promise<void> {
    const current = state;
    if (!current?.repo?.sha) { examples = []; renderGuide(); return; }
    try {
      const response = await api.log('current', 5, 0);
      if (state !== current && state?.repo?.sha !== current.repo.sha) return;
      examples = response.commits || [];
    } catch { examples = []; }
    renderGuide();
  }

  /* ----------------------------- history selection / inspector ----------------------------- */

  function selectedCommit(): HcGitLogCommit | undefined {
    return logCommits.find(commit => commit.sha === selectedSha);
  }

  function ensureCommitSelection(): void {
    if (selectedSha && logCommits.some(commit => commit.sha === selectedSha)) return;
    selectedSha = logCommits.find(commit => commit.sha === state?.repo?.sha)?.sha
      || logCommits.find(commit => commit.refs?.head)?.sha
      || logCommits[0]?.sha
      || null;
  }

  function syncCommitSelection(): void {
    const list = byId('gitHistoryList');
    if (!list) return;
    for (const row of Array.from(list.querySelectorAll<HTMLElement>('.git-commit-row[data-git-sha]'))) {
      const active = row.dataset.gitSha === selectedSha;
      row.classList.toggle('selected', active);
      row.setAttribute('aria-pressed', active ? 'true' : 'false');
      if (active) row.dataset.gitSelected = 'true'; else delete row.dataset.gitSelected;
    }
  }

  function renderCommitInspector(): void {
    const host = byId('gitCommitInspector');
    if (!host) return;
    const commit = selectedCommit();
    if (!commit) { host.classList.add('hidden'); host.innerHTML = ''; host.removeAttribute('data-git-inspector-sha'); return; }
    host.innerHTML = gitCommitInspectorHtml(commit);
    host.classList.remove('hidden');
    host.dataset.gitInspectorSha = commit.sha;
  }

  function commitRowElement(sha: string): HTMLElement | null {
    const list = byId('gitHistoryList');
    if (!list) return null;
    return Array.from(list.querySelectorAll<HTMLElement>('.git-commit-row[data-git-sha]')).find(row => row.dataset.gitSha === sha) || null;
  }

  function selectCommit(sha: string, focus = false): void {
    if (!logCommits.some(commit => commit.sha === sha)) return;
    selectedSha = sha;
    syncCommitSelection();
    renderCommitInspector();
    if (focus) { const row = commitRowElement(sha); row?.focus(); row?.scrollIntoView({ block: 'nearest' }); }
  }

  function moveCommitSelection(direction: 'next' | 'previous' | 'first' | 'last'): void {
    if (!logCommits.length) return;
    const current = Math.max(0, logCommits.findIndex(commit => commit.sha === selectedSha));
    let next = current;
    if (direction === 'first') next = 0;
    else if (direction === 'last') next = logCommits.length - 1;
    else if (direction === 'next') next = Math.min(logCommits.length - 1, current + 1);
    else next = Math.max(0, current - 1);
    selectCommit(logCommits[next]!.sha, true);
  }

  function drawHistoryGraph(list: HTMLElement, columns: number): void {
    list.querySelectorAll('.git-history-graph').forEach(element => element.remove());
    if (!list.getClientRects().length) return;
    const rows = Array.from(list.querySelectorAll<HTMLElement>('.git-commit-row[data-git-sha]'));
    if (!rows.length) return;
    const listRect = list.getBoundingClientRect();
    const centers = rows.map(row => {
      const rect = row.getBoundingClientRect();
      return Math.round(rect.top - listRect.top + rect.height / 2);
    });
    const headIndex = logCommits.findIndex(commit => commit.sha === state?.repo?.sha);
    list.insertAdjacentHTML('afterbegin', gitHistoryGraphSvg(graphRows, columns, centers, Math.max(1, Math.ceil(list.scrollHeight)), headIndex));
  }

  function renderHistory(): void {
    const list = byId('gitHistoryList');
    if (!list) return;
    const scopeButtons = Array.from(mount.querySelectorAll<HTMLButtonElement>('[data-git-scope]'));
    for (const button of scopeButtons) {
      const active = button.dataset.gitScope === logScope;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
      button.disabled = logLoading && logCommits.length === 0;
    }
    const remoteLabel = byId('gitRemoteLabel');
    if (remoteLabel) remoteLabel.textContent = state?.remotes?.[0]?.name
      ? gitT('Sync · ' + state.remotes[0].name, '同步 · ' + state.remotes[0].name)
      : gitT('Remote', '远程');
    if (!state?.repo) { list.innerHTML = ''; renderCommitInspector(); return; }
    ensureCommitSelection();
    if (!logCommits.length) {
      list.innerHTML = logLoading
        ? '<p class="git-empty-small">' + esc(gitT('Loading commits…', '正在加载提交…')) + '</p>'
        : logError
          ? '<p class="git-empty-small git-error-text">' + esc(logError) + '</p>'
          : '<p class="git-empty-small">' + esc(gitT('No commits yet. Stage files and make the first commit.', '还没有提交。请暂存文件并创建第一个提交。')) + '</p>';
    } else {
      const columns = gitGraphColumns(graphRows);
      list.style.setProperty('--git-graph-width', (columns * 12 + 12) + 'px');
      list.innerHTML = (logError ? '<p class="git-empty-small git-error-text">' + esc(logError) + '</p>' : '') +
        logCommits.map((commit, index) => {
          const row = graphRows[index] || { lane: 0, hasTop: false, incoming: [], outgoing: [], parentLanes: [] };
          return gitCommitRowHtml(commit, row, commit.sha === selectedSha);
        }).join('');
      drawHistoryGraph(list, columns);
    }
    renderCommitInspector();
    const loadMore = byId<HTMLButtonElement>('gitLoadMoreBtn');
    if (loadMore) {
      loadMore.classList.toggle('hidden', !logHasMore);
      loadMore.disabled = logLoading;
    }
    const meta = byId('gitHistoryMeta');
    if (meta) {
      if (!logCommits.length) {
        meta.textContent = logLoading ? gitT('Loading commits…', '正在加载提交…') : '';
      } else {
        const tailEn = logHasMore ? ' (more available)' : '';
        const tailZh = logHasMore ? '（可加载更多）' : '';
        meta.textContent = gitT('Showing ' + logCommits.length + ' commits' + tailEn, '显示 ' + logCommits.length + ' 个提交' + tailZh) + ' · ' + (logScope === 'all' ? gitT('all branches', '全部分支') : gitT('current branch', '当前分支'));
      }
    }
    const hint = byId('gitHistoryHint');
    if (hint) hint.textContent = logCommits.length ? gitT('↑↓ select · Enter view', '↑↓ 选择 · Enter 查看') : '';
  }

  async function loadLog(reset: boolean): Promise<void> {
    if (!state?.repo) return;
    if (!reset && logLoading) return;
    const seq = ++logSeq;
    logLoading = true;
    if (reset) { logError = ''; logLoading = true; }
    renderHistory();
    try {
      const skip = reset ? 0 : logCommits.length;
      const response = await api.log(logScope, HISTORY_PAGE, skip);
      if (seq !== logSeq || disposed) return;
      if (reset) { logCommits = []; graphRows = []; graphLanes = []; }
      logCommits = logCommits.concat(response.commits || []);
      const advanced = advanceGitGraph(response.commits || [], graphLanes);
      graphRows = graphRows.concat(advanced.rows);
      graphLanes = advanced.lanes;
      logHasMore = Boolean(response.hasMore);
      logLoaded = true;
      logStale = false;
      logError = '';
    } catch (error) {
      if (seq !== logSeq || disposed) return;
      logError = gitErrorText(error);
    } finally {
      if (seq === logSeq) { logLoading = false; if (!disposed) renderHistory(); }
    }
  }

  /* ----------------------------- topbar chip / nav ----------------------------- */

  function updateNavCount(): void {
    const count = state && state.available !== false && state.repo ? gitStateChangeCount(state) : 0;
    mount.dataset.changeCount = String(count);
    const button = document.querySelector<HTMLElement>('[data-sidebar-target="git"]');
    const badge = button?.querySelector<HTMLElement>('.workspace-nav-count');
    if (badge) { badge.textContent = count ? String(count) : ''; badge.hidden = !count; }
  }

  function updateChip(): void {
    if (!chip) return;
    const repo = state?.repo;
    if (!state || state.available === false || !repo) {
      chip.hidden = true;
      chip.classList.add('hidden');
      chip.removeAttribute('data-git-branch');
      return;
    }
    chip.hidden = false;
    chip.classList.remove('hidden');
    const branch = repo.branch || '';
    const label = branch || (repo.detached ? gitShortSha(repo.sha) : gitT('new repo', '新仓库'));
    const dirty = gitStateChangeCount(state);
    const ahead = repo.ahead || 0;
    const behind = repo.behind || 0;
    const sync = ahead || behind ? (ahead ? '↑' + ahead : '') + (ahead && behind ? ' ' : '') + (behind ? '↓' + behind : '') : '';
    chip.innerHTML = '<span class="git-chip-icon" aria-hidden="true">⎇</span>' +
      '<span class="git-chip-branch"></span>' +
      (sync ? '<span class="git-chip-sync">' + esc(sync) + '</span>' : '') +
      (dirty ? '<span class="git-chip-dirty" aria-hidden="true"></span>' : '');
    const branchSpan = chip.querySelector<HTMLElement>('.git-chip-branch');
    if (branchSpan) branchSpan.textContent = label;
    chip.dataset.gitBranch = branch;
    chip.dataset.gitDirty = dirty ? 'true' : 'false';
    chip.dataset.gitDirtyCount = String(dirty);
    const title = gitT(
      'Git · ' + label + (dirty ? ' · ' + dirty + ' uncommitted change' + (dirty === 1 ? '' : 's') : '') + (repo.upstream ? ' · ' + repo.upstream : ''),
      'Git · ' + label + (dirty ? ' · ' + dirty + ' 处未提交更改' : '') + (repo.upstream ? ' · ' + repo.upstream : '')
    );
    chip.title = title;
    chip.setAttribute('aria-label', title + ' — ' + gitT('open Git', '打开 Git'));
  }

  function focusSection(): void {
    const app = document.getElementById('app');
    if (app?.classList.contains('left-collapsed')) document.getElementById('toggleLeftSidebarBtn')?.click();
    const nav = document.querySelector<HTMLButtonElement>('[data-sidebar-target="git"]');
    nav?.click();
  }

  /* ----------------------------- actions ----------------------------- */

  function switchTab(next: 'changes' | 'history'): void {
    if (tab === next) {
      if (next === 'history' && (logStale || !logLoaded)) void loadLog(true);
      return;
    }
    tab = next;
    renderAll();
    if (next === 'history' && (logStale || !logLoaded)) void loadLog(true);
  }

  async function stageAll(): Promise<void> {
    if (!state?.repo || writing) return;
    const paths = Array.from(new Set(state.files.filter(file => file.conflicted || file.untracked || file.unstaged).map(file => file.path)));
    if (!paths.length) { options.toast(gitT('Nothing to stage.', '没有可暂存的文件。'), 'info'); return; }
    await write('stage', { paths }, { success: gitT('Staged changes', '已暂存更改') });
  }

  async function unstageAll(): Promise<void> {
    if (!state?.repo || writing) return;
    const paths = Array.from(new Set(state.files.filter(file => file.staged).map(file => file.path)));
    if (!paths.length) { options.toast(gitT('Nothing to unstage.', '没有可取消暂存的文件。'), 'info'); return; }
    await write('unstage', { paths }, { success: gitT('Unstaged changes', '已取消暂存') });
  }

  async function stagePath(path: string): Promise<void> {
    await write('stage', { paths: [path] }, { success: gitT('Staged ', '已暂存 ') + path });
  }

  async function unstagePath(path: string): Promise<void> {
    await write('unstage', { paths: [path] }, { success: gitT('Unstaged ', '已取消暂存 ') + path });
  }

  async function discardPath(path: string): Promise<void> {
    const ok = await gitConfirm(host, {
      title: gitT('Discard changes?', '放弃更改？'),
      body: gitT('Discard all local changes to "' + path + '"? This cannot be undone.', '放弃“' + path + '”的全部本地更改？此操作无法撤销。'),
      confirmLabel: gitT('Discard changes', '放弃更改'),
      danger: true,
    });
    if (!ok) return;
    await write('discard', { paths: [path] }, { success: gitT('Discarded changes to ', '已放弃对 ') + path });
  }

  async function commitNow(): Promise<void> {
    if (writing || !state?.repo) return;
    const message = commitDraft.trim();
    if (!message) {
      options.toast(gitT('Enter a commit message first.', '请先填写提交信息。'), 'error');
      byId<HTMLTextAreaElement>('gitCommitMessage')?.focus();
      return;
    }
    if (!state.identity.complete) { openIdentityDialog(host, () => { void commitNow(); }); return; }
    if (!amend && (state.counts?.staged || 0) === 0) {
      options.toast(gitT('No staged changes. Stage the files you want to commit first.', '没有已暂存的更改。请先暂存要提交的文件。'), 'error');
      return;
    }
    const payload: Record<string, unknown> = { message };
    if (amend) payload.amend = true;
    const result = await write('commit', payload);
    if (!result) return;
    commitDraft = '';
    amend = false;
    if (!result.message) {
      options.toast(result.commit?.sha ? gitT('Committed ', '已提交 ') + gitShortSha(result.commit.sha) : gitT('Committed', '已提交'), 'success');
    }
    renderAll();
  }

  async function continueOperation(): Promise<void> {
    await write('continue', {}, { success: gitT('Operation continued', '操作已继续') });
  }

  async function abortOperation(): Promise<void> {
    const ok = await gitConfirm(host, {
      title: gitT('Abort the operation?', '中止当前操作？'),
      body: gitT('Abort the in-progress Git operation and restore the pre-operation state? Conflicts and staged resolutions will be discarded.', '中止正在进行的 Git 操作并恢复到操作前的状态？冲突和已暂存的解决结果将被丢弃。'),
      confirmLabel: gitT('Abort operation', '中止操作'),
      danger: true,
    });
    if (!ok) return;
    await write('abort', {}, { success: gitT('Operation aborted', '操作已中止') });
  }

  async function fetchNow(): Promise<void> {
    if (!state?.repo || writing) return;
    if (!state.remotes.length) {
      options.toast(gitT('No remotes configured. Add one with: git remote add origin <url>', '未配置远程仓库。请使用 git remote add origin <url> 添加。'), 'error');
      return;
    }
    await write('fetch', {}, { success: gitT('Fetched from remotes', '已获取远程更新') });
  }

  async function pullNow(): Promise<void> {
    if (!state?.repo || writing) return;
    if (!state.remotes.length) {
      options.toast(gitT('No remotes configured. Add one with: git remote add origin <url>', '未配置远程仓库。请使用 git remote add origin <url> 添加。'), 'error');
      return;
    }
    await write('pull', {}, { success: gitT('Pulled changes', '已拉取更改') });
  }

  async function pushNow(): Promise<void> {
    if (!state?.repo || writing) return;
    if (!state.repo.branch) {
      options.toast(gitT('Detached HEAD cannot be pushed. Switch to a branch first.', '游离 HEAD 无法推送，请先切换到分支。'), 'error');
      return;
    }
    if (!state.remotes.length) {
      options.toast(gitT('No remotes configured. Add one with: git remote add origin <url>', '未配置远程仓库。请使用 git remote add origin <url> 添加。'), 'error');
      return;
    }
    if (!state.repo.upstream) { openPushDialog(host); return; }
    await write('push', {}, { success: gitT('Pushed changes', '已推送更改') });
  }

  async function initRepo(): Promise<void> {
    if (writing) return;
    const result = await write('init', {}, { success: gitT('Git repository initialized', 'Git 仓库已初始化') });
    if (result) switchTab('changes');
  }

  async function openRepoFile(path: string): Promise<void> {
    try {
      const rootResponse = await options.request<{ roots: Array<{ id: string; name: string; path: string }> }>('/api/files/roots');
      const roots = rootResponse.roots || [];
      const repoRoot = state?.repo?.root || state?.projectRoot || '';
      const norm = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
      let root = roots.find(item => norm(item.path) === norm(repoRoot));
      let relative = path;
      if (!root) {
        root = roots.find(item => norm(repoRoot).startsWith(norm(item.path) + '/'));
        if (root) {
          const prefix = norm(repoRoot).slice(norm(root.path).length).replace(/^\/+/, '');
          relative = prefix ? prefix + '/' + path : path;
        }
      }
      if (!root) root = roots.find(item => item.id === 'root_default') || roots[0];
      if (!root) { options.toast(gitT('Open this file from the Files panel.', '请在文件面板中打开此文件。'), 'info'); return; }
      await options.openFile(root.id, relative);
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    }
  }

  async function openGuide(path: string): Promise<void> { await openRepoFile(path); }

  /* ----------------------------- events ----------------------------- */

  async function handleClick(event: MouseEvent): Promise<void> {
    const target = event.target as HTMLElement;
    if (!target || !target.closest) return;

    const tabButton = target.closest<HTMLElement>('[data-git-tab]');
    if (tabButton) { switchTab(tabButton.dataset.gitTab === 'history' ? 'history' : 'changes'); return; }

    const scopeButton = target.closest<HTMLButtonElement>('[data-git-scope]');
    if (scopeButton) {
      const next = scopeButton.dataset.gitScope === 'current' ? 'current' : 'all';
      if (next !== logScope) { logScope = next; logLoaded = false; void loadLog(true); }
      else renderHistory();
      return;
    }

    const retry = target.closest('#gitRetryBtn');
    if (retry) { void refreshState(true); return; }

    const init = target.closest('#gitInitBtn');
    if (init) { await initRepo(); return; }

    const identity = target.closest('#gitIdentityBtn');
    if (identity) { openIdentityDialog(host); return; }

    if (target.closest('#gitMergeBtn')) { openMergeDialog(host); return; }
    if (target.closest('#gitDeleteRepoBtn')) { openDeleteRepositoryDialog(host); return; }

    if (target.closest('#gitStageAllBtn')) { await stageAll(); return; }
    if (target.closest('#gitUnstageAllBtn')) { await unstageAll(); return; }
    if (target.closest('#gitCommitBtn')) { await commitNow(); return; }
    if (target.closest('#gitContinueBtn')) { await continueOperation(); return; }
    if (target.closest('#gitAbortBtn')) { await abortOperation(); return; }
    if (target.closest('#gitCompareBtn')) {
      const commit = selectedCommit();
      openCompareDialog(host, { base: commit?.sha || 'HEAD', head: 'WORKTREE', onCompare: (base, head) => diff.openCompare(base, head) });
      return;
    }
    if (target.closest('#gitBranchManagerBtn')) { openBranchManagerDialog(host); return; }
    if (target.closest('#gitFetchBtn')) { await fetchNow(); return; }
    if (target.closest('#gitPullBtn')) { await pullNow(); return; }
    if (target.closest('#gitPushBtn')) { await pushNow(); return; }
    if (target.closest('#gitLoadMoreBtn')) { if (!logLoading && logHasMore) await loadLog(false); return; }
    if (target.closest('#gitCommitViewBtn')) { const commit = selectedCommit(); if (commit) diff.openCommit(commit); return; }
    if (target.closest('#gitCommitCompareBtn')) { const commit = selectedCommit(); if (commit) diff.openCompare(commit.sha, 'WORKTREE'); return; }
    if (target.closest('#gitCommitCopyShaBtn')) { const commit = selectedCommit(); if (commit) void options.copyText(commit.sha, gitT('Commit SHA copied', '已复制提交 SHA')); return; }

    const guide = target.closest<HTMLElement>('[data-git-guide]');
    if (guide) { await openGuide(guide.dataset.gitGuide || ''); return; }

    const example = target.closest<HTMLElement>('[data-git-example]');
    if (example) {
      commitDraft = example.dataset.gitExample || '';
      const area = byId<HTMLTextAreaElement>('gitCommitMessage');
      if (area) { area.value = commitDraft; area.focus(); area.scrollIntoView({ block: 'nearest' }); }
      renderCommitControls();
      return;
    }

    const rowAction = target.closest<HTMLElement>('[data-git-action]');
    if (rowAction) {
      const row = rowAction.closest<HTMLElement>('.git-change-row');
      const path = row?.dataset.gitPath || '';
      if (!path) return;
      const action = rowAction.dataset.gitAction || '';
      if (action === 'open-diff') { diff.openWorktreeFile(path); return; }
      if (action === 'edit') { await openRepoFile(path); return; }
      if (action === 'stage') { await stagePath(path); return; }
      if (action === 'unstage') { await unstagePath(path); return; }
      if (action === 'discard') { await discardPath(path); return; }
      if (action === 'ignore') { openIgnoreDialog(host, path); return; }
      return;
    }

    const commitRow = target.closest<HTMLElement>('.git-commit-row[data-git-sha]');
    if (commitRow) { selectCommit(commitRow.dataset.gitSha || '', true); return; }
  }

  mount.addEventListener('click', event => { void handleClick(event); });

  mount.addEventListener('dblclick', event => {
    const row = (event.target as HTMLElement | null)?.closest<HTMLElement>('.git-commit-row[data-git-sha]');
    if (!row) return;
    const commit = logCommits.find(item => item.sha === row.dataset.gitSha);
    if (commit) diff.openCommit(commit);
  });

  mount.addEventListener('input', event => {
    const target = event.target as HTMLElement;
    if (target.id === 'gitCommitMessage') {
      commitDraft = (target as HTMLTextAreaElement).value;
      renderCommitControls();
    }
  });

  mount.addEventListener('change', event => {
    const target = event.target as HTMLElement;
    if (target.id === 'gitAmendCheckbox') {
      amend = (target as HTMLInputElement).checked;
      renderCommitControls();
    }
  });

  mount.addEventListener('toggle', event => {
    const target = event.target as HTMLElement;
    if (target.id === 'gitCommitGuide') guideOpen = (target as HTMLDetailsElement).open;
  }, true);

  mount.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && target.id === 'gitCommitMessage') {
      event.preventDefault();
      void commitNow();
      return;
    }
    const row = target.closest<HTMLElement>('.git-commit-row[data-git-sha]');
    if (!row || target !== row) return;
    if (event.key === 'ArrowDown') { event.preventDefault(); moveCommitSelection('next'); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveCommitSelection('previous'); return; }
    if (event.key === 'Home') { event.preventDefault(); moveCommitSelection('first'); return; }
    if (event.key === 'End') { event.preventDefault(); moveCommitSelection('last'); return; }
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    const commit = logCommits.find(item => item.sha === row.dataset.gitSha);
    if (commit) diff.openCommit(commit);
  });

  byId('gitRefreshBtn')?.addEventListener('click', () => { void refreshState(true); });

  chip?.addEventListener('click', () => { focusSection(); });

  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  function scheduleRefresh(delay = 0): void {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined;
      if (!writing && !disposed) void refreshState(false);
    }, delay);
  }

  if (section) {
    const sectionObserver = new MutationObserver(() => { if (!section.hidden) scheduleRefresh(0); });
    sectionObserver.observe(section, { attributes: true, attributeFilter: ['hidden'] });
  }
  document.addEventListener('click', event => {
    const button = (event.target as HTMLElement | null)?.closest?.('[data-sidebar-target="git"]');
    if (button) scheduleRefresh(0);
  });
  window.addEventListener('focus', () => { if (!document.hidden) scheduleRefresh(200); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) scheduleRefresh(200); });
  window.addEventListener('resize', () => {
    if (tab !== 'history' || !logCommits.length) return;
    const list = byId('gitHistoryList');
    if (list) drawHistoryGraph(list, gitGraphColumns(graphRows));
  });

  let lang = getLanguage();
  const langObserver = new MutationObserver(() => {
    const current = getLanguage();
    if (current === lang) return;
    lang = current;
    mount.innerHTML = skeletonHtml();
    renderAll();
    if (tab === 'history' && (logStale || !logLoaded)) void loadLog(true);
  });
  langObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });

  mount.innerHTML = skeletonHtml();
  renderAll();
  void refreshState(true);

  return {
    refresh: () => refreshState(true),
    focusSection,
    getState: () => state,
    setTab: next => switchTab(next === 'history' ? 'history' : 'changes'),
  };
}
