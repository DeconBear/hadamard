import { renderHtmlPageSurface } from './htmlPageReader.js';
import { joinSkillMarkdownSource, skillMarkdownPage, splitSkillMarkdownSource, type SkillMarkdownParts } from './skillMarkdown.js';
import { esc } from './utils.js';

export interface SkillMarkdownEditorOptions {
  container: HTMLElement;
  skillId: string;
  filePath: string;
  source: string;
  language?: 'en' | 'zh';
  onDirtyChange(dirty: boolean): void;
  onRequestSave(): void;
}

export interface SkillMarkdownEditorController {
  isDirty(): boolean;
  currentSource(): string;
  mode(): 'rich' | 'source';
  setMode(mode: 'rich' | 'source'): void;
  markSaved(source: string): void;
}

/** Rich/source editor for one skill Markdown file. No initial normalization occurs until the user edits or saves. */
export function createSkillMarkdownEditor(options: SkillMarkdownEditorOptions): SkillMarkdownEditorController {
  let originalSource = options.source;
  let parts: SkillMarkdownParts = splitSkillMarkdownSource(options.source);
  let mode: 'rich' | 'source' = 'rich';
  let richTouched = false;

  const notify = (): void => { options.onDirtyChange(currentSource() !== originalSource); };
  const currentSource = (): string => {
    if (mode === 'source') return options.container.querySelector<HTMLTextAreaElement>('[data-skill-md-source]')?.value ?? joinSkillMarkdownSource(parts);
    return joinSkillMarkdownSource(parts);
  };
  const updateBody = (body: string, touched: boolean): void => {
    if (touched) richTouched = true;
    if (!richTouched) return;
    parts = { ...parts, body };
    notify();
  };
  const renderRich = (): void => {
    richTouched = false;
    options.container.innerHTML =
      (parts.frontmatter ? '<details class="skill-md-frontmatter"><summary>YAML frontmatter</summary><textarea data-skill-md-frontmatter spellcheck="false" aria-label="YAML frontmatter">' + esc(parts.frontmatter) + '</textarea></details>' : '') +
      '<div class="skill-md-editor-host"></div>';
    options.container.querySelector<HTMLTextAreaElement>('[data-skill-md-frontmatter]')?.addEventListener('input', event => {
      parts = { ...parts, frontmatter: (event.target as HTMLTextAreaElement).value };
      richTouched = true;
      notify();
    });
    const host = options.container.querySelector<HTMLElement>('.skill-md-editor-host')!;
    renderHtmlPageSurface(host, skillMarkdownPage(options.skillId, options.filePath, parts.body), {
      richMarkdown: true,
      showMarkdownHelp: false,
      language: options.language,
      onMarkdownChange: body => updateBody(body, true),
      onMarkdownCommit: body => updateBody(body, false),
      onMarkdownSave: body => {
        updateBody(body, true);
        options.onRequestSave();
      },
    });
  };
  const renderSource = (): void => {
    options.container.innerHTML = '<textarea class="skill-browser-source" data-skill-md-source spellcheck="false" aria-label="Markdown source">' + esc(joinSkillMarkdownSource(parts)) + '</textarea>';
    options.container.querySelector<HTMLTextAreaElement>('[data-skill-md-source]')?.addEventListener('input', notify);
  };
  const setMode = (next: 'rich' | 'source'): void => {
    if (mode === next) return;
    const source = currentSource();
    parts = splitSkillMarkdownSource(source);
    mode = next;
    if (mode === 'rich') renderRich(); else renderSource();
    notify();
  };

  renderRich();
  return {
    isDirty: () => currentSource() !== originalSource,
    currentSource,
    mode: () => mode,
    setMode,
    markSaved(source: string): void {
      originalSource = source;
      parts = splitSkillMarkdownSource(source);
      if (mode === 'source') {
        const textarea = options.container.querySelector<HTMLTextAreaElement>('[data-skill-md-source]');
        if (textarea) textarea.value = source;
      }
      richTouched = false;
      notify();
    },
  };
}
