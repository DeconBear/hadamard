import { placeRichBlock, type RichBlockResult } from './notebookRichBlocks.js';

export interface RichBlockCommitTarget {
  block?: HTMLElement;
  editable?: HTMLElement;
  view?: HTMLElement;
}

/** Commit a rich block after asynchronous prompt input, recovering rebuilt targets. */
export function commitRichBlockResult(
  original: HTMLElement,
  result: RichBlockResult,
  resolveTarget: () => RichBlockCommitTarget,
  placeCaret: (element: HTMLElement) => void,
  notify: (view?: HTMLElement) => void,
): void {
  const target = original.isConnected ? { block: original, editable: original.parentElement as HTMLElement, view: undefined } : resolveTarget();
  if (!target.block && !target.editable) return;
  if (target.block) placeRichBlock(target.block, result);
  else target.editable!.appendChild(result.element);
  if (result.after && !result.after.isConnected) result.element.after(result.after);
  placeCaret(result.caret || result.after || result.element);
  notify(target.view);
}
