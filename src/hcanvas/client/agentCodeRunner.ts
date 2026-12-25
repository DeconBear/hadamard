import { HcSemanticTree } from './semanticTree.js';
import { HcSemanticActions, type HcAgentAction, type HcAgentAuditEntry } from './semanticActions.js';
import { sandboxDocument } from './agentWorkerSandbox.js';
import { HcSelectionError, type HcSelectionContext } from '../agent/selectionTypes.js';

export interface HcAgentCodeOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
  selectionId?: string;
  selection?: HcSelectionContext;
}

export interface HcAgentCodeResult {
  result: unknown;
  audit: HcAgentAuditEntry[];
}

interface RpcMessage {
  channel: 'hcanvas-agent';
  type: 'ready' | 'exec' | 'rpc' | 'rpc-result' | 'result' | 'error';
  token: string;
  id?: number;
  method?: string;
  args?: Record<string, unknown>;
  code?: string;
  result?: unknown;
  error?: string;
  errorCode?: string;
}

export class HcAgentCodeRunner {
  private active = false;
  private cancelActive: (() => void) | null = null;

  constructor(
    private readonly tree: HcSemanticTree,
    private readonly actions: HcSemanticActions,
    private readonly selection: (selectionId?: string) => HcSelectionContext,
    private readonly notebook?: (input: Record<string, unknown>, selection?: HcSelectionContext) => Promise<unknown>,
  ) {}

  async run(code: string, options: HcAgentCodeOptions = {}): Promise<HcAgentCodeResult> {
    if (this.active) throw new Error('Another Hcanvas Agent code run is already active.');
    if (!code.trim() || code.length > 50_000) throw new Error('Agent code must contain 1–50000 characters.');
    if (/(?:\bimport\s*\(|\bimportScripts\s*\(|\bWebTransport\b|\bRTCPeerConnection\b)/u.test(code)) throw new Error('Network-capable Agent code is not allowed.');
    if (options.signal?.aborted) throw new Error('Agent code run cancelled.');
    this.active = true;
    const auditStart = this.actions.audit().length;
    const readAudit: HcAgentAuditEntry[] = [];
    const audit = (): HcAgentAuditEntry[] => [...readAudit, ...this.actions.audit().slice(auditStart)];
    const token = crypto.randomUUID();
    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';
    iframe.srcdoc = sandboxDocument(token);
    const timeoutMs = Math.max(100, Math.min(60_000, options.timeoutMs || 20_000));
    return new Promise<HcAgentCodeResult>((resolve, reject) => {
      let settled = false;
      let rpcQueue: Promise<void> = Promise.resolve();
      const cleanup = (): void => {
        window.removeEventListener('message', onMessage);
        options.signal?.removeEventListener('abort', cancelled);
        clearTimeout(timer);
        try { iframe.contentWindow?.postMessage({ channel: 'hcanvas-agent', type: 'cancel', token }, '*'); } catch { /* the sandbox may already be gone */ }
        iframe.remove();
        this.cancelActive = null;
        this.active = false;
      };
      const finish = (error: Error | null, result?: unknown): void => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) {
          (error as Error & { audit?: HcAgentAuditEntry[] }).audit = audit();
          reject(error);
        } else resolve({ result, audit: audit() });
      };
      const cancelled = (): void => finish(new Error('Agent code run cancelled.'));
      this.cancelActive = cancelled;
      const timer = setTimeout(() => finish(new Error('Agent code run timed out after ' + timeoutMs + 'ms.')), timeoutMs);
      const dispatch = async (data: RpcMessage): Promise<void> => {
        const args = data.args || {};
        if (data.method === 'tree') return this.tree.snapshot(args);
        if (data.method === 'selection.get') {
          const started = Date.now();
          try {
            const selection = options.selection || this.selection(options.selectionId);
            readAudit.push({ action: 'selection.get', ref: selection.selectionId, ok: true, at: started, durationMs: Date.now() - started });
            return selection;
          } catch (error) {
            readAudit.push({ action: 'selection.get', ref: options.selectionId, ok: false, at: started, durationMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
            throw error;
          }
        }
        if (data.method === 'notebook.insertFigure') {
          const started = Date.now();
          try {
            if (!this.notebook) throw new Error('Notebook Figure insertion is unavailable in this context.');
            const selection = options.selection || (options.selectionId ? this.selection(options.selectionId) : undefined);
            const result = await this.notebook(args, selection);
            const figureId = (result as { figureId?: unknown } | null)?.figureId;
            readAudit.push({ action: 'notebook.insertFigure', ...(typeof figureId === 'string' ? { ref: figureId } : {}), ok: true, at: started, durationMs: Date.now() - started });
            return result;
          } catch (error) {
            readAudit.push({ action: 'notebook.insertFigure', ok: false, at: started, durationMs: Date.now() - started, error: error instanceof Error ? error.message : String(error) });
            throw error;
          }
        }
        if (!['click', 'fill', 'press', 'waitFor', 'openSettings'].includes(data.method || '')) throw new Error('Unknown Agent RPC: ' + data.method);
        if (!['waitFor', 'openSettings'].includes(data.method || '') && (typeof args.ref !== 'string' || args.ref.length > 240)) throw new Error('Invalid semantic ref.');
        if (data.method === 'fill' && (typeof args.value !== 'string' || args.value.length > 100_000)) throw new Error('Invalid fill value.');
        if (data.method === 'press' && (typeof args.key !== 'string' || args.key.length > 40)) throw new Error('Invalid key.');
        return this.actions.execute({ type: data.method, ...args } as HcAgentAction, options.signal);
      };
      const onMessage = (event: MessageEvent): void => {
        if (event.source !== iframe.contentWindow) return;
        const data = event.data as RpcMessage;
        if (!data || data.channel !== 'hcanvas-agent' || data.token !== token) return;
        if (data.type === 'ready') {
          iframe.contentWindow?.postMessage({ channel: 'hcanvas-agent', type: 'exec', token, code } satisfies RpcMessage, '*');
          return;
        }
        if (data.type === 'result') { finish(null, data.result); return; }
        if (data.type === 'error') {
          const error = new Error(data.error || 'Agent code failed.') as Error & { errorCode?: string };
          if (data.errorCode) error.errorCode = data.errorCode;
          finish(error);
          return;
        }
        if (data.type !== 'rpc') return;
        rpcQueue = rpcQueue.then(async () => {
          try {
            const result = await dispatch(data);
            iframe.contentWindow?.postMessage({ channel: 'hcanvas-agent', type: 'rpc-result', token, id: data.id, result } satisfies RpcMessage, '*');
          } catch (error) {
            const errorCode = error instanceof HcSelectionError ? error.code : undefined;
            iframe.contentWindow?.postMessage({ channel: 'hcanvas-agent', type: 'rpc-result', token, id: data.id, error: error instanceof Error ? error.message : String(error), ...(errorCode ? { errorCode } : {}) } satisfies RpcMessage, '*');
          }
        });
      };
      options.signal?.addEventListener('abort', cancelled, { once: true });
      window.addEventListener('message', onMessage);
      document.body.appendChild(iframe);
    });
  }

  dispose(): void { this.cancelActive?.(); }
}

