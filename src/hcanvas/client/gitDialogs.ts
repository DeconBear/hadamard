// Modal dialogs for the Hcanvas Git panel: confirm, identity, compare, ignore, branches, push.
import type { HcGitActionResponse, HcGitState } from '../git/types.js';
import type { GitApi, GitWrite } from './gitApi.js';
import { esc } from './utils.js';
import { gitDirName, gitErrorText, gitExtension, gitShortSha, gitT } from './gitFormat.js';

export interface GitDialogHost {
  api: GitApi;
  write: GitWrite;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  getState(): HcGitState | null;
  /** Last write error text, so an open dialog can repeat the toast inline. */
  getLastError?(): string;
}

function byId<T extends HTMLElement = HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setDialogError(id: string, message: string): void {
  const element = byId(id);
  if (!element) return;
  element.textContent = message;
  element.classList.toggle('hidden', !message);
}

export interface GitConfirmOptions {
  title?: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
}

/** Bilingual confirm dialog that reuses the shared modal host (same look as main.confirmDialog). */
export function gitConfirm(host: GitDialogHost, options: GitConfirmOptions): Promise<boolean> {
  return new Promise(resolve => {
    host.openModal(
      '<div class="modal small git-modal git-confirm-modal">' +
      '<div class="modal-head"><div><strong>' + esc(options.title || gitT('Confirm', '确认')) + '</strong></div><button type="button" class="icon-btn" data-close>×</button></div>' +
      '<div class="modal-body"><p class="git-dialog-text">' + esc(options.body) + '</p></div>' +
      '<div class="modal-foot"><button type="button" class="btn" id="confirmCancel" data-autofocus>' + esc(gitT('Cancel', '取消')) + '</button>' +
      '<button type="button" class="btn ' + (options.danger ? 'danger' : 'primary') + '" id="confirmOk">' + esc(options.confirmLabel || gitT('Confirm', '确认')) + '</button></div>' +
      '</div>'
    );
    let settled = false;
    const finish = (value: boolean): void => {
      if (settled) return;
      settled = true;
      window.removeEventListener('keydown', onKey, true);
      host.closeModal();
      resolve(value);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || !document.querySelector('#modalRoot .git-confirm-modal')) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    window.addEventListener('keydown', onKey, true);
    byId('confirmCancel')?.addEventListener('click', () => finish(false));
    byId('confirmOk')?.addEventListener('click', () => finish(true));
    document.querySelectorAll<HTMLElement>('#modalRoot [data-close]').forEach(button => button.addEventListener('click', () => finish(false)));
    const backdrop = document.querySelector<HTMLElement>('#modalRoot .modal-backdrop');
    if (backdrop) backdrop.addEventListener('click', event => { if (event.target === backdrop) finish(false); });
  });
}

export function openDeleteRepositoryDialog(host: GitDialogHost): void {
  const repo = host.getState()?.repo;
  if (!repo) return;
  host.openModal(
    '<div class="modal small git-modal git-delete-repository-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Delete Git repository?', '删除 Git 仓库？')) + '</strong><small>' + esc(gitT('This action cannot be undone.', '此操作无法撤销。')) + '</small></div><button type="button" class="icon-btn" data-close aria-label="' + esc(gitT('Close', '关闭')) + '">×</button></div>' +
    '<div class="modal-body">' +
    '<p class="git-dialog-text">' + esc(gitT('Repository', '仓库')) + ': <strong>' + esc(repo.name) + '</strong><br><code>' + esc(repo.root) + '</code></p>' +
    '<div class="git-inline-warning git-delete-repository-warning"><strong>' + esc(gitT('The local .git directory will be permanently deleted.', '本地 .git 目录将被永久删除。')) + '</strong>' +
    '<ul class="git-delete-risks">' +
    '<li>' + esc(gitT('All commit history, branches and tags will be lost.', '全部提交历史、分支和标签都将丢失。')) + '</li>' +
    '<li>' + esc(gitT('Remote settings and repository-local Git identity will be removed.', '远端配置和仓库本地的 Git 身份将被删除。')) + '</li>' +
    '<li>' + esc(gitT('Uncommitted changes can no longer be recovered through Git.', '未提交的更改将无法再通过 Git 恢复。')) + '</li>' +
    '</ul></div>' +
    '<p class="git-dialog-text">' + esc(gitT('Project documents and files remain on disk. Remote-hosted repositories are not changed.', '项目文档和文件会保留在磁盘上，托管在远端的仓库不会被修改。')) + '</p>' +
    '<label class="git-field"><span>' + esc(gitT('Type the repository name to confirm', '输入仓库名以确认')) + ' <strong>' + esc(repo.name) + '</strong></span>' +
    '<input id="gitDeleteRepositoryName" autocomplete="off" spellcheck="false" data-autofocus></label>' +
    '<p id="gitDeleteRepositoryError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn danger" id="gitDeleteRepositoryConfirmBtn" disabled>' + esc(gitT('Delete repository', '删除仓库')) + '</button></div>' +
    '</div>'
  );
  const input = byId<HTMLInputElement>('gitDeleteRepositoryName');
  const confirmButton = byId<HTMLButtonElement>('gitDeleteRepositoryConfirmBtn');
  if (!input || !confirmButton) return;
  let pending = false;
  const sync = (): void => {
    input.disabled = pending;
    confirmButton.disabled = pending || input.value.trim() !== repo.name;
    confirmButton.textContent = pending ? gitT('Deleting…', '正在删除…') : gitT('Delete repository', '删除仓库');
  };
  const submit = async (): Promise<void> => {
    if (pending || input.value.trim() !== repo.name) { sync(); return; }
    pending = true;
    setDialogError('gitDeleteRepositoryError', '');
    sync();
    const result = await host.write('delete', { repoRoot: repo.root, confirmation: input.value.trim() }, { success: gitT('Git repository deleted. Project files were kept.', 'Git 仓库已删除，项目文件已保留。') });
    if (result) { host.closeModal(); return; }
    pending = false;
    sync();
    setDialogError('gitDeleteRepositoryError', host.getLastError?.() || gitT('Could not delete the Git repository.', '无法删除 Git 仓库。'));
  };
  input.addEventListener('input', sync);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void submit();
  });
  confirmButton.addEventListener('click', () => { void submit(); });
  sync();
}

/* ---------------- Identity ---------------- */

export function openIdentityDialog(host: GitDialogHost, onSaved?: () => void): void {
  const identity = host.getState()?.identity || { name: '', email: '', complete: false };
  host.openModal(
    '<div class="modal small git-modal git-identity-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Set Git identity', '设置 Git 身份')) + '</strong><small>' + esc(gitT('Saved to this repository (git config --local). Used for your commits.', '保存在此仓库（git config --local），用于你的提交。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body">' +
    '<label class="git-field"><span>' + esc(gitT('Name', '姓名')) + '</span><input id="gitIdentityName" autocomplete="off" spellcheck="false" value="' + esc(identity.name) + '" data-autofocus></label>' +
    '<label class="git-field"><span>' + esc(gitT('Email', '邮箱')) + '</span><input id="gitIdentityEmail" type="email" autocomplete="off" spellcheck="false" value="' + esc(identity.email) + '"></label>' +
    '<p id="gitIdentityError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn primary" id="gitIdentitySaveBtn">' + esc(gitT('Save identity', '保存身份')) + '</button></div>' +
    '</div>'
  );
  const nameInput = byId<HTMLInputElement>('gitIdentityName');
  const emailInput = byId<HTMLInputElement>('gitIdentityEmail');
  const saveButton = byId<HTMLButtonElement>('gitIdentitySaveBtn');
  if (!nameInput || !emailInput || !saveButton) return;
  let saving = false;
  const save = async (): Promise<void> => {
    if (saving) return;
    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    if (!name || !email) { setDialogError('gitIdentityError', gitT('Enter both a name and an email.', '请输入姓名和邮箱。')); return; }
    saving = true; saveButton.disabled = true; saveButton.textContent = gitT('Saving…', '保存中…');
    setDialogError('gitIdentityError', '');
    const result = await host.write('identity', { name, email }, { success: gitT('Git identity saved', '已保存 Git 身份') });
    if (result) { host.closeModal(); onSaved?.(); return; }
    saving = false; saveButton.disabled = false; saveButton.textContent = gitT('Save identity', '保存身份');
    setDialogError('gitIdentityError', host.getLastError?.() || gitT('Could not save the Git identity.', '无法保存 Git 身份。'));
  };
  saveButton.addEventListener('click', () => { void save(); });
  for (const input of [nameInput, emailInput]) {
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); void save(); } });
  }
}

/* ---------------- Compare refs ---------------- */

export interface GitCompareDialogOptions {
  base?: string;
  head?: string;
  onCompare(base: string, head: string): void;
}

function compareRefs(state: HcGitState | null): string[] {
  const values = ['HEAD'];
  for (const name of state?.branches || []) values.push(name);
  for (const name of state?.remoteBranches || []) values.push(name);
  for (const name of state?.tags || []) values.push(name);
  return Array.from(new Set(values.filter(Boolean)));
}

export function openCompareDialog(host: GitDialogHost, options: GitCompareDialogOptions): void {
  const state = host.getState();
  const refs = compareRefs(state);
  const base = options.base || 'HEAD';
  const head = options.head || 'WORKTREE';
  const datalist = (id: string, values: string[]): string => '<datalist id="' + id + '">' + values.map(value => '<option value="' + esc(value) + '"></option>').join('') + '</datalist>';
  host.openModal(
    '<div class="modal git-modal git-compare-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Compare refs', '比较引用')) + '</strong><small>' + esc(gitT('Pick any two commits, branches, tags or the working tree.', '可选择任意两个提交、分支、标签或工作区。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body">' +
    '<div class="git-compare-grid">' +
    '<label class="git-field"><span>' + esc(gitT('Base (before)', '基准（旧）')) + '</span><input id="gitCompareBase" list="gitCompareRefList" autocomplete="off" spellcheck="false" value="' + esc(base) + '" data-autofocus></label>' +
    '<button type="button" class="btn tiny git-compare-swap" id="gitCompareSwap" title="' + esc(gitT('Swap sides', '交换两侧')) + '" aria-label="' + esc(gitT('Swap sides', '交换两侧')) + '">⇄</button>' +
    '<label class="git-field"><span>' + esc(gitT('Head (after)', '目标（新）')) + '</span><input id="gitCompareHead" list="gitCompareHeadList" autocomplete="off" spellcheck="false" value="' + esc(head) + '"></label>' +
    '</div>' +
    datalist('gitCompareRefList', refs) +
    datalist('gitCompareHeadList', ['WORKTREE'].concat(refs)) +
    '<p class="git-hint">' + esc(gitT('Use WORKTREE as Head to compare a ref with the files on disk.', 'Head 使用 WORKTREE 可与磁盘上的工作区比较。')) + '</p>' +
    '<p id="gitCompareError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn primary" id="gitCompareRunBtn">' + esc(gitT('Compare', '比较')) + '</button></div>' +
    '</div>'
  );
  const baseInput = byId<HTMLInputElement>('gitCompareBase');
  const headInput = byId<HTMLInputElement>('gitCompareHead');
  const runButton = byId<HTMLButtonElement>('gitCompareRunBtn');
  if (!baseInput || !headInput || !runButton) return;
  const run = (): void => {
    const nextBase = baseInput.value.trim();
    const nextHead = headInput.value.trim();
    if (!nextBase || !nextHead) { setDialogError('gitCompareError', gitT('Enter both a base and a head ref.', '请输入基准和目标引用。')); return; }
    if (nextBase === nextHead) { setDialogError('gitCompareError', gitT('Base and head must be different.', '基准和目标不能相同。')); return; }
    setDialogError('gitCompareError', '');
    host.closeModal();
    options.onCompare(nextBase, nextHead);
  };
  runButton.addEventListener('click', run);
  for (const input of [baseInput, headInput]) input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); run(); } });
  byId('gitCompareSwap')?.addEventListener('click', () => {
    const previousBase = baseInput.value;
    const previousHead = headInput.value;
    headInput.value = previousBase;
    baseInput.value = previousHead === 'WORKTREE' ? 'HEAD' : previousHead;
  });
}

/* ---------------- Ignore ---------------- */

type IgnoreScope = 'file' | 'directory' | 'extension';

export function openIgnoreDialog(host: GitDialogHost, path: string, onDone?: () => void): void {
  const dir = gitDirName(path);
  const ext = gitExtension(path);
  const scopes: Array<{ scope: IgnoreScope; label: string; detail: string }> = [{ scope: 'file', label: gitT('Just this file', '仅此文件'), detail: path }];
  if (dir) scopes.push({ scope: 'directory', label: gitT('This folder', '此文件夹'), detail: dir + '/' });
  if (ext) scopes.push({ scope: 'extension', label: gitT('All files of this type', '此类型的全部文件'), detail: '*' + ext });
  const radios = scopes.map((item, index) => '<label class="git-radio"><input type="radio" name="gitIgnoreScope" id="gitIgnoreScope' + item.scope.charAt(0).toUpperCase() + item.scope.slice(1) + '" value="' + item.scope + '"' + (index === 0 ? ' checked' : '') + '><span class="git-radio-copy"><strong>' + esc(item.label) + '</strong><small><code>' + esc(item.detail) + '</code></small></span></label>').join('');
  host.openModal(
    '<div class="modal git-modal git-ignore-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Ignore in Git', '忽略此路径')) + '</strong><small>' + esc(gitT('Adds a pattern to .gitignore so Git stops tracking this path.', '将规则添加到 .gitignore，让 Git 不再跟踪该路径。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body">' +
    '<p class="git-ignore-path"><code>' + esc(path) + '</code></p>' +
    '<div class="git-ignore-options" role="radiogroup" aria-label="' + esc(gitT('Ignore scope', '忽略范围')) + '">' + radios + '</div>' +
    '<div class="git-ignore-preview">' +
    '<div class="git-ignore-preview-row"><span class="git-ignore-preview-label">' + esc(gitT('Pattern', '规则')) + '</span><code id="gitIgnorePattern">…</code></div>' +
    '<div class="git-ignore-preview-row"><span class="git-ignore-preview-label">' + esc(gitT('File', '文件')) + '</span><code id="gitIgnoreFile">.gitignore</code></div>' +
    '<p id="gitIgnoreNote" class="git-hint"></p>' +
    '</div>' +
    '<p id="gitIgnoreError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn primary" id="gitIgnoreConfirmBtn" disabled>' + esc(gitT('Add to .gitignore', '添加到 .gitignore')) + '</button></div>' +
    '</div>'
  );
  const modal = document.querySelector<HTMLElement>('#modalRoot .git-ignore-modal');
  if (!modal) return;
  const confirmButton = byId<HTMLButtonElement>('gitIgnoreConfirmBtn');
  const patternElement = byId('gitIgnorePattern');
  const fileElement = byId('gitIgnoreFile');
  const noteElement = byId('gitIgnoreNote');
  let scope: IgnoreScope = 'file';
  let sequence = 0;
  let pending = false;
  const apiPath = (): string => scope === 'directory' ? dir : path;
  const preview = async (): Promise<void> => {
    const current = ++sequence;
    if (confirmButton) confirmButton.disabled = true;
    if (patternElement) patternElement.textContent = '…';
    if (noteElement) noteElement.textContent = gitT('Checking the resulting pattern…', '正在检查生成的规则…');
    setDialogError('gitIgnoreError', '');
    try {
      const result = await host.api.post<HcGitActionResponse>('ignore', { path: apiPath(), scope, dryRun: true });
      if (current !== sequence) return;
      const ignored = result.ignored;
      if (patternElement) patternElement.textContent = ignored?.pattern || '—';
      if (fileElement) fileElement.textContent = ignored?.file || '.gitignore';
      if (noteElement) noteElement.textContent = ignored?.added === false
        ? gitT('This pattern is already in .gitignore.', '该规则已存在于 .gitignore。')
        : gitT('Will add this line to .gitignore.', '将把这一行添加到 .gitignore。');
      if (confirmButton) confirmButton.disabled = pending || ignored?.added === false;
    } catch (error) {
      if (current !== sequence) return;
      setDialogError('gitIgnoreError', gitErrorText(error));
      if (noteElement) noteElement.textContent = '';
    }
  };
  modal.addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    if (input.name !== 'gitIgnoreScope') return;
    const value = input.value === 'directory' || input.value === 'extension' ? input.value : 'file';
    scope = value;
    void preview();
  });
  confirmButton?.addEventListener('click', async () => {
    if (pending) return;
    pending = true; confirmButton.disabled = true;
    const result = await host.write('ignore', { path: apiPath(), scope }, { success: gitT('Added to .gitignore', '已添加到 .gitignore') });
    if (result) { host.closeModal(); onDone?.(); return; }
    pending = false; confirmButton.disabled = false;
    setDialogError('gitIgnoreError', host.getLastError?.() || gitT('Could not add the ignore pattern.', '无法添加忽略规则。'));
  });
  void preview();
}

/* ---------------- Branch manager ---------------- */

export function openBranchManagerDialog(host: GitDialogHost): void {
  host.openModal('<div class="modal git-modal git-branch-modal"></div>');
  const modal = document.querySelector<HTMLElement>('#modalRoot .git-branch-modal');
  if (!modal) return;
  let editing: string | null = null;
  let deleting: string | null = null;
  let renameDraft = '';
  let nameDraft = '';
  let startDraft = 'HEAD';
  let switchAfterCreate = true;
  let pending = false;
  let validation = '';

  modal.addEventListener('input', event => {
    const target = event.target as HTMLInputElement;
    if (target.id === 'gitBranchNameInput') nameDraft = target.value;
    else if (target.id === 'gitBranchStartInput') startDraft = target.value;
    else if (target.id === 'gitBranchRenameInput') renameDraft = target.value;
  });
  modal.addEventListener('change', event => {
    const target = event.target as HTMLInputElement;
    if (target.id === 'gitBranchCreateSwitch') switchAfterCreate = target.checked;
  });

  const render = (focus?: string): void => {
    const state = host.getState();
    if (!state) { host.closeModal(); return; }
    const current = state.repo?.branch || '';
    const branches = state.branches || [];
    const refs = ['HEAD'].concat(branches, state.remoteBranches || [], state.tags || []);
    const list = branches.length ? branches.map(name => {
      if (editing === name) {
        return '<div class="git-branch-row editing" data-git-branch-row="' + esc(name) + '">' +
          '<input id="gitBranchRenameInput" class="git-branch-rename-input" value="' + esc(renameDraft) + '" autocomplete="off" spellcheck="false" aria-label="' + esc(gitT('New branch name', '新分支名称')) + '">' +
          '<button type="button" class="btn tiny primary" data-git-branch-action="save-rename" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Save', '保存')) + '</button>' +
          '<button type="button" class="btn tiny" data-git-branch-action="cancel-edit">' + esc(gitT('Cancel', '取消')) + '</button>' +
          '</div>';
      }
      if (deleting === name) {
        return '<div class="git-branch-row deleting" data-git-branch-row="' + esc(name) + '">' +
          '<span class="git-branch-confirm-text">' + esc(gitT('Delete branch', '删除分支')) + ' <strong>' + esc(name) + '</strong>? ' + esc(gitT('Only merged branches can be deleted (git branch -d).', '只能删除已合并的分支（git branch -d）。')) + '</span>' +
          '<button type="button" class="btn tiny danger" data-git-branch-action="confirm-delete" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Delete', '删除')) + '</button>' +
          '<button type="button" class="btn tiny" data-git-branch-action="cancel-delete">' + esc(gitT('Cancel', '取消')) + '</button>' +
          '</div>';
      }
      const isCurrent = name === current;
      return '<div class="git-branch-row' + (isCurrent ? ' current' : '') + '" data-git-branch-row="' + esc(name) + '">' +
        '<span class="git-branch-name"><span class="git-branch-dot" aria-hidden="true"></span>' + esc(name) + '</span>' +
        (isCurrent ? '<span class="git-branch-current">' + esc(gitT('current', '当前')) + '</span>' : '') +
        '<span class="git-branch-actions">' +
        (isCurrent ? '' : '<button type="button" class="btn tiny" data-git-branch-action="merge" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Merge…', '合并…')) + '</button>') +
        (isCurrent ? '' : '<button type="button" class="btn tiny" data-git-branch-action="switch" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Switch', '切换')) + '</button>') +
        '<button type="button" class="btn tiny" data-git-branch-action="rename" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Rename', '重命名')) + '</button>' +
        (isCurrent ? '' : '<button type="button" class="btn tiny danger" data-git-branch-action="delete" data-branch="' + esc(name) + '"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Delete', '删除')) + '</button>') +
        '</span></div>';
    }).join('') : '<p class="git-empty-small">' + esc(gitT('No local branches yet. Create the first commit first.', '尚无本地分支，请先创建第一个提交。')) + '</p>';
    const optionList = Array.from(new Set(refs.filter(Boolean))).map(ref => '<option value="' + esc(ref) + '"></option>').join('');
    modal.innerHTML =
      '<div class="modal-head"><div><strong>' + esc(gitT('Branches', '分支管理')) + '</strong><small>' + esc(gitT('Create, switch, rename or delete local branches. Deletion uses git branch -d (merged only).', '创建、切换、重命名或删除本地分支；删除使用 git branch -d（仅限已合并）。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
      '<div class="modal-body">' +
      '<section class="git-branch-create">' +
      '<h4>' + esc(gitT('Create a branch', '创建分支')) + '</h4>' +
      '<div class="git-branch-create-row">' +
      '<input id="gitBranchNameInput" placeholder="' + esc(gitT('new-branch-name', '新分支名称')) + '" autocomplete="off" spellcheck="false" value="' + esc(nameDraft) + '" aria-label="' + esc(gitT('New branch name', '新分支名称')) + '">' +
      '<input id="gitBranchStartInput" list="gitBranchStartList" placeholder="' + esc(gitT('Start point (HEAD or ref)', '起点（HEAD 或引用）')) + '" autocomplete="off" spellcheck="false" value="' + esc(startDraft) + '" aria-label="' + esc(gitT('Start point', '起点')) + '">' +
      '<datalist id="gitBranchStartList">' + optionList + '</datalist>' +
      '</div>' +
      '<label class="git-check git-branch-switch-check"><input type="checkbox" id="gitBranchCreateSwitch"' + (switchAfterCreate ? ' checked' : '') + '> ' + esc(gitT('Switch to the new branch after creating', '创建后切换到新分支')) + '</label>' +
      '<div class="git-branch-create-actions"><button type="button" class="btn tiny primary" id="gitBranchCreateBtn"' + (pending ? ' disabled' : '') + '>' + esc(gitT('Create branch', '创建分支')) + '</button><span class="git-hint">' + esc(gitT('Start point defaults to HEAD.', '起点默认为 HEAD。')) + '</span></div>' +
      '</section>' +
      '<section class="git-branch-list"><h4>' + esc(gitT('Local branches', '本地分支')) + ' <span class="git-count-badge">' + branches.length + '</span></h4>' + list + '</section>' +
      (state.tags?.length ? '<section class="git-branch-tags"><h4>' + esc(gitT('Tags', '标签')) + '</h4><div class="git-branch-tag-list">' + state.tags.map(tag => '<span class="git-ref-badge git-ref-tag">' + esc(tag) + '</span>').join('') + '</div></section>' : '') +
      (validation ? '<p id="gitBranchError" class="git-dialog-error" role="alert">' + esc(validation) + '</p>' : '<p id="gitBranchError" class="git-dialog-error hidden"></p>') +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Close', '关闭')) + '</button></div>';
    if (focus) {
      const input = modal.querySelector<HTMLInputElement>(focus);
      if (input) { input.focus(); input.select(); }
    }
  };

  const refresh = (focus?: string): void => { render(focus); };

  const switchTo = async (name: string): Promise<void> => {
    if (pending) return;
    pending = true; validation = ''; render();
    const result = await host.write('branch/switch', { name }, { success: gitT('Switched to ', '已切换到 ') + name });
    pending = false;
    if (!result) validation = host.getLastError?.() || '';
    refresh();
  };

  const create = async (): Promise<void> => {
    if (pending) return;
    const name = nameDraft.trim();
    const state = host.getState();
    const branches = state?.branches || [];
    if (!name) { validation = gitT('Enter a branch name.', '请输入分支名称。'); refresh('#gitBranchNameInput'); return; }
    if (branches.includes(name)) { validation = gitT('A branch with that name already exists.', '已存在同名分支。'); refresh('#gitBranchNameInput'); return; }
    validation = '';
    pending = true; render();
    const startPoint = startDraft.trim();
    const body: Record<string, unknown> = { name };
    if (startPoint && startPoint.toUpperCase() !== 'HEAD') body.startPoint = startPoint;
    const created = await host.write('branch/create', body, { success: gitT('Created branch ', '已创建分支 ') + name });
    if (created) {
      nameDraft = '';
      if (switchAfterCreate) await host.write('branch/switch', { name }, { success: gitT('Switched to ', '已切换到 ') + name });
      editing = null; deleting = null;
    } else {
      validation = host.getLastError?.() || '';
    }
    pending = false;
    refresh();
  };

  const saveRename = async (oldName: string): Promise<void> => {
    if (pending) return;
    const next = renameDraft.trim();
    if (!next) { validation = gitT('Enter a branch name.', '请输入分支名称。'); refresh('#gitBranchRenameInput'); return; }
    if (next === oldName) { editing = null; validation = ''; refresh(); return; }
    const branches = host.getState()?.branches || [];
    if (branches.includes(next)) { validation = gitT('A branch with that name already exists.', '已存在同名分支。'); refresh('#gitBranchRenameInput'); return; }
    validation = ''; pending = true; render();
    const result = await host.write('branch/rename', { oldName, newName: next }, { success: gitT('Renamed branch to ', '已将分支重命名为 ') + next });
    pending = false;
    if (result) editing = null; else validation = host.getLastError?.() || '';
    refresh();
  };

  const removeBranch = async (name: string): Promise<void> => {
    if (pending) return;
    pending = true; validation = ''; render();
    const result = await host.write('branch/delete', { name }, { success: gitT('Deleted branch ', '已删除分支 ') + name });
    pending = false;
    if (result) deleting = null; else validation = host.getLastError?.() || '';
    refresh();
  };

  modal.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-close]')) { host.closeModal(); return; }
    const actionButton = target.closest<HTMLElement>('[data-git-branch-action]');
    if (!actionButton || pending) return;
    const action = actionButton.dataset.gitBranchAction || '';
    const name = actionButton.dataset.branch || '';
    if (action === 'merge') { host.closeModal(); openMergeDialog(host, { initialSource: name }); return; }
    if (action === 'switch') { void switchTo(name); return; }
    if (action === 'rename') { editing = name; deleting = null; renameDraft = name; validation = ''; refresh('#gitBranchRenameInput'); return; }
    if (action === 'save-rename') { void saveRename(name); return; }
    if (action === 'cancel-edit') { editing = null; validation = ''; refresh(); return; }
    if (action === 'delete') { deleting = name; editing = null; validation = ''; refresh(); return; }
    if (action === 'confirm-delete') { void removeBranch(name); return; }
    if (action === 'cancel-delete') { deleting = null; validation = ''; refresh(); return; }
  });

  modal.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if (event.key === 'Escape' && (editing || deleting)) { event.preventDefault(); event.stopPropagation(); editing = null; deleting = null; validation = ''; refresh(); return; }
    if (event.key !== 'Enter' || target.tagName !== 'INPUT') return;
    if (target.id === 'gitBranchNameInput' || target.id === 'gitBranchStartInput') { event.preventDefault(); void create(); }
    else if (target.id === 'gitBranchRenameInput' && editing) { event.preventDefault(); void saveRename(editing); }
  });

  modal.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (target.id === 'gitBranchCreateBtn') { event.preventDefault(); void create(); }
  });

  refresh();
}

/* ---------------- Merge a local branch ---------------- */

export interface GitMergeDialogOptions {
  initialSource?: string;
  onDone?: () => void;
}

export function openMergeDialog(host: GitDialogHost, options: GitMergeDialogOptions = {}): void {
  const state = host.getState();
  if (!state?.repo) return;
  const current = state.repo.branch || '';
  const branches = state.branches || [];
  const sources = branches.filter(name => name !== current);
  const initial = options.initialSource && sources.includes(options.initialSource) ? options.initialSource : (sources[0] || '');
  let selected = initial;
  const currentLabel = current || (state.repo.detached ? gitShortSha(state.repo.sha) : gitT('no branch yet', '尚无分支'));
  const sourceOptions = sources.map(name => '<option value="' + esc(name) + '"' + (name === selected ? ' selected' : '') + '>' + esc(name) + '</option>').join('');
  const unavailable = !current;
  host.openModal(
    '<div class="modal git-modal git-merge-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Merge a branch', '合并分支')) + '</strong><small>' + esc(gitT('Merge another local branch into the current branch.', '将另一个本地分支合并到当前分支。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body">' +
    '<div class="git-merge-target"><span>' + esc(gitT('Merge into', '合并到')) + '</span><code id="gitMergeTarget">' + esc(currentLabel) + '</code>' + (state.repo.detached ? ' <span class="git-hint">' + esc(gitT('(detached HEAD)', '（游离 HEAD）')) + '</span>' : '') + '</div>' +
    '<label class="git-field git-merge-source-field"><span>' + esc(gitT('Source branch', '来源分支')) + '</span><select id="gitMergeSource" name="gitMergeSource"' + (sources.length ? '' : ' disabled') + '>' + (sources.length ? sourceOptions : '<option value="">' + esc(gitT('No other local branches', '没有其他本地分支')) + '</option>') + '</select></label>' +
    (unavailable ? '<p class="git-dialog-error">' + esc(gitT('Checkout a branch before merging.', '请先切换到分支再进行合并。')) + '</p>' : '') +
    '<p class="git-hint">' + esc(gitT('Fast-forwards when possible; a merge commit is created otherwise. Conflicts appear in Changes so you can resolve them, then Continue or Abort.', '尽可能使用快进合并，否则创建合并提交。冲突会显示在“更改”中，可解决后继续或中止。')) + '</p>' +
    '<p id="gitMergeError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn primary" id="gitMergeConfirmBtn"' + (unavailable || !sources.length ? ' disabled' : '') + '>' + esc(gitT('Merge', '合并')) + '</button></div>' +
    '</div>'
  );
  const modal = document.querySelector<HTMLElement>('#modalRoot .git-merge-modal');
  const confirmButton = byId<HTMLButtonElement>('gitMergeConfirmBtn');
  if (!modal || !confirmButton) return;
  let pending = false;
  const sourceSelect = byId<HTMLSelectElement>('gitMergeSource');
  sourceSelect?.addEventListener('change', () => { selected = sourceSelect.value; });
  const merge = async (): Promise<void> => {
    if (pending || !selected) return;
    pending = true; confirmButton.disabled = true; confirmButton.textContent = gitT('Merging…', '合并中…');
    setDialogError('gitMergeError', '');
    const result = await host.write('merge', { source: selected });
    if (result) {
      const conflicted = Boolean(result.conflict) || Boolean(result.state?.operation?.inProgress) || result.state?.operation?.kind === 'merge';
      host.closeModal();
      if (conflicted) {
        if (!result.message) host.toast(gitT('Merge has conflicts. Resolve them in Git → Changes, then Continue or Abort.', '合并产生冲突。请在 Git → 更改 中解决，然后继续或中止。'), 'info');
      } else {
        if (!result.message) host.toast(gitT('Merged ', '已合并 ') + selected + gitT(' into ', ' 到 ') + current, 'success');
        options.onDone?.();
      }
      return;
    }
    pending = false; confirmButton.disabled = false; confirmButton.textContent = gitT('Merge', '合并');
    setDialogError('gitMergeError', host.getLastError?.() || gitT('Merge failed.', '合并失败。'));
  };
  confirmButton.addEventListener('click', () => { void merge(); });
  modal.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if (event.key === 'Enter' && (target.tagName === 'INPUT' || target.tagName === 'SELECT')) { event.preventDefault(); void merge(); }
  });
  const focusTarget = sourceSelect || confirmButton;
  try { focusTarget.focus(); } catch { /* focus is best-effort */ }
}
/* ---------------- Push without upstream ---------------- */

export function openPushDialog(host: GitDialogHost, onDone?: () => void): void {
  const state = host.getState();
  const branch = state?.repo?.branch || '';
  const remotes = state?.remotes || [];
  if (!state || !branch || !remotes.length) return;
  const options = remotes.map(remote => '<option value="' + esc(remote.name) + '">' + esc(remote.name + ' · ' + (remote.pushUrl || remote.fetchUrl || '')) + '</option>').join('');
  host.openModal(
    '<div class="modal small git-modal git-push-modal">' +
    '<div class="modal-head"><div><strong>' + esc(gitT('Push branch', '推送分支')) + '</strong><small>' + esc(gitT('No upstream is configured for this branch.', '当前分支尚未配置上游。')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
    '<div class="modal-body">' +
    '<p class="git-dialog-text">' + esc(gitT('Choose a remote to push ', '选择要推送到的远程：')) + '<code>' + esc(branch) + '</code> ' + esc(gitT('to and set it as the upstream.', '并设置为上游。')) + '</p>' +
    '<label class="git-field"><span>' + esc(gitT('Remote', '远程')) + '</span><select id="gitPushRemote">' + options + '</select></label>' +
    '<p class="git-hint">' + esc(gitT('Upstream will be set to', '上游将设置为')) + ' <code id="gitPushTarget">' + esc(remotes[0]!.name + '/' + branch) + '</code></p>' +
    '<p id="gitPushError" class="git-dialog-error hidden"></p>' +
    '</div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(gitT('Cancel', '取消')) + '</button>' +
    '<button type="button" class="btn primary" id="gitPushConfirmBtn">' + esc(gitT('Push and set upstream', '推送并设置上游')) + '</button></div>' +
    '</div>'
  );
  const select = byId<HTMLSelectElement>('gitPushRemote');
  const confirmButton = byId<HTMLButtonElement>('gitPushConfirmBtn');
  const target = byId('gitPushTarget');
  if (!select || !confirmButton) return;
  let pending = false;
  select.addEventListener('change', () => { if (target) target.textContent = select.value + '/' + branch; });
  const push = async (): Promise<void> => {
    if (pending || !select.value) return;
    pending = true; confirmButton.disabled = true; confirmButton.textContent = gitT('Pushing…', '推送中…');
    setDialogError('gitPushError', '');
    const result = await host.write('push', { remote: select.value, setUpstream: true }, { success: gitT('Pushed and set upstream', '已推送并设置上游') });
    if (result) { host.closeModal(); onDone?.(); return; }
    pending = false; confirmButton.disabled = false; confirmButton.textContent = gitT('Push and set upstream', '推送并设置上游');
    setDialogError('gitPushError', host.getLastError?.() || gitT('Push failed. Pull first if the remote has new commits.', '推送失败；如果远程有新提交，请先 Pull。'));
  };
  confirmButton.addEventListener('click', () => { void push(); });
}
