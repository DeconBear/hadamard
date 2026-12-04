import type { HcContentKind, HcContentSearchResult } from '../contentIndex.js';
import { esc } from './utils.js';
import { translatePhrase } from './i18n.js';

export interface ContentSearchDeps {
  request<T = Record<string, unknown>>(pathname: string, init?: RequestInit): Promise<T>;
  openModal(html: string): void;
  closeModal(): void;
  copyText(text: string, successMessage?: string): Promise<void>;
  openTarget(target: string): Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  currentTarget(): string | null;
  currentTitle(): string;
}

interface SearchResponse {
  results: HcContentSearchResult[];
  target?: string;
}

const KIND_LABELS: Record<HcContentKind, string> = { document: 'Document', page: 'Page', block: 'Block', cell: 'Notebook cell', figure: 'Figure', file: 'Notebook file' };

/** Escape a title/target pair into Markdown without breaking on brackets or parentheses. */
function markdownLink(title: string, target: string): string {
  const label = title.replace(/[\\\[\]]/gu, character => '\\' + character);
  const destination = target.replace(/[()]/gu, character => character === '(' ? '%28' : '%29');
  return '[' + label + '](' + destination + ')';
}

export function installContentSearch(deps: ContentSearchDeps): () => void {
  let query = '';
  let kind: HcContentKind | 'all' = 'all';
  let results: HcContentSearchResult[] = [];
  let backlinks = false;
  let loading = false;
  let sequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const currentResults = (): HcContentSearchResult[] => results;
  const paint = (): void => {
    const host = document.getElementById('contentSearchResults');
    if (!host) return;
    host.innerHTML = results.length ? results.map((item, index) => '<article class="content-result" data-content-index="' + index + '">' +
      '<button type="button" class="content-result-open" data-content-open="' + index + '"><span class="content-result-kind">' + esc(translatePhrase(KIND_LABELS[item.kind])) + '</span><strong data-no-i18n>' + esc(item.title) + '</strong><small data-no-i18n>' + esc(item.subtitle) + '</small><span data-no-i18n>' + esc(item.preview) + '</span></button>' +
      '<div class="content-result-actions"><button type="button" class="btn tiny" data-content-copy="' + index + '">Copy link</button><button type="button" class="btn tiny" data-content-backlinks="' + index + '">References</button></div></article>').join('')
      : '<div class="content-search-empty"><strong>' + (loading ? 'Searching…' : backlinks ? 'No references to this content yet.' : 'No matching content.') + '</strong><p>' + (backlinks ? 'Copy this content’s link and paste it into a page or Notebook to create a reference.' : 'Search document titles, canvas blocks, Notebook cells and Figure captions.') + '</p></div>';
    host.querySelectorAll<HTMLButtonElement>('[data-content-open]').forEach(button => button.addEventListener('click', () => {
      const item = currentResults()[Number(button.dataset.contentOpen)];
      if (item) {
        deps.closeModal();
        void deps.openTarget(item.target).catch(error => deps.toast(error instanceof Error ? error.message : String(error), 'error'));
      }
    }));
    host.querySelectorAll<HTMLButtonElement>('[data-content-copy]').forEach(button => button.addEventListener('click', () => {
      const item = currentResults()[Number(button.dataset.contentCopy)];
      if (item) void deps.copyText(markdownLink(item.title, item.target), 'Internal link copied');
    }));
    host.querySelectorAll<HTMLButtonElement>('[data-content-backlinks]').forEach(button => button.addEventListener('click', () => {
      const item = currentResults()[Number(button.dataset.contentBacklinks)];
      if (item) void loadBacklinks(item.target, item.title);
    }));
  };

  const setLoading = (value: boolean): void => {
    loading = value;
    const status = document.getElementById('contentSearchStatus');
    if (status) status.textContent = translatePhrase(value ? 'Searching…' : results.length + ' result' + (results.length === 1 ? '' : 's'));
  };

  const loadSearch = async (): Promise<void> => {
    const current = ++sequence;
    setLoading(true);
    results = [];
    paint();
    try {
      const response = await deps.request<SearchResponse>('/api/content/search?q=' + encodeURIComponent(query) + '&kind=' + kind + '&limit=50');
      if (current !== sequence) return;
      results = response.results || [];
      backlinks = false;
      const heading = document.getElementById('contentSearchHeading');
      if (heading) heading.textContent = translatePhrase('Search this project');
      document.getElementById('contentSearchBack')?.classList.add('hidden');
    } catch (error) {
      if (current === sequence) { results = []; deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }
    if (current !== sequence) return;
    setLoading(false);
    paint();
  };

  const loadBacklinks = async (target: string, title: string): Promise<void> => {
    const current = ++sequence;
    setLoading(true);
    results = [];
    paint();
    try {
      const response = await deps.request<SearchResponse>('/api/content/backlinks?target=' + encodeURIComponent(target));
      if (current !== sequence) return;
      results = response.results || [];
      backlinks = true;
      const heading = document.getElementById('contentSearchHeading');
      if (heading) heading.innerHTML = esc(translatePhrase('References to')) + ': <span data-no-i18n>' + esc(title) + '</span>';
      const input = document.getElementById('contentSearchInput') as HTMLInputElement | null;
      if (input) input.value = '';
      document.getElementById('contentSearchBack')?.classList.remove('hidden');
    } catch (error) {
      if (current === sequence) { results = []; deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }
    if (current !== sequence) return;
    setLoading(false);
    paint();
  };

  const open = (): void => {
    if (document.querySelector('.content-search-modal')) {
      document.getElementById('contentSearchInput')?.focus();
      return;
    }
    query = '';
    kind = 'all';
    backlinks = false;
    results = [];
    deps.openModal('<div class="modal content-search-modal"><div class="modal-head"><div><strong id="contentSearchHeading">Search this project</strong><small>Documents, pages, cells and Figures share stable internal links.</small></div><button class="icon-btn" data-close aria-label="Close search">×</button></div>' +
      '<div class="content-search-controls"><input id="contentSearchInput" type="search" aria-label="Search project content" placeholder="Search this project…" autocomplete="off" spellcheck="false"><select id="contentSearchKind" aria-label="Content type"><option value="all">All content</option><option value="document">Documents</option><option value="page">Pages</option><option value="block">Canvas blocks</option><option value="cell">Notebook cells</option><option value="figure">Figures</option><option value="file">Notebook files</option></select><button type="button" class="btn tiny" id="contentSearchCurrent">Current page refs</button></div>' +
      '<div class="content-search-meta"><button type="button" class="btn tiny hidden" id="contentSearchBack">← Search</button><span id="contentSearchStatus" role="status"></span><kbd>Ctrl K</kbd></div><div id="contentSearchResults" class="content-search-results"></div></div>');
    const input = document.getElementById('contentSearchInput') as HTMLInputElement | null;
    input?.focus();
    input?.addEventListener('input', () => {
      query = input.value;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { void loadSearch(); }, 180);
    });
    input?.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        document.querySelector<HTMLButtonElement>('[data-content-open]')?.focus();
      } else if (event.key === 'Enter') {
        event.preventDefault();
        document.querySelector<HTMLButtonElement>('[data-content-open]')?.click();
      }
    });
    document.getElementById('contentSearchResults')?.addEventListener('keydown', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-content-open]');
      if (!button || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
      event.preventDefault();
      const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-content-open]'));
      const next = (buttons.indexOf(button) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next]?.focus();
    });
    document.getElementById('contentSearchKind')?.addEventListener('change', event => { kind = (event.target as HTMLSelectElement).value as HcContentKind | 'all'; void loadSearch(); });
    document.getElementById('contentSearchCurrent')?.addEventListener('click', () => {
      const target = deps.currentTarget();
      if (target) void loadBacklinks(target, deps.currentTitle());
    });
    document.getElementById('contentSearchBack')?.addEventListener('click', () => {
      backlinks = false;
      query = '';
      if (input) input.value = '';
      const heading = document.getElementById('contentSearchHeading');
      if (heading) heading.textContent = translatePhrase('Search this project');
      document.getElementById('contentSearchBack')?.classList.add('hidden');
      void loadSearch();
    });
    void loadSearch();
  };

  window.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'k') return;
    if (document.querySelector('.content-search-modal')) {
      event.preventDefault();
      document.getElementById('contentSearchInput')?.focus();
      return;
    }
    // Another dialog owns the screen: never tear it down or steal its keystrokes.
    if (document.getElementById('modalRoot')?.childElementCount) return;
    event.preventDefault();
    open();
  });
  return open;
}
