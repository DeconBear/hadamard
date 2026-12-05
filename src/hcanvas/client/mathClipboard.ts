import { htmlToMarkdown } from './markdownEditing.js';
import { renderMathHtml } from '../markdown.js';

/** \[..\], $$..$$, \(..\) and $..$ (single-line inline) in pasted plain text. */
const MATH_PATTERN = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;

function elementOf(node: Node | null): HTMLElement | null {
  if (!node) return null;
  return node.nodeType === Node.ELEMENT_NODE ? node as HTMLElement : node.parentElement;
}

function containsMath(range: Range): boolean {
  const holder = range.commonAncestorContainer;
  const element = elementOf(holder);
  if (element?.closest('.hc-math')) return true;
  if (holder.nodeType === Node.TEXT_NODE) return false;
  return Boolean((holder as Element).querySelector?.('.hc-math'));
}

/**
 * Copy formulas as Markdown/LaTeX and paste LaTeX-looking text back as formulas.
 *
 * Selecting across a formula must feel like normal document text (issue: the
 * formulas used to be user-select:none). A single selected formula copies only
 * its raw LaTeX source to text/plain and cancels the default action so Chromium
 * cannot overwrite it with rendered glyphs or surrounding Markdown. Mixed
 * selections still copy Markdown so prose and math keep their structure; paste
 * turns delimited LaTeX text back into formula elements.
 */
function asElement(target: EventTarget | null): Element | null {
  // Events from an iframe belong to that document's realm, so avoid instanceof.
  return target && typeof (target as Element).closest === 'function' ? target as Element : null;
}

function isEditorTextTarget(target: EventTarget | null): boolean {
  return Boolean(asElement(target)?.closest('input, textarea, select, .nb-inline-popover, .hc-formula-editor, .hc-slash-menu, .nb-variable-panel'));
}

export function installMathClipboard(doc: Document): () => void {
  const onCopy = (event: ClipboardEvent): void => {
    if (isEditorTextTarget(event.target) || isEditorTextTarget(doc.activeElement)) return;
    const selection = doc.getSelection();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!containsMath(range)) return;
    // A selection that stays inside one formula (for example a drag starting on
    // it) still copies the LaTeX source rather than the rendered glyph text.
    const enclosing = elementOf(range.commonAncestorContainer)?.closest('.hc-math');
    if (enclosing && enclosing.contains(range.startContainer) && enclosing.contains(range.endContainer)) {
      const tex = (enclosing.getAttribute('data-tex') || '').trim();
      if (tex) {
        event.preventDefault();
        event.clipboardData?.setData('text/plain', tex);
        return;
      }
    }
    const holder = doc.createElement('div');
    holder.appendChild(range.cloneContents());
    const mathNodes = Array.from(holder.querySelectorAll<HTMLElement>('.hc-math'));
    if (mathNodes.length) {
      // A formula-only selection can still be wrapped by a Markdown heading or
      // paragraph. Strip the math nodes and, when nothing else was selected,
      // copy raw LaTeX instead of reconstructed Markdown such as `## $...$`.
      const withoutMath = holder.cloneNode(true) as HTMLElement;
      withoutMath.querySelectorAll('.hc-math').forEach(node => node.remove());
      if (!(withoutMath.textContent || '').trim()) {
        const texSources = mathNodes.map(node => (node.dataset.tex || '').trim()).filter(Boolean);
        if (texSources.length) {
          event.preventDefault();
          event.clipboardData?.setData('text/plain', texSources.join('\n\n'));
          return;
        }
      }
    }
    const markdown = htmlToMarkdown(holder).trim();
    if (!markdown) return;
    // Chromium overwrites text/plain with the selection text unless the copy
    // default action is cancelled, even after setData().
    event.preventDefault();
    event.clipboardData?.setData('text/plain', markdown);
  };
  const onPaste = (event: ClipboardEvent): void => {
    if (event.defaultPrevented) return;
    // Only Markdown editing surfaces own plain-text formula pasting.
    const target = asElement(event.target);
    if (!target?.closest('[contenteditable="true"]') || isEditorTextTarget(target)) return;
    // Rich HTML paste is handled by the editor (formulas survive as .hc-math).
    if (event.clipboardData?.getData('text/html')) return;
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!text.includes('$')) return;
    const fragment = mathFragment(doc, text);
    if (!fragment) return;
    const selection = doc.getSelection();
    if (!selection || !selection.rangeCount) return;
    const range = selection.getRangeAt(0);
    event.preventDefault();
    range.deleteContents();
    range.insertNode(fragment);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
    const edited = elementOf(range.startContainer);
    edited?.closest('[contenteditable="true"]')?.dispatchEvent(new Event('input', { bubbles: true }));
  };
  doc.addEventListener('copy', onCopy);
  doc.addEventListener('paste', onPaste);
  return () => {
    doc.removeEventListener('copy', onCopy);
    doc.removeEventListener('paste', onPaste);
  };
}

/** Build a fragment from pasted plain text only when it contains LaTeX math. */
export function mathFragment(doc: Document, text: string): DocumentFragment | null {
  if (!text.trim()) return null;
  const fragment = doc.createDocumentFragment();
  let last = 0;
  let found = false;
  MATH_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(MATH_PATTERN)) {
    const index = match.index ?? 0;
    const tex = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? '').trim();
    if (!tex) continue;
    found = true;
    if (index > last) fragment.appendChild(doc.createTextNode(text.slice(last, index)));
    const display = match[1] !== undefined || match[2] !== undefined;
    const math = doc.createElement(display ? 'div' : 'span');
    math.className = 'hc-math ' + (display ? 'hc-math-block' : 'hc-math-inline');
    math.setAttribute('data-tex', tex);
    if (display) math.setAttribute('data-display', 'true');
    math.contentEditable = 'false';
    math.innerHTML = renderMathHtml(tex, display);
    fragment.appendChild(math);
    last = index + match[0].length;
  }
  if (!found) return null;
  if (last < text.length) fragment.appendChild(doc.createTextNode(text.slice(last)));
  return fragment;
}
