import { describe, expect, it } from 'vitest';
import { uiIcon } from '../src/hcanvas/client/uiIcons.js';
import { filterHcanvasSkills, filterSkillFileEntries, skillMatchesQuery, skillSearchTerms } from '../src/hcanvas/client/skillsFilter.js';
import type { HcanvasSkillInfo } from '../src/hcanvas/skillsCatalog.js';
import type { HcanvasSkillFileEntry } from '../src/hcanvas/skillFiles.js';

function skill(name: string, scope: 'global' | 'project', description = ''): HcanvasSkillInfo {
  return {
    id: scope + ':' + name, name, directory: name, scope, path: '/' + name, skillFile: '/' + name + '/SKILL.md',
    description, invocation: 'auto', disableModelInvocation: false, userInvocable: true,
    dependencies: { bins: [], env: [], siblingSkills: [], allowedTools: [], relatedSkills: [] }, relatedSkills: [], warnings: [],
  };
}
const demoSkills = [skill('agent-reach', 'global', 'Read posts and comments'), skill('verify-hcanvas', 'project', 'Verify Hcanvas behavior'), skill('paper-tools', 'global', 'Process papers')];

describe('Hcanvas shared UI icons', () => {
  it('returns accessible decorative SVG markup with stable icon bodies', () => {
    const icon = uiIcon('branch');
    expect(icon).toContain('<svg class="ui-icon"');
    expect(icon).toContain('aria-hidden="true"');
    expect(icon).toContain('stroke="currentColor"');
    expect(icon).toContain('<circle cx="6" cy="18"');
    expect(uiIcon('search', 'small')).toContain('ui-icon small');
    expect(uiIcon('not-an-icon')).toContain('<circle cx="12" cy="12" r="2"');
  });
});

describe('Skills search filtering', () => {
  it('matches case-insensitively with space-separated AND terms', () => {
    expect(skillSearchTerms('  Verify   HCANVAS ')).toEqual(['verify', 'hcanvas']);
    expect(skillMatchesQuery(demoSkills[0]!, 'AGENT')).toBe(true);
    expect(skillMatchesQuery(demoSkills[1]!, 'project verify')).toBe(true);
    expect(skillMatchesQuery(demoSkills[1]!, 'project missing')).toBe(false);
    expect(filterHcanvasSkills(demoSkills, 'verify').map(item => item.name)).toEqual(['verify-hcanvas']);
    expect(filterHcanvasSkills(demoSkills, 'global')).toHaveLength(2);
    expect(filterHcanvasSkills(demoSkills, '')).toHaveLength(3);
    expect(filterHcanvasSkills(demoSkills, 'no such skill')).toEqual([]);
  });
});

describe('Skill file tree filtering', () => {
  const entries: HcanvasSkillFileEntry[] = [
    { path: 'references', name: 'references', kind: 'directory', depth: 0 },
    { path: 'references/deep', name: 'deep', kind: 'directory', depth: 1 },
    { path: 'references/deep/nested.json', name: 'nested.json', kind: 'file', depth: 2, size: 20 },
    { path: 'assets', name: 'assets', kind: 'directory', depth: 0 },
    { path: 'assets/pixel.png', name: 'pixel.png', kind: 'file', depth: 1, size: 10 },
    { path: '.hidden-note.txt', name: '.hidden-note.txt', kind: 'file', depth: 0, size: 5 },
    { path: 'SKILL.md', name: 'SKILL.md', kind: 'file', depth: 0, size: 100 },
  ];
  it('returns the untouched listing for empty queries', () => {
    const result = filterSkillFileEntries(entries, '  ');
    expect(result.active).toBe(false);
    expect(result.entries).toEqual(entries);
    expect(result.matchedFiles).toBe(4);
    expect(result.totalFiles).toBe(4);
  });
  it('keeps matching files and their ancestor directories', () => {
    const result = filterSkillFileEntries(entries, 'nested');
    expect(result.active).toBe(true);
    expect(result.matchedFiles).toBe(1);
    expect(result.entries.map(entry => entry.path)).toEqual(['references', 'references/deep', 'references/deep/nested.json']);
  });
  it('matches hidden files by name and supports multi-term search', () => {
    expect(filterSkillFileEntries(entries, 'hidden').entries.map(entry => entry.path)).toEqual(['.hidden-note.txt']);
    expect(filterSkillFileEntries(entries, 'assets png').matchedFiles).toBe(1);
    expect(filterSkillFileEntries(entries, 'assets nope').matchedFiles).toBe(0);
    expect(filterSkillFileEntries(entries, 'nothing-matches').entries).toEqual([]);
  });
});
