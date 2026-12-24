import { describe, expect, it } from 'vitest';

import {
  isSkillMarkdownPath,
  joinSkillMarkdownSource,
  skillMarkdownPage,
  splitSkillMarkdownSource,
} from '../src/hcanvas/client/skillMarkdown.js';

describe('hcanvas skill Markdown helpers', () => {
  it('preserves frontmatter and body exactly when no rich-text edit occurs', () => {
    const source = '---\r\nname: demo\r\ndescription: Test\r\n---\r\n\r\n# Heading\r\n\r\n**Bold** and `code`.\r\n';
    const parts = splitSkillMarkdownSource(source);
    expect(parts.eol).toBe('\r\n');
    expect(parts.frontmatter).toBe('---\r\nname: demo\r\ndescription: Test\r\n---\r\n\r\n');
    expect(parts.body).toBe('# Heading\r\n\r\n**Bold** and `code`.\r\n');
    expect(joinSkillMarkdownSource(parts)).toBe(source);
  });

  it('handles missing frontmatter and normalizes only edited body line endings', () => {
    const source = '# Plain\n\nBody\n';
    const parts = splitSkillMarkdownSource(source);
    expect(parts.frontmatter).toBe('');
    expect(joinSkillMarkdownSource({ ...parts, eol: '\r\n' }, '# Changed\n')).toBe('# Changed\r\n');
    expect(isSkillMarkdownPath('SKILL.md')).toBe(true);
    expect(isSkillMarkdownPath('references/guide.markdown')).toBe(true);
    expect(isSkillMarkdownPath('scripts/run.sh')).toBe(false);
  });

  it('renders Markdown structure without executing embedded HTML or scripts', () => {
    const page = skillMarkdownPage('project:demo', 'SKILL.md', '# Title\n\n**Bold**\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n<script>window.parent.__pwned = true</script>');
    expect(page.mode).toBe('html');
    expect(page.html).toContain('<h1>Title</h1>');
    expect(page.html).toContain('<strong>Bold</strong>');
    expect(page.html).toContain('<table>');
    expect(page.html).toContain('hc-markdown-page');
    expect(page.html).not.toContain('allow-scripts');
  });
});
