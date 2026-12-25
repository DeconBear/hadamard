import type { HcanvasSkillInfo, HcanvasSkillsScan } from '../skillsCatalog.js';
import type { SkillsGuidePayload } from '../skillsGuide.js';
import { HCANVAS_SKILLS_SECTION_ID, type HcanvasSkillsGuideScope } from '../skillsShared.js';
import { translatePhrase } from './i18n.js';
import { openSkillFilesDialog } from './skillFilesDialog.js';
import { filterHcanvasSkills, skillSearchTerms } from './skillsFilter.js';
import { uiIcon } from './uiIcons.js';
import { esc } from './utils.js';

export interface SkillsPanelPayload {
  ok: true;
  scannedAt: string;
  workspace?: string;
  projectRoot: string;
  roots: HcanvasSkillsScan['roots'];
  counts: HcanvasSkillsScan['counts'];
  duplicates: string[];
  diagnostics: HcanvasSkillsScan['diagnostics'];
  skills: HcanvasSkillInfo[];
  document: {
    id: string;
    title: string;
    revision: number;
    pageId: string;
    pageName: string;
    updatedAt: string;
    cellCount: number;
    headings: string[];
  };
  coverage: { total: number; documented: number; missing: string[] };
  documents?: Record<HcanvasSkillsGuideScope, SkillsGuidePayload>;
}

export interface SkillsPanelDeps {
  request: <T>(pathname: string, init?: RequestInit) => Promise<T>;
  openDoc: (docId: string, pageId?: string) => Promise<void>;
  openModal: (html: string) => void;
  toast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

export interface SkillsPanelHandle {
  refresh(): Promise<void>;
  openGuide(scope?: HcanvasSkillsGuideScope): Promise<void>;
}

function shortText(value: string, limit = 150): string {
  const normalized = value.replace(/\s+/gu, ' ').trim();
  return normalized.length > limit ? normalized.slice(0, limit - 1).trimEnd() + '…' : normalized;
}

function dateOnly(value: string | undefined): string {
  return value ? value.slice(0, 10) : '';
}

function invocationBadge(skill: HcanvasSkillInfo): string {
  if (skill.invocation === 'manual') return translatePhrase('Manual');
  if (skill.invocation === 'model-only') return translatePhrase('Model only');
  return translatePhrase('Automatic');
}

function invocationDetail(skill: HcanvasSkillInfo): string {
  if (skill.invocation === 'manual') return translatePhrase('Manual only: hidden from the model skill catalog; the user must invoke it.');
  if (skill.invocation === 'model-only') return translatePhrase('Model only: the model can invoke it on demand.');
  return translatePhrase('Auto: description stays in the skill catalog; the model loads the full SKILL.md on demand.');
}

function codeList(values: readonly string[]): string {
  return values.map(value => '<code>' + esc(value) + '</code>').join(', ');
}

function dependenciesHtml(skill: HcanvasSkillInfo): string {
  const deps = skill.dependencies;
  const parts: string[] = [];
  if (deps.bins.length) parts.push('CLI ' + codeList(deps.bins));
  if (deps.env.length) parts.push('ENV ' + codeList(deps.env));
  const related = [...new Set([...deps.siblingSkills, ...deps.relatedSkills])];
  if (related.length) parts.push('skills ' + codeList(related));
  if (deps.allowedTools.length) parts.push(codeList(deps.allowedTools));
  if (deps.compatibility) parts.push(esc(deps.compatibility.replace(/\s+/gu, ' ').trim()));
  return parts.length ? parts.join(' · ') : esc(translatePhrase('No declared dependencies'));
}

function sourceHtml(skill: HcanvasSkillInfo): string {
  const source = skill.source;
  if (!source) return '';
  const parts: string[] = [esc(source.label)];
  if (source.version) parts.push('v' + esc(source.version));
  if (source.installedAt) parts.push(dateOnly(source.installedAt));
  if (source.relationship === 'dependency') parts.push(translatePhrase('dependency install'));
  return parts.join(' · ');
}

function skillDetailHtml(skill: HcanvasSkillInfo, duplicate: boolean): string {
  const rows: string[] = [];
  rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill purpose')) + '</dt><dd>' + esc(skill.description.replace(/\s+/gu, ' ').trim()) + '</dd></div>');
  rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill usage')) + '</dt><dd>' + esc(invocationDetail(skill)) + '</dd></div>');
  rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill dependencies')) + '</dt><dd>' + dependenciesHtml(skill) + '</dd></div>');
  if (skill.source) rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill source')) + '</dt><dd>' + sourceHtml(skill) + '</dd></div>');
  if (skill.version) rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill version')) + '</dt><dd>' + esc(skill.version) + '</dd></div>');
  rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Skill path')) + '</dt><dd><code>' + esc(skill.skillFile) + '</code></dd></div>');
  if (duplicate) rows.push('<div class="skill-fact"><dt>' + esc(translatePhrase('Scope')) + '</dt><dd>' + esc(translatePhrase('Duplicate in both global and project scopes')) + '</dd></div>');
  return rows.join('');
}

function skillItemHtml(skill: HcanvasSkillInfo, duplicate: boolean): string {
  return '<details class="skill-item" data-skill-id="' + esc(skill.id) + '" data-skill-scope="' + esc(skill.scope) + '" data-skill-name="' + esc(skill.name) + '">' +
    '<summary class="skill-item-summary">' +
      '<span class="skill-item-top"><span class="skill-item-name">' + esc(skill.name) + '</span>' +
      (duplicate ? '<span class="skill-duplicate">' + esc(translatePhrase('Duplicate in both global and project scopes')) + '</span>' : '') +
      '<span class="skill-badge ' + esc(skill.invocation) + '">' + esc(invocationBadge(skill)) + '</span>' +
      '<button type="button" class="skill-open-files" data-skill-open="' + esc(skill.id) + '" title="' + esc(translatePhrase('View files')) + '" aria-label="' + esc(translatePhrase('View files') + ': ' + skill.name) + '">' + uiIcon('folder') + '<span>' + esc(translatePhrase('Files')) + '</span></button></span>' +
      (skill.description ? '<span class="skill-item-desc">' + esc(shortText(skill.description)) + '</span>' : '') +
    '</summary>' +
    '<dl class="skill-facts">' + skillDetailHtml(skill, duplicate) + '</dl>' +
  '</details>';
}

export function installSkillsPanel(deps: SkillsPanelDeps): SkillsPanelHandle {
  const panel = document.getElementById('skillsPanel');
  const overview = document.getElementById('skillsOverview');
  const guideHost = document.getElementById('skillsGuideHost');
  const list = document.getElementById('skillsList');
  let data: SkillsPanelPayload | null = null;
  let loading = false;
  let loadSequence = 0;
  let skillQuery = '';

  if (panel && overview && guideHost && list) {
    // The search row lives outside the re-rendered overview/list so typing never
    // loses focus. It is created once and survives refresh + language changes.
    let searchHost = panel.querySelector<HTMLElement>('#skillsSearchHost');
    if (!searchHost) {
      searchHost = document.createElement('div');
      searchHost.id = 'skillsSearchHost';
      searchHost.innerHTML = '<div class="skills-search">' + uiIcon('search', 'skills-search-icon') +
        '<input id="skillsSearchInput" type="search" autocomplete="off" spellcheck="false" placeholder="' + esc(translatePhrase('Search skills…')) + '" aria-label="' + esc(translatePhrase('Search skills…')) + '">' +
        '<button type="button" id="skillsSearchClear" class="skills-search-clear hidden" data-skills-clear aria-label="' + esc(translatePhrase('Clear search')) + '">' + uiIcon('x') + '</button></div>';
      guideHost.insertAdjacentElement('afterend', searchHost);
    }
    const searchInput = searchHost.querySelector<HTMLInputElement>('#skillsSearchInput');
    const searchClear = searchHost.querySelector<HTMLButtonElement>('#skillsSearchClear');
    const setQuery = (value: string): void => {
      skillQuery = value;
      if (searchInput && searchInput.value !== value) searchInput.value = value;
      searchClear?.classList.toggle('hidden', !value);
      renderList();
    };

    const openGuide = async (scope: HcanvasSkillsGuideScope = 'project'): Promise<void> => {
      if (!data) await refresh();
      if (!data) return;
      const guide = data.documents?.[scope];
      const document = guide?.document || (scope === 'project' ? data.document : null);
      if (!document) return;
      try { await deps.openDoc(document.id, document.pageId); }
      catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    };

    const openSkillFiles = async (skill: HcanvasSkillInfo): Promise<void> => {
      try { await openSkillFilesDialog({ request: deps.request, openModal: deps.openModal, toast: deps.toast }, skill); }
      catch (error) { deps.toast(error instanceof Error ? error.message : String(error), 'error'); }
    };

    let skillContextMenu: HTMLElement | null = null;
    const closeSkillContextMenu = (): void => { skillContextMenu?.remove(); skillContextMenu = null; };
    const deleteSkill = async (skill: HcanvasSkillInfo): Promise<void> => {
      const zh = translatePhrase('Skills') === '技能';
      const scope = skill.scope === 'global' ? translatePhrase('Global') : translatePhrase('Project');
      const message = zh
        ? '确定删除技能“' + skill.name + '”吗？\n\n作用域：' + scope + '\n目录：' + skill.path + '\n\n此操作会永久删除整个技能目录，无法撤销。'
        : 'Delete skill "' + skill.name + '"?\n\nScope: ' + scope + '\nDirectory: ' + skill.path + '\n\nThis permanently deletes the entire skill directory and cannot be undone.';
      if (!window.confirm(message)) return;
      try {
        await deps.request('/api/skills?skill=' + encodeURIComponent(skill.id), { method: 'DELETE' });
        deps.toast(zh ? '已删除技能 ' + skill.name : 'Deleted skill ' + skill.name, 'success');
        await refresh();
      } catch (error) {
        deps.toast(error instanceof Error ? error.message : String(error), 'error');
      }
    };
    const showSkillContextMenu = (skill: HcanvasSkillInfo, clientX: number, clientY: number): void => {
      closeSkillContextMenu();
      const zh = translatePhrase('Skills') === '技能';
      const menu = document.createElement('div');
      menu.className = 'skill-context-menu';
      menu.setAttribute('role', 'menu');
      const scope = skill.scope === 'global' ? translatePhrase('Global') : translatePhrase('Project');
      menu.innerHTML = '<div class="skill-context-menu-title"><strong>' + esc(skill.name) + '</strong><small>' + esc(scope) + '</small></div>' +
        '<button type="button" class="skill-context-delete" data-skill-delete="' + esc(skill.id) + '" role="menuitem">' + esc(translatePhrase('Delete')) + (zh ? '技能' : ' skill') + '</button>';
      menu.style.left = Math.max(8, Math.min(clientX, window.innerWidth - 210)) + 'px';
      menu.style.top = Math.max(8, Math.min(clientY, window.innerHeight - 110)) + 'px';
      document.body.appendChild(menu);
      skillContextMenu = menu;
      menu.querySelector<HTMLButtonElement>('[data-skill-delete]')?.addEventListener('click', () => {
        closeSkillContextMenu();
        void deleteSkill(skill);
      });
    };
    document.addEventListener('click', event => {
      if (skillContextMenu && !skillContextMenu.contains(event.target as Node)) closeSkillContextMenu();
    });
    document.addEventListener('keydown', event => { if (event.key === 'Escape') closeSkillContextMenu(); });
    window.addEventListener('resize', closeSkillContextMenu);
    panel.addEventListener('contextmenu', event => {
      const item = (event.target as HTMLElement | null)?.closest<HTMLElement>('.skill-item');
      if (!item) return;
      const skill = data?.skills.find(candidate => candidate.id === item.dataset.skillId);
      if (!skill) return;
      event.preventDefault();
      event.stopPropagation();
      showSkillContextMenu(skill, event.clientX, event.clientY);
    });

    const render = (): void => {
      if (!data) return;
      const zh = translatePhrase('Skills') === '技能';
      const counts = data.counts;
      overview.innerHTML =
        '<div class="skills-stat-row">' +
          '<span class="skills-stat"><strong>' + counts.total + '</strong> skills</span>' +
          '<span class="skills-stat auto"><strong>' + counts.auto + '</strong> ' + esc(translatePhrase('Automatic')) + '</span>' +
          '<span class="skills-stat manual"><strong>' + counts.manual + '</strong> ' + esc(translatePhrase('Manual')) + '</span>' +
        '</div>' +
        '<div class="skills-scope-line"><span>' + esc(translatePhrase('Global')) + ' ' + counts.global + '</span><i>•</i><span>' + esc(translatePhrase('Project')) + ' ' + counts.project + '</span></div>' +
        (data.duplicates.length ? '<div class="skills-duplicate-note">' + esc(translatePhrase('Duplicate in both global and project scopes')) + '：' + esc(data.duplicates.join(', ')) + '</div>' : '');

      guideHost.innerHTML = (['global', 'project'] as const).map(scope => {
        const guide = data!.documents?.[scope];
        const document = guide?.document || (scope === 'project' ? data!.document : null);
        const coverage = guide?.coverage || (scope === 'project' ? data!.coverage : null);
        if (!document || !coverage) return '';
        const missing = coverage.missing.length;
        const meta = (zh ? 'Notebook · rev ' + document.revision + ' · ' + document.cellCount + ' 个 cell' : 'Notebook · rev ' + document.revision + ' · ' + document.cellCount + ' cells') +
          (missing ? (zh ? ' · ' + missing + ' 个缺漏' : ' · ' + missing + ' missing') : '');
        return '<button type="button" class="skills-guide-card" data-skill-open-guide="' + scope + '" title="' + esc(translatePhrase('Open the Skills guide')) + '">' +
          '<span class="skills-guide-mark" aria-hidden="true">▤</span>' +
          '<span class="skills-guide-text"><strong>' + esc(document.title) + '</strong><small>' + esc(meta) + '</small></span>' +
          '<span class="skills-guide-arrow" aria-hidden="true">→</span></button>';
      }).join('');

      renderList();
    };

    const renderList = (): void => {
      if (!data) return;
      const filtering = skillSearchTerms(skillQuery).length > 0;
      const filtered = filterHcanvasSkills(data.skills, skillQuery);
      if (filtering && !filtered.length) {
        list.innerHTML = '<div class="skills-no-results">' + uiIcon('search', 'skills-no-results-icon') +
          '<strong>' + esc(translatePhrase('No matching skills')) + '</strong>' +
          '<span>' + esc(translatePhrase('No matching skills') + ' · “' + skillQuery.trim() + '”') + '</span>' +
          '<button type="button" class="btn tiny" data-skills-clear>' + esc(translatePhrase('Clear search')) + '</button></div>';
        return;
      }
      const renderGroup = (label: string, scope: 'global' | 'project', root: HcanvasSkillsScan['roots']['global'], skills: HcanvasSkillInfo[]): string => {
        const total = data!.skills.filter(skill => skill.scope === scope).length;
        const items = skills.filter(skill => skill.scope === scope);
        if (filtering && !items.length && total > 0) return '';
        const countLabel = filtering ? items.length + ' / ' + total : String(items.length);
        return '<section class="skills-group">' +
          '<div class="skills-group-head"><span class="skills-group-name">' + esc(label) + '</span><span class="skills-group-count">' + esc(countLabel) + '</span>' +
          '<span class="skills-group-path" title="' + esc(root.path) + '">' + (root.exists ? '' : 'missing · ') + esc(root.path) + '</span></div>' +
          '<div class="skills-group-items">' + (items.length ? items.map(skill => skillItemHtml(skill, data!.duplicates.includes(skill.name))).join('') : '<p class="skills-empty">' + esc(translatePhrase('No skills found in these roots.')) + '</p>') + '</div>' +
        '</section>';
      };
      list.innerHTML = renderGroup(translatePhrase('Global') + ' skills', 'global', data.roots.global, filtered) +
        renderGroup(translatePhrase('Project') + ' skills', 'project', data.roots.project, filtered);
    };

    const refresh = async (): Promise<void> => {
      if (loading) return;
      const sequence = ++loadSequence;
      loading = true;
      if (!data) {
        overview.innerHTML = '<p class="skills-loading">' + esc(translatePhrase('Loading skills…')) + '</p>';
        guideHost.innerHTML = '';
        list.innerHTML = '';
      }
      try {
        const payload = await deps.request<SkillsPanelPayload>('/api/skills');
        if (sequence !== loadSequence) return;
        data = payload;
        render();
      } catch (error) {
        if (sequence !== loadSequence) return;
        if (!data) {
          overview.innerHTML = '<p class="skills-error">' + esc(translatePhrase('Could not load skills')) + '</p>';
          guideHost.innerHTML = '';
          list.innerHTML = '';
        }
        deps.toast(error instanceof Error ? error.message : String(error), 'error');
      } finally {
        if (sequence === loadSequence) loading = false;
      }
    };

    panel.addEventListener('click', event => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('[data-skills-clear]')) { event.preventDefault(); setQuery(''); searchInput?.focus(); return; }
      const trigger = target?.closest<HTMLElement>('[data-skill-open]');
      if (trigger) {
        event.preventDefault();
        event.stopPropagation();
        const skill = data?.skills.find(item => item.id === trigger.dataset.skillOpen);
        if (skill) void openSkillFiles(skill);
        return;
      }
      const guideTrigger = target?.closest<HTMLElement>('[data-skill-open-guide]');
      if (guideTrigger) { event.preventDefault(); void openGuide(guideTrigger.dataset.skillOpenGuide === 'global' ? 'global' : 'project'); }
    });
    searchInput?.addEventListener('input', () => setQuery(searchInput.value));
    searchInput?.addEventListener('keydown', event => {
      if (event.key === 'Escape' && skillQuery) { event.preventDefault(); setQuery(''); }
    });
    document.getElementById('refreshSkillsBtn')?.addEventListener('click', () => { void refresh(); });
    document.querySelector<HTMLElement>('[data-sidebar-target="' + HCANVAS_SKILLS_SECTION_ID + '"]')?.addEventListener('click', () => { void refresh(); });

    void refresh();
    return { refresh, openGuide: scope => openGuide(scope) };
  }
  return { refresh: async () => undefined, openGuide: async () => undefined };
}
