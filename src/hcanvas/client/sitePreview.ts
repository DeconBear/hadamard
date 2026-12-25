import type { HcDocument } from '../types.js';
import { writeClipboardText } from './clipboard.js';
import { translatePhrase } from './i18n.js';
import { esc } from './utils.js';

interface SiteRecord {
  id: string;
  host: string;
  port: number;
  url: string;
  urls?: string[];
  status: 'starting' | 'running' | 'stopped' | 'exited' | 'unreachable';
  alive: boolean;
  healthy: boolean;
  auth: boolean;
  secureCookie: boolean;
  lastError?: string;
}

interface SitePreviewResponse {
  site: SiteRecord | null;
  alreadyRunning?: boolean;
  alreadyStopped?: boolean;
  warnings?: string[];
}

interface SitePreviewDeps {
  getDoc(): HcDocument | null;
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openModal(html: string): void;
  closeModal(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

interface SitePreviewOptions {
  host: string;
  port: number;
  auth: boolean;
  password: string;
  secureCookie: boolean;
}

const tr = translatePhrase;

export function createSitePreview(deps: SitePreviewDeps) {
  let site: SiteRecord | null = null;
  let busy = false;
  let errorMessage = '';
  let lastOptions = { host: '127.0.0.1', port: 4320, auth: false, secureCookie: false };

  const field = <T extends HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
  const accessInput = () => field<HTMLSelectElement>('sitePreviewAccess');
  const portInput = () => field<HTMLInputElement>('sitePreviewPort');
  const authInput = () => field<HTMLInputElement>('sitePreviewAuth');
  const secureInput = () => field<HTMLInputElement>('sitePreviewSecure');
  const passwordInput = () => field<HTMLInputElement>('sitePreviewPassword');
  const active = () => Boolean(site && site.alive && site.status !== 'stopped' && site.status !== 'exited');

  function markup(): string {
    return '<div class="modal site-preview-modal">' +
      '<div class="modal-head"><div><strong>' + esc(tr('Website preview')) + '</strong><small>' + esc(tr('Export this document and serve it as a read-only static website.')) + '</small></div><button type="button" class="icon-btn" data-close>×</button></div>' +
      '<div class="modal-body">' +
        '<div id="sitePreviewLoading" class="site-preview-loading">' + esc(tr('Loading website status…')) + '</div>' +
        '<fieldset id="sitePreviewOptions" class="site-preview-options" hidden>' +
          '<label class="site-preview-field"><span>' + esc(tr('Access')) + '</span><select id="sitePreviewAccess"><option value="local">' + esc(tr('This computer only')) + '</option><option value="lan"' + (lastOptions.host === '0.0.0.0' ? ' selected' : '') + '>' + esc(tr('Local network')) + '</option></select></label>' +
          '<label class="site-preview-field"><span>' + esc(tr('Port')) + '</span><input id="sitePreviewPort" type="number" min="0" max="65535" step="1" value="' + lastOptions.port + '"></label>' +
          '<label class="site-preview-check"><input id="sitePreviewAuth" type="checkbox"' + (lastOptions.auth ? ' checked' : '') + '><span>' + esc(tr('Require a password')) + '</span></label>' +
          '<label id="sitePreviewPasswordRow" class="site-preview-field" hidden><span>' + esc(tr('Password')) + '</span><input id="sitePreviewPassword" type="password" minlength="8" autocomplete="new-password" placeholder="' + esc(tr('At least 8 characters')) + '"></label>' +
          '<label id="sitePreviewSecureRow" class="site-preview-check" hidden><input id="sitePreviewSecure" type="checkbox"' + (lastOptions.secureCookie ? ' checked' : '') + '><span>' + esc(tr('Secure cookie (HTTPS)')) + '</span></label>' +
          '<small id="sitePreviewAccessHint" class="site-preview-hint"></small>' +
        '</fieldset>' +
        '<section id="sitePreviewRunning" class="site-preview-running" hidden>' +
          '<div class="site-preview-status"><i id="sitePreviewStatusDot"></i><strong id="sitePreviewStatus"></strong></div>' +
          '<div id="sitePreviewUrls"></div><div id="sitePreviewMeta" class="site-preview-meta"></div>' +
        '</section>' +
        '<div id="sitePreviewError" class="site-preview-error" role="alert" hidden></div>' +
      '</div>' +
      '<div class="modal-foot"><button type="button" class="btn" id="sitePreviewStop" hidden>' + esc(tr('Stop service')) + '</button>' +
        '<button type="button" class="btn" id="sitePreviewUpdate" hidden>' + esc(tr('Update content')) + '</button>' +
        '<button type="button" class="btn" data-close>' + esc(tr('Close')) + '</button>' +
        '<button type="button" class="btn primary" id="sitePreviewStart" disabled>' + esc(tr('Export & start website')) + '</button>' +
      '</div></div>';
  }

  function render(): void {
    if (!document.querySelector('.site-preview-modal')) return;
    const running = active();
    const loading = field<HTMLElement>('sitePreviewLoading');
    if (loading) loading.hidden = true;
    const options = field<HTMLFieldSetElement>('sitePreviewOptions');
    if (options) { options.hidden = false; options.disabled = busy || running; }
    const start = field<HTMLButtonElement>('sitePreviewStart');
    if (start) { start.hidden = running; start.disabled = busy; start.textContent = busy ? tr('Starting website…') : tr('Export & start website'); }
    const update = field<HTMLButtonElement>('sitePreviewUpdate');
    if (update) { update.hidden = !running; update.disabled = busy; update.textContent = busy ? tr('Updating website…') : tr('Update content'); }
    const stop = field<HTMLButtonElement>('sitePreviewStop');
    if (stop) { stop.hidden = !running; stop.disabled = busy; stop.textContent = busy ? tr('Stopping website…') : tr('Stop service'); }
    const runningPanel = field<HTMLElement>('sitePreviewRunning');
    if (runningPanel) runningPanel.hidden = !running;
    const status = field<HTMLElement>('sitePreviewStatus');
    if (status) status.textContent = running ? (site!.healthy ? tr('Website is running') : tr('Website is not responding')) : tr('No website service yet');
    const dot = field<HTMLElement>('sitePreviewStatusDot');
    if (dot) dot.dataset.state = site?.healthy ? 'healthy' : 'warning';
    const urlHost = field<HTMLElement>('sitePreviewUrls');
    if (urlHost && running) {
      const urls = site!.urls?.length ? site!.urls : [site!.url];
      urlHost.innerHTML = urls.map(url => '<div class="site-preview-url-row"><a href="' + esc(url) + '" target="_blank" rel="noopener noreferrer">' + esc(url) + '</a><button type="button" class="btn tiny" data-copy-url="' + esc(url) + '">' + esc(tr('Copy URL')) + '</button></div>').join('');
    } else if (urlHost) urlHost.textContent = '';
    const meta = field<HTMLElement>('sitePreviewMeta');
    if (meta && running) meta.textContent = (site!.auth ? tr('Password protected') : tr('Open access')) + ' · ' + tr('Static snapshot · read-only');
    const passwordRow = field<HTMLElement>('sitePreviewPasswordRow');
    if (passwordRow) passwordRow.hidden = !authInput()?.checked || running;
    const secureRow = field<HTMLElement>('sitePreviewSecureRow');
    if (secureRow) secureRow.hidden = !authInput()?.checked || running;
    const hint = field<HTMLElement>('sitePreviewAccessHint');
    if (hint) hint.textContent = accessInput()?.value === 'lan' ? tr('People on this network can open the website. Add a password for private documents.') : tr('Only this computer can open the website.');
    const error = field<HTMLElement>('sitePreviewError');
    if (error) {
      error.hidden = !(errorMessage || site?.lastError);
      error.textContent = errorMessage || site?.lastError || '';
    }
  }

  function readOptions(): SitePreviewOptions | null {
    const rawPort = portInput()?.value.trim() || '0';
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      errorMessage = tr('Port must be between 0 and 65535.');
      portInput()?.focus();
      render();
      return null;
    }
    const auth = authInput()?.checked === true;
    const password = passwordInput()?.value || '';
    if (auth && !active() && password.length < 8) {
      errorMessage = tr('Passwords must contain at least 8 characters.');
      passwordInput()?.focus();
      render();
      return null;
    }
    const host = accessInput()?.value === 'lan' ? '0.0.0.0' : '127.0.0.1';
    const secureCookie = auth && secureInput()?.checked === true;
    lastOptions = { host, port, auth, secureCookie };
    return { host, port, auth, password, secureCookie };
  }

  function syncOptionsFromSite(): void {
    if (!site) return;
    if (portInput()) portInput()!.value = String(site.port);
    if (accessInput()) accessInput()!.value = site.host === '0.0.0.0' ? 'lan' : 'local';
    if (authInput()) authInput()!.checked = site.auth;
    if (secureInput()) secureInput()!.checked = site.secureCookie;
    lastOptions = { host: site.host, port: site.port, auth: site.auth, secureCookie: site.secureCookie };
  }

  async function refresh(): Promise<void> {
    const doc = deps.getDoc();
    if (!doc) return;
    busy = true;
    errorMessage = '';
    try {
      const result = await deps.request<SitePreviewResponse>('/api/site-preview?docId=' + encodeURIComponent(doc.id));
      site = result.site;
      syncOptionsFromSite();
    } catch (error) {
      errorMessage = (error instanceof Error ? error.message : String(error)) || tr('Could not load website status');
    } finally {
      busy = false;
      render();
    }
  }

  async function start(): Promise<void> {
    const doc = deps.getDoc();
    if (!doc || busy) return;
    const options = readOptions();
    if (!options) return;
    busy = true;
    errorMessage = '';
    render();
    try {
      const result = await deps.request<SitePreviewResponse>('/api/site-preview', { method: 'POST', body: JSON.stringify({ docId: doc.id, ...options }) });
      site = result.site;
      syncOptionsFromSite();
      if (passwordInput()) passwordInput()!.value = '';
      render();
      deps.toast(result.alreadyRunning ? tr('Website content updated') : tr('Website started'), 'success');
      if (result.warnings?.length) deps.toast(tr('Some assets could not be embedded'), 'info');
    } catch (error) {
      errorMessage = (error instanceof Error ? error.message : String(error)) || tr('Could not start website');
      render();
      deps.toast(tr('Could not start website'), 'error');
    } finally {
      busy = false;
      render();
    }
  }

  async function stop(): Promise<void> {
    const doc = deps.getDoc();
    if (!doc || busy) return;
    busy = true;
    errorMessage = '';
    render();
    try {
      const result = await deps.request<SitePreviewResponse>('/api/site-preview', { method: 'DELETE', body: JSON.stringify({ docId: doc.id }) });
      site = result.site;
      syncOptionsFromSite();
      site = null;
      render();
      deps.toast(tr('Website stopped'), 'success');
    } catch (error) {
      errorMessage = (error instanceof Error ? error.message : String(error)) || tr('Could not stop website');
      render();
      deps.toast(tr('Could not stop website'), 'error');
    } finally {
      busy = false;
      render();
    }
  }

  async function open(): Promise<void> {
    if (!deps.getDoc()) return;
    site = null;
    busy = false;
    errorMessage = '';
    deps.openModal(markup());
    field<HTMLButtonElement>('sitePreviewStart')?.addEventListener('click', () => { void start(); });
    field<HTMLButtonElement>('sitePreviewUpdate')?.addEventListener('click', () => { void start(); });
    field<HTMLButtonElement>('sitePreviewStop')?.addEventListener('click', () => { void stop(); });
    authInput()?.addEventListener('change', () => render());
    accessInput()?.addEventListener('change', () => render());
    field<HTMLElement>('sitePreviewUrls')?.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-copy-url]');
      if (!button) return;
      void writeClipboardText(button.dataset.copyUrl || '').then(copied => {
        deps.toast(copied ? tr('URL copied') : tr('Clipboard unavailable'), copied ? 'success' : 'error');
      });
    });
    await refresh();
  }

  return { open };
}
