import { describe, expect, it, vi } from 'vitest';
import { agentTargetCli, agentTargetJson, agentTargetLocation, agentTargetLocationCli, documentCliCommand, pageCliCommand, parseAgentTarget } from '../src/hcanvas/agent/targetTypes.js';
import { activateAgentTarget, agentTargetForPage, agentTargetFromSelection, resolveAgentTarget } from '../src/hcanvas/client/agentTargetResolver.js';
import type { HcDocument } from '../src/hcanvas/types.js';

const doc = { id: 'doc_one', title: 'CV Notebook', revision: 8, pages: [
  { id: 'page_intro', name: 'Introduction', mode: 'extension', extension: { format: 'hadamard-notebook', data: { cells: [{ id: 'nbcell_one', kind: 'markdown', source: '# Intro' }] } }, blocks: [] },
  { id: 'page_figures', name: 'Figures', mode: 'infinite', blocks: [{ id: 'block_one', type: 'shape' }] },
] } as HcDocument;

function target() {
  return { ...agentTargetForPage(doc, doc.pages[0]!, 'session_one'), cell: { id: 'nbcell_one', type: 'markdownCell' }, selection: { id: 'sel_one', expiresAt: '2026-11-28T12:00:00.000Z' } };
}

describe('Hcanvas Agent target model', () => {
  it('creates readable target JSON and CLI commands without credentials', () => {
    const value = target();
    const json = agentTargetJson(value);
    expect(json).toContain('CV Notebook');
    expect(json).toContain('page_intro');
    expect(json).not.toContain('token');
    expect(agentTargetCli(value, 'tree')).toContain('--session "session_one"');
    expect(agentTargetCli(value, 'run')).toContain('--selection "sel_one"');
    expect(parseAgentTarget(JSON.parse(json))).toEqual(value);
  });

  it('creates an executable compact CLI target without copied content or snapshots', () => {
    const rich = { ...target(), document: { id: 'doc_one', title: '$HOME `whoami` %PATH% !bang! \\ "quoted"' }, source: { kind: 'page' as const, docId: 'doc_one', pageId: 'page_intro', document: { source: 'private embedded document' } }, content: { kind: 'selection' as const, items: [{ id: 'nbcell_one', type: 'markdownCell' as const, view: 'source' as const, label: 'Intro', source: 'private full source' }] }, baseRevision: 2, stale: true };
    const command = agentTargetLocationCli(rich);
    const prefix = 'hcanvas agent tree --target ';
    const suffix = ' --activate --pretty';
    expect(command.startsWith(prefix) && command.endsWith(suffix)).toBe(true);
    expect(command).not.toContain('private full source');
    expect(command).not.toContain('private embedded document');
    expect(command).not.toContain('$HOME');
    expect(command).not.toContain('`whoami`');
    expect(command).not.toContain('%PATH%');
    expect(command).not.toContain('sel_one');
    const location = JSON.parse(JSON.parse(command.slice(prefix.length, -suffix.length))) as unknown;
    expect(location).toEqual(agentTargetLocation(rich));
    expect(parseAgentTarget(location)).toEqual(agentTargetLocation(rich));
    expect(agentTargetLocation(rich)).not.toHaveProperty('content');
    expect(agentTargetLocation(rich)).not.toHaveProperty('selection');
    expect(command.length).toBeLessThan(agentTargetJson(rich).length);
    const routed = agentTargetLocationCli(rich, { workspace: 'C:\\work space\\literature\\.hcanvas' });
    expect(routed.startsWith('hcanvas agent tree --workspace ')).toBe(true);
    expect(routed).toContain('work space');
    expect(routed).toContain(' --target ');
  });

  it('creates the two copyable document and page CLI commands', () => {
    const documentCommand = documentCliCommand('doc_one', { workspace: 'C:\\work space\\literature\\.hcanvas' });
    expect(documentCommand.startsWith('hcanvas read "doc_one" --workspace "')).toBe(true);
    expect(documentCommand).toContain('work space');
    expect(documentCommand).toContain(' --format outline --pretty');
    expect(documentCommand).not.toContain(' --page ');
    const pageCommand = pageCliCommand('doc_one', 'page_intro', { workspace: 'C:\\work space\\literature\\.hcanvas' });
    expect(pageCommand.startsWith('hcanvas read "doc_one" --workspace "')).toBe(true);
    expect(pageCommand).toContain(' --page "page_intro" --format page --pretty');
    expect(documentCliCommand('doc_one')).toBe('hcanvas read "doc_one" --format outline --pretty');
    expect(pageCliCommand('doc_one', 'page_intro')).toBe('hcanvas read "doc_one" --page "page_intro" --format page --pretty');
  });

  it('builds selection targets with source, cell and expiry', () => {
    const selection = agentTargetFromSelection({ version: 1, selectionId: 'sel_one', source: { kind: 'page', docId: 'doc_one', pageId: 'page_intro' }, revision: 7, items: [{ id: 'nbcell_one', type: 'markdownCell', view: 'source', label: 'Intro' }], createdAt: '', expiresAt: '2026-11-28T12:00:00.000Z' }, doc, doc.pages[0]!, 'session_one');
    expect(selection.document.title).toBe('CV Notebook');
    expect(selection.cell?.id).toBe('nbcell_one');
    expect(selection.selection?.id).toBe('sel_one');
  });

  it('activates a requested page through the application navigation API', async () => {
    const navigate = vi.fn(async () => {});
    const flushSources = vi.fn(async () => {});
    await activateAgentTarget(target(), {
      session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_figures', navigate, flushSources,
      openFile: vi.fn(async () => {}), request: async <T = Record<string, unknown>>() => ({ docs: [] }) as unknown as T,
    });
    expect(flushSources).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith('doc_one', 'page_intro');
  });

  it('returns available documents when activation targets a missing document', async () => {
    await expect(activateAgentTarget({ ...target(), document: { id: 'doc_missing', title: 'Missing' } }, {
      session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro',
      navigate: vi.fn(async () => { throw new Error('Document not found'); }), openFile: vi.fn(async () => {}), flushSources: vi.fn(async () => {}),
      request: async <T = Record<string, unknown>>() => ({ docs: [{ id: 'doc_one', title: 'CV Notebook' }] }) as unknown as T,
    })).rejects.toMatchObject({ code: 'target_document_not_found', details: { availableDocuments: [{ id: 'doc_one', title: 'CV Notebook' }] } });
  });

  it('resolves the active page and marks stale revisions without rejecting them', () => {
    const resolved = resolveAgentTarget({ ...target(), revision: 3 }, { session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro' });
    expect(resolved.target.stale).toBe(true);
    expect(resolved.target.baseRevision).toBe(3);
    expect(resolved.target.revision).toBe(8);
    expect(resolved.selectionId).toBe('sel_one');
  });

  it('returns readable page candidates for missing and inactive pages', () => {
    expect(() => resolveAgentTarget({ ...target(), page: { id: 'page_missing', title: 'Missing' } }, { session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro' })).toThrow('available pages');
    expect(() => resolveAgentTarget({ ...target(), page: { id: 'page_figures', title: 'Figures' } }, { session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro' })).toThrow('Open "Figures"');
  });

  it('rejects wrong windows and missing cells with structured codes', () => {
    expect(() => resolveAgentTarget(target(), { session: 'session_other', getDocument: () => doc, getActivePageId: () => 'page_intro' })).toThrow('different Hcanvas window');
    expect(() => resolveAgentTarget({ ...target(), cell: { id: 'nbcell_missing', type: 'markdownCell' } }, { session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro' })).toThrow('Notebook cell not found');
  });

  it('resolves file Notebook targets independently from canvas documents', () => {
    const file = { version: 1 as const, document: { id: 'root_default', title: 'notes.hnb.md' }, page: { id: 'notes.hnb.md', title: 'notes.hnb.md' }, source: { kind: 'file' as const, rootId: 'root_default', path: 'notes.hnb.md' }, revision: 0, windowSessionId: 'session_one' };
    const resolved = resolveAgentTarget(file, { session: 'session_one', getDocument: () => null, getActivePageId: () => null, getActiveNotebookSource: () => ({ kind: 'file', rootId: 'root_default', path: 'notes.hnb.md' }), hasNotebookCell: () => true });
    expect(resolved.target.stale).toBe(false);
    expect(resolved.target.page.title).toBe('notes.hnb.md');
  });

  it('turns copied content into an inline selection without a temporary snapshot', () => {
    const { selection: _selection, ...withoutSnapshot } = target();
    const rich = { ...withoutSnapshot, content: { kind: 'selection' as const, items: [{ id: 'nbcell_one', type: 'markdownCell' as const, view: 'source' as const, label: 'Intro', source: '# Actual content' }] } };
    const parsed = parseAgentTarget(JSON.parse(agentTargetJson(rich)));
    expect(parsed.content?.items[0]?.source).toBe('# Actual content');
    const resolved = resolveAgentTarget(parsed, { session: 'session_one', getDocument: () => doc, getActivePageId: () => 'page_intro' });
    expect(resolved.selectionId).toBeUndefined();
    expect(resolved.selection?.selectionId).toMatch(/^sel_inline_/u);
    expect(resolved.selection?.items[0]?.source).toBe('# Actual content');
    expect(resolved.selection?.source).toEqual({ kind: 'page', docId: 'doc_one', pageId: 'page_intro' });
  });
});
