import { marked } from 'marked';
import type { NotebookEditorCell } from './types.js';

export interface NotebookOutlineHeading {
  cellId: string;
  headingIndex: number;
  level: number;
  text: string;
}

export function notebookHeadingsFromCells(cells: Array<Pick<NotebookEditorCell, 'id' | 'kind' | 'source'>>): NotebookOutlineHeading[] {
  const headings: NotebookOutlineHeading[] = [];
  for (const cell of cells) {
    if (cell.kind !== 'markdown' || !cell.source.trim()) continue;
    let headingIndex = 0;
    for (const token of marked.lexer(cell.source) as Array<{ type: string; depth?: number; text?: string }>) {
      if (token.type !== 'heading') continue;
      const level = Math.max(1, Math.min(6, Number(token.depth) || 1));
      headings.push({ cellId: cell.id, headingIndex, level, text: (token.text || '').trim() || 'Untitled heading' });
      headingIndex += 1;
    }
  }
  return headings;
}
