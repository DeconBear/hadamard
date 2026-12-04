import type { NotebookEditorCell } from '../notebook/types.js';

interface NotebookRunOptionsDeps {
  host: HTMLElement;
  getActiveCellId(): string;
  getCells(): NotebookEditorCell[];
  runSelected(): Promise<void>;
  runAffected(): Promise<void>;
  runAll(): Promise<void>;
  restartKernels(): Promise<unknown>;
  runCell(cell: NotebookEditorCell): Promise<unknown>;
}

export function installNotebookRunOptions(deps: NotebookRunOptionsDeps): () => void {
  const { host } = deps;
  const runOptions = host.querySelector<HTMLDetailsElement>('[data-nb-run-options]');
  const close = (): void => { if (runOptions) runOptions.open = false; };
  host.querySelector('[data-nb-run-selected]')?.addEventListener('click', () => { close(); void deps.runSelected(); });
  host.querySelector('[data-nb-run-affected]')?.addEventListener('click', () => { close(); void deps.runAffected(); });
  host.querySelector<HTMLSelectElement>('[data-nb-run-scope]')?.addEventListener('change', event => {
    const select = event.target as HTMLSelectElement;
    const cells = deps.getCells();
    const index = Math.max(0, cells.findIndex(cell => cell.id === deps.getActiveCellId()));
    const action = select.value;
    select.value = '';
    close();
    if (action === 'changed') { void deps.runAffected(); return; }
    if (action === 'restart') { void deps.restartKernels().then(deps.runAll).catch(() => undefined); return; }
    if (action !== 'above' && action !== 'below') return;
    const selectedCells = action === 'above' ? cells.slice(0, index + 1) : cells.slice(index);
    void (async () => { for (const cell of selectedCells) if (cell.kind === 'code') await deps.runCell(cell); })();
  });
  const onDocumentPointerDown = (event: PointerEvent): void => {
    if (runOptions?.open && !(event.target as Element | null)?.closest('[data-nb-run-options]')) close();
  };
  document.addEventListener('pointerdown', onDocumentPointerDown);
  runOptions?.addEventListener('keydown', event => {
    if (event.key === 'Escape' && runOptions.open) {
      close();
      runOptions.querySelector('summary')?.focus();
      event.preventDefault();
      event.stopPropagation();
    } else if (event.key === 'ArrowDown' && (event.target as HTMLElement).matches('summary')) {
      runOptions.open = true;
      runOptions.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
      event.preventDefault();
      event.stopPropagation();
    }
  });
  return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
}
