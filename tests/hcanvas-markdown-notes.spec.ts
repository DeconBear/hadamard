import { describe, expect, it } from 'vitest';
import { renderMarkdownHtml } from '../src/hcanvas/markdown.js';

describe('hcanvas markdown note blocks', () => {
  it('renders an expanded collapsible note with markdown content', () => {
    const html = renderMarkdownHtml(':::note Field notes\n\n**Gauss** says $E=mc^2$.\n\n- one\n- two\n:::');
    expect(html).toContain('<details class="hc-note" data-hc-note="1" open>');
    expect(html).toContain('<span class="hc-note-title">Field notes</span>');
    expect(html).toContain('<strong>Gauss</strong>');
    expect(html).toContain('hc-math-inline');
    expect(html).toContain('<li>one</li>');
  });

  it('starts folded when the collapsed keyword is present', () => {
    const html = renderMarkdownHtml(':::note collapsed Summary\nBody\n:::');
    expect(html).toContain('<details class="hc-note" data-hc-note="1">');
    expect(html).not.toContain('data-hc-note="1" open');
    expect(html).toContain('<span class="hc-note-title">Summary</span>');
  });

  it('supports nested notes', () => {
    const html = renderMarkdownHtml(':::note Outer\nA\n\n:::note Inner\nB\n:::\n\nC\n:::');
    expect(html.match(/class="hc-note"/g)).toHaveLength(2);
    expect(html).toContain('>Outer<');
    expect(html).toContain('>Inner<');
  });

  it('leaves an unterminated note as ordinary text', () => {
    const html = renderMarkdownHtml(':::note Missing close\nBody');
    expect(html).not.toContain('hc-note');
    expect(html).toContain(':::note Missing close');
  });

  it('escapes the note title', () => {
    const html = renderMarkdownHtml(':::note <script>alert(1)</script> & co\nBody\n:::');
    expect(html).toContain('<span class="hc-note-title">&lt;script&gt;alert(1)&lt;/script&gt; &amp; co</span>');
    expect(html).not.toContain('<script>');
  });

  it('renders an empty note placeholder', () => {
    const html = renderMarkdownHtml(':::note Empty\n:::');
    expect(html).toContain('hc-note-empty');
  });

  it('keeps :::note text inside fenced code blocks as code', () => {
    const fence = String.fromCharCode(96).repeat(3);
    const html = renderMarkdownHtml(fence + 'text\n:::note not a note\n:::\n' + fence);
    expect(html).toContain('<pre><code');
    expect(html).not.toContain('hc-note');
    expect(html).toContain(':::note not a note');
  });

  it('renders fenced code inside a note', () => {
    const fence = String.fromCharCode(96).repeat(3);
    const html = renderMarkdownHtml(':::note With code\n' + fence + 'js\nconst a = 1;\n' + fence + '\n:::');
    expect(html).toContain('<details class="hc-note" data-hc-note="1" open>');
    expect(html).toContain('<code class="language-js">');
  });
});
