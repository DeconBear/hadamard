import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HcDocument } from '../src/hcanvas/types.js';
import type { KernelExecutionHandle, KernelManager, KernelRequest } from '../src/hcanvas/client/kernelManager.js';
import { notebookExecutionCenter } from '../src/hcanvas/client/notebookExecutionCenter.js';
import { notebookScopeForSource, runNotebookReference } from '../src/hcanvas/client/notebookReferenceExecution.js';
import { findNotebookCachedOutputs, loadNotebookOutputCache } from '../src/hcanvas/client/notebookViewer.js';
import { createNotebookCellReference } from '../src/hcanvas/notebook/references.js';

function documentFixture(): HcDocument {
  return {
    schema: 'hadamard-canvas/1', id: 'doc_run', title: 'Run reference', revision: 4,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', proposals: [], history: [],
    pages: [{ id: 'page_run', name: 'Notebook', mode: 'extension', width: 1280, height: 720, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'cell_run', kind: 'code', source: 'print("run")', kernelId: 'python', executionCount: 2 }] } } }],
  };
}

function managerFixture(outputText: string): KernelManager {
  const execute = async () => ({
    sessionId: 'session_run', executionId: 'execution_run',
    onOutput: () => () => undefined,
    onStatus: () => () => undefined,
    done: Promise.resolve({ status: 'ok', outputs: [{ kind: 'stream', stream: 'stdout', text: outputText }], durationMs: 1 }),
    cancel: async () => undefined,
  } as KernelExecutionHandle);
  return { execute } as unknown as KernelManager;
}

afterEach(() => {
  notebookExecutionCenter.clearCompleted();
  vi.unstubAllGlobals();
});

describe('Notebook reference execution', () => {
  it('runs a native source cell and writes outputs into the page with its base revision', async () => {
    const doc = documentFixture();
    const applied: Array<{ baseRevision?: number; ops?: Array<Record<string, unknown>> }> = [];
    const request = (async (pathname: string, init?: RequestInit) => {
      if (pathname === '/api/docs/doc_run/apply') {
        applied.push(JSON.parse(String(init?.body || '{}')));
        return { ok: true };
      }
      if (pathname === '/api/docs/doc_run') return { doc };
      throw new Error('Unexpected request: ' + pathname);
    }) as KernelRequest;
    const reference = createNotebookCellReference({ kind: 'page', docId: 'doc_run', pageId: 'page_run' }, 'cell_run', 'output');
    const task = await runNotebookReference(reference, { request, getKernels: () => [{ id: 'python', language: 'python' }], getKernelManager: () => managerFixture('from canvas') });
    expect(task.status).toBe('ok');
    expect(applied[0]?.baseRevision).toBe(4);
    const patch = applied[0]?.ops?.[0]?.patch as { extension?: { data?: { cells?: Array<Record<string, unknown>> } } } | undefined;
    const cell = patch?.extension?.data?.cells?.[0];
    expect(cell?.executionCount).toBe(3);
    expect(cell?.outputs).toEqual([expect.objectContaining({ kind: 'stream', text: 'from canvas' })]);
  });

  it('stores file-source results in the stable output cache without rewriting unchanged variables', async () => {
    const values = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) || null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    });
    const content = '```python hc-cell=cell_file exec\nprint("file run")\n```\n';
    let writes = 0;
    const request = (async (pathname: string) => {
      if (pathname === '/api/files/write') { writes += 1; return {}; }
      if (pathname.startsWith('/api/files/read')) return { file: { content, hash: 'hash_1', mtime: 1 } };
      throw new Error('Unexpected request: ' + pathname);
    }) as KernelRequest;
    const reference = createNotebookCellReference({ kind: 'file', rootId: 'root_default', path: 'file.hnb.md' }, 'cell_file', 'output');
    await runNotebookReference(reference, { request, getKernels: () => [{ id: 'python', language: 'python' }], getKernelManager: () => managerFixture('cached from canvas') });
    const cached = findNotebookCachedOutputs(loadNotebookOutputCache('root_default', 'file.hnb.md'), 0, 'print("file run")', 'cell_file');
    expect(cached?.outputs).toEqual([expect.objectContaining({ kind: 'stream', text: 'cached from canvas' })]);
    expect(writes).toBe(0);
    expect(notebookScopeForSource(reference.source)).toEqual({ kind: 'file', key: 'root_default:file.hnb.md' });
  });
});
