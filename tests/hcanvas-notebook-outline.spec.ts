import { describe, expect, it } from 'vitest';
import { notebookHeadingsFromCells } from '../src/hcanvas/notebook/outline.js';

describe('Notebook outline', () => {
  it('collects all heading levels with source cell identity', () => {
    const headings = notebookHeadingsFromCells([
      { id: 'intro', kind: 'markdown', source: '# Introduction\n\ntext\n\n### Details' },
      { id: 'methods', kind: 'markdown', source: '## Method\n\n#### Parameters\n\n###### Notes' },
    ]);
    expect(headings).toEqual([
      { cellId: 'intro', headingIndex: 0, level: 1, text: 'Introduction' },
      { cellId: 'intro', headingIndex: 1, level: 3, text: 'Details' },
      { cellId: 'methods', headingIndex: 0, level: 2, text: 'Method' },
      { cellId: 'methods', headingIndex: 1, level: 4, text: 'Parameters' },
      { cellId: 'methods', headingIndex: 2, level: 6, text: 'Notes' },
    ]);
  });

  it('ignores heading markers inside fenced code and non-Markdown cells', () => {
    const headings = notebookHeadingsFromCells([
      { id: 'code', kind: 'code', source: '# not Markdown' },
      { id: 'markdown', kind: 'markdown', source: '```text\n# also code\n```\n\n# Real title' },
    ]);
    expect(headings).toEqual([{ cellId: 'markdown', headingIndex: 0, level: 1, text: 'Real title' }]);
  });

  it('handles empty sources and untitled headings', () => {
    expect(notebookHeadingsFromCells([])).toEqual([]);
    expect(notebookHeadingsFromCells([{ id: 'empty', kind: 'markdown', source: '' }])).toEqual([]);
    expect(notebookHeadingsFromCells([{ id: 'empty-title', kind: 'markdown', source: '#' }])[0]?.text).toBe('Untitled heading');
  });
});
