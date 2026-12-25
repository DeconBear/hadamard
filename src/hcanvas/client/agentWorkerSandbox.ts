type WorkerMessage = {
  channel: 'hcanvas-agent';
  type: string;
  token: string;
  id?: number;
  code?: string;
  result?: unknown;
  error?: string;
  errorCode?: string;
  method?: string;
  args?: Record<string, unknown>;
};

function workerMain(token: string): void {
  const scope = globalThis as unknown as {
    postMessage(message: WorkerMessage): void;
    onmessage: ((event: MessageEvent<WorkerMessage>) => void) | null;
  };
  for (const name of ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'require', 'process', 'Buffer', 'Worker', 'SharedWorker', 'indexedDB', 'caches', 'WebTransport', 'RTCPeerConnection', 'BroadcastChannel', 'navigator']) {
    try { Object.defineProperty(globalThis, name, { value: undefined, configurable: false }); } catch { /* restricted global */ }
  }
  let sequence = 0;
  const pending = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>();
  const send = (method: string, args: Record<string, unknown> = {}): Promise<unknown> => new Promise((resolve, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve, reject });
    scope.postMessage({ channel: 'hcanvas-agent', type: 'rpc', token, id, method, args });
  });
  const refArgs = (ref: unknown, snapshotId?: string): Record<string, unknown> => typeof ref === 'string' ? { ref, snapshotId } : ref as Record<string, unknown>;
  const hc = {
    selection: {
      get: () => send('selection.get'),
    },
    notebook: {
      insertFigure: (input: Record<string, unknown>) => send('notebook.insertFigure', input),
    },
    ui: {
      tree: (options: Record<string, unknown> = {}) => send('tree', options),
      click: (ref: unknown, snapshotId?: string) => send('click', refArgs(ref, snapshotId)),
      fill: (ref: unknown, value: string, snapshotId?: string) => send('fill', { ...refArgs(ref, snapshotId), value }),
      press: (ref: unknown, key: string, modifiers: Record<string, unknown> = {}) => send('press', { ...refArgs(ref), key, ...modifiers }),
      waitFor: (options: Record<string, unknown>) => send('waitFor', options),
      openSettings: () => send('openSettings', {}),
    },
    find: (tree: { nodes?: Array<Record<string, unknown>> }, query: Record<string, unknown> = {}) => {
      const name = String(query.name || '').toLowerCase();
      return (tree.nodes || []).filter(node =>
        (!query.role || node.role === query.role)
        && (!name || String(node.name).toLowerCase().includes(name))
        && (!query.cellId || node.cellId === query.cellId)
        && (!query.pageId || node.pageId === query.pageId)
        && (!query.blockId || node.blockId === query.blockId)
        && (query.visible === undefined || node.visible === query.visible));
    },
  };
  const sanitize = (value: unknown): unknown => {
    try {
      const seen = new WeakSet<object>();
      const text = JSON.stringify(value, (_key, item: unknown) => {
        if (typeof item === 'bigint') return String(item);
        if (item && typeof item === 'object') {
          if (seen.has(item as object)) return '[Circular]';
          seen.add(item as object);
        }
        return item;
      });
      if (text === undefined) return null;
      if (text.length > 64_000) return { text: text.slice(0, 64_000), truncated: true };
      return JSON.parse(text) as unknown;
    } catch (error) { return { error: String(error) }; }
  };
  scope.onmessage = event => {
    const data = event.data;
    if (!data || data.token !== token) return;
    if (data.type === 'rpc-result') {
      const item = pending.get(data.id || 0);
      if (!item) return;
      pending.delete(data.id || 0);
      if (data.error) {
        const error = new Error(data.error) as Error & { errorCode?: string };
        if (data.errorCode) error.errorCode = data.errorCode;
        item.reject(error);
      } else item.resolve(data.result);
      return;
    }
    if (data.type !== 'exec') return;
    void (async () => {
      try {
        const fn = new Function('hc', 'return (async()=>{' + String(data.code) + '\n})()') as (bridge: typeof hc) => Promise<unknown>;
        const result = await fn(hc);
        scope.postMessage({ channel: 'hcanvas-agent', type: 'result', token, result: sanitize(result) });
      } catch (error) {
        const errorCode = (error as Error & { errorCode?: string })?.errorCode;
        scope.postMessage({ channel: 'hcanvas-agent', type: 'error', token, error: String((error as Error)?.message || error), ...(errorCode ? { errorCode } : {}) });
      }
    })();
  };
}

function iframeMain(token: string, workerSource: string): void {
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const worker = new Worker(url);
  URL.revokeObjectURL(url);
  worker.onmessage = event => { parent.postMessage(event.data as WorkerMessage, '*'); };
  worker.onerror = event => { parent.postMessage({ channel: 'hcanvas-agent', type: 'error', token, error: event.message || 'Agent worker failed.' } satisfies WorkerMessage, '*'); };
  globalThis.addEventListener('message', event => {
    const data = event.data as WorkerMessage;
    if (!data || data.token !== token) return;
    if (data.type === 'exec' || data.type === 'rpc-result') worker.postMessage(data);
    if (data.type === 'cancel') worker.terminate();
  });
  globalThis.addEventListener('pagehide', () => worker.terminate(), { once: true });
  parent.postMessage({ channel: 'hcanvas-agent', type: 'ready', token } satisfies WorkerMessage, '*');
}

export function sandboxDocument(token: string): string {
  const workerSource = '(' + workerMain.toString() + ')(' + JSON.stringify(token) + ')';
  const controller = '(' + iframeMain.toString() + ')(' + JSON.stringify(token) + ',' + JSON.stringify(workerSource) + ')';
  return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\' blob:; worker-src blob:; connect-src \'none\'; img-src \'none\'; style-src \'none\';"></head><body><script>' + controller + '</script></body></html>';
}
