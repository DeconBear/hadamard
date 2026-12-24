const STORAGE_KEY = 'hcanvas.sidebar.navigator.v1';
const DEFAULT_SECTION = 'pages';

const SECTION_ICONS: Record<string, string> = {
  canvases: '<rect x="3" y="4" width="12" height="10" rx="2"/><path d="M7 16v2m5-7h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2"/>',
  pages: '<path d="M5 3h8l4 4v11H5z"/><path d="M13 3v5h4M8 11h6m-6 4h6"/>',
  files: '<path d="M3 7V4h6l2 3h7v11H3z"/><path d="M3 9h15"/>',
  assets: '<rect x="3" y="3" width="16" height="16" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 5-5 3 3 3-5 3 4"/>',
  components: '<rect x="4" y="4" width="12" height="12" rx="2"/><path d="M8 8h4v4H8zM3 11h2m6 0h2M7 3v2m2 12v2"/>',
  plugins: '<path d="M8 3v4m6-4v4M6 7h10v4a5 5 0 0 1-10 0zM11 16v3"/>',
  skills: '<path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7z"/><path d="M18.5 15.5v4m-2-2h4"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="7" r="2"/><path d="M6 7v10M18 9c0 5-6 4-12 5"/>',
};

export function nextSidebarSection(current: number, key: string, count: number): number {
  if (!count) return -1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (current + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (current - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return -1;
}

export function installSidebarLayout(container: HTMLElement): void {
  const doc = container.ownerDocument;
  const sidebar = container.parentElement;
  if (!sidebar) return;
  const sections = Array.from(container.querySelectorAll<HTMLElement>('[data-sidebar-section]'));
  const ids = sections.map(section => section.dataset.sidebarSection || '').filter(Boolean);
  let active = DEFAULT_SECTION;
  try {
    const saved = doc.defaultView?.localStorage.getItem(STORAGE_KEY);
    if (saved && ids.includes(saved)) active = saved;
  } catch { /* use the default section */ }
  if (!ids.includes(active)) active = ids[0] || DEFAULT_SECTION;
  const queries: Record<string, string> = {};

  const navigation = doc.createElement('nav');
  navigation.className = 'workspace-nav';
  navigation.setAttribute('aria-label', 'Workspace sections');
  navigation.setAttribute('role', 'tablist');
  navigation.innerHTML = ids.map(id => {
    const label = sections.find(section => section.dataset.sidebarSection === id)?.querySelector('.section-title')?.textContent || id;
    return '<button type="button" role="tab" class="workspace-nav-item" data-sidebar-target="' + id + '" aria-controls="sidebar-panel-' + id + '" title="' + label + '">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' + (SECTION_ICONS[id] || SECTION_ICONS.pages) + '</svg>' +
      '<span class="workspace-nav-label">' + label + '</span><span class="workspace-nav-count"></span></button>';
  }).join('');
  container.before(navigation);

  const filter = doc.createElement('div');
  filter.className = 'sidebar-filter';
  filter.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5"><circle cx="8.5" cy="8.5" r="5"/><path d="m12.5 12.5 4 4"/></svg><input type="search" aria-label="Filter sidebar items" autocomplete="off" spellcheck="false"><kbd>Ctrl F</kbd>';
  navigation.after(filter);
  const filterInput = filter.querySelector<HTMLInputElement>('input')!;
  const resultCount = doc.createElement('span');
  resultCount.className = 'sidebar-result-count';
  resultCount.setAttribute('aria-live', 'polite');
  filter.appendChild(resultCount);

  const items = (): HTMLElement[] => {
    const panel = sections.find(section => section.dataset.sidebarSection === active);
    if (!panel) return [];
    const selector = active === 'canvases' ? '.doc-item' : active === 'pages' ? '.page-open' : '';
    return selector ? Array.from(panel.querySelectorAll<HTMLElement>(selector)) : [];
  };

  const applyFilter = (): void => {
    const query = (queries[active] || '').trim().toLocaleLowerCase();
    let visible = 0;
    for (const item of items()) {
      const show = !query || (item.textContent || '').toLocaleLowerCase().includes(query);
      const row = item.closest<HTMLElement>('.page-item') || item;
      row.hidden = !show;
      item.tabIndex = show ? 0 : -1;
      if (show) visible += 1;
    }
    filterInput.value = queries[active] || '';
    resultCount.textContent = query ? String(visible) : '';
  };

  const updateCounts = (): void => {
    for (const button of Array.from(navigation.querySelectorAll<HTMLButtonElement>('[data-sidebar-target]'))) {
      const id = button.dataset.sidebarTarget;
      const count = id === 'pages' ? container.querySelectorAll('.page-item').length : id === 'canvases' ? container.querySelectorAll('.doc-item').length : id === 'skills' ? container.querySelectorAll('.skill-item').length : id === 'components' ? container.querySelectorAll('#componentsPanel .component-row').length : id === 'git' ? Number(container.querySelector<HTMLElement>('#gitPanel')?.dataset.changeCount || 0) : 0;
      const badge = button.querySelector<HTMLElement>('.workspace-nav-count')!;
      badge.textContent = count ? String(count) : '';
      badge.hidden = !count;
    }
  };

  const activate = (id: string): void => {
    if (!ids.includes(id)) return;
    active = id;
    for (const section of sections) {
      const selected = section.dataset.sidebarSection === id;
      section.hidden = !selected;
      section.classList.toggle('sidebar-panel-active', selected);
      section.id = 'sidebar-panel-' + section.dataset.sidebarSection;
      section.setAttribute('role', 'tabpanel');
    }
    for (const button of Array.from(navigation.querySelectorAll<HTMLButtonElement>('[data-sidebar-target]'))) {
      const selected = button.dataset.sidebarTarget === id;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    filter.hidden = id !== 'canvases' && id !== 'pages';
    filterInput.placeholder = id === 'pages' ? 'Find a page…' : 'Find a canvas…';
    applyFilter();
    try { doc.defaultView?.localStorage.setItem(STORAGE_KEY, id); } catch { /* preferences are optional */ }
  };

  navigation.addEventListener('click', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-sidebar-target]');
    if (button?.dataset.sidebarTarget) activate(button.dataset.sidebarTarget);
  });
  navigation.addEventListener('keydown', event => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-sidebar-target]');
    if (!button) return;
    const next = nextSidebarSection(ids.indexOf(button.dataset.sidebarTarget || ''), event.key, ids.length);
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    activate(ids[next]!);
    navigation.querySelectorAll<HTMLButtonElement>('[data-sidebar-target]')[next]?.focus();
  });
  filterInput.addEventListener('input', () => { queries[active] = filterInput.value; applyFilter(); });
  filter.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      queries[active] = '';
      applyFilter();
      navigation.querySelector<HTMLButtonElement>('[data-sidebar-target="' + active + '"]')?.focus();
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      items().find(item => item.tabIndex === 0)?.focus();
    }
  });
  container.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if (target.matches('input,textarea,[contenteditable="true"]')) return;
    const list = items().filter(item => !item.hidden && !(item.closest('.page-item') as HTMLElement | null)?.hidden);
    const current = list.indexOf(target.closest('.doc-item, .page-open') as HTMLElement);
    const next = nextSidebarSection(current < 0 ? 0 : current, event.key, list.length);
    if (next < 0 || !list[next]) return;
    event.preventDefault();
    event.stopPropagation();
    list[next].focus();
  });
  sidebar.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f' || filter.hidden) return;
    event.preventDefault();
    filterInput.focus();
    filterInput.select();
  });
  let refreshFrame = 0;
  const observer = new MutationObserver(() => {
    if (refreshFrame) return;
    refreshFrame = requestAnimationFrame(() => { refreshFrame = 0; updateCounts(); applyFilter(); });
  });
  for (const id of ['docsList', 'pagesList', 'skillsPanel', 'gitPanel']) {
    const root = doc.getElementById(id);
    if (root) observer.observe(root, { childList: true, subtree: true });
  }
  activate(active);
}
interface SidebarPrefs {
  leftWidth: number;
  rightWidth: number;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
}

/** Resize, collapse and persist the left/right app sidebars. */
export function initSidebarLayout(): void {
  const app = document.getElementById('app');
  if (!app) return;
  const defaults: SidebarPrefs = { leftWidth: 244, rightWidth: 326, leftCollapsed: false, rightCollapsed: false };
  let prefs = defaults;
  try {
    const saved = JSON.parse(localStorage.getItem('hcanvas.sidebar.v1') || 'null') as Partial<SidebarPrefs> | null;
    if (saved) prefs = { ...defaults, ...saved };
  } catch { /* ignore */ }
  let leftOverlay = false;
  let rightOverlay = false;
  let previousLeftOverlayMode = false;
  let previousRightOverlayMode = false;
  // Collapsed mode keeps a narrow rail of section icons instead of removing
  // navigation entirely. The leftbar itself stays hidden, so the existing
  // left-collapsed class and keyboard/overlay semantics are unchanged.
  const leftbar = document.getElementById('leftbar');
  let rail = document.getElementById('leftRail');
  if (!rail && leftbar) {
    rail = document.createElement('aside');
    rail.id = 'leftRail';
    rail.className = 'left-rail';
    rail.hidden = true;
    rail.setAttribute('aria-label', 'Workspace sections');
    leftbar.before(rail);
  }
  const syncRail = (): void => {
    if (!rail) return;
    const navButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('#leftbar .workspace-nav [data-sidebar-target]'));
    if (!navButtons.length) return;
    rail.innerHTML = '<button type="button" id="leftRailExpand" class="left-rail-expand" title="Show left sidebar (Ctrl+B)" aria-label="Show left sidebar (Ctrl+B)">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="m14 10-2 2 2 2"/></svg></button>' +
      '<div class="left-rail-items">' + navButtons.map(button => {
        const id = button.dataset.sidebarTarget || '';
        const title = button.getAttribute('title') || id;
        const count = button.querySelector<HTMLElement>('.workspace-nav-count')?.textContent || '';
        return '<button type="button" class="left-rail-item' + (button.classList.contains('active') ? ' active' : '') + '" data-rail-target="' + id + '" title="' + title + '" aria-label="' + title + '">' +
          (button.querySelector('svg')?.outerHTML || '') + (count ? '<span class="left-rail-count">' + count + '</span>' : '') + '</button>';
      }).join('') + '</div>';
  };
  rail?.addEventListener('click', event => {
    const target = event.target as HTMLElement | null;
    if (target?.closest('#leftRailExpand')) { toggle('left'); return; }
    const button = target?.closest<HTMLButtonElement>('[data-rail-target]');
    const id = button?.dataset.railTarget;
    if (!id) return;
    if (prefs.leftCollapsed && window.innerWidth > 700) { prefs.leftCollapsed = false; apply(); save(); }
    document.querySelector<HTMLButtonElement>('#leftbar .workspace-nav [data-sidebar-target="' + id + '"]')?.click();
  });
  const navRoot = document.querySelector('#leftbar .workspace-nav');
  if (navRoot) {
    const railObserver = new MutationObserver(() => { if (rail && !rail.hidden) syncRail(); });
    railObserver.observe(navRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(value)));
  const apply = (): void => {
    prefs.leftWidth = clamp(prefs.leftWidth, 180, 420);
    prefs.rightWidth = clamp(prefs.rightWidth, 260, 520);
    const leftOverlayMode = window.innerWidth <= 700;
    const rightOverlayMode = window.innerWidth <= 1100;
    if (leftOverlayMode !== previousLeftOverlayMode) leftOverlay = false;
    if (rightOverlayMode !== previousRightOverlayMode) rightOverlay = false;
    previousLeftOverlayMode = leftOverlayMode;
    previousRightOverlayMode = rightOverlayMode;
    const leftCollapsed = leftOverlayMode ? !leftOverlay : prefs.leftCollapsed;
    const rightCollapsed = rightOverlayMode ? !rightOverlay : prefs.rightCollapsed;
    const leftWidth = Math.min(prefs.leftWidth, window.innerWidth <= 1200 ? 210 : 420);
    const rightWidth = Math.min(prefs.rightWidth, window.innerWidth <= 1200 ? 290 : 520);
    const showRail = leftCollapsed && !leftOverlayMode;
    if (rail) { rail.hidden = !showRail; if (showRail) syncRail(); }
    app.style.gridTemplateColumns = (leftOverlayMode ? '0px' : prefs.leftCollapsed ? '44px' : leftWidth + 'px') + ' minmax(0, 1fr) ' + (rightOverlayMode || prefs.rightCollapsed ? '0px' : rightWidth + 'px');
    app.classList.toggle('left-collapsed', leftCollapsed);
    app.classList.toggle('right-collapsed', rightCollapsed);
    app.classList.toggle('left-overlay', leftOverlayMode && leftOverlay);
    app.classList.toggle('right-overlay', rightOverlayMode && rightOverlay);
    const leftToggle = document.querySelector<HTMLButtonElement>('#toggleLeftSidebarBtn');
    const rightToggle = document.querySelector<HTMLButtonElement>('#toggleRightSidebarBtn');
    if (leftToggle) {
      leftToggle.classList.toggle('active', leftCollapsed);
      leftToggle.title = (leftCollapsed ? 'Show left sidebar' : 'Collapse left sidebar') + ' (Ctrl+B)';
      leftToggle.setAttribute('aria-expanded', String(!leftCollapsed));
      leftToggle.setAttribute('aria-controls', 'leftbar');
    }
    if (rightToggle) {
      rightToggle.classList.toggle('active', rightCollapsed);
      rightToggle.title = rightCollapsed ? 'Show right sidebar' : 'Collapse right sidebar';
      rightToggle.setAttribute('aria-expanded', String(!rightCollapsed));
      rightToggle.setAttribute('aria-controls', 'rightbar');
    }
  };
  const save = (): void => { try { localStorage.setItem('hcanvas.sidebar.v1', JSON.stringify(prefs)); } catch { /* ignore */ } };
  const toggle = (side: 'left' | 'right'): void => {
    const overlayMode = side === 'left' ? window.innerWidth <= 700 : window.innerWidth <= 1100;
    if (overlayMode) {
      if (side === 'left') { leftOverlay = !leftOverlay; rightOverlay = false; }
      else { rightOverlay = !rightOverlay; leftOverlay = false; }
    } else if (side === 'left') prefs.leftCollapsed = !prefs.leftCollapsed;
    else prefs.rightCollapsed = !prefs.rightCollapsed;
    apply();
    save();
  };
  const bindResize = (resizerId: string, side: 'left' | 'right'): void => {
    const resizer = document.getElementById(resizerId);
    if (!resizer) return;
    resizer.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = side === 'left' ? prefs.leftWidth : prefs.rightWidth;
      resizer.setPointerCapture(event.pointerId);
      document.body.classList.add('sidebar-resizing');
      const move = (moveEvent: PointerEvent): void => {
        const delta = moveEvent.clientX - startX;
        if (side === 'left') prefs.leftWidth = clamp(startWidth + delta, 180, 420);
        else prefs.rightWidth = clamp(startWidth - delta, 260, 520);
        apply();
      };
      const up = (): void => {
        resizer.removeEventListener('pointermove', move);
        resizer.removeEventListener('pointerup', up);
        document.body.classList.remove('sidebar-resizing');
        save();
      };
      resizer.addEventListener('pointermove', move);
      resizer.addEventListener('pointerup', up);
    });
    resizer.addEventListener('dblclick', () => toggle(side));
  };
  document.querySelector<HTMLButtonElement>('#toggleLeftSidebarBtn')?.addEventListener('click', () => toggle('left'));
  document.querySelector<HTMLButtonElement>('#toggleRightSidebarBtn')?.addEventListener('click', () => toggle('right'));
  document.addEventListener('pointerdown', event => {
    const target = event.target as Element | null;
    if (!target || document.querySelector('.modal-backdrop')) return;
    if (leftOverlay && !target.closest('#leftbar, #toggleLeftSidebarBtn')) { leftOverlay = false; apply(); }
    if (rightOverlay && !target.closest('#rightbar, #toggleRightSidebarBtn')) { rightOverlay = false; apply(); }
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !document.querySelector('.modal-backdrop')) {
      if (leftOverlay || rightOverlay) {
        leftOverlay = false;
        rightOverlay = false;
        apply();
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'b') return;
    if ((event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"], .cm-content')) return;
    event.preventDefault();
    toggle('left');
  });
  window.addEventListener('resize', apply);
  bindResize('leftbarResizer', 'left');
  bindResize('rightbarResizer', 'right');
  apply();
}
