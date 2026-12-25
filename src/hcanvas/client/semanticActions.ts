import type { HcSemanticNode } from '../agent/semanticTypes.js';
import { HcSemanticTree, type HcSemanticTarget } from './semanticTree.js';

export type HcAgentAction =
  | { type: 'click'; ref: string; snapshotId?: string }
  | { type: 'fill'; ref: string; value: string; snapshotId?: string }
  | { type: 'press'; ref: string; key: string; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean; metaKey?: boolean; snapshotId?: string }
  | { type: 'waitFor'; ref?: string; role?: string; text?: string; output?: string; state?: Record<string, string | number | boolean | null>; timeoutMs?: number; snapshotId?: string }
  | { type: 'openSettings' };

export interface HcAgentAuditEntry {
  action: HcAgentAction['type'] | 'selection.get' | 'notebook.insertFigure';
  ref?: string;
  ok: boolean;
  at: number;
  durationMs: number;
  error?: string;
}

function abortError(): Error {
  const error = new Error('Agent action cancelled');
  error.name = 'AbortError';
  return error;
}

function assertActive(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError();
}

function delay(milliseconds: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    assertActive(signal);
    const timer = setTimeout(() => { signal?.removeEventListener('abort', aborted); resolve(); }, milliseconds);
    const aborted = (): void => { clearTimeout(timer); reject(abortError()); };
    signal?.addEventListener('abort', aborted, { once: true });
  });
}

export class HcSemanticActions {
  private readonly entries: HcAgentAuditEntry[] = [];

  constructor(private readonly tree: HcSemanticTree, private readonly openSettingsAction?: () => unknown | Promise<unknown>) {}

  audit(): HcAgentAuditEntry[] { return this.entries.slice(); }

  private locate(target: HcSemanticTarget): HTMLElement {
    const current = target.element?.isConnected ? target.element : target.selector ? document.querySelector<HTMLElement>(target.selector) : null;
    if (!current) throw new Error('Semantic target is no longer available: ' + target.node.ref);
    return current;
  }

  private clickable(target: HcSemanticTarget): HTMLElement {
    const element = this.locate(target);
    if ((target.node.role === 'canvasBlock' || target.node.role === 'notebookReference') && target.node.blockId) {
      return element.querySelector<HTMLElement>('.block-hit') || element;
    }
    return element;
  }

  async execute(action: HcAgentAction, signal?: AbortSignal): Promise<unknown> {
    const started = Date.now();
    try {
      assertActive(signal);
      const result = action.type === 'click' ? this.click(action.ref, action.snapshotId)
        : action.type === 'fill' ? this.fill(action.ref, action.value, action.snapshotId)
        : action.type === 'press' ? this.press(action.ref, action.key, action, action.snapshotId)
        : action.type === 'openSettings'
          ? (this.openSettingsAction ? await this.openSettingsAction() : Promise.reject(new Error('Opening settings is not available in this window.')))
          : await this.waitFor(action, signal);
      this.record(action, true, started);
      return result;
    } catch (error) {
      this.record(action, false, started, error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  private record(action: HcAgentAction, ok: boolean, started: number, error?: string): void {
    this.entries.push({ action: action.type, ...(action.ref ? { ref: action.ref } : {}), ok, at: Date.now(), durationMs: Date.now() - started, ...(error ? { error } : {}) });
    if (this.entries.length > 200) this.entries.shift();
  }

  private click(ref: string, snapshotId?: string): void {
    const target = this.tree.resolve(ref, snapshotId);
    const element = this.clickable(target);
    if (!element.getClientRects().length) throw new Error('Semantic target is not visible: ' + ref);
    if ((element as HTMLButtonElement).disabled) throw new Error('Semantic target is disabled: ' + ref);
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (target.node.role === 'canvasBlock' || target.node.role === 'notebookReference') {
      const rect = element.getBoundingClientRect();
      const init: PointerEventInit = { bubbles: true, cancelable: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 };
      element.dispatchEvent(new PointerEvent('pointerdown', { ...init, buttons: 1 }));
      element.dispatchEvent(new PointerEvent('pointerup', { ...init, buttons: 0 }));
    }
    element.click();
  }

  private fill(ref: string, value: string, snapshotId?: string): void {
    const element = this.locate(this.tree.resolve(ref, snapshotId));
    if (element instanceof HTMLSelectElement) {
      if (![...element.options].some(option => option.value === value)) throw new Error('Unknown option for ' + ref + ': ' + value);
      element.value = value;
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      element.focus();
      element.value = value;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    if (!element.isContentEditable) throw new Error('Semantic target is not editable: ' + ref);
    const doc = element.ownerDocument;
    element.focus();
    const range = doc.createRange();
    range.selectNodeContents(element);
    const selection = doc.defaultView?.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    if (!doc.execCommand('insertText', false, value)) throw new Error('The editor rejected text input: ' + ref);
  }

  private press(ref: string, key: string, action: Extract<HcAgentAction, { type: 'press' }>, snapshotId?: string): void {
    const element = this.locate(this.tree.resolve(ref, snapshotId));
    element.focus();
    const init: KeyboardEventInit = { key, bubbles: true, cancelable: true, ctrlKey: action.ctrlKey, shiftKey: action.shiftKey, altKey: action.altKey, metaKey: action.metaKey };
    const accepted = element.dispatchEvent(new KeyboardEvent('keydown', init));
    if (accepted && (key === 'Enter' || key === ' ')) element.click();
    element.dispatchEvent(new KeyboardEvent('keyup', { ...init, cancelable: false }));
  }

  private matches(node: HcSemanticNode, element: HTMLElement | null, text?: string, state?: Record<string, string | number | boolean | null>, output?: string): boolean {
    if (text && !(node.text || node.name).includes(text) && !element?.textContent?.includes(text)) return false;
    if (output && !String(node.state?.output || '').includes(output)) return false;
    for (const [key, expected] of Object.entries(state || {})) if (node.state?.[key] !== expected) return false;
    return true;
  }

  private async waitFor(action: Extract<HcAgentAction, { type: 'waitFor' }>, signal?: AbortSignal): Promise<HcSemanticNode | null> {
    if (action.snapshotId) this.tree.resolve(action.ref || 'document', action.snapshotId);
    const timeout = Math.max(50, Math.min(30_000, action.timeoutMs || 10_000));
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      assertActive(signal);
      if (action.ref) {
        try {
          const target = this.tree.resolve(action.ref);
          const element = target.element?.isConnected ? target.element : target.selector ? document.querySelector<HTMLElement>(target.selector) : null;
          if (this.matches(target.node, element, action.text, action.state, action.output)) return target.node;
        } catch { /* The target may appear before the timeout. */ }
      } else if (action.role) {
        for (const node of this.tree.snapshot({ role: action.role, limit: 50 }).nodes) {
          const target = this.tree.resolve(node.ref);
          const element = target.element?.isConnected ? target.element : target.selector ? document.querySelector<HTMLElement>(target.selector) : null;
          if (this.matches(node, element, action.text, action.state, action.output)) return node;
        }
      } else if (!action.state && !action.output && document.body.textContent?.includes(action.text || '')) return null;
      await delay(50, signal);
    }
    throw new Error('Timed out waiting for semantic target' + (action.ref ? ': ' + action.ref : action.role ? ': ' + action.role : action.text ? ': ' + action.text : ''));
  }
}
