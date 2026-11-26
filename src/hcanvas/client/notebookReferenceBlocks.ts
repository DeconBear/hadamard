import type { HcBlock } from '../types.js';
import { renderStoredOutputsHtml } from '../execOutputs.js';
import {
  notebookReferenceFromData,
  type NotebookCellReference,
  type NotebookSource,
} from '../notebook/references.js';
import {
  notebookReferenceMatchesChange,
  NotebookReferenceError,
  type NotebookReferenceBroker,
  type NotebookReferenceChange,
  type ResolvedNotebookCell,
} from './notebookReferences.js';
import { esc } from './utils.js';

export interface NotebookReferenceBlockDeps {
  broker: NotebookReferenceBroker;
  openSource?(reference: NotebookCellReference): void;
  runSource?(reference: NotebookCellReference): Promise<void>;
}

interface MountedReference {
  host: HTMLElement;
  block: HcBlock;
  reference: NotebookCellReference;
  generation: number;
}

function sourceLabel(source: NotebookSource): string {
  return source.kind === 'page' ? source.pageId : source.path;
}

function header(reference: NotebookCellReference, title: string, openButton: boolean, runButton = true): string {
  return '<header class="notebook-ref-head"><div><strong>' + esc(title) + '</strong><small>' + esc(sourceLabel(reference.source)) + ' · ' + esc(reference.cellId) + '</small></div><div class="notebook-ref-actions">' +
    (runButton ? '<button type="button" data-notebook-ref-run title="Run source cell" aria-label="Run source cell">▶</button>' : '') +
    '<button type="button" data-notebook-ref-refresh title="Refresh from Notebook" aria-label="Refresh from Notebook">↻</button>' +
    (openButton ? '<button type="button" data-notebook-ref-open title="Open source cell" aria-label="Open source cell">↗</button>' : '') +
    '</div></header>';
}

function sourceMarkup(resolved: ResolvedNotebookCell): string {
  const cell = resolved.cell;
  return '<section class="notebook-ref-source"><div class="notebook-ref-source-meta"><span>' + esc(cell.language || cell.kernelId || cell.kind) + '</span><span>[' + (cell.executionCount || ' ') + ']</span></div><pre><code>' + esc(cell.source) + '</code></pre></section>';
}

function outputMarkup(resolved: ResolvedNotebookCell): string {
  const outputs = resolved.cell.outputs || [];
  return '<section class="notebook-ref-output">' + (outputs.length ? renderStoredOutputsHtml(outputs) : '<div class="notebook-ref-empty">No output yet. Run the source cell to update this reference.</div>') + '</section>';
}

function resolvedMarkup(reference: NotebookCellReference, resolved: ResolvedNotebookCell, openButton: boolean): string {
  const badges = '<div class="notebook-ref-badges"><span class="notebook-ref-linked">Linked</span>' + (resolved.cell.stale ? '<span class="notebook-ref-stale">Outdated</span>' : '') + '<span>' + esc(reference.view) + '</span></div>';
  const body = reference.view === 'source' ? sourceMarkup(resolved) : reference.view === 'output' ? outputMarkup(resolved) : sourceMarkup(resolved) + outputMarkup(resolved);
  return header(reference, resolved.title, openButton) + badges + '<div class="notebook-ref-body">' + body + '</div>';
}

function errorMarkup(reference: NotebookCellReference | null, error: unknown, openButton: boolean): string {
  const code = error instanceof NotebookReferenceError ? error.code : 'unavailable';
  const title = code === 'cell-missing' ? 'Source cell missing' : code === 'source-missing' ? 'Source Notebook missing' : code === 'not-notebook' ? 'Source is not a Notebook' : code === 'invalid-reference' ? 'Invalid Notebook reference' : 'Notebook reference unavailable';
  const message = error instanceof Error ? error.message : String(error);
  const fallback = reference || createErrorReference();
  return header(fallback, title, Boolean(reference && openButton), false) + '<div class="notebook-ref-error" data-notebook-ref-error="' + esc(code) + '"><strong>' + esc(title) + '</strong><p>' + esc(message) + '</p><small>The reference is preserved. Restore the source or delete this block.</small></div>';
}

function createErrorReference(): NotebookCellReference {
  return { version: 1, source: { kind: 'file', rootId: '', path: 'Invalid reference' }, cellId: '', view: 'cell' };
}

export function createNotebookReferenceBlockRenderer(deps: NotebookReferenceBlockDeps): {
  mount(host: HTMLElement, block: HcBlock): void;
  refresh(change: NotebookReferenceChange): void;
  dispose(): void;
} {
  const mounted = new Map<HTMLElement, MountedReference>();

  const load = (record: MountedReference): void => {
    const generation = ++record.generation;
    record.host.innerHTML = header(record.reference, 'Loading Notebook reference…', Boolean(deps.openSource));
    void deps.broker.resolve(record.reference).then(resolved => {
      if (!record.host.isConnected || mounted.get(record.host) !== record || record.generation !== generation) return;
      record.host.innerHTML = resolvedMarkup(record.reference, resolved, Boolean(deps.openSource));
    }).catch((error: unknown) => {
      if (!record.host.isConnected || mounted.get(record.host) !== record || record.generation !== generation) return;
      record.host.innerHTML = errorMarkup(record.reference, error, Boolean(deps.openSource));
    });
  };

  const mount = (host: HTMLElement, block: HcBlock): void => {
    for (const [mountedHost] of mounted) if (!mountedHost.isConnected) mounted.delete(mountedHost);
    host.classList.add('notebook-reference');
    host.dataset.notebookRefBlock = block.id;
    const reference = notebookReferenceFromData(block.data);
    if (!reference) {
      mounted.delete(host);
      host.innerHTML = errorMarkup(null, new NotebookReferenceError('invalid-reference', 'This block does not contain a valid source, cell id and view.'), false);
      return;
    }
    host.dataset.notebookRefCell = reference.cellId;
    const record: MountedReference = { host, block, reference, generation: 0 };
    mounted.set(host, record);
    if (!host.dataset.notebookRefBound) {
      host.dataset.notebookRefBound = 'true';
      host.addEventListener('click', event => {
        const button = (event.target as Element | null)?.closest('button');
        const current = mounted.get(host);
        if (!button || !current) return;
        if (button.hasAttribute('data-notebook-ref-run')) {
          event.preventDefault();
          event.stopPropagation();
          if (!deps.runSource || button.disabled) return;
          button.disabled = true;
          button.textContent = '…';
          host.dataset.notebookRefRunning = 'true';
          void deps.runSource(current.reference).catch(() => undefined).finally(() => {
            if (host.isConnected) {
              delete host.dataset.notebookRefRunning;
              load(current);
            }
          });
        } else if (button.hasAttribute('data-notebook-ref-refresh')) {
          event.preventDefault();
          event.stopPropagation();
          load(current);
        } else if (button.hasAttribute('data-notebook-ref-open')) {
          event.preventDefault();
          event.stopPropagation();
          deps.openSource?.(current.reference);
        }
      });
    }
    load(record);
  };

  const refresh = (change: NotebookReferenceChange): void => {
    for (const [host, record] of mounted) {
      if (!host.isConnected) { mounted.delete(host); continue; }
      if (notebookReferenceMatchesChange(record.reference, change)) load(record);
    }
  };

  const unsubscribe = deps.broker.subscribe(refresh);
  return {
    mount,
    refresh,
    dispose() {
      unsubscribe();
      mounted.clear();
    },
  };
}
