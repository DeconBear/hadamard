import { nextSidebarSection } from './sidebarLayout.js';

export interface ToolGroupSummaryState {
  tool: string;
  pendingInsert: string | null;
  showGrid: boolean;
  snap: boolean;
}

/** Mirror grouped-tool state onto the <details> summary, which is all the rail shows when closed. */
export function syncToolGroupSummaries(state: ToolGroupSummaryState): void {
  document.querySelector('#drawTools > summary')?.classList.toggle('active', state.tool === 'pen' || state.tool === 'curve');
  document.querySelector('#insertTools > summary')?.classList.toggle('active', state.pendingInsert === 'html' || state.pendingInsert === 'markdown' || state.pendingInsert === 'code' || state.pendingInsert === 'math');
  document.querySelector('#viewTools > summary')?.classList.toggle('active', state.showGrid || state.snap);
}

/** Draw / Insert / View toolbar groups: single-open menus, outside close and keyboard navigation. */
export function installToolRailInteractions(rail: HTMLElement): void {
  const toolGroups = Array.from(rail.querySelectorAll<HTMLDetailsElement>('details.tool-group'));
  for (const group of toolGroups) {
    group.addEventListener('toggle', () => {
      if (!group.open) return;
      for (const other of toolGroups) if (other !== group) other.open = false;
      const summary = group.querySelector('summary')!.getBoundingClientRect();
      const menu = group.querySelector<HTMLElement>('.tool-group-menu')!;
      menu.style.left = Math.max(8, Math.min(summary.right + 8, window.innerWidth - menu.offsetWidth - 8)) + 'px';
      menu.style.top = Math.max(8, Math.min(summary.top, window.innerHeight - menu.offsetHeight - 8)) + 'px';
    });
  }
  document.addEventListener('pointerdown', event => {
    if ((event.target as Element | null)?.closest('#toolRail')) return;
    for (const group of toolGroups) group.open = false;
  });
  rail.addEventListener('keydown', event => {
    const target = event.target as HTMLElement;
    if (event.key === 'Escape') {
      const group = target.closest<HTMLDetailsElement>('details.tool-group[open]');
      if (!group) return;
      group.open = false;
      group.querySelector('summary')?.focus();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (target.matches('summary') && event.key === 'ArrowDown') {
      const group = target.closest<HTMLDetailsElement>('details.tool-group')!;
      group.open = true;
      group.querySelector<HTMLButtonElement>('.tool-group-menu .tool-btn')?.focus();
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    const button = target.closest<HTMLButtonElement>('.tool-group-menu .tool-btn');
    if (!button) return;
    const buttons = Array.from(button.closest('.tool-group-menu')!.querySelectorAll<HTMLButtonElement>('.tool-btn'));
    const next = nextSidebarSection(buttons.indexOf(button), event.key, buttons.length);
    if (next < 0 || !buttons[next]) return;
    event.preventDefault();
    event.stopPropagation();
    buttons[next].focus();
  });
}
