import { describe, expect, it } from 'vitest';
import { notebookFigureMarkup, upsertNotebookFigureMarkdown, type HcNotebookFigure } from '../src/hcanvas/notebook/figures.js';
import { upsertNotebookFigure } from '../src/hcanvas/client/notebookFigures.js';
import type { NotebookEditorData } from '../src/hcanvas/notebook/types.js';

function figure(id = 'fig_one'): HcNotebookFigure {
  return { id, kind: 'svg', src: '/api/assets/raw/token/asset_one', caption: 'A <safe> "diagram"', alt: 'Principle & proof', source: { kind: 'agent', revision: 3 } };
}

describe('Notebook Figure model', () => {
  it('serializes escaped, persistent metadata into a Markdown figure', () => {
    const markup = notebookFigureMarkup(figure());
    expect(markup).toContain('data-figure-id="fig_one"');
    expect(markup).toContain('data-figure-revision="3"');
    expect(markup).toContain('A &lt;safe&gt; &quot;diagram&quot;');
    expect(markup).toContain('Principle &amp; proof');
    expect(markup).not.toContain('<script');
  });

  it('updates the same figure without duplication and preserves surrounding Markdown', () => {
    const original = '# Title\n\nBefore.\n\n' + notebookFigureMarkup(figure()) + '\n\nAfter.';
    const updated = { ...figure(), caption: 'Updated', source: { kind: 'agent' as const, revision: 4 } };
    const result = upsertNotebookFigureMarkdown(original, updated);
    expect(result.match(/data-figure-id="fig_one"/gu)).toHaveLength(1);
    expect(result).toContain('Updated');
    expect(result).toContain('Before.');
    expect(result).toContain('After.');
    expect(result).toContain('data-figure-revision="4"');
  });

  it('rejects remote and executable figure sources', () => {
    expect(() => notebookFigureMarkup({ ...figure(), src: 'https://example.com/figure.svg' })).toThrow('workspace asset');
    expect(() => notebookFigureMarkup({ ...figure(), kind: 'html', src: 'data:text/html;base64,PHNjcmlwdD4=' })).toThrow('workspace asset');
    expect(() => notebookFigureMarkup({ ...figure(), src: 'javascript:alert(1)' })).toThrow('workspace asset');
    expect(() => notebookFigureMarkup({ ...figure(), id: 'bad id' })).toThrow('Figure ID');
  });

  it('inserts into the preceding Markdown without creating a cell boundary', () => {
    const data: NotebookEditorData = { cells: [
      { id: 'nbcell_md', kind: 'markdown', source: '# Explanation' },
      { id: 'nbcell_code', kind: 'code', source: 'print(1)' },
      { id: 'nbcell_after', kind: 'code', source: 'print(2)' },
    ] };
    const result = upsertNotebookFigure(data, figure(), 'nbcell_code', { kind: 'page', docId: 'doc_one', pageId: 'page_one' });
    expect(result.targetCellId).toBe('nbcell_md');
    expect(data.cells).toHaveLength(3);
    expect(data.cells[0]?.source).toContain('data-figure-id="fig_one"');
    expect(data.cells[0]?.source).toContain('data-notebook-cell="nbcell_md"');
    expect(data.cells[0]?.source).toContain('data-notebook-doc="doc_one"');
  });

  it('updates an existing figure in place instead of appending to the selected Markdown', () => {
    const data: NotebookEditorData = { cells: [
      { id: 'nbcell_first', kind: 'markdown', source: notebookFigureMarkup(figure()) },
      { id: 'nbcell_second', kind: 'markdown', source: 'Other content' },
    ] };
    const updated = { ...figure(), caption: 'Replacement' };
    upsertNotebookFigure(data, updated, 'nbcell_second', undefined);
    expect(data.cells[0]?.source).toContain('Replacement');
    expect(data.cells[1]?.source).toBe('Other content');
  });
});
