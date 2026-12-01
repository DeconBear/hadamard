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
