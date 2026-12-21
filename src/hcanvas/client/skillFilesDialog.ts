import type { HcanvasSkillInfo } from '../skillsCatalog.js';
import type { HcanvasSkillFileContent, HcanvasSkillFileEntry, HcanvasSkillFileListing } from '../skillFiles.js';
import { translatePhrase } from './i18n.js';
import { filterSkillFileEntries } from './skillsFilter.js';
import { uiIcon } from './uiIcons.js';
import { esc } from './utils.js';

export interface SkillFilesDialogDeps {
  request: <T>(pathname: string, init?: RequestInit) => Promise<T>;
  openModal: (html: string) => void;
  toast: (message: string, kind?: 'info' | 'success' | 'error') => void;
}

interface SkillTreeDir {
  name: string;
  path: string;
  dirs: Map<string, SkillTreeDir>;
  files: HcanvasSkillFileEntry[];
}

function newTreeDir(name: string, directoryPath: string): SkillTreeDir {
  return { name, path: directoryPath, dirs: new Map(), files: [] };
}

function buildTree(entries: HcanvasSkillFileEntry[]): SkillTreeDir {
  const root = newTreeDir('', '');
  for (const entry of entries) {
    const parts = entry.path.split('/');
    let directory = root;
    for (let index = 0; index < parts.length - 1; index += 1) {
      const name = parts[index]!;
      const directoryPath = parts.slice(0, index + 1).join('/');
      let child = directory.dirs.get(name);
      if (!child) { child = newTreeDir(name, directoryPath); directory.dirs.set(name, child); }
      directory = child;
    }
    if (entry.kind === 'directory') {
      if (!directory.dirs.has(entry.name)) directory.dirs.set(entry.name, newTreeDir(entry.name, entry.path));
    } else directory.files.push(entry);
  }
  return root;
}

function countFiles(directory: SkillTreeDir): number {
  let total = 0;
  for (const child of directory.dirs.values()) total += countFiles(child);
  for (const file of directory.files) if (file.kind === 'file') total += 1;
  return total;
}

function bytesLabel(bytes: number): string {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function extensionLabel(name: string): string {
  if (name.startsWith('.')) {
    const dot = name.lastIndexOf('.');
    if (dot > 0) return name.slice(dot + 1).slice(0, 4).toUpperCase();
    return 'FILE';
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return 'FILE';
  return name.slice(dot + 1).slice(0, 4).toUpperCase();
}

function treeHtml(directory: SkillTreeDir): string {
  const dirs = Array.from(directory.dirs.values()).sort((a, b) => a.name.localeCompare(b.name));
  const files = directory.files.slice().sort((a, b) => a.name.localeCompare(b.name));
  let html = '';
  for (const child of dirs) {
    html += '<details class="skill-browser-dir" open data-skill-dir-path="' + esc(child.path) + '">' +
      '<summary class="skill-browser-dir-summary"><span class="skill-browser-dir-icon" aria-hidden="true">▸</span>' +
      '<span class="skill-browser-dir-name">' + esc(child.name) + '</span>' +
      '<span class="skill-browser-dir-count">' + countFiles(child) + '</span></summary>' +
      '<div class="skill-browser-children">' + (treeHtml(child) || '<span class="skill-browser-empty-dir">' + esc(translatePhrase('Empty folder')) + '</span>') + '</div>' +
      '</details>';
  }
  for (const file of files) {
    html += '<button type="button" class="skill-browser-file" data-skill-file-path="' + esc(file.path) + '" title="' + esc(file.path) + '" aria-pressed="false">' +
      '<span class="skill-browser-ext" aria-hidden="true">' + esc(extensionLabel(file.name)) + '</span>' +
      '<span class="skill-browser-file-name">' + esc(file.name) + '</span>' +
      (file.kind === 'file' && file.size !== undefined ? '<span class="skill-browser-file-size">' + bytesLabel(file.size) + '</span>' : '') +
      '</button>';
  }
  return html;
}

export function skillFilesModalHtml(skill: HcanvasSkillInfo, listing: HcanvasSkillFileListing): string {
  const scopeLabel = skill.scope === 'global' ? translatePhrase('Global') : translatePhrase('Project');
  const treeRoot = buildTree(listing.entries);
  const counts = listing.fileCount + ' ' + translatePhrase('Files') + ' · ' + listing.directoryCount + ' ' + translatePhrase('Folders');
  return '<div class="modal skill-files-modal" data-skill-files-modal="1" data-skill-id="' + esc(skill.id) + '">' +
    '<div class="modal-head">' +
      '<div class="skill-browser-heading"><strong id="skillBrowserTitle">' + esc(skill.name) + ' · ' + esc(translatePhrase('Skill files')) + '</strong>' +
      '<small id="skillBrowserSubtitle">' + esc(scopeLabel) + ' · ' + esc(skill.path) + '</small></div>' +
      '<button type="button" class="icon-btn" data-close aria-label="' + esc(translatePhrase('Close')) + '">×</button>' +
    '</div>' +
    '<div class="skill-browser-layout">' +
      '<aside class="skill-browser-side">' +
        '<div class="skill-browser-side-head"><span>' + esc(translatePhrase('All files')) + '</span><span class="skill-browser-count">' + esc(counts) + '</span></div>' +
        '<div class="skill-browser-filter">' + uiIcon('search', 'skill-browser-filter-icon') +
          '<input id="skillFileFilter" type="search" autocomplete="off" spellcheck="false" placeholder="' + esc(translatePhrase('Filter files…')) + '" aria-label="' + esc(translatePhrase('Filter files…')) + '">' +
        '</div>' +
        '<div id="skillBrowserFilterMeta" class="skill-browser-filter-meta hidden"></div>' +
        (listing.truncated ? '<div class="skill-browser-warning">' + esc(translatePhrase('The file tree is truncated; showing the first entries only.')) + '</div>' : '') +
        '<nav id="skillBrowserTree" class="skill-browser-tree" aria-label="' + esc(translatePhrase('Skill files')) + '">' + (treeHtml(treeRoot) || '<span class="skill-browser-empty-dir">' + esc(translatePhrase('This skill has no files.')) + '</span>') + '</nav>' +
      '</aside>' +
      '<section class="skill-browser-main">' +
        '<div class="skill-browser-filebar"><code id="skillBrowserFilePath"></code><span id="skillBrowserFileMeta" class="skill-browser-filemeta"></span></div>' +
        '<div id="skillBrowserContent" class="skill-browser-content"><p class="skill-browser-loading">' + esc(translatePhrase('Loading file…')) + '</p></div>' +
      '</section>' +
    '</div>' +
    '<div class="modal-foot">' +
      '<span class="skill-browser-foot">' + esc(translatePhrase('Skill files are read-only.')) + '</span>' +
      '<button type="button" class="btn" data-close>' + esc(translatePhrase('Close')) + '</button>' +
    '</div>' +
  '</div>';
}

function fileMetaLabel(content: HcanvasSkillFileContent): string {
  const bits: string[] = [bytesLabel(content.size)];
  if (content.lineCount !== undefined) bits.push(content.lineCount + ' ' + translatePhrase('lines'));
  if (content.truncated) bits.push(translatePhrase('preview truncated'));
  return bits.join(' · ');
}

function fileContentHtml(content: HcanvasSkillFileContent): string {
  if (content.kind === 'image' && content.dataUrl) {
    return '<div class="skill-browser-image"><img src="' + esc(content.dataUrl) + '" alt="' + esc(content.name) + '">' +
      '<div class="skill-browser-image-meta">' + esc(content.mime) + ' · ' + esc(bytesLabel(content.size)) + '</div></div>';
  }
  if (content.kind === 'binary') {
    return '<div class="skill-browser-binary"><span class="skill-browser-binary-mark" aria-hidden="true">BIN</span>' +
      '<strong>' + esc(translatePhrase('No text preview')) + '</strong>' +
      '<p>' + esc(content.mime) + ' · ' + esc(bytesLabel(content.size)) + '</p>' +
      (content.truncated ? '<small>' + esc(translatePhrase('preview truncated')) + '</small>' : '') + '</div>';
  }
  return (content.truncated ? '<div class="skill-browser-warning">' + esc(translatePhrase('Preview truncated: showing the first 1 MiB.')) + '</div>' : '') +
    '<pre class="skill-browser-text" tabindex="0"><code>' + esc(content.content || '') + '</code></pre>';
}

export async function openSkillFilesDialog(deps: SkillFilesDialogDeps, skill: HcanvasSkillInfo): Promise<void> {
  let listing: HcanvasSkillFileListing;
  try {
    listing = await deps.request<HcanvasSkillFileListing>('/api/skills/files?skill=' + encodeURIComponent(skill.id));
  } catch (error) {
    deps.toast(error instanceof Error ? error.message : String(error), 'error');
    return;
  }
  deps.openModal(skillFilesModalHtml(skill, listing));
  const modal = document.querySelector<HTMLElement>('#modalRoot .skill-files-modal');
  if (!modal) return;
  const tree = modal.querySelector<HTMLElement>('#skillBrowserTree');
  const filePathEl = modal.querySelector<HTMLElement>('#skillBrowserFilePath');
  const metaEl = modal.querySelector<HTMLElement>('#skillBrowserFileMeta');
  const contentEl = modal.querySelector<HTMLElement>('#skillBrowserContent');
  if (!tree || !filePathEl || !metaEl || !contentEl) return;

  const filterInput = modal.querySelector<HTMLInputElement>('#skillFileFilter');
  const filterMeta = modal.querySelector<HTMLElement>('#skillBrowserFilterMeta');
  const renderFilteredTree = (): void => {
    const result = filterSkillFileEntries(listing.entries, filterInput?.value || '');
    tree.innerHTML = treeHtml(buildTree(result.entries)) || '<span class="skill-browser-empty-dir">' + esc(translatePhrase('No matching files')) + '</span>';
    if (filterMeta) {
      filterMeta.classList.toggle('hidden', !result.active);
      filterMeta.textContent = result.active
        ? translatePhrase('Showing') + ' ' + result.matchedFiles + ' / ' + result.totalFiles + ' ' + translatePhrase('Files')
        : '';
    }
    const current = filePathEl.textContent || '';
    if (current) markActive(current);
  };
  filterInput?.addEventListener('input', renderFilteredTree);
  filterInput?.addEventListener('keydown', event => {
    if (event.key === 'Escape' && filterInput.value) { event.preventDefault(); filterInput.value = ''; renderFilteredTree(); }
  });

  let loadSequence = 0;
  const markActive = (path: string): void => {
    tree.querySelectorAll<HTMLElement>('[data-skill-file-path]').forEach(button => {
      const active = button.getAttribute('data-skill-file-path') === path;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const selectFile = async (path: string): Promise<void> => {
    const sequence = ++loadSequence;
    markActive(path);
    filePathEl.textContent = path;
    metaEl.textContent = '';
    contentEl.innerHTML = '<div class="skill-browser-loading"><span class="skill-browser-spinner" aria-hidden="true"></span><span>' + esc(translatePhrase('Loading file…')) + '</span></div>';
    try {
      const content = await deps.request<HcanvasSkillFileContent>('/api/skills/file?skill=' + encodeURIComponent(skill.id) + '&path=' + encodeURIComponent(path));
      if (sequence !== loadSequence) return;
      filePathEl.textContent = content.path;
      metaEl.textContent = fileMetaLabel(content);
      contentEl.innerHTML = fileContentHtml(content);
    } catch (error) {
      if (sequence !== loadSequence) return;
      contentEl.innerHTML = '<div class="skill-browser-error"><strong>' + esc(translatePhrase('Could not load file')) + '</strong><p>' + esc(error instanceof Error ? error.message : String(error)) + '</p></div>';
    }
  };

  tree.addEventListener('click', event => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-skill-file-path]');
    if (!button) return;
    void selectFile(button.getAttribute('data-skill-file-path') || '');
  });

  const firstFile = listing.entries.find(entry => entry.kind === 'file' && entry.path === 'SKILL.md')
    || listing.entries.find(entry => entry.kind === 'file');
  if (firstFile) await selectFile(firstFile.path);
  else contentEl.innerHTML = '<div class="skill-browser-binary"><strong>' + esc(translatePhrase('This skill has no files.')) + '</strong></div>';
}
