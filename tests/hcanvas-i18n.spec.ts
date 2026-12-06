import { describe, expect, it } from 'vitest';
import { getLanguage, setLanguage, t, translatePhrase } from '../src/hcanvas/client/i18n.js';
import { createNotebookPageDefinition } from '../src/hcanvas/client/notebookPage.js';

describe('hcanvas i18n', () => {
  it('translates static labels and dynamic counts', () => {
    setLanguage('zh');
    expect(translatePhrase('Canvases')).toBe('画布');
    expect(translatePhrase('Saved · rev 12')).toBe('已保存 · rev 12');
    expect(translatePhrase('3 pages · rev 2')).toBe('3 页 · rev 2');
    expect(translatePhrase('Block · text')).toBe('块 · 文本');
    expect(t('Plugins:')).toBe('插件：');
    expect(translatePhrase('Read-only')).toBe('只读');
    expect(translatePhrase('Shapes')).toBe('形状');
    expect(translatePhrase('Search shapes')).toBe('搜索形状');
    expect(translatePhrase('Find a shape…')).toBe('搜索形状…');
  });

  it('switches back to English without keeping Chinese strings', () => {
    setLanguage('zh');
    expect(translatePhrase('Files')).toBe('文件');
    setLanguage('en');
    expect(getLanguage()).toBe('en');
    expect(translatePhrase('Files')).toBe('Files');
  });

  it('localizes new controls and creates Notebook instructions in the current language', () => {
    setLanguage('zh');
    expect(translatePhrase('Documents')).toBe('文档');
    expect(translatePhrase('Settings')).toBe('设置');
    expect(translatePhrase('Run options')).toBe('运行选项');
    expect(translatePhrase('Cut')).toBe('剪切');
    expect(translatePhrase('Document')).toBe('文档');
    expect(translatePhrase('Block')).toBe('块');
    expect(translatePhrase('3 results')).toBe('3 个结果');
    expect(translatePhrase('Last opened')).toBe('最近打开');
    expect(translatePhrase('Delete component "Header"?')).toBe('删除组件“Header”？');
    let page = createNotebookPageDefinition([]);
    let data = page.extension?.data as { cells: Array<{ source: string }> };
    expect(data.cells[0]?.source).toContain('行首 **+** 与输入 **/** 打开同一套命令');
    expect(data.cells[0]?.source).toContain('单击公式可选中、双击可编辑');
    setLanguage('en');
    expect(translatePhrase('Run options')).toBe('Run options');
    page = createNotebookPageDefinition([]);
    data = page.extension?.data as { cells: Array<{ source: string }> };
    expect(data.cells[0]?.source).toContain('The **+** menu at the start of a line and `/` open the same commands');
    expect(data.cells[0]?.source).toContain('click a formula to select it');
    expect(data.cells[0]?.source).not.toContain('行首 **+**');
  });
});
