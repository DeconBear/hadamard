export interface NotebookFigurePosition {
  targetCellId?: string;
  blockIndex?: number;
}

function emptyBlock(block: HTMLElement): boolean {
  return block.hasAttribute('data-nb-generated-placeholder') || (!block.textContent?.trim() && !block.querySelector('img,table,pre,hr,input,.hc-math'));
}

function directBlock(view: HTMLElement, node: Element | null): HTMLElement | null {
  let current = node as HTMLElement | null;
  while (current && current.parentElement !== view) current = current.parentElement;
  return current;
}

export function notebookFigurePosition(view: HTMLElement, block: HTMLElement): NotebookFigurePosition | null {
  const direct = directBlock(view, block);
  if (!direct) return null;
  const children = Array.from(view.children).filter((child): child is HTMLElement => child instanceof HTMLElement);
  const index = children.indexOf(direct);
  if (index < 0) return null;
  const before = children.slice(0, index).filter(child => !emptyBlock(child)).length;
  return { targetCellId: view.dataset.nbMarkdownView || '', blockIndex: before + (emptyBlock(direct) ? 0 : 1) };
}

export function installNotebookFigureCaret(root: HTMLElement): { getPosition(): NotebookFigurePosition | undefined; dispose(): void } {
  const controller = new AbortController();
  let current: NotebookFigurePosition | undefined;
  const update = (event: Event): void => {
    const target = event.target as Element | null;
    const view = target?.closest<HTMLElement>('[data-nb-markdown-view]');
    if (!view || !root.contains(view)) return;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode && view.contains(selection.anchorNode) ? selection.anchorNode : target;
    const element = anchor instanceof Element ? anchor : anchor?.parentElement;
    const block = directBlock(view, element || null);
    if (block) current = notebookFigurePosition(view, block) || current;
  };
  root.addEventListener('focusin', update, { signal: controller.signal });
  root.addEventListener('pointerup', update, { signal: controller.signal });
  root.addEventListener('keyup', update, { signal: controller.signal });
  return { getPosition: () => current ? { ...current } : undefined, dispose: () => controller.abort() };
}
