import { createNoteBlock } from './markdownNotes.js';
import type { RichBlockLanguage, RichBlockResult } from './notebookRichBlocks.js';

/** Build ordinary blocks once for both slash and Notebook + insertion surfaces. */
export function createBasicRichBlock(doc: Document, id: string, language: RichBlockLanguage): RichBlockResult | null {
  if (id === 'text') {
    const p = doc.createElement('p');
    p.appendChild(doc.createElement('br'));
    return { element: p };
  }
  if (id === 'h1' || id === 'h2' || id === 'h3') {
    const heading = doc.createElement(id);
    heading.appendChild(doc.createElement('br'));
    return { element: heading };
  }
  if (id === 'ol' || id === 'ul') {
    const list = doc.createElement(id);
    const item = doc.createElement('li');
    item.appendChild(doc.createElement('br'));
    list.appendChild(item);
    return { element: list, caret: item };
  }
  if (id === 'task') {
    const list = doc.createElement('ul');
    const item = doc.createElement('li');
    const checkbox = doc.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.contentEditable = 'false';
    item.dataset.checked = 'false';
    item.append(checkbox, doc.createTextNode(language === 'zh' ? ' 待办任务' : ' Task'));
    list.appendChild(item);
    return { element: list, caret: item };
  }
  if (id === 'quote') {
    const quote = doc.createElement('blockquote');
    quote.appendChild(doc.createElement('br'));
    return { element: quote };
  }
  if (id === 'code') {
    const pre = doc.createElement('pre');
    const code = pre.appendChild(doc.createElement('code'));
    code.appendChild(doc.createElement('br'));
    return { element: pre, caret: code };
  }
  if (id === 'highlight') {
    const p = doc.createElement('p');
    const mark = doc.createElement('mark');
    mark.textContent = language === 'zh' ? '高亮文本' : 'Highlight';
    p.appendChild(mark);
    return { element: p, caret: mark };
  }
  if (id === 'note') {
    const details = createNoteBlock(doc, language);
    return { element: details, caret: details.querySelector<HTMLElement>('.hc-note-body') || details };
  }
  return null;
}
