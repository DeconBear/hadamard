// Pure filtering helpers for the Skills panel and the read-only skill file tree.
import type { HcanvasSkillInfo } from '../skillsCatalog.js';
import type { HcanvasSkillFileEntry } from '../skillFiles.js';

export function skillSearchTerms(query: string): string[] {
  return query.toLowerCase().split(/\s+/u).map(term => term.trim()).filter(Boolean);
}

/** Case-insensitive AND search over name, description, directory and scope. */
export function skillMatchesQuery(skill: HcanvasSkillInfo, query: string): boolean {
  const terms = skillSearchTerms(query);
  if (!terms.length) return true;
  const haystack = [skill.name, skill.description, skill.directory, skill.scope, skill.id].join(' ').toLowerCase();
  return terms.every(term => haystack.includes(term));
}

export function filterHcanvasSkills(skills: readonly HcanvasSkillInfo[], query: string): HcanvasSkillInfo[] {
  if (!skillSearchTerms(query).length) return skills.slice();
  return skills.filter(skill => skillMatchesQuery(skill, query));
}

export interface SkillFileFilterResult {
  entries: HcanvasSkillFileEntry[];
  matchedFiles: number;
  totalFiles: number;
  active: boolean;
}

/**
 * Filter a flat skill file listing. Matching files are kept together with their
 * ancestor directories (and any explicitly matching directory) so the tree still
 * shows where each result lives. Empty queries return the original listing.
 */
export function filterSkillFileEntries(entries: readonly HcanvasSkillFileEntry[], query: string): SkillFileFilterResult {
  const totalFiles = entries.filter(entry => entry.kind === 'file').length;
  const terms = skillSearchTerms(query);
  if (!terms.length) return { entries: entries.slice(), matchedFiles: totalFiles, totalFiles, active: false };
  const matches = (value: string): boolean => terms.every(term => value.toLowerCase().includes(term));
  const matchedPaths = new Set<string>();
  for (const entry of entries) {
    if (entry.kind === 'directory') continue;
    if (matches(entry.path) || matches(entry.name)) matchedPaths.add(entry.path);
  }
  const kept: HcanvasSkillFileEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === 'directory') {
      const isAncestor = Array.from(matchedPaths).some(file => file.startsWith(entry.path + '/'));
      if (isAncestor || matches(entry.path) || matches(entry.name)) kept.push(entry);
    } else if (matchedPaths.has(entry.path)) kept.push(entry);
  }
  return { entries: kept, matchedFiles: matchedPaths.size, totalFiles, active: true };
}
