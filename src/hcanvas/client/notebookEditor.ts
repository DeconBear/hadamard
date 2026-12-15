import { EditorView } from 'codemirror';
import { Compartment, Transaction } from '@codemirror/state';
import { getLanguage } from './i18n.js';
import { readWrapPreference, syncWrapButton, wrapStorageKey, writeWrapPreference } from './wrapPreference.js';
import { renderStoredOutputsHtml } from '../execOutputs.js';
import type { ComputationLanguage } from '../notebook/latexCompute.js';
import { affectedCellIds } from '../notebook/cellDependencies.js';
import { moveCodeCellToMarkdown } from '../notebook/cellMove.js';
import { installNotebookCellDragAndDrop } from './notebookCellDragAndDrop.js';
import { installNotebookVariableDock } from './notebookVariableDock.js';
import { installNotebookBlockInserter } from './notebookBlockInserter.js';
import { insertNotebookCodeInMarkdown } from './notebookCodeInsertion.js';
import { renderNotebookCodeCell, renderNotebookMarkdownCell, renderNotebookMarkdownPreview, renderNotebookKernelOptions } from './notebookCellMarkup.js';
import { MANAGE_NOTEBOOK_KERNELS } from './notebookKernelChoices.js';
import { installNotebookOutline } from './notebookOutline.js';
import { installNotebookTyping } from './notebookTyping.js';
import { installNotebookRunOptions } from './notebookRunOptions.js';
import { isHcanvasAgentUiEnabled } from './integration.js';
import { exportNotebookHtml } from './notebookExport.js';
import { focusNotebookMarkdownAtEnd, mergeNotebookMarkdownSegments } from './notebookMarkdownSegments.js';
import { renderNotebookTaskPanel } from './notebookTaskPanel.js';
import { notebookVariableNames, renderNotebookVariablesPanel } from './notebookVariablesPanel.js';
import { parseVariablesCsv, parseVariablesJson, serializeVariablesJson } from '../notebook/variablesImport.js';
import { NotebookUndoHistory } from '../notebook/undo.js';
import type { NotebookRunMode } from './notebookCodeEditor.js';
import type { NotebookEditorCell, NotebookEditorData } from '../notebook/types.js';
import { cellKernel, computationLanguage, copy, defaultKernel, kernelForLanguage, restoreNotebookCells } from '../notebook/notebookEditorState.js';
import {
  initializeNotebookVariables,
  normalizeNotebookVariableState,
  parseNotebookVariable,
  variablesFromEvents,
  visibleKernelEvents,
  type NotebookVariables,
  type NotebookVariableValue,
} from '../notebook/variables.js';
import { renderRuntimeEvent } from './execCell.js';
import { notebookExecutionCenter, type NotebookExecutionTask } from './notebookExecutionCenter.js';
import type { KernelOutputEvent } from './kernelManager.js';
import { htmlToMarkdown } from './markdownEditing.js';
import { sanitizeMarkdownHtml } from './markdownSanitize.js';
import { mountNotebookCodeEditor } from './notebookCodeEditor.js';
import { installNotebookJobs } from './notebookJobsDialog.js';
import { hydrateNotebookFigures, installNotebookFigures, sameFigureNotebook, upsertNotebookFigure } from './notebookFigures.js'; import { removeNotebookFigureMarkdown } from '../notebook/figures.js'; import { notebookContextTarget, showContextCopyMenu } from './contextCopy.js';
import { openNotebookAgent } from './notebookAgentAction.js';
import { createNoteBlock, installNoteInteractions } from './markdownNotes.js'; import { insertNotebookFigureBlock, type NotebookFigureInsertKind } from './notebookFigureInsertion.js';
import { installNotebookRichEditing, normalizeNotebookMarkdownShorthand, prepareNotebookMarkdown } from './notebookRichText.js'; import { esc, genId } from './utils.js'; import { syncNotebookRunButton } from './notebookRunButton.js';
import type { NotebookEditorHandle, NotebookEditorOptions } from './notebookEditorTypes.js';

export type { NotebookEditorCell, NotebookEditorData } from '../notebook/types.js'; export type { NotebookEditorHandle, NotebookEditorOptions } from './notebookEditorTypes.js';

const PLAY = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.2 1.8v8.4L10 6z"/></svg>'; const STOP = '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1"/></svg>';

/**
 * Scroll positions survive a viewer remount (tab switch, page switch, refresh).
 * The notebook is disposed and mounted again when the surrounding workspace tab
 * changes; without this memory every return to the document jumped to the top.
 */
const notebookScrollMemory = new Map<string, number>();

function notebookScrollKey(options: NotebookEditorOptions): string {
  const scope = options.scope;
  if (scope.kind === 'page') {
    const docId = options.source?.document?.id || (options.source?.kind === 'page' ? options.source.docId : '') || '';
    return 'page:' + docId + ':' + scope.key;
  }
  return 'file:' + scope.key;
}

export function mountNotebookEditor(options: NotebookEditorOptions): NotebookEditorHandle {
  const { host, data } = options;
  const kernels = options.kernels;
  const kernelChoices = options.getKernelChoices?.() || [...kernels];
  const editors = new Map<string, EditorView>();
  const wrapCompartments = new Map<string, Compartment>();
  const markdownRevisions = new Map<string, number>();
  const undoHistory = new NotebookUndoHistory(20);
  const consumedTaskIds = new Set<string>();
  const selectedCellIds = new Set<string>(); let contextSelectionIds = new Set<string>();
  let activeCellId = data.cells[0]?.id || '';
  let commandMode = false;
  let changeCellId = '';
  let deleteChord = false;
  const running = new Map<string, NotebookExecutionTask>();
  const subscriptions = new Map<string, () => void>();
  const taskWaits = new Map<string, { resolve: () => void; task: NotebookExecutionTask; promise: Promise<void> }>();
  let taskPanelOpen = false;
  let cellsAbort: AbortController | null = null;
  let disposed = false;
  let runAllActive = false;
  let executionGeneration = 0;
  let editVersion = 0;
  let savedVersion = 0;
  let syncingEditor = false;
  let saveChain: Promise<void> = Promise.resolve();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let prewarmTimer: ReturnType<typeof setTimeout> | undefined;

  host.classList.add('notebook-host'); host.dataset.notebookKind = options.source?.kind || ''; host.dataset.notebookDoc = options.source?.kind === 'page' ? options.source.docId : ''; host.dataset.notebookPage = options.source?.kind === 'page' ? options.source.pageId : ''; host.dataset.notebookRoot = options.source?.kind === 'file' ? options.source.rootId : ''; host.dataset.notebookPath = options.source?.kind === 'file' ? options.source.path : '';
  normalizeNotebookVariableState(data);
  activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
  data.cells.forEach(cell => {
    if (!cell.id) cell.id = genId('nbcell');
    if (cell.kind === 'code') cell.outputs = Array.isArray(cell.outputs) ? cell.outputs : [];
  });
  const selectedDefault = defaultKernel(kernels, data.defaultKernelId);
  if (selectedDefault) data.defaultKernelId = selectedDefault.id;

  const editableTitle = Boolean(options.onRename);
  host.innerHTML = '<div class="notebook-view">' +
    '<section class="nb-variable-panel collapsed" data-nb-variable-panel aria-label="Shared variables"><div class="nb-variable-bar"><button type="button" class="nb-variable-expand" data-nb-variable-expand aria-label="Expand variables" aria-expanded="false"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><span class="nb-variable-summary">Inputs &amp; current values <span data-nb-variable-count></span></span><button type="button" class="nb-variable-popout" data-nb-variable-popout title="Pop out variables" aria-label="Pop out variables">↗</button></div><div class="nb-variable-body hidden" data-nb-variable-body></div></section>' +
    '<header class="nb-toolbar"><div class="nb-toolbar-heading"><div class="nb-title"><strong class="nb-title-text" data-nb-title data-no-i18n' + (editableTitle ? ' contenteditable="true" role="textbox" tabindex="0" spellcheck="false" aria-label="Notebook title" title="Click to rename"' : '') + '>' + esc(options.title) + '</strong><small>' + esc(options.subtitle) + '</small></div>' +
    '<div class="nb-document-status"><span class="nb-save-status" data-nb-status data-tone="saved" title="Changes save automatically">Auto-save</span>' +
    '<button type="button" class="btn tiny nb-tool-icon nb-notebook-export" data-nb-export title="Export HTML" aria-label="Export HTML"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v9m-3-3 3 3 3-3M3 10v4h10v-4"/></svg></button></div></div>' +
    '<div class="nb-actions"><div class="nb-run-group">' +
    '<button type="button" class="btn tiny primary nb-run-all" data-nb-runall data-running="false" title="Run all (Ctrl/Cmd+Shift+Enter)">' + PLAY + '<span>Run all</span></button>' +
    '<details class="nb-run-options" data-nb-run-options><summary class="btn tiny" aria-label="More run options">Run options<span aria-hidden="true">▾</span></summary><div class="nb-run-menu" aria-label="Run options"><button type="button" class="btn tiny" data-nb-run-selected>Run selected</button>' +
    '<button type="button" class="btn tiny" data-nb-run-affected title="Run cells affected by source or variable changes" disabled>Run affected</button>' +
    '<select class="nb-kernel nb-run-scope" data-nb-run-scope aria-label="Run range" title="Run range"><option value="">Run range…</option><option value="above">Run above</option><option value="below">Run below</option><option value="changed">Run changed</option><option value="restart">Restart &amp; Run all</option></select></div></details></div>' +
    '<div class="nb-session-group"><button type="button" class="btn tiny" data-nb-jobs title="Manage scheduled background jobs">Jobs</button><button type="button" class="btn tiny" data-nb-restart title="Restart kernels; shared variables are preserved">Restart</button>' +
    '<button type="button" class="btn tiny nb-task-toggle" data-nb-tasks aria-expanded="false" title="Show execution tasks"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h1.5m2.5 0h7M2.5 8h1.5m2.5 0h7M2.5 12h1.5m2.5 0h7"/></svg><span class="nb-task-label">Tasks</span><span class="nb-task-count" data-nb-task-count></span></button>' +
    (isHcanvasAgentUiEnabled() ? '<button type="button" class="btn tiny nb-agent-button" data-nb-agent title="Ask Hcanvas Agent about the selected cells">Agent ↗</button>' : '') +
    '</div></div></header>' +
    '<section class="nb-task-panel hidden" data-nb-task-panel aria-label="Notebook executions"></section>' +
    '<main class="nb-cells" data-nb-cells></main>' +
    '<footer class="nb-footer"><span title="Ctrl/Cmd+Shift+Enter run all · Ctrl+↑↓ move cell · click a formula to select, double-click to edit">Shift+Enter run · Ctrl/Cmd+Enter stay · Alt+Enter add code</span><button type="button" data-nb-add-code>+ Code</button><button type="button" data-nb-add-md>+ Markdown</button><button type="button" data-nb-add-note>+ Note</button></footer>' +
    '</div>';
  const notebookJobs = installNotebookJobs({
    request: options.request,
    toast: options.toast,
    getDefaultTarget: () => ({
      docId: options.source?.document?.id || (options.source?.kind === 'page' ? options.source.docId : undefined),
      pageId: options.source?.activePage?.id || (options.source?.kind === 'page' ? options.source.pageId : undefined),
    }),
  });
  host.querySelector('[data-nb-jobs]')?.addEventListener('click', () => { void notebookJobs.open(); });
  const cellsHost = host.querySelector<HTMLElement>('[data-nb-cells]')!;
  const scrollKey = notebookScrollKey(options);
  const titleElement = host.querySelector<HTMLElement>('[data-nb-title]');
  let currentTitle = options.title;
  if (titleElement && options.onRename) {
    let titleSaving = false;
    const normalizeTitle = (value: string): string => value.replace(/\s+/g, ' ').trim();
    const restoreTitle = (): void => { titleElement.textContent = currentTitle; };
    const selectWholeTitle = (): void => {
      const range = document.createRange();
      range.selectNodeContents(titleElement);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    };
    titleElement.addEventListener('focus', selectWholeTitle);
    titleElement.addEventListener('keydown', event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); titleElement.blur(); }
      else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        restoreTitle();
        titleElement.blur();
      }
    });
    titleElement.addEventListener('paste', event => {
      event.preventDefault();
      const text = normalizeTitle(event.clipboardData?.getData('text/plain') || '');
      if (text) document.execCommand('insertText', false, text);
    });
    titleElement.addEventListener('blur', () => {
      if (titleSaving) return;
      const name = normalizeTitle(titleElement.textContent || '');
      if (!name || name === currentTitle) { restoreTitle(); return; }
      titleSaving = true;
      titleElement.setAttribute('contenteditable', 'false');
      void (async () => {
        try {
          const renamed = await options.onRename?.(name) === true;
          if (renamed) {
            currentTitle = name;
            titleElement.textContent = name;
            options.title = name;
          } else {
            restoreTitle();
            options.toast('The notebook title could not be saved.', 'error');
          }
        } catch (error) {
          restoreTitle();
          options.toast(error instanceof Error ? error.message : String(error), 'error');
        } finally {
          titleSaving = false;
          titleElement.setAttribute('contenteditable', 'true');
        }
      })();
    });
  }
  const setTitle = (name: string): void => {
    const next = name.replace(/\s+/g, ' ').trim();
    if (!next) return;
    currentTitle = next;
    options.title = next;
    if (titleElement && document.activeElement !== titleElement) titleElement.textContent = next;
  };
  const variablePanel = host.querySelector<HTMLElement>('[data-nb-variable-panel]')!;
  const variableBody = host.querySelector<HTMLElement>('[data-nb-variable-body]')!;
  const taskPanel = host.querySelector<HTMLElement>('[data-nb-task-panel]')!;
  const variableDock = installNotebookVariableDock({
    panel: variablePanel, body: variableBody,
    expand: host.querySelector<HTMLButtonElement>('[data-nb-variable-expand]')!,
    popout: host.querySelector<HTMLButtonElement>('[data-nb-variable-popout]')!,
    render: () => renderVariables(),
  });

  const status = (text: string, tone = 'idle'): void => {
    const element = host.querySelector<HTMLElement>('[data-nb-status]');
    if (element && !disposed) { element.textContent = text; element.dataset.tone = tone; }
  };
  const touchMarkdown = (id: string): void => {
    markdownRevisions.set(id, (markdownRevisions.get(id) || 0) + 1);
  };
  const syncMarkdownSources = (): Map<string, number> => {
    const saved = new Map<string, number>();
    host.querySelectorAll<HTMLElement>('[data-nb-markdown-view]').forEach(view => {
      const id = view.dataset.nbMarkdownView || '';
      const revision = markdownRevisions.get(id) || 0;
      if (!revision) return;
      const cell = data.cells.find(item => item.id === id && item.kind === 'markdown');
      if (!cell) return;
      cell.source = view.querySelector('[data-nb-generated-placeholder]') ? '' : htmlToMarkdown(view).trim();
      saved.set(id, revision);
    });
    return saved;
  };
  const flush = (force = false): Promise<void> => {
    if (!force && editVersion === savedVersion) return saveChain;
    const markdownSaved = syncMarkdownSources();
    const targetVersion = editVersion;
    const snapshot = copy(data);
    status('Saving…', 'saving');
    saveChain = saveChain.then(async () => {
      if (!force && savedVersion >= targetVersion) return;
      try {
        await options.persist(snapshot);
        savedVersion = targetVersion;
        for (const [id, revision] of markdownSaved) {
          if (markdownRevisions.get(id) === revision) markdownRevisions.set(id, 0);
        }
        status(savedVersion === editVersion ? 'Auto-save' : 'Saving…', savedVersion === editVersion ? 'saved' : 'saving');
      } catch (error) {
        status('Save failed · edit to retry', 'error');
        options.onSaveConflict?.(error);
        options.toast(error instanceof Error ? error.message : String(error), 'error');
      }
    });
    return saveChain;
  };
  const markDirty = (): void => {
    editVersion += 1;
    status('Editing…', 'dirty');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { void flush(); }, 650);
  };
  const updateVariableCount = (): void => {
    const count = host.querySelector<HTMLElement>('[data-nb-variable-count]');
    if (count) count.textContent = String(notebookVariableNames(data).length);
  };
  const renderVariables = (): void => {
    updateVariableCount();
    if (variableDock.isOpen()) variableBody.innerHTML = renderNotebookVariablesPanel(data);
  };
  const cellElement = (id: string): HTMLElement | null => cellsHost.querySelector<HTMLElement>('[data-nb-cell="' + CSS.escape(id) + '"]');
  const pushUndo = (): void => { undoHistory.capture(data.cells, data.variables || {}, data.initialVariables || {}, data.variablesInitialized === true); };
  const syncSelection = (): void => {
    cellsHost.querySelectorAll<HTMLElement>('[data-nb-cell]').forEach(section => {
      const selected = selectedCellIds.has(section.dataset.nbCell || '');
      section.classList.toggle('nb-cell-selected', selected);
      section.classList.toggle('nb-cell-active', (section.dataset.nbCell || '') === activeCellId);
      section.setAttribute('aria-selected', String(selected));
    });
  };
  const selectCell = (id: string, mode: 'single' | 'additive' | 'range' = 'single'): void => {
    if (!data.cells.some(cell => cell.id === id)) return;
    if (mode === 'additive') {
      if (selectedCellIds.has(id)) selectedCellIds.delete(id); else selectedCellIds.add(id);
    } else if (mode === 'range' && activeCellId) {
      const from = data.cells.findIndex(cell => cell.id === activeCellId);
      const to = data.cells.findIndex(cell => cell.id === id);
      selectedCellIds.clear();
      for (const cell of data.cells.slice(Math.min(from, to), Math.max(from, to) + 1)) selectedCellIds.add(cell.id);
    } else {
      selectedCellIds.clear();
      selectedCellIds.add(id);
    }
    activeCellId = id;
    commandMode = true;
    syncSelection();
  };
  const focusCell = (id: string, edit = false): void => {
    if (!data.cells.some(cell => cell.id === id)) return;
    if (!edit) selectCell(id);
    activeCellId = id;
    commandMode = !edit;
    cellElement(id)?.scrollIntoView({ block: 'nearest' });
    syncSelection();
    if (edit) {
      const cell = data.cells.find(item => item.id === id);
      if (cell?.kind === 'code') editors.get(id)?.focus();
      else cellElement(id)?.querySelector<HTMLElement>('[data-nb-markdown-view]')?.focus();
    } else cellElement(id)?.focus({ preventScroll: true });
  };
  const beginCellChange = (id: string): void => {
    if (changeCellId === id) return;
    pushUndo();
    changeCellId = id;
  };
  const undo = (): void => {
    const snapshot = undoHistory.restore();
    if (!snapshot) { options.toast('No notebook changes to undo.', 'info'); return; }
    const previousActive = activeCellId;
    data.cells = restoreNotebookCells(data.cells, snapshot.cells);
    data.variables = snapshot.variables;
    data.initialVariables = snapshot.initialVariables;
    data.variablesInitialized = snapshot.variablesInitialized;
    activeCellId = data.cells.some(cell => cell.id === previousActive) ? previousActive : data.cells[0]?.id || '';
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    selectedCellIds.clear();
    if (activeCellId) selectedCellIds.add(activeCellId);
    changeCellId = '';
    markDirty();
    options.onCellChange?.();
    renderVariables();
    renderCells(true);
    syncSelection();
  };
  const hasActiveExecution = (): boolean => runAllActive || [...running.values()].some(task => ['queued', 'running', 'disconnected'].includes(task.status)); const syncRunAllButton = (): void => syncNotebookRunButton(host.querySelector<HTMLButtonElement>('[data-nb-runall]'), hasActiveExecution(), PLAY, STOP, kernels.length > 0);
  const setCellStatus = (id: string, text: string, tone = 'idle'): void => {
    const element = cellElement(id)?.querySelector<HTMLElement>('[data-nb-cell-status]');
    if (element) { element.textContent = text; element.dataset.tone = tone; }
    cellElement(id)?.classList.toggle('nb-cell-running', tone === 'running' || tone === 'queued');
    renderTaskPanel();
  };
  const refreshOutput = (cell: NotebookEditorCell): void => {
    const output = cellElement(cell.id)?.querySelector<HTMLElement>('[data-nb-output]');
    if (!output) return;
    const outputs = cell.outputs || [];
    output.innerHTML = outputs.length ? '<div class="nb-output-caption"><span>' + (cell.stale ? 'Output from an earlier source · run again to refresh' : 'Output') + '</span>' + (outputs.some(item => item.kind === 'html' || item.kind === 'image' && item.mime === 'image/svg+xml') ? '<button type="button" data-nb-insert-figure="' + esc(cell.id) + '" title="Insert this SVG or HTML output into Markdown">Insert as figure</button>' : '') + '<button type="button" data-nb-clear="' + esc(cell.id) + '" title="Clear output" aria-label="Clear output">×</button></div><div class="nb-output-content">' + renderStoredOutputsHtml(outputs) + '</div>' : '';
    output.classList.toggle('nb-output-stale', cell.stale === true);
  };

  const markAffected = (changedCells: Iterable<string> = [], changedVariables: Iterable<string> = []): void => {
    const affected = affectedCellIds(data.cells, changedCells, changedVariables, { ...(data.initialVariables || {}), ...(data.variables || {}) });
    for (const cell of data.cells) {
      if (!affected.has(cell.id)) continue;
      cell.stale = true;
      cellElement(cell.id)?.classList.add('nb-code-stale');
      const caption = cellElement(cell.id)?.querySelector<HTMLElement>('.nb-output-caption > span');
      if (caption) caption.textContent = 'Dependencies changed · run affected cells to refresh';
    }
    const button = host.querySelector<HTMLButtonElement>('[data-nb-run-affected]');
    if (button) button.disabled = !affected.size;
  };

  const updateVariables = (events: KernelOutputEvent[]): boolean => {
    const next = variablesFromEvents(events);
    if (!Object.keys(next).length) return false;
    if (JSON.stringify(next) === JSON.stringify(data.variables)) return false;
    const previousNames = Object.keys(data.variables || {});
    data.variables = next;
    renderVariables();
    markAffected([], [...new Set([...previousNames, ...Object.keys(next)])]);
    markDirty();
    return true;
  };

  const initializeVariables = (silent = false): void => {
    pushUndo();
    markAffected([], notebookVariableNames(data));
    initializeNotebookVariables(data);
    renderVariables();
    markDirty();
    if (!silent) options.toast('Current values initialized from initial values. No cells were run.', 'success');
  };

  const renderTaskPanel = (): void => {
    renderNotebookTaskPanel(host, taskPanel, options.scope, taskPanelOpen); syncRunAllButton();
  };

  const attachTask = (cell: NotebookEditorCell, task: NotebookExecutionTask, mode: NotebookRunMode = 'stay'): Promise<void> => {
    consumedTaskIds.add(task.id);
    const existing = taskWaits.get(cell.id);
    if (subscriptions.has(cell.id) && existing) return existing.promise;
    let resolveWait: () => void = () => undefined;
    const promise = new Promise<void>(resolve => { resolveWait = resolve; });
    taskWaits.set(cell.id, { resolve: resolveWait, task, promise });
    running.set(cell.id, task);
    const replayed = Boolean(task.outputs);
    subscriptions.set(cell.id, () => undefined);
    setCellStatus(cell.id, task.status === 'disconnected' ? 'Reconnecting…' : task.status, task.status === 'ok' ? 'ok' : task.status === 'failed' || task.status === 'error' ? 'error' : 'running');
    if (task.outputs) {
      cell.outputs = task.outputs;
      refreshOutput(cell);
    } else {
      const output = cellElement(cell.id)?.querySelector<HTMLElement>('[data-nb-output]');
      if (output) {
        output.innerHTML = '<div class="nb-output-content"></div>';
        const content = output.querySelector<HTMLElement>('[data-nb-output-content]');
        if (content) for (const event of visibleKernelEvents(task.events)) renderRuntimeEvent(content, event);
      }
    }
    const unsubscribe = notebookExecutionCenter.subscribe(task.id, (current, event) => {
      if (event) {
        if (event.kind === 'display' || event.kind === 'result') updateVariables([event]);
        const output = cellElement(cell.id)?.querySelector<HTMLElement>('[data-nb-output-content]');
        const visible = visibleKernelEvents([event]);
        if (output && visible.length) renderRuntimeEvent(output, visible[0]!);
      }
      if (current.outputs) {
        cell.outputs = current.outputs;
        cell.stale = cell.source !== current.source;
        cell.executionCount = replayed ? Math.max(cell.executionCount || 0, 1) : (cell.executionCount || 0) + 1;
        const count = cellElement(cell.id)?.querySelector<HTMLElement>('[data-nb-execution-count]');
        if (count) count.textContent = '[' + cell.executionCount + ']';
        updateVariables(current.events);
        refreshOutput(cell);
        options.persistOutputs?.(data);
        options.onCellChange?.(cell.id);
        markDirty();
        setCellStatus(cell.id, current.status === 'ok' ? (current.durationMs !== undefined ? (current.durationMs / 1000).toFixed(1) + 's' : 'Done') : current.status, current.status === 'ok' ? 'ok' : 'error');
        if (current.status === 'error' || current.status === 'failed') options.toast(current.error || 'Cell failed. See the output below the cell.', 'error');
        subscriptions.get(cell.id)?.();
        subscriptions.delete(cell.id);
        running.delete(cell.id); syncRunAllButton();
        const pending = taskWaits.get(cell.id);
        taskWaits.delete(cell.id);
        pending?.resolve();
        if (!disposed && mode !== 'stay') {
          const index = data.cells.findIndex(item => item.id === cell.id);
          if (mode === 'insert') insertCell(index + 1, 'code');
          else if (data.cells[index + 1]) focusCell(data.cells[index + 1]!.id, true);
          else insertCell(index + 1, 'code');
        }
        return;
      }
      setCellStatus(cell.id, current.status === 'disconnected' ? 'Reconnecting…' : current.status, current.status === 'ok' ? 'ok' : current.status === 'failed' || current.status === 'error' ? 'error' : 'running');
    });
    if (subscriptions.has(cell.id)) subscriptions.set(cell.id, unsubscribe);
    else unsubscribe();
    return promise;
  };

  const runCell = async (cell: NotebookEditorCell, mode: NotebookRunMode = 'stay'): Promise<void> => {
    if (disposed || cell.kind !== 'code' || cell.executable === false || running.has(cell.id)) return;
    const existing = notebookExecutionCenter.getForCell(options.scope, cell.id);
    if (existing && ['queued', 'running', 'disconnected'].includes(existing.status)) {
      await attachTask(cell, existing, mode);
      return;
    }
    const manager = options.getKernelManager();
    if (!manager) { options.toast('Kernel runtime is not available.', 'error'); return; }
    const kernel = cellKernel(data, kernels, cell);
    if (!kernel) { options.toast('Install and enable a Python, Octave or C++ kernel extension first.', 'info'); return; }
    if (cell.kernelId !== kernel.id) { cell.kernelId = kernel.id; markDirty(); }
    cell.outputs = [];
    cell.stale = false;
    refreshOutput(cell);
    const task = notebookExecutionCenter.start({
      cellId: cell.id,
      notebookTitle: options.title,
      scope: options.scope,
      kernel,
      source: cell.source,
      variables: data.variables || {},
      manager,
      request: options.request,
    });
    await attachTask(cell, task, mode);
  };

  const stopCell = async (id: string): Promise<void> => {
    const task = running.get(id) || notebookExecutionCenter.getForCell(options.scope, id);
    if (task) await notebookExecutionCenter.cancel(task.id);
  };
  const stopAll = async (): Promise<void> => {
    executionGeneration += 1;
    for (const task of running.values()) await notebookExecutionCenter.cancel(task.id);
  };
  const runAll = async (): Promise<void> => {
    if (runAllActive || disposed) return;
    if (!kernels.length) { options.onManageKernels?.(); return; }
    runAllActive = true; syncRunAllButton();
    initializeVariables(true);
    const generation = executionGeneration;
    try {
      for (const cell of data.cells) {
        if (disposed || generation !== executionGeneration) break;
        if (cell.kind === 'code' && cell.executable !== false) await runCell(cell);
      }
    } finally {
      runAllActive = false; syncRunAllButton();
    }
  };
  const restartKernels = async (): Promise<void> => {
    const manager = options.getKernelManager();
    if (!manager) return;
    await stopAll();
    const ids = new Set(data.cells.filter(cell => cell.kind === 'code').map(cell => cellKernel(data, kernels, cell)?.id).filter((id): id is string => Boolean(id)));
    try {
      for (const id of ids) await manager.restart(id, options.scope);
      options.toast('Kernels restarted. Shared variables will be restored on the next run.', 'success');
    } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
  };

  const commitMarkdown = (view: HTMLElement): void => {
    const id = view.dataset.nbMarkdownView || '';
    if (!markdownRevisions.get(id)) return;
    const cell = data.cells.find(item => item.id === id && item.kind === 'markdown');
    if (!cell) return;
    const source = view.querySelector('[data-nb-generated-placeholder]') ? '' : htmlToMarkdown(view).trim();
    if (source === cell.source) return;
    cell.source = source;
    touchMarkdown(id);
    markDirty();
  };
  const insertNoteBlock = (): void => {
    const selection = window.getSelection();
    const anchor = selection?.anchorNode;
    const anchorElement = anchor?.nodeType === Node.ELEMENT_NODE ? anchor as Element : anchor?.parentElement || null;
    let view = anchorElement?.closest<HTMLElement>('[data-nb-markdown-view]') || null;
    if (!view) view = cellElement(activeCellId)?.querySelector<HTMLElement>('[data-nb-markdown-view]') || null;
    if (!view) { insertCell(data.cells.length, 'markdown', ':::note\n\n:::\n'); return; }
    if (view.querySelector('[data-nb-generated-placeholder]')) view.innerHTML = '';
    const language = (document.documentElement.lang || '').toLowerCase().startsWith('zh') ? 'zh' : 'en';
    const details = createNoteBlock(document, language);
    let block: HTMLElement | null = anchorElement && view.contains(anchorElement) ? anchorElement as HTMLElement : null;
    while (block && block.parentElement !== view) block = block.parentElement;
    if (block && block.parentElement === view) block.after(details); else view.appendChild(details);
    view.dispatchEvent(new Event('input', { bubbles: true }));
    const id = view.dataset.nbMarkdownView || '';
    touchMarkdown(id);
    commitMarkdown(view);
    view.focus({ preventScroll: true });
    const paragraph = details.querySelector<HTMLElement>('.hc-note-body p') || details.querySelector<HTMLElement>('.hc-note-body');
    if (paragraph) {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      range.collapse(true);
      const current = window.getSelection();
      current?.removeAllRanges();
      current?.addRange(range);
    }
    details.scrollIntoView({ block: 'nearest' });
  };
  const insertCell = (index: number, kind: 'code' | 'markdown', source = '', language?: ComputationLanguage): void => {
    const kernel = language ? kernelForLanguage(kernels, language) : defaultKernel(kernels, data.defaultKernelId);
    const cell: NotebookEditorCell = {
      id: genId('nbcell'), kind, source,
      ...(kind === 'code' ? { executable: true, outputs: [], ...(kernel ? { kernelId: kernel.id, language: kernel.language } : {}) } : {}),
    };
    syncMarkdownSources();
    pushUndo();
    data.cells.splice(Math.max(0, Math.min(data.cells.length, index)), 0, cell);
    activeCellId = cell.id;
    selectedCellIds.clear();
    selectedCellIds.add(cell.id);
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    commandMode = false;
    markDirty();
    renderCells();
    if (kind === 'code') focusCell(cell.id, true);
    else requestAnimationFrame(() => focusNotebookMarkdownAtEnd(cellElement(activeCellId)?.querySelector<HTMLElement>('[data-nb-markdown-view]')));
  };
  const moveCell = (id: string, delta: number): void => {
    const index = data.cells.findIndex(cell => cell.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= data.cells.length) return;
    syncMarkdownSources();
    pushUndo();
    const [cell] = data.cells.splice(index, 1);
    if (cell) data.cells.splice(target, 0, cell);
    activeCellId = id;
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    markDirty();
    renderCells();
    cellElement(activeCellId)?.scrollIntoView({ block: 'nearest' });
  };
  const moveCellTo = (id: string, target: number): void => {
    const index = data.cells.findIndex(cell => cell.id === id);
    if (index < 0 || index === target || target < 0 || target >= data.cells.length) return;
    syncMarkdownSources();
    pushUndo();
    const [cell] = data.cells.splice(index, 1);
    if (cell) data.cells.splice(target, 0, cell);
    activeCellId = id;
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    markDirty();
    renderCells();
    cellElement(activeCellId)?.scrollIntoView({ block: 'nearest' });
  };
  const moveCodeToMarkdown = (codeId: string, markdownId: string, blockIndex: number, renderedCount: number): void => {
    if (!data.cells.some(cell => cell.id === codeId && cell.kind === 'code') || !data.cells.some(cell => cell.id === markdownId && cell.kind === 'markdown')) return;
    pushUndo();
    const result = moveCodeCellToMarkdown(data, codeId, markdownId, blockIndex, renderedCount, () => genId('nbcell'));
    if (!result.moved) return;
    if (result.markdownChanged) markdownRevisions.set(markdownId, 0);
    activeCellId = codeId; selectedCellIds.clear(); selectedCellIds.add(codeId); commandMode = true; changeCellId = '';
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    markAffected(data.cells.filter(cell => cell.kind === 'code').map(cell => cell.id));
    markDirty(); renderCells(); focusCell(codeId);
    if (result.fallback) options.toast('This Markdown block could not be split safely. The code was placed next to the whole block.', 'info');
  };
  const deleteCells = (ids: string[]): void => {
    const removed = new Set(ids.filter(id => data.cells.some(cell => cell.id === id)));
    if (!removed.size) return;
    syncMarkdownSources();
    pushUndo();
    for (const id of removed) {
      if (running.has(id)) void stopCell(id);
      subscriptions.get(id)?.();
      subscriptions.delete(id);
      running.delete(id);
      const pending = taskWaits.get(id);
      taskWaits.delete(id);
      pending?.resolve();
    }
    syncRunAllButton(); const firstIndex = data.cells.findIndex(cell => removed.has(cell.id));
    data.cells = data.cells.filter(cell => !removed.has(cell.id));
    for (const id of removed) {
      selectedCellIds.delete(id);
      options.onCellChange?.(id);
    }
    if (removed.has(activeCellId)) activeCellId = data.cells[Math.min(Math.max(0, firstIndex), data.cells.length - 1)]?.id || '';
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    if (!selectedCellIds.size && activeCellId) selectedCellIds.add(activeCellId);
    commandMode = true;
    markDirty();
    renderCells();
    syncSelection();
    if (activeCellId) cellElement(activeCellId)?.focus({ preventScroll: true });
  };
  const deleteCell = (id: string): void => { deleteCells([id]); };
  const runSelected = async (): Promise<void> => {
    const selected = data.cells.filter(cell => selectedCellIds.has(cell.id) && cell.kind === 'code' && cell.executable !== false);
    for (const cell of selected) await runCell(cell);
  };
  const runAffected = async (): Promise<void> => {
    const affected = data.cells.filter(cell => cell.kind === 'code' && cell.stale && cell.executable !== false);
    for (const cell of affected) await runCell(cell);
    const button = host.querySelector<HTMLButtonElement>('[data-nb-run-affected]');
    if (button) button.disabled = true;
  };
  const exportHtml = (): void => {
    syncMarkdownSources();
    void exportNotebookHtml(options.title, data, kernels, { includeOutputs: options.exportIncludeOutputs !== false }).catch(error => {
      if (!disposed) options.toast(error instanceof Error ? error.message : String(error), 'error');
    });
  };

  const renderCodeCell = (cell: NotebookEditorCell, index: number): string => renderNotebookCodeCell(data, kernels, cell, index, kernelChoices);
  const renderMarkdownCell = (cell: NotebookEditorCell, index: number): string => renderNotebookMarkdownCell(cell, index, data.cells.length);

  function bindMarkdown(view: HTMLElement, signal: AbortSignal): void {
    prepareNotebookMarkdown(view);
    const cell = data.cells.find(item => item.id === view.dataset.nbMarkdownView && item.kind === 'markdown');
    if (!cell) return;
    view.querySelectorAll<HTMLInputElement>('input[type="checkbox"]').forEach(input => { input.disabled = false; });
    view.addEventListener('focus', () => {
      activeCellId = cell.id;
      selectedCellIds.clear();
      selectedCellIds.add(cell.id);
      if (changeCellId !== cell.id) changeCellId = '';
      syncSelection();
      if (view.querySelector('[data-nb-generated-placeholder]')) view.innerHTML = '';
    }, { signal });
    view.addEventListener('input', event => { if ((event.target as Element | null)?.closest('.nb-figure-runtime')) return; beginCellChange(cell.id); touchMarkdown(cell.id); markDirty(); }, { signal });
    view.addEventListener('paste', event => {
      const html = event.clipboardData?.getData('text/html');
      if (!html) return;
      event.preventDefault();
      touchMarkdown(cell.id);
      markDirty();
      document.execCommand('insertHTML', false, sanitizeMarkdownHtml(html));
    }, { signal });
    view.addEventListener('change', event => {
      if ((event.target as Element | null)?.matches('input[type="checkbox"]')) { touchMarkdown(cell.id); markDirty(); }
    }, { signal });
    let pointerInsideView = false;
    view.addEventListener('pointerdown', () => { pointerInsideView = true; setTimeout(() => { pointerInsideView = false; }, 0); }, { signal });
    view.addEventListener('blur', event => {
      changeCellId = '';
      normalizeNotebookMarkdownShorthand(view);
      commitMarkdown(view);
      if (pointerInsideView) return;
      const nextFocus = (event.relatedTarget as Node | null) || document.activeElement;
      if (nextFocus && view.contains(nextFocus)) return;
      if (!view.isConnected) return;
      view.innerHTML = renderNotebookMarkdownPreview(cell.source);
      prepareNotebookMarkdown(view);
      const section = view.closest<HTMLElement>('[data-nb-cell]');
      if (section) section.dataset.nbRenderedSource = cell.source;
    }, { signal });
    view.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); view.blur(); focusCell(cell.id); }
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); view.blur(); }
    }, { signal });
    view.addEventListener('click', event => {
      const anchor = (event.target as Element | null)?.closest('a');
      if (anchor && !event.ctrlKey && !event.metaKey) event.preventDefault();
    }, { signal });
  }

  function renderCells(forceMarkdown = false): void {
    if (disposed) return;
    if (!cellsAbort) cellsAbort = new AbortController();
    const signal = cellsAbort.signal;
    const desired = new Set(data.cells.map(cell => cell.id));
    const existing = new Map<string, HTMLElement>();
    for (const child of Array.from(cellsHost.children)) {
      if (!(child instanceof HTMLElement) || !child.dataset.nbCell) continue;
      const id = child.dataset.nbCell;
      existing.set(id, child);
      if (!desired.has(id)) {
        editors.get(id)?.destroy();
        editors.delete(id);
        child.remove();
      }
    }
    data.cells.forEach((cell, index) => {
      let section = existing.get(cell.id);
      if (!section) {
        const template = document.createElement('template');
        template.innerHTML = (cell.kind === 'code' ? renderCodeCell(cell, index) : renderMarkdownCell(cell, index)).trim();
        section = template.content.firstElementChild as HTMLElement;
      } else {
        section.className = cell.kind === 'code'
          ? 'nb-cell nb-code' + (cell.stale ? ' nb-code-stale' : '') + (cell.hideCode ? ' nb-code-hidden' : '') + (cell.hideOutput ? ' nb-output-hidden' : '') + (running.has(cell.id) ? ' nb-cell-running' : '')
          : 'nb-cell nb-markdown';
        section.querySelectorAll<HTMLButtonElement>('[data-nb-up]').forEach(button => { button.disabled = index === 0; });
        section.querySelectorAll<HTMLButtonElement>('[data-nb-down]').forEach(button => { button.disabled = index === data.cells.length - 1; });
        if (cell.kind === 'code') {
          const select = section.querySelector<HTMLSelectElement>('[data-nb-cell-kernel]');
          if (select) { select.innerHTML = renderNotebookKernelOptions(kernelChoices, cell.kernelId || cellKernel(data, kernels, cell)?.id); select.value = cell.kernelId || cellKernel(data, kernels, cell)?.id || ''; }
          const count = section.querySelector<HTMLElement>('[data-nb-execution-count]');
          if (count) count.textContent = '[' + (cell.executionCount || ' ') + ']';
          const toggle = section.querySelector<HTMLElement>('[data-nb-toggle-code]');
          if (toggle) {
            toggle.classList.toggle('is-collapsed', cell.hideCode === true);
            toggle.setAttribute('aria-expanded', String(!cell.hideCode));
            toggle.setAttribute('aria-label', cell.hideCode ? 'Expand code' : 'Collapse code');
          }
          const wrapButton = section.querySelector<HTMLElement>('[data-nb-wrap-code]');
          if (wrapButton) syncWrapButton(wrapButton, readWrapPreference(wrapStorageKey('notebook-cell', cell.id), true), getLanguage());
        } else if (forceMarkdown || section.dataset.nbRenderedSource !== cell.source) {
          const view = section.querySelector<HTMLElement>('[data-nb-markdown-view]');
          if (view) {
            view.innerHTML = renderNotebookMarkdownPreview(cell.source);
            prepareNotebookMarkdown(view);
          }
          section.dataset.nbRenderedSource = cell.source;
        }
      }
      const reference = cellsHost.children[index] || null;
      if (reference !== section) cellsHost.insertBefore(section, reference);
      if (cell.kind === 'markdown') {
        if (!section.querySelector('[data-nb-markdown-view]')?.hasAttribute('data-nb-bound')) {
          const view = section.querySelector<HTMLElement>('[data-nb-markdown-view]');
          if (view) { view.dataset.nbBound = 'true'; bindMarkdown(view, signal); }
        }
        return;
      }
      let editor = editors.get(cell.id);
      if (!editor) {
        const container = section.querySelector<HTMLElement>('[data-nb-code]');
        if (!container) return;
        const kernel = cellKernel(data, kernels, cell);
        const wrapCompartment = new Compartment();
        wrapCompartments.set(cell.id, wrapCompartment);
        editor = mountNotebookCodeEditor({
          parent: container, source: cell.source, language: kernel?.language || cell.language || 'text', readOnly: cell.executable === false,
          wordWrap: readWrapPreference(wrapStorageKey('notebook-cell', cell.id), true), wrapCompartment,
          onChange: source => {
            if (syncingEditor) return;
            beginCellChange(cell.id);
            cell.source = source;
            markAffected([cell.id]);
            markDirty();
          },
          onRun: mode => { void runCell(cell, mode); }, onEscape: () => focusCell(cell.id), onRunAll: () => { void runAll(); },
          onFocus: () => {
            activeCellId = cell.id;
            selectedCellIds.clear();
            selectedCellIds.add(cell.id);
            if (changeCellId !== cell.id) changeCellId = '';
            syncSelection();
          },
          onBlur: () => { changeCellId = ''; },
          complete: async (source, position) => {
            const manager = options.getKernelManager();
            if (!manager || !kernel?.features?.includes('complete')) return null;
            try { return await manager.complete(kernel.id, options.scope, source, position, data.variables || {}); } catch { return null; }
          },
          inspect: async (source, position) => {
            const manager = options.getKernelManager();
            if (!manager || !kernel?.features?.includes('inspect')) return null;
            try { return await manager.inspect(kernel.id, options.scope, source, position, data.variables || {}); } catch { return null; }
          },
        });
        editors.set(cell.id, editor);
      }
      if (editor.state.doc.toString() !== cell.source) {
        syncingEditor = true;
        try {
          editor.dispatch({
            changes: { from: 0, to: editor.state.doc.length, insert: cell.source },
            annotations: Transaction.addToHistory.of(false),
          });
        } finally {
          syncingEditor = false;
        }
      }
      refreshOutput(cell);
      const existingTask = notebookExecutionCenter.getForCell(options.scope, cell.id);
      const activeTask = Boolean(existingTask && ['queued', 'running', 'disconnected'].includes(existingTask.status));
      if (existingTask && (activeTask || (existingTask.outputs && !consumedTaskIds.has(existingTask.id)))) void attachTask(cell, existingTask);
    });
    if (!selectedCellIds.size && activeCellId) selectedCellIds.add(activeCellId);
    syncSelection(); void hydrateNotebookFigures(cellsHost);
  }

  cellsHost.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.dataset.nbWrapCode) {
      const id = button.dataset.nbWrapCode;
      const key = wrapStorageKey('notebook-cell', id);
      const wrapped = !readWrapPreference(key, true);
      writeWrapPreference(key, wrapped);
      const compartment = wrapCompartments.get(id);
      const editor = editors.get(id);
      if (compartment && editor) editor.dispatch({ effects: compartment.reconfigure(wrapped ? EditorView.lineWrapping : []) });
      syncWrapButton(button, wrapped, getLanguage());
    } else if (button.dataset.nbRun) {
      const cell = data.cells.find(item => item.id === button.dataset.nbRun);
      if (cell) void runCell(cell);
    } else if (button.dataset.nbAddCanvas) options.onAddToCanvas?.(button.dataset.nbAddCanvas);
    else if (button.dataset.nbDelete) deleteCell(button.dataset.nbDelete);
    else if (button.dataset.nbUp) moveCell(button.dataset.nbUp, -1);
    else if (button.dataset.nbDown) moveCell(button.dataset.nbDown, 1);
    else if (button.dataset.nbInsertCode) insertCell(data.cells.findIndex(cell => cell.id === button.dataset.nbInsertCode) + 1, 'code');
    else if (button.dataset.nbToggleCode || button.dataset.nbToggleOutput) {
      const id = button.dataset.nbToggleCode || button.dataset.nbToggleOutput || '';
      const cell = data.cells.find(item => item.id === id);
      if (cell) {
        pushUndo();
        if (button.dataset.nbToggleCode) cell.hideCode = !cell.hideCode;
        else cell.hideOutput = !cell.hideOutput;
        markDirty();
        renderCells();
      }
    }
    else if (button.dataset.nbClear) {
      const cell = data.cells.find(item => item.id === button.dataset.nbClear);
      if (cell) {
        cell.outputs = [];
        cell.stale = false;
        const task = notebookExecutionCenter.getForCell(options.scope, cell.id);
        if (task && !['queued', 'running', 'disconnected'].includes(task.status)) task.outputs = undefined;
        refreshOutput(cell);
        markDirty();
        options.persistOutputs?.(data);
        options.onCellChange?.(cell.id);
      }
    }
  });
  cellsHost.addEventListener('change', event => {
    const select = (event.target as Element | null)?.closest<HTMLSelectElement>('[data-nb-cell-kernel]');
    if (!select) return;
    const cell = data.cells.find(item => item.id === select.dataset.nbCellKernel);
    if (select.value === MANAGE_NOTEBOOK_KERNELS) {
      select.value = cell?.kernelId || (cell ? cellKernel(data, kernels, cell)?.id : '') || '';
      options.onManageKernels?.();
      return;
    }
    const kernel = kernels.find(item => item.id === select.value);
    if (!cell || !kernel) return;
    pushUndo();
    cell.kernelId = kernel.id;
    cell.language = kernel.language;
    if (cell.outputs?.length) cell.stale = true;
    editors.get(cell.id)?.destroy();
    editors.delete(cell.id);
    markDirty();
    renderCells();
    requestAnimationFrame(() => editors.get(cell.id)?.focus());
  });
  cellsHost.addEventListener('pointerdown', event => {
    if (event.button === 2) { const section = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-cell]'); if (section && !selectedCellIds.has(section.dataset.nbCell || '')) selectCell(section.dataset.nbCell || ''); contextSelectionIds = new Set(selectedCellIds); } if ((event.target as Element | null)?.closest('.cm-content, .nb-markdown-body, [contenteditable="true"]')) commandMode = false;
  });
  cellsHost.addEventListener('focusin', event => {
    if ((event.target as Element | null)?.closest('.cm-content, .nb-markdown-body, [contenteditable="true"]')) commandMode = false;
  });
  cellsHost.addEventListener('click', event => {
    if ((event.target as Element | null)?.closest('button, select, input, textarea, a, .cm-content, .nb-markdown-body, [contenteditable="true"]')) return;
    const section = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-cell]');
    if (!section) return;
    selectCell(section.dataset.nbCell || '', event.ctrlKey || event.metaKey ? 'additive' : event.shiftKey ? 'range' : 'single');
  });
  cellsHost.addEventListener('contextmenu', event => { const section = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-cell]'); if (!section || !options.source) return; event.preventDefault(); const id = section.dataset.nbCell || ''; if (!selectedCellIds.has(id)) selectCell(id); syncMarkdownSources(); try { const target = notebookContextTarget(data, options.source, options.source.document || null, options.source.activePage || null, options.source.windowSessionId || 'session_...', [...contextSelectionIds]); showContextCopyMenu(event.clientX, event.clientY, target, text => { void navigator.clipboard?.writeText(text).then(() => options.toast('CLI command copied', 'success')).catch(() => options.toast('Could not access the clipboard', 'error')); }, options.source.workspace, () => deleteCells([...contextSelectionIds])); } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); } });
  const disposeCellDragAndDrop = installNotebookCellDragAndDrop(cellsHost, {
    cell: id => data.cells.find(cell => cell.id === id),
    cellIndex: id => data.cells.findIndex(cell => cell.id === id),
    syncMarkdown: () => { syncMarkdownSources(); },
    moveCellTo,
    moveCodeToMarkdown,
  });
  const insertFigure = (kind: NotebookFigureInsertKind, targetCellId = activeCellId, blockIndex?: number): void => { void insertNotebookFigureBlock(kind, { source: options.source, targetCellId, blockIndex, request: options.request, toast: options.toast }).catch(error => options.toast(error instanceof Error ? error.message : String(error), 'error')); }; const disposeBlockInserter = installNotebookBlockInserter(cellsHost, { kernels, insertFigure, insertCode: (markdownId, blockIndex, renderedCount, kernel) => {
    syncMarkdownSources(); pushUndo();
    const inserted = insertNotebookCodeInMarkdown(data, markdownId, blockIndex, renderedCount, kernel, () => genId('nbcell'));
    if (!inserted) return;
    activeCellId = inserted.codeId; selectedCellIds.clear(); selectedCellIds.add(inserted.codeId); commandMode = true; changeCellId = '';
    activeCellId = mergeNotebookMarkdownSegments(data, activeCellId, selectedCellIds, markdownRevisions);
    markAffected(data.cells.filter(cell => cell.kind === 'code').map(cell => cell.id)); markDirty(); renderCells();
    requestAnimationFrame(() => editors.get(inserted.codeId)?.focus());
  } });
  cellsHost.addEventListener('keydown', event => {
    const section = (event.target as Element | null)?.closest<HTMLElement>('[data-nb-cell]');
    const commandFocus = commandMode || (section && document.activeElement === section);
    if (!commandFocus) {
      if (event.key === 'Escape') {
        event.preventDefault();
        focusCell(activeCellId || section?.dataset.nbCell || '');
      }
      return;
    }
    const index = data.cells.findIndex(cell => cell.id === activeCellId);
    const key = event.key.toLowerCase();
    if (key === 'arrowdown' || key === 'arrowup') {
      event.preventDefault();
      const direction = key === 'arrowdown' ? 1 : -1;
      if (event.ctrlKey || event.metaKey) moveCell(activeCellId, direction);
      else {
        const next = data.cells[index + direction];
        if (next) focusCell(next.id);
      }
    } else if (key === 'enter') {
      event.preventDefault();
      focusCell(activeCellId, true);
    } else if (key === 'a' || key === 'b') {
      event.preventDefault();
      insertCell(index + (key === 'a' ? 0 : 1), 'code');
    } else if (key === 'z') {
      event.preventDefault();
      undo();
    } else if (key === 'delete' || key === 'backspace') {
      event.preventDefault();
      deleteCells([...selectedCellIds]);
    } else if (key === 'd') {
      event.preventDefault();
      if (deleteChord) {
        deleteChord = false;
        deleteCells([...selectedCellIds]);
      } else {
        deleteChord = true;
        setTimeout(() => { deleteChord = false; }, 700);
      }
    }
  });
  host.querySelector('[data-nb-runall]')?.addEventListener('click', () => { if (hasActiveExecution()) void stopAll(); else void runAll(); }); host.querySelector('[data-nb-agent]')?.addEventListener('click', () => openNotebookAgent(options.source, data.cells, selectedCellIds, options.toast)); const disposeRunOptions = installNotebookRunOptions({ host, getActiveCellId: () => activeCellId, getCells: () => data.cells, runSelected, runAffected, runAll, restartKernels, runCell });
  // Start the first code cell's kernel while the Notebook is being read. The
  // first Run then skips the ~0.8 s cold Python startup; the manager dedupes
  // the ensure request if the user clicks Run immediately.
  const prewarmKernel = (): void => {
    if (disposed) return;
    const cell = data.cells.find(item => item.kind === 'code' && item.executable !== false);
    if (!cell) return;
    const manager = options.getKernelManager();
    if (!manager) return;
    const kernel = kernels.find(item => item.id === cell.kernelId)
      || kernels.find(item => item.language === cell.language || item.id === cell.language || (item.defaultFor || []).includes(cell.language || ''))
      || kernels.find(item => item.id === data.defaultKernelId)
      || kernels[0];
    if (kernel) void manager.ensure(kernel.id, options.scope).catch(() => undefined);
  };
  prewarmTimer = setTimeout(prewarmKernel, 250);
  host.querySelector('[data-nb-restart]')?.addEventListener('click', () => { void restartKernels(); });
  host.querySelector('[data-nb-export]')?.addEventListener('click', exportHtml);
  host.querySelector('[data-nb-add-code]')?.addEventListener('click', () => insertCell(data.cells.length, 'code'));
  host.querySelector('[data-nb-add-md]')?.addEventListener('click', () => insertCell(data.cells.length, 'markdown'));
  host.querySelector('[data-nb-add-note]')?.addEventListener('click', insertNoteBlock);
  const exportVariables = (): void => {
    const url = URL.createObjectURL(new Blob([serializeVariablesJson(data.initialVariables || {})], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = options.title.replace(/\.hnb\.md$/iu, '').replace(/[\\/:*?"<>|]+/g, '-') + '-variables.json';
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  variablePanel.addEventListener('change', async event => {
    const input = event.target as HTMLInputElement;
    if (!input.matches('[data-nb-variable-file]')) return;
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = file.name.toLowerCase().endsWith('.csv') ? parseVariablesCsv(text) : parseVariablesJson(text);
      pushUndo();
      data.initialVariables = { ...(data.initialVariables || {}), ...imported };
      markAffected([], Object.keys(imported));
      markDirty();
      renderVariables();
      options.toast('Imported ' + Object.keys(imported).length + ' initial values.', 'success');
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
    } finally {
      input.value = '';
    }
  });
  host.querySelector('[data-nb-tasks]')?.addEventListener('click', () => {
    taskPanelOpen = !taskPanelOpen;
    taskPanel.classList.toggle('hidden', !taskPanelOpen);
    host.querySelector('[data-nb-tasks]')?.setAttribute('aria-expanded', String(taskPanelOpen));
    renderTaskPanel();
  });
  taskPanel.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.dataset.nbTaskStop) void notebookExecutionCenter.cancel(button.dataset.nbTaskStop).then(renderTaskPanel);
    else if (button.dataset.nbTaskCell) focusCell(button.dataset.nbTaskCell, true);
    else if (button.hasAttribute('data-nb-clear-tasks')) { notebookExecutionCenter.clearCompleted(); renderTaskPanel(); }
  });
  const taskRefreshTimer = setInterval(() => { if (taskPanelOpen) renderTaskPanel(); }, 1000);
  variablePanel.addEventListener('click', event => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.hasAttribute('data-nb-variable-initialize')) { initializeVariables(); return; }
    if (!data.initialVariables) return;
    if (button.hasAttribute('data-nb-variable-import')) variablePanel.querySelector<HTMLInputElement>('[data-nb-variable-file]')?.click();
    else if (button.hasAttribute('data-nb-variable-export')) exportVariables();
    else if (button.dataset.nbVariableDelete) {
      const name = button.dataset.nbVariableDelete;
      pushUndo();
      delete data.initialVariables[name];
      markAffected([], [name]);
      markDirty();
      renderVariables();
    } else if (button.hasAttribute('data-nb-variable-add')) {
      const name = variablePanel.querySelector<HTMLInputElement>('[data-nb-new-name]')!;
      const value = variablePanel.querySelector<HTMLInputElement>('[data-nb-new-value]')!;
      try {
        const variableName = name.value.trim();
        pushUndo();
        data.initialVariables[variableName] = parseNotebookVariable(name.value, value.value);
        markAffected([], [variableName]);
        markDirty();
        renderVariables();
        variablePanel.querySelector<HTMLInputElement>('[data-nb-new-name]')?.focus();
      } catch (error) { options.toast(error instanceof Error ? error.message : String(error), 'error'); }
    }
  });
  variablePanel.addEventListener('change', event => {
    const input = event.target as HTMLInputElement;
    const row = input.closest<HTMLElement>('[data-nb-variable-row]');
    if (!row || !data.initialVariables) return;
    const oldName = row.dataset.nbVariableRow || '';
    const nameInput = row.querySelector<HTMLInputElement>('[data-nb-variable-name]')!;
    const valueInput = row.querySelector<HTMLInputElement>('[data-nb-variable-value]');
    if (!valueInput) return;
    try {
      const next: NotebookVariableValue = parseNotebookVariable(nameInput.value, valueInput.value);
      const name = nameInput.value.trim();
      pushUndo();
      if (name !== oldName) delete data.initialVariables[oldName];
      data.initialVariables[name] = next;
      markAffected([], [oldName, name]);
      markDirty();
      renderVariables();
    } catch (error) {
      options.toast(error instanceof Error ? error.message : String(error), 'error');
      renderVariables();
    }
  });
  const disposeRichEditing = installNotebookRichEditing({
    root: cellsHost,
    request: options.request,
    getVariables: () => ({ ...(data.initialVariables || {}), ...(data.variables || {}) }),
    getKernelLanguage: () => computationLanguage(defaultKernel(kernels, data.defaultKernelId)),
    insertCalculation: (source, markdownId) => {
      const index = data.cells.findIndex(cell => cell.id === markdownId);
      insertCell(index < 0 ? data.cells.length : index + 1, 'code', source, computationLanguage(defaultKernel(kernels, data.defaultKernelId)));
    },
    commit: view => {
      touchMarkdown(view.dataset.nbMarkdownView || '');
      commitMarkdown(view);
    },
    onOutputResize: (cellId, outputId, width) => {
      const cell = data.cells.find(item => item.id === cellId);
      const output = cell?.outputs?.find(item => item.id === outputId);
      if (!cell || !output || (output.kind !== 'image' && output.kind !== 'video')) return;
      output.width = Math.max(40, Math.round(width));
      delete output.height;
      markDirty();
      options.persistOutputs?.(data);
      options.onCellChange?.(cellId);
    },
    openVariable: name => {
      variableDock.open();
      const row = variablePanel.querySelector<HTMLElement>('[data-nb-variable-row="' + CSS.escape(name) + '"]');
      row?.scrollIntoView({ block: 'nearest' });
      const input = row?.querySelector<HTMLInputElement>('[data-nb-variable-value]');
      input?.focus();
      input?.select();
    },
    toast: options.toast,
  });
  const disposeNoteInteractions = installNoteInteractions(document, {
    onChange: details => {
      const view = details.closest<HTMLElement>('[data-nb-markdown-view]');
      if (!view) return;
      touchMarkdown(view.dataset.nbMarkdownView || '');
      commitMarkdown(view);
    },
  });
  const onWindowMessage = (event: MessageEvent): void => {
    if (!event.data || event.data.hcOutputResize !== 1 || typeof event.data.height !== 'number') return;
    host.querySelectorAll<HTMLIFrameElement>('.exec-out-html').forEach(frame => {
      if (frame.contentWindow === event.source) frame.style.height = Math.max(80, Math.min(900, event.data.height + 8)) + 'px';
    });
  };
  window.addEventListener('message', onWindowMessage);
  const onDocumentKeydown = (event: KeyboardEvent): void => {
    const target = event.target as Element | null;
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.defaultPrevented && host.isConnected && host.getClientRects().length && !document.querySelector('#modalRoot .modal, .nb-inline-popover')) { event.preventDefault(); void runAll(); return; }
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (target?.closest('.nb-cells, .nb-inline-popover, #modalRoot .modal') || document.querySelector('#modalRoot .modal, .nb-inline-popover')) return;
    focusCell(activeCellId); event.preventDefault();
  };
  document.addEventListener('keydown', onDocumentKeydown);
  const onExtensionsChanged = (): void => {
    kernels.splice(0, kernels.length, ...(options.getKernels?.() || options.kernels));
    kernelChoices.splice(0, kernelChoices.length, ...(options.getKernelChoices?.() || kernels));
    if (!disposed) { renderCells(); syncRunAllButton(); }
  };
  window.addEventListener('hcanvas:extensions-changed', onExtensionsChanged);
  renderVariables(); renderCells(); syncRunAllButton();
  const outline = installNotebookOutline(host, cellsHost); const disposeTyping = installNotebookTyping(cellsHost, options.scope.key, kernels, insertFigure);
  const rememberedScroll = notebookScrollMemory.get(scrollKey);
  if (!options.initialFocusCellId && rememberedScroll && rememberedScroll > 0) {
    const scroller = host.querySelector<HTMLElement>('.notebook-view');
    if (scroller) {
      const applyScroll = (): void => { if (!disposed) scroller.scrollTop = rememberedScroll; };
      applyScroll();
      requestAnimationFrame(() => { applyScroll(); requestAnimationFrame(applyScroll); });
    }
  }
  const disposeFigures = installNotebookFigures({ host, data, request: options.request, onInsert: detail => { if (disposed || !host.isConnected || !host.getClientRects().length || !sameFigureNotebook(detail.figure.notebook, options.source)) return null; syncMarkdownSources(); pushUndo(); const result = upsertNotebookFigure(data, detail.figure, detail.targetCellId, options.source, detail.blockIndex); markDirty(); renderCells(); return result; }, onDelete: figure => { if (disposed) return false; syncMarkdownSources(); const cell = data.cells.find(item => item.id === figure.notebookCellId) || data.cells.find(item => item.kind === 'markdown' && item.source.includes('data-figure-id="' + figure.id + '"')); if (!cell) return false; const source = removeNotebookFigureMarkdown(cell.source, figure.id); if (source === cell.source) return false; pushUndo(); cell.source = source; touchMarkdown(cell.id); markDirty(); renderCells(); return true; }, toast: options.toast });
  if (options.initialFocusCellId) requestAnimationFrame(() => { if (!disposed) focusCell(options.initialFocusCellId || ''); });

  return {
    flush,
    isDirty: () => editVersion !== savedVersion || [...markdownRevisions.values()].some(value => value > 0),
    runAll,
    setTitle,
    dispose() {
      if (disposed) return;
      const scroller = host.querySelector<HTMLElement>('.notebook-view');
      if (scroller && scroller.scrollTop > 0) notebookScrollMemory.set(scrollKey, scroller.scrollTop);
      else notebookScrollMemory.delete(scrollKey);
      host.querySelectorAll<HTMLElement>('[data-nb-markdown-view]').forEach(commitMarkdown);
      if (saveTimer) clearTimeout(saveTimer);
      const pendingSave = flush();
      disposed = true;
      if (prewarmTimer) { clearTimeout(prewarmTimer); prewarmTimer = undefined; }
      cellsAbort?.abort();
      disposeRichEditing();
      disposeNoteInteractions();
      disposeCellDragAndDrop();
      disposeBlockInserter(); outline.dispose(); disposeTyping(); disposeFigures(); disposeRunOptions();
      window.removeEventListener('message', onWindowMessage);
      window.removeEventListener('hcanvas:extensions-changed', onExtensionsChanged);
      document.removeEventListener('keydown', onDocumentKeydown);
      for (const editor of editors.values()) editor.destroy();
      editors.clear();
      clearInterval(taskRefreshTimer);
      for (const unsubscribe of subscriptions.values()) unsubscribe();
      subscriptions.clear();
      for (const pending of taskWaits.values()) pending.resolve();
      taskWaits.clear();
      running.clear();
      void pendingSave;
    },
  };
}
