import { describe, expect, it } from 'vitest';

import { blockContentLink, cellContentLink, contentTargetLink, documentContentLink, extractContentLinks, figureContentLink, fileContentLink, pageContentLink, parseContentLink } from '../src/hcanvas/contentLinks.js';
import { backlinksForContent, buildDocumentEntries, buildNotebookFileEntries, searchContentEntries, type HcContentEntry } from '../src/hcanvas/contentIndex.js';
import type { HcDocument } from '../src/hcanvas/types.js';
import { resolveNotebookCellId } from '../src/hcanvas/notebook/references.js';

const now = '2026-12-04T00:00:00.000Z';
const main: HcDocument = {
  schema: 'hadamard-canvas/1', id: 'doc_main', title: '量子分析', revision: 1, createdAt: now, updatedAt: now, proposals: [], history: [],
  pages: [{ id: 'page_lab', name: '实验室', mode: 'extension', width: 1280, height: 820, background: '#fff', extension: { format: 'hadamard-notebook', data: { cells: [
    { id: 'nbcell_intro', kind: 'markdown', source: '# 量子干涉\n\n<figure data-figure-id="fig_visibility" data-notebook-cell="nbcell_intro"><figcaption>Visibility curve</figcaption></figure>' },
    { id: 'nbcell_code', kind: 'code', source: 'print("干涉")', language: 'python', executable: true },
  ] } } }],
};
const notes: HcDocument = {
  schema: 'hadamard-canvas/1', id: 'doc_notes', title: '研究笔记', revision: 1, createdAt: now, updatedAt: now, proposals: [], history: [],
  pages: [{ id: 'page_summary', name: '总结', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [
    { id: 'block_result', type: 'text', x: 0, y: 0, w: 100, h: 50, z: 0, text: '[结果](hc://cell/doc_main/page_lab/nbcell_code)' },
    { id: 'block_figure', type: 'markdown', x: 0, y: 0, w: 100, h: 50, z: 1, markdown: '[可见度](hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro)' },
  ] }],
};
const notebookFile = {
  rootId: 'root_default', rootName: 'Research', path: '实验 记录/trial.hnb.md', modified: Date.parse(now),
  content: ['---', 'hcanvas: notebook', 'title: 实验记录', '---', '', '```python hc-cell=nbcell_trial exec', 'print("文件量子干涉")', '```', ''].join('\n'),
};

describe('hcanvas content links', () => {
  it('round-trips document, page, block, Notebook and Figure targets', () => {
    const links = [
      documentContentLink('doc_main'), pageContentLink('doc_main', 'page_lab'), blockContentLink('doc_main', 'page_lab', 'block_result'),
      cellContentLink({ kind: 'page', docId: 'doc_main', pageId: 'page_lab' }, 'nbcell_intro'),
      figureContentLink({ kind: 'page', docId: 'doc_main', pageId: 'page_lab' }, 'nbcell_intro', 'fig_visibility'),
      fileContentLink('root_default', '实验 记录/trial.hnb.md'),
      cellContentLink({ kind: 'file', rootId: 'root_default', path: '实验 记录/trial.hnb.md' }, 'nbcell_trial'),
    ];
    for (const link of links) expect(contentTargetLink(parseContentLink(link)!)).toBe(link);
    expect(parseContentLink('https://example.com')).toBeNull();
    expect(parseContentLink('hc://file/root_default/..%2Fsecret')).toBeNull();
  });

  it('extracts canonical links from Markdown and HTML', () => {
    const text = '[结果](hc://cell/doc_main/page_lab/nbcell_code) <a href="hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro&amp;x=1">图</a>';
    expect(extractContentLinks(text)).toEqual([
      'hc://cell/doc_main/page_lab/nbcell_code',
      'hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro',
    ]);
  });
});

describe('hcanvas content index', () => {
  const entries: HcContentEntry[] = [...buildDocumentEntries(main), ...buildDocumentEntries(notes), ...buildNotebookFileEntries(notebookFile)];

  it('searches native and file Notebook cells across documents', () => {
    const results = searchContentEntries(entries, '量子干涉', 'cell');
    expect(results.some(item => item.target === 'hc://cell/doc_main/page_lab/nbcell_intro')).toBe(true);
    expect(results.some(item => item.target === fileContentLink('root_default', notebookFile.path) + '?cell=nbcell_trial')).toBe(true);
  });

  it('indexes Figure captions and canvas blocks with stable targets', () => {
    const figure = searchContentEntries(entries, 'Visibility', 'figure')[0];
    expect(figure?.target).toBe('hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro');
    expect(searchContentEntries(entries, '结果', 'block')[0]?.target).toBe('hc://block/doc_notes/page_summary/block_result');
  });

  it('returns exact backlinks without treating the target as its own reference', () => {
    const linked = backlinksForContent(entries, 'hc://cell/doc_main/page_lab/nbcell_code');
    expect(linked.map(item => item.id)).toEqual(['block:block_result']);
    expect(backlinksForContent(entries, 'hc://figure/doc_main/page_lab/fig_visibility?cell=nbcell_intro').map(item => item.id)).toEqual(['block:block_figure']);
    expect(backlinksForContent(entries, 'not-a-link')).toEqual([]);
  });

  it('uses the first content line as the title of an unnamed block', () => {
    const doc: HcDocument = {
      schema: 'hadamard-canvas/1', id: 'doc_titles', title: 'Titles', revision: 1, createdAt: now, updatedAt: now, proposals: [], history: [],
      pages: [{ id: 'page_titles', name: 'Page', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [
        { id: 'block_title', type: 'markdown', x: 0, y: 0, w: 100, h: 50, z: 0, markdown: 'First line here\nSecond line body text' },
      ] }],
    };
    const block = buildDocumentEntries(doc).find(item => item.kind === 'block');
    expect(block?.title).toBe('First line here');
  });

  it('addresses .hnb.md Markdown cells with a resolvable content anchor', () => {
    const source = ['# Markdown only cell', '', 'unique-markdown-term-xyz'].join('\n');
    const fileEntries = buildNotebookFileEntries({
      rootId: 'root_default', rootName: 'Research', path: 'research/trial.hnb.md', modified: Date.parse(now),
      content: ['---', 'hcanvas: notebook', 'title: Trial notebook', '---', '', source, '', '\u0060\u0060\u0060python hc-cell=nbcell_code', 'print(1)', '\u0060\u0060\u0060', ''].join('\n'),
    });
    const markdownCell = fileEntries.find(item => item.kind === 'cell' && item.title === 'Markdown only cell');
    expect(markdownCell).toBeTruthy();
    const parsed = parseContentLink(markdownCell?.target);
    expect(parsed?.kind).toBe('cell');
    if (parsed?.kind !== 'cell') throw new Error('expected a cell target');
    expect(parsed.source.kind).toBe('file');
    expect(parsed.cellId).toMatch(/^nbcell_a[0-9a-z]+$/u);
    expect(resolveNotebookCellId([{ id: 'nbcell_random', source }], parsed.cellId)).toBe('nbcell_random');
  });
});
