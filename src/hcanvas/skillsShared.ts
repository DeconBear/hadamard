/** Fixed identity of Hcanvas's dedicated, non-listed Skills guide document. */
export const HCANVAS_SKILLS_DOC_ID = 'doc_skillsguide';
export const HCANVAS_SKILLS_GLOBAL_DOC_ID = 'doc_skillsguideglobal';
export const HCANVAS_SKILLS_GUIDE_PAGE_ID = 'page_skillsguide';
export const HCANVAS_SKILLS_SECTION_ID = 'skills';

export type HcanvasSkillsGuideScope = 'global' | 'project';

export function isHcanvasSkillsDocId(id: string | null | undefined): boolean {
  return id === HCANVAS_SKILLS_DOC_ID || id === HCANVAS_SKILLS_GLOBAL_DOC_ID;
}

function quoted(value: string): string {
  return '"' + value.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

/**
 * The one copyable CLI for the Skills guide. Its output explains how to
 * maintain both the installed skills and this dedicated guide document.
 */
export function skillsGuideCliCommand(options: { workspace?: string } = {}): string {
  const route = options.workspace ? ' --workspace ' + quoted(options.workspace) : '';
  return 'hcanvas skills guide' + route + ' --pretty';
}
