import { pluginBlockMarkup } from './pluginBlocks.js';
import type { HcBlock, HcDocument, HcPage } from '../types.js';
import { esc } from './utils.js';

export interface ComponentsPanelDeps {
  getDoc(): HcDocument | null;
  getPage(): HcPage | null;
  getSelectedIds(): string[];
  select(id: string): void;
  addSvg(): void | Promise<boolean>;
  duplicate(id: string): void | Promise<void>;
  rename(id: string, name: string): void | Promise<void>;
  export(id: string): void | Promise<void>;
  remove(id: string): void | Promise<void>;
  importPack(pack: unknown): void | Promise<void>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
}

export interface ComponentsPanelController {
  render(): void;
}

function depthOf(block: HcBlock, blocks: HcBlock[]): number {
  let depth = 0;
  let current = block;
  const seen = new Set<string>();
  while (current.frameId && !seen.has(current.frameId)) {
    seen.add(current.frameId);
    const parent = blocks.find(item => item.id === current.frameId);
    if (!parent) break;
    depth += 1;
    current = parent;
  }
  return depth;
}

function rowHtml(block: HcBlock, blocks: HcBlock[], selectedIds: string[]): string {
  const selected = selectedIds.includes(block.id);
  const depth = depthOf(block, blocks);
  const preview = block.type === 'svg'
    ? '<span class="component-preview">' + (pluginBlockMarkup(block) || '') + '</span>'
    : '<span class="component-frame-icon" aria-hidden="true">▣</span>';
  return '<article class="component-row' + (selected ? ' active' : '') + '" data-component-id="' + esc(block.id) + '" style="--component-depth:' + depth + '">' +
    '<button type="button" class="component-main" data-component-action="select" data-component-id="' + esc(block.id) + '" title="Select and edit">' +
      preview + '<span class="component-copy"><strong>' + esc(block.name || block.type) + '</strong><small>' + (block.shape === 'frame' ? 'Group' : 'SVG') + ' · ' + block.w + '×' + block.h + '</small></span></button>' +
    '<span class="component-actions">' +
      '<button type="button" class="component-mini" data-component-action="duplicate" data-component-id="' + esc(block.id) + '" title="Duplicate" aria-label="Duplicate">⧉</button>' +
      '<button type="button" class="component-mini" data-component-action="rename" data-component-id="' + esc(block.id) + '" title="Rename" aria-label="Rename">✎</button>' +
      '<button type="button" class="component-mini" data-component-action="export" data-component-id="' + esc(block.id) + '" title="Export component pack" aria-label="Export component pack">⇩</button>' +
      '<button type="button" class="component-mini danger" data-component-action="delete" data-component-id="' + esc(block.id) + '" title="Delete" aria-label="Delete">×</button>' +
    '</span></article>';
}

export function createComponentsPanel(mount: HTMLElement, deps: ComponentsPanelDeps): ComponentsPanelController {
  let query = '';
  const render = (): void => {
    const doc = deps.getDoc();
    const page = deps.getPage();
    if (!doc || !page) {
      mount.innerHTML = '<p class="empty-state">Open a canvas page to manage components.</p>';
      return;
    }
    const blocks = (page.blocks || []).filter(block => block.type === 'svg' || block.shape === 'frame');
    const selectedIds = deps.getSelectedIds();
    mount.innerHTML = '<div class="components-toolbar"><strong>' + blocks.length + ' component' + (blocks.length === 1 ? '' : 's') + '</strong>' +
      '<div class="components-toolbar-actions"><button type="button" class="btn tiny primary" id="addSvgComponentBtn">Add SVG</button><button type="button" class="btn tiny" id="importComponentPackPanelBtn">Import pack</button></div></div>' +
      '<input class="components-filter" type="search" placeholder="Filter components…" aria-label="Filter components" value="' + esc(query) + '">' +
      '<div class="components-list">' + (blocks.length ? blocks.map(block => rowHtml(block, page.blocks || [], selectedIds)).join('') : '<p class="empty-state">No SVG components on this page yet.</p>') + '</div>' +
      '<input id="componentPackPanelFileInput" type="file" accept=".hcanvas-pack,.json,application/json" hidden>';
    applyFilter();
  };

  const applyFilter = (): void => {
    const normalized = query.trim().toLowerCase();
    let visible = 0;
    mount.querySelectorAll<HTMLElement>('.component-row').forEach(row => {
      const show = !normalized || (row.textContent || '').toLowerCase().includes(normalized);
      row.hidden = !show;
      if (show) visible += 1;
    });
    const list = mount.querySelector<HTMLElement>('.components-list');
    if (list) list.dataset.visibleCount = String(visible);
  };

  mount.addEventListener('input', event => {
    if (!(event.target as HTMLElement).classList.contains('components-filter')) return;
    query = (event.target as HTMLInputElement).value;
    applyFilter();
  });
  mount.addEventListener('click', event => {
    const target = event.target as HTMLElement;
    if (target.closest('#addSvgComponentBtn')) { void deps.addSvg(); return; }
    if (target.closest('#importComponentPackPanelBtn')) {
      mount.querySelector<HTMLInputElement>('#componentPackPanelFileInput')?.click();
      return;
    }
    const action = target.closest<HTMLElement>('[data-component-action]');
    if (!action) return;
    const id = action.dataset.componentId || '';
    const page = deps.getPage();
    const block = page?.blocks?.find(item => item.id === id);
    if (!block) return;
    switch (action.dataset.componentAction) {
      case 'select': deps.select(id); break;
      case 'duplicate': void deps.duplicate(id); break;
      case 'export': void deps.export(id); break;
      case 'delete':
        if (window.confirm('Delete "' + (block.name || block.type) + '"' + (block.shape === 'frame' ? ' and all of its children?' : '?'))) void deps.remove(id);
        break;
      case 'rename': {
        const next = window.prompt('Rename component', block.name || block.type);
        if (next && next.trim() && next.trim() !== block.name) void deps.rename(id, next.trim());
        break;
      }
    }
  });
  mount.addEventListener('change', async event => {
    const input = event.target as HTMLInputElement;
    if (input.id !== 'componentPackPanelFileInput') return;
    const file = input.files?.[0];
    if (!file) return;
    try { await deps.importPack(JSON.parse(await file.text())); }
    catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    finally { input.value = ''; }
  });
  document.addEventListener('hcanvas:canvas-selection-changed', () => {
    const selected = new Set(deps.getSelectedIds());
    mount.querySelectorAll<HTMLElement>('.component-row').forEach(row => row.classList.toggle('active', selected.has(row.dataset.componentId || '')));
  });

  return { render };
}
