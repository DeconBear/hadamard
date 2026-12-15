import type { HcDocument } from '../types.js';
import { getLanguage } from './i18n.js';
import { esc } from './utils.js';

export interface BackgroundJobView {
  id: string;
  name: string;
  url: string;
  format: 'text' | 'json';
  jsonPath?: string;
  intervalSeconds: number;
  target: { docId: string; pageId: string; mode: 'append' | 'replace' };
  allowPrivate: boolean;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt?: string;
  lastStatus: 'idle' | 'success' | 'error' | 'skipped';
  lastMessage?: string;
  runCount: number;
}

interface BackgroundJobRunView { id: string; jobId: string; startedAt: string; status: 'success' | 'error' | 'skipped'; message: string; changed: boolean }
interface DocumentSummary { id: string; title: string }

export interface NotebookJobsOptions {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  getDefaultTarget(): { docId?: string; pageId?: string };
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export function installNotebookJobs(options: NotebookJobsOptions): { open(): Promise<void> } {
  const open = async (): Promise<void> => {
    const zh = getLanguage() === 'zh';
    const overlay = document.createElement('div');
    overlay.className = 'modal-backdrop jobs-backdrop';
    const close = (): void => { overlay.remove(); document.removeEventListener('keydown', onKeydown, true); };
    const onKeydown = (event: KeyboardEvent): void => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
    document.addEventListener('keydown', onKeydown, true);
    overlay.innerHTML = '<section class="modal jobs-modal" role="dialog" aria-modal="true" aria-label="' + esc(zh ? '后台任务' : 'Background jobs') + '">' +
      '<header class="modal-head"><div><strong>' + (zh ? '后台任务' : 'Background jobs') + '</strong><small>' + (zh ? 'Hcanvas 运行期间持续执行 · 不包含 Windows 开机自启' : 'Runs while Hcanvas is open · Windows logon autostart not included') + '</small></div><button type="button" class="icon-btn" data-jobs-close aria-label="Close">×</button></header>' +
      '<div class="modal-body jobs-body"><div class="jobs-list" data-jobs-list><p class="empty-state">' + (zh ? '正在加载任务…' : 'Loading jobs…') + '</p></div>' +
      '<details class="jobs-create" open><summary>' + (zh ? '新建定时抓取任务' : 'New scheduled HTTP job') + '</summary><div class="jobs-form">' +
      '<label><span>' + (zh ? '任务名称' : 'Job name') + '</span><input data-job-name maxlength="120" placeholder="' + (zh ? '例如：网站公告监控' : 'e.g. Site announcement monitor') + '"></label>' +
      '<label class="jobs-wide"><span>URL</span><input data-job-url type="url" placeholder="https://example.com/api/news"></label>' +
      '<label><span>' + (zh ? '执行间隔（秒）' : 'Interval (seconds)') + '</span><input data-job-interval type="number" min="5" max="86400" value="60"></label>' +
      '<label><span>' + (zh ? '响应格式' : 'Response format') + '</span><select data-job-format><option value="text">' + (zh ? '文本 / HTML' : 'Text / HTML') + '</option><option value="json">JSON</option></select></label>' +
      '<label><span>JSON Path（可选）</span><input data-job-json-path placeholder="data.items[0].title"></label>' +
      '<label><span>' + (zh ? '写入方式' : 'Write mode') + '</span><select data-job-mode><option value="append">' + (zh ? '变更时追加' : 'Append on change') + '</option><option value="replace">' + (zh ? '更新标记区域' : 'Replace marked region') + '</option></select></label>' +
      '<label><span>' + (zh ? '目标文档' : 'Target document') + '</span><select data-job-doc></select></label>' +
      '<label><span>' + (zh ? '目标页面' : 'Target page') + '</span><select data-job-page></select></label>' +
      '<label class="jobs-private"><input data-job-private type="checkbox"><span>' + (zh ? '允许访问局域网/本机地址（需自行确认安全）' : 'Allow local/private network URLs (review carefully)') + '</span></label>' +
      '<div class="jobs-form-actions"><small data-job-form-status></small><button type="button" class="btn primary" data-job-create>' + (zh ? '创建任务' : 'Create job') + '</button></div>' +
      '</div></details></div></section>';
    document.body.appendChild(overlay);
    overlay.querySelector('[data-jobs-close]')?.addEventListener('click', close);
    overlay.addEventListener('pointerdown', event => { if (event.target === overlay) close(); });

    const listElement = overlay.querySelector<HTMLElement>('[data-jobs-list]')!;
    const docSelect = overlay.querySelector<HTMLSelectElement>('[data-job-doc]')!;
    const pageSelect = overlay.querySelector<HTMLSelectElement>('[data-job-page]')!;
    const defaultTarget = options.getDefaultTarget();
    let documents: DocumentSummary[] = [];

    const statusLabel = (status: BackgroundJobView['lastStatus']): string => {
      if (status === 'success') return zh ? '成功' : 'Success';
      if (status === 'error') return zh ? '错误' : 'Error';
      if (status === 'skipped') return zh ? '跳过' : 'Skipped';
      return zh ? '待运行' : 'Pending';
    };
    const formatTime = (value?: string): string => value ? new Date(value).toLocaleString() : '—';

    const loadJobs = async (): Promise<void> => {
      try {
        const result = await options.request<{ jobs: BackgroundJobView[]; history: BackgroundJobRunView[] }>('/api/jobs');
        const jobs = result.jobs || [];
        const history = result.history || [];
        if (!jobs.length) {
          listElement.innerHTML = '<p class="empty-state">' + (zh ? '还没有后台任务。创建第一个定时抓取任务。' : 'No background jobs yet. Create the first scheduled HTTP job.') + '</p>';
          return;
        }
        listElement.innerHTML = jobs.map(job => {
          const targetDoc = documents.find(doc => doc.id === job.target.docId);
          return '<article class="job-row" data-job-id="' + esc(job.id) + '"><div class="job-row-main"><div class="job-title"><strong>' + esc(job.name) + '</strong><span class="job-status ' + esc(job.lastStatus) + '">' + esc(statusLabel(job.lastStatus)) + '</span></div>' +
            '<small class="job-url" title="' + esc(job.url) + '">' + esc(job.url) + '</small>' +
            '<div class="job-meta"><span>' + (zh ? '每' : 'Every') + ' ' + job.intervalSeconds + 's · ' + esc(job.format.toUpperCase()) + ' · ' + esc(targetDoc?.title || job.target.docId) + '</span><span>' + (zh ? '下次：' : 'Next: ') + esc(formatTime(job.nextRunAt)) + '</span></div>' +
            (job.lastMessage ? '<div class="job-message">' + esc(job.lastMessage) + '</div>' : '') +
            '<details class="job-history"><summary>' + (zh ? '运行记录' : 'Run history') + '</summary>' +
            (history.filter(run => run.jobId === job.id).slice(0, 5).map(run => '<div class="job-history-row"><span>' + esc(formatTime(run.startedAt)) + '</span><strong class="' + esc(run.status) + '">' + esc(statusLabel(run.status)) + '</strong><small>' + esc(run.message) + '</small></div>').join('') || '<small>' + (zh ? '还没有运行记录。' : 'No runs yet.') + '</small>') + '</details>' +
            '</div><div class="job-actions"><button type="button" class="btn tiny" data-job-run="' + esc(job.id) + '">' + (zh ? '立即执行' : 'Run now') + '</button>' +
            '<button type="button" class="btn tiny" data-job-toggle="' + esc(job.id) + '" data-enabled="' + job.enabled + '">' + (job.enabled ? (zh ? '停用' : 'Disable') : (zh ? '启用' : 'Enable')) + '</button>' +
            '<button type="button" class="btn tiny danger" data-job-delete="' + esc(job.id) + '">' + (zh ? '删除' : 'Delete') + '</button></div></article>';
        }).join('');
        listElement.querySelectorAll<HTMLButtonElement>('[data-job-run]').forEach(button => button.addEventListener('click', () => { void runJob(button.dataset.jobRun || '', button); }));
        listElement.querySelectorAll<HTMLButtonElement>('[data-job-toggle]').forEach(button => button.addEventListener('click', () => { void toggleJob(button.dataset.jobToggle || '', button.dataset.enabled !== 'true'); }));
        listElement.querySelectorAll<HTMLButtonElement>('[data-job-delete]').forEach(button => button.addEventListener('click', () => { void deleteJob(button.dataset.jobDelete || ''); }));
      } catch (error) {
        listElement.innerHTML = '<p class="empty-state">' + esc(error instanceof Error ? error.message : String(error)) + '</p>';
      }
    };

    const runJob = async (id: string, button: HTMLButtonElement): Promise<void> => {
      button.disabled = true;
      try {
        const result = await options.request<{ run: { changed: boolean; message: string; status: 'success' | 'error' | 'skipped' } }>('/api/jobs/' + encodeURIComponent(id) + '/run', { method: 'POST', body: '{}' });
        options.toast(result.run.changed ? (zh ? '文档已更新' : 'Document updated') : result.run.message, result.run.status === 'error' ? 'error' : 'success');
      } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
      await loadJobs();
    };
    const toggleJob = async (id: string, enabled: boolean): Promise<void> => {
      try { await options.request('/api/jobs/' + encodeURIComponent(id) + '/toggle', { method: 'POST', body: JSON.stringify({ enabled }) }); } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
      await loadJobs();
    };
    const deleteJob = async (id: string): Promise<void> => {
      if (!window.confirm(zh ? '删除这个后台任务？不会删除已写入的文档内容。' : 'Delete this background job? Existing document content is kept.')) return;
      try { await options.request('/api/jobs/' + encodeURIComponent(id), { method: 'DELETE' }); } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
      await loadJobs();
    };

    const loadPages = async (docId: string, preferredPageId?: string): Promise<void> => {
      if (!docId) { pageSelect.innerHTML = ''; return; }
      const result = await options.request<{ doc: HcDocument }>('/api/docs/' + encodeURIComponent(docId));
      pageSelect.innerHTML = result.doc.pages.map(page => '<option value="' + esc(page.id) + '">' + esc(page.name) + '</option>').join('');
      pageSelect.value = preferredPageId && result.doc.pages.some(page => page.id === preferredPageId) ? preferredPageId : result.doc.pages[0]?.id || '';
    };
    docSelect.addEventListener('change', () => { void loadPages(docSelect.value).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error')); });

    overlay.querySelector<HTMLButtonElement>('[data-job-create]')?.addEventListener('click', async event => {
      const button = event.currentTarget as HTMLButtonElement;
      const status = overlay.querySelector<HTMLElement>('[data-job-form-status]')!;
      const name = overlay.querySelector<HTMLInputElement>('[data-job-name]')!.value.trim();
      const url = overlay.querySelector<HTMLInputElement>('[data-job-url]')!.value.trim();
      const intervalSeconds = Number(overlay.querySelector<HTMLInputElement>('[data-job-interval]')!.value) || 60;
      const format = overlay.querySelector<HTMLSelectElement>('[data-job-format]')!.value as 'text' | 'json';
      const jsonPath = overlay.querySelector<HTMLInputElement>('[data-job-json-path]')!.value.trim();
      const mode = overlay.querySelector<HTMLSelectElement>('[data-job-mode]')!.value as 'append' | 'replace';
      if (!name || !url || !docSelect.value || !pageSelect.value) { status.textContent = zh ? '请填写名称、URL 并选择目标页面。' : 'Enter a name, URL and target page.'; return; }
      button.disabled = true;
      status.textContent = zh ? '正在创建…' : 'Creating…';
      try {
        await options.request('/api/jobs', {
          method: 'POST',
          body: JSON.stringify({
            name, url, intervalSeconds, format, ...(jsonPath ? { jsonPath } : {}),
            allowPrivate: overlay.querySelector<HTMLInputElement>('[data-job-private]')!.checked,
            target: { docId: docSelect.value, pageId: pageSelect.value, mode },
          }),
        });
        overlay.querySelector<HTMLInputElement>('[data-job-name]')!.value = '';
        overlay.querySelector<HTMLInputElement>('[data-job-url]')!.value = '';
        status.textContent = zh ? '已创建。' : 'Created.';
        await loadJobs();
      } catch (error) { status.textContent = error instanceof Error ? error.message : String(error); }
      button.disabled = false;
    });

    try {
      const docsResult = await options.request<{ docs: DocumentSummary[] }>('/api/docs');
      documents = docsResult.docs || [];
      docSelect.innerHTML = documents.map(doc => '<option value="' + esc(doc.id) + '">' + esc(doc.title) + '</option>').join('');
      docSelect.value = defaultTarget.docId && documents.some(doc => doc.id === defaultTarget.docId) ? defaultTarget.docId : documents[0]?.id || '';
      if (docSelect.value) await loadPages(docSelect.value, defaultTarget.pageId);
      await loadJobs();
    } catch (error) {
      listElement.innerHTML = '<p class="empty-state">' + esc(error instanceof Error ? error.message : String(error)) + '</p>';
    }
  };
  return { open };
}
