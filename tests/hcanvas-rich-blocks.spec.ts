import { describe, expect, it } from 'vitest';
import { normalizeRichUrl, RICH_BLOCK_COMMAND_IDS } from '../src/hcanvas/client/notebookRichBlocks.js';
import { NOTEBOOK_BLOCK_COMMANDS, notebookCommandMatches } from '../src/hcanvas/client/notebookCommands.js';

describe('Hcanvas rich blocks', () => {
  it('exposes every rich block command to both insertion surfaces', () => {
    for (const id of ['link', 'image', 'columns', 'button', 'template', 'subdoc', 'file', 'video', 'table', 'sync']) {
      expect(RICH_BLOCK_COMMAND_IDS.has(id)).toBe(true);
      expect(NOTEBOOK_BLOCK_COMMANDS.some(command => command.id === id)).toBe(true);
    }
  });

  it('matches commands by English label, Chinese label and aliases', () => {
    const image = NOTEBOOK_BLOCK_COMMANDS.find(command => command.id === 'image')!;
    const sync = NOTEBOOK_BLOCK_COMMANDS.find(command => command.id === 'sync')!;
    expect(notebookCommandMatches(image, '图片')).toBe(true);
    expect(notebookCommandMatches(image, 'picture')).toBe(true);
    expect(notebookCommandMatches(sync, '同步块')).toBe(true);
    expect(notebookCommandMatches(sync, 'syncblock')).toBe(true);
    expect(notebookCommandMatches(image, 'not-a-command')).toBe(false);
  });

  it('normalizes URLs without allowing script schemes', () => {
    expect(normalizeRichUrl('example.com/docs')).toBe('https://example.com/docs');
    expect(normalizeRichUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(normalizeRichUrl('mailto:test@example.com')).toBe('mailto:test@example.com');
    expect(normalizeRichUrl('hc://doc/doc_abc')).toBe('hc://doc/doc_abc');
    expect(normalizeRichUrl('/api/files/raw/root/file.pdf')).toBe('/api/files/raw/root/file.pdf');
    expect(normalizeRichUrl('javascript:alert(1)')).toBe('https://javascript:alert(1)');
    expect(normalizeRichUrl('')).toBe('');
  });
});
