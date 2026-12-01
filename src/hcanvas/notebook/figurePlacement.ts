import { markdownBlockRanges } from './markdownBlocks.js';
import { notebookFigureMarkup, type HcNotebookFigure } from './figures.js';

export function insertNotebookFigureMarkdownAtBlock(source: string, figure: HcNotebookFigure, blockIndex: number): string {
  const markup = notebookFigureMarkup(figure);
  const ranges = markdownBlockRanges(source);
  if (!ranges.length) return markup + '\n';
  const index = Math.max(0, Math.min(ranges.length, Math.floor(blockIndex)));
  if (index >= ranges.length) return source.trimEnd() + '\n\n' + markup + '\n';
  const before = source.slice(0, ranges[index]!.start).trimEnd();
  const after = source.slice(ranges[index]!.start).trimStart();
  return (before ? before + '\n\n' : '') + markup + (after ? '\n\n' + after : '') + '\n';
}
