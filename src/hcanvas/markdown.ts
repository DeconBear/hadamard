import { marked } from 'marked';
import katex from 'katex';

function renderLatexHtml(tex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(tex, { displayMode, throwOnError: false, output: 'htmlAndMathml', strict: 'ignore' });
  } catch {
    return '<code class="hc-math-error">' + String(tex).replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</code>';
  }
}

export function renderMathHtml(tex: string, displayMode = false): string {
  return renderLatexHtml(tex, displayMode);
}

function mathAttribute(tex: string): string {
  return tex.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeHtmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * Collapsible note blocks:
 *
 * ```
 * :::note A shorter title
 * Markdown content, including $formulas$ and lists.
 * :::
 * ```
 *
 * Add the word `collapsed` after `note` to start folded. The block renders as
 * a native `<details class="hc-note">` so it stays keyboard accessible and can
 * be folded without JavaScript. The same element serializes back to this fence
 * (see htmlToMarkdown), keeping the .md/.hnb.md source readable.
 */
interface FenceMarker { char: string; length: number; }

function fenceMarker(line: string): FenceMarker | null {
  const match = /^\s{0,3}(`{3,}|~{3,})/u.exec(line);
  if (!match) return null;
  const marker = match[1]!;
  return { char: marker[0]!, length: marker.length };
}

function isFenceClose(line: string, fence: FenceMarker): boolean {
  const marker = fenceMarker(line);
  return Boolean(marker && marker.char === fence.char && marker.length >= fence.length && line.trim() === marker.char.repeat(marker.length));
}

function noteTokens(source: string): { source: string; notes: string[] } {
  const notes: string[] = [];
  const lines = source.split(/\r?\n/u);
  const output: string[] = [];
  let activeFence: FenceMarker | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    // :::note markers inside a fenced code block are code, not notes.
    if (activeFence) {
      output.push(line);
      if (isFenceClose(line, activeFence)) activeFence = null;
      continue;
    }
    const fence = fenceMarker(line);
    if (fence) { activeFence = fence; output.push(line); continue; }
    const opening = /^:::note(?:\s+(collapsed))?(?:\s+(.*))?$/iu.exec(line.trim());
    if (!opening) { output.push(line); continue; }
    // Match the closing fence at the same nesting depth so a note can contain
    // another note without breaking the outer block. Fenced code inside the
    // note is skipped for the same reason.
    let end = -1;
    let depth = 1;
    let innerFence: FenceMarker | null = null;
    for (let next = index + 1; next < lines.length; next += 1) {
      const raw = lines[next]!;
      if (innerFence) {
        if (isFenceClose(raw, innerFence)) innerFence = null;
        continue;
      }
      const inner = fenceMarker(raw);
      if (inner) { innerFence = inner; continue; }
      const candidate = raw.trim();
      if (/^:::note\b/iu.test(candidate)) depth += 1;
      else if (candidate === ':::') {
        depth -= 1;
        if (depth === 0) { end = next; break; }
      }
    }
    if (end < 0) { output.push(line); continue; }
    const title = (opening[2] || '').trim() || 'Note';
    const collapsed = Boolean(opening[1]);
    const body = lines.slice(index + 1, end).join('\n');
    const marker = '\uE000HCNOTE' + notes.length + '\uE001';
    notes.push('<details class="hc-note" data-hc-note="1"' + (collapsed ? '' : ' open') +
      '><summary class="hc-note-summary" aria-expanded="' + String(!collapsed) + '"><span class="hc-note-caret" aria-hidden="true"></span><span class="hc-note-title">' + escapeHtmlText(title) + '</span></summary>' +
      '<div class="hc-note-body">' + (body.trim() ? renderMarkdownHtml(body) : '<p class="hc-note-empty">Write your note here…</p>') + '</div></details>');
    output.push('', marker, '');
    index = end;
  }
  return { source: output.join('\n'), notes };
}

function mathTokens(source: string): { source: string; tokens: Array<{ marker: string; html: string; display: boolean }> } {
  const tokens: Array<{ marker: string; html: string; display: boolean }> = [];
  const pattern = /\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g;
  const escaped = source.replace(pattern, (_match: string, bracket?: string, dollar?: string, paren?: string, inline?: string) => {
    const tex = bracket ?? dollar ?? paren ?? inline ?? '';
    const display = bracket !== undefined || dollar !== undefined;
    const marker = '\uE000HCMATH' + tokens.length + '\uE001';
    tokens.push({ marker, html: display ? '<div class="hc-math hc-math-block" data-tex="' + mathAttribute(tex) + '" data-display="true">' + renderLatexHtml(tex, true) + '</div>' : '<span class="hc-math hc-math-inline" data-tex="' + mathAttribute(tex) + '">' + renderLatexHtml(tex, false) + '</span>', display });
    return marker;
  });
  return { source: escaped, tokens };
}

export function renderMarkdownHtml(source: string): string {
  const { source: withoutNotes, notes } = noteTokens(source || '');
  const { source: escaped, tokens } = mathTokens(withoutNotes);
  let html = marked.parse(escaped, { async: false }) as string;
  for (const token of tokens) {
    if (token.display) html = html.replace('<p>' + token.marker + '</p>', token.html);
  }
  for (const token of tokens) html = html.split(token.marker).join(token.html);
  for (let index = 0; index < notes.length; index += 1) {
    const marker = '\uE000HCNOTE' + index + '\uE001';
    html = html.replace('<p>' + marker + '</p>', notes[index]!);
    html = html.split(marker).join(notes[index]!);
  }
  return html;
}