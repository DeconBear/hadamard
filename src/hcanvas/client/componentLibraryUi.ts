import type { HcComponentLibraryEntry, HcComponentLibraryScope } from '../componentLibraryStore.js';
import type { HcComponentDraft } from '../componentDraftStore.js';
import { renderComponentPackPreview, type HcComponentPack, type HcComponentPackComponent, type HcComponentPackParameter } from '../componentPack.js';
import type { HcBlock } from '../types.js';
import { esc } from './utils.js';

export interface LibrarySavePayload {
  scope: HcComponentLibraryScope;
  name: string;
  version: string;
}

export interface ComponentPreviewAction {
  id: string;
  label: string;
  primary?: boolean;
  onClick(pack: HcComponentPack, values: Record<string, Record<string, string>>): void | Promise<void>;
}

export interface ComponentPreviewOptions {
  title?: string;
  actions: ComponentPreviewAction[];
}

export function activeLibraryPack(entry: HcComponentLibraryEntry): HcComponentPack | null {
  const active = entry.versions.find(version => version.version === entry.activeVersion) || entry.versions[0];
  return active?.pack || null;
}

export function componentLibraryEntryHtml(entry: HcComponentLibraryEntry, scope: HcComponentLibraryScope): string {
  const pack = activeLibraryPack(entry);
  const previewSvg = pack?.components[0]?.preview?.svg || '';
  const preview = previewSvg ? '<span class="component-library-preview">' + previewSvg + '</span>' : '<span class="component-frame-icon" aria-hidden="true">▣</span>';
  const meta = (pack?.components.length || 0) + ' component' + ((pack?.components.length || 0) === 1 ? '' : 's') + ' · ' + (pack?.folders?.length || 0) + ' folder' + ((pack?.folders?.length || 0) === 1 ? '' : 's');
  const versionControl = entry.versions.length > 1
    ? '<select class="component-library-version" data-library-version="' + esc(entry.id) + '" aria-label="Pack version">' +
        entry.versions.map(version => '<option value="' + esc(version.version) + '"' + (version.version === entry.activeVersion ? ' selected' : '') + '>v' + esc(version.version) + '</option>').join('') +
      '</select>'
    : '<small class="component-library-version-label">v' + esc(entry.activeVersion) + '</small>';
  return '<article class="component-library-entry" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '">' +
    '<button type="button" class="component-library-main" data-library-action="preview" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '" title="Preview and try parameters">' +
      preview + '<span class="component-copy"><strong>' + esc(entry.name) + '</strong><small>' + esc(entry.id) + ' · ' + meta + '</small></span></button>' +
    '<span class="component-library-version-wrap">' + versionControl + '</span>' +
    '<span class="component-library-actions">' +
      '<button type="button" class="component-mini" data-library-action="insert" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '" title="Insert into canvas" aria-label="Insert into canvas">＋</button>' +
      '<button type="button" class="component-mini" data-library-action="export" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '" title="Export .hcanvas-pack" aria-label="Export .hcanvas-pack">⇩</button>' +
      '<button type="button" class="component-mini" data-library-action="rename" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '" title="Rename" aria-label="Rename">✎</button>' +
      '<button type="button" class="component-mini danger" data-library-action="delete" data-library-entry-id="' + esc(entry.id) + '" data-library-scope="' + esc(scope) + '" title="Delete" aria-label="Delete">×</button>' +
    '</span></article>';
}

function previewInput(componentId: string, parameter: HcComponentPackParameter, value: string): string {
  const attr = ' data-preview-component="' + esc(componentId) + '" data-preview-param="' + esc(parameter.key) + '"';
  if (parameter.type === 'select' && parameter.options?.length) {
    return '<select' + attr + '>' + parameter.options.map(option => '<option value="' + esc(option.value) + '"' + (option.value === value ? ' selected' : '') + '>' + esc(option.label) + '</option>').join('') + '</select>';
  }
  if (parameter.type === 'number') {
    const limits = (parameter.min !== undefined ? ' min="' + parameter.min + '"' : '') + (parameter.max !== undefined ? ' max="' + parameter.max + '"' : '') + (parameter.step !== undefined ? ' step="' + parameter.step + '"' : '');
    return '<input type="number"' + attr + limits + ' value="' + esc(value) + '">';
  }
  if (parameter.type === 'color' && /^#[0-9a-fA-F]{6}$/u.test(value)) {
    return '<input type="color"' + attr + ' value="' + esc(value) + '">';
  }
  return '<input type="text"' + attr + ' value="' + esc(value) + '"' + (parameter.type === 'color' ? ' placeholder="#rrggbb"' : '') + '>';
}

function structureMarkup(component: HcComponentPackComponent): string {
  if (component.kind === 'svg' || !component.root) return '';
  const blocks: HcBlock[] = [component.root, ...(component.children || [])];
  const byId = new Map(blocks.map(block => [block.id, block]));
  const depthOf = (block: HcBlock): number => {
    let depth = 0;
    let current = block;
    const seen = new Set<string>();
    while (current.frameId && !seen.has(current.frameId)) {
      seen.add(current.frameId);
      const parent = byId.get(current.frameId);
      if (!parent) break;
      depth += 1;
      current = parent;
    }
    return depth;
  };
  return '<ul class="pack-preview-structure">' + blocks.map(block => {
    const depth = depthOf(block);
    const role = block.id === component.root?.id ? 'Frame' : block.shape === 'frame' ? 'Frame' : block.type.toUpperCase();
    return '<li style="--pack-depth:' + depth + '"><span class="pack-structure-role">' + esc(role) + '</span><span>' + esc(block.name || block.id) + '</span><small>' + Math.round(block.w) + '×' + Math.round(block.h) + '</small></li>';
  }).join('') + '</ul>';
}

function folderTreeMarkup(pack: HcComponentPack): string {
  const folders = pack.folders || [];
  if (!folders.length) return '';
  const ids = new Set(folders.map(folder => folder.id));
  const depthOf = (id: string): number => {
    let depth = 0;
    let current = folders.find(folder => folder.id === id);
    const seen = new Set<string>();
    while (current?.parentId && ids.has(current.parentId) && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      depth += 1;
      current = folders.find(folder => folder.id === current?.parentId);
    }
    return depth;
  };
  return '<section class="pack-preview-folders"><div class="inspector-title">Folders</div><ul>' + folders.map(folder =>
    '<li style="--pack-depth:' + depthOf(folder.id) + '"><span>▸ ' + esc(folder.name) + '</span><small>' + folder.componentIds.length + ' component' + (folder.componentIds.length === 1 ? '' : 's') + '</small></li>'
  ).join('') + '</ul></section>';
}

export function componentDraftEntryHtml(draft: HcComponentDraft): string {
  const previewSvg = draft.pack.components[0]?.preview?.svg || '';
  const preview = previewSvg ? '<span class="component-library-preview">' + previewSvg + '</span>' : '<span class="component-frame-icon" aria-hidden="true">▣</span>';
  const meta = (draft.summary || draft.pack.description || 'Pending AI component draft').slice(0, 140);
  return '<article class="component-draft-entry" data-component-draft-id="' + esc(draft.id) + '">' +
    '<button type="button" class="component-library-main" data-draft-action="preview" data-draft-id="' + esc(draft.id) + '" title="Preview AI draft">' +
      preview + '<span class="component-copy"><strong>' + esc(draft.pack.name) + '</strong><small>' + esc(meta) + '</small></span></button>' +
    '<span class="component-library-actions">' +
      '<button type="button" class="component-mini" data-draft-action="save" data-draft-id="' + esc(draft.id) + '" title="Save draft to library" aria-label="Save draft to library">⊞</button>' +
      '<button type="button" class="component-mini" data-draft-action="insert" data-draft-id="' + esc(draft.id) + '" title="Insert draft into canvas" aria-label="Insert draft into canvas">＋</button>' +
      '<button type="button" class="component-mini danger" data-draft-action="discard" data-draft-id="' + esc(draft.id) + '" title="Discard draft" aria-label="Discard draft">×</button>' +
    '</span></article>';
}

export interface ComponentDraftDialogSession {
  id: string;
  title?: string;
  preview?: string;
}

export function openComponentDraftDialog(options: {
  sessions: ComponentDraftDialogSession[];
  referenceLabel: string;
  onSubmit(payload: { prompt: string; target: { kind: 'new' } | { kind: 'existing'; sessionId: string } }): Promise<unknown>;
}): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop component-draft-dialog-backdrop';
  const sessionOptions = options.sessions.map(session =>
    '<option value="' + esc(session.id) + '">' + esc(session.title || session.preview || session.id) + '</option>'
  ).join('');
  backdrop.innerHTML = '<form class="modal small" id="componentDraftForm"><div class="modal-head"><div><strong>Generate component with Hadamard</strong><small>Creates a pending AI draft — nothing is saved or inserted until you approve it.</small></div><button type="button" class="icon-btn" data-draft-dialog-close aria-label="Close dialog">×</button></div>' +
    '<div class="modal-body">' +
      '<p class="inspector-note">Reference: ' + esc(options.referenceLabel) + '</p>' +
      '<label class="field"><span>Target conversation</span><select id="componentDraftTarget"><option value="">+ New conversation</option>' + sessionOptions + '</select></label>' +
      '<label class="field"><span>Prompt</span><textarea id="componentDraftPrompt" rows="5" placeholder="Describe the SVG component or revision you want…"></textarea></label>' +
      '<p class="muted">Hadamard submits the draft through the controlled hcanvas_component_draft tool; Hcanvas validates it and lists it as a pending AI draft.</p>' +
      '<p class="muted" id="componentDraftStatus"></p>' +
    '</div><div class="modal-foot"><button type="button" class="btn" data-draft-dialog-close>Cancel</button><button type="submit" class="btn primary" id="componentDraftSubmit">Send to Hadamard</button></div></form>';
  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  const form = backdrop.querySelector<HTMLFormElement>('#componentDraftForm')!;
  const promptInput = backdrop.querySelector<HTMLTextAreaElement>('#componentDraftPrompt')!;
  const targetInput = backdrop.querySelector<HTMLSelectElement>('#componentDraftTarget')!;
  const status = backdrop.querySelector<HTMLElement>('#componentDraftStatus')!;
  const submit = backdrop.querySelector<HTMLButtonElement>('#componentDraftSubmit')!;
  const close = (): void => {
    backdrop.remove();
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  backdrop.querySelectorAll<HTMLElement>('[data-draft-dialog-close]').forEach(button => button.addEventListener('click', close));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const prompt = promptInput.value.trim();
    if (!prompt) { status.textContent = 'Describe the component you want to generate.'; promptInput.focus(); return; }
    const sessionId = targetInput.value;
    submit.disabled = true;
    status.textContent = '';
    Promise.resolve(options.onSubmit({ prompt, target: sessionId ? { kind: 'existing', sessionId } : { kind: 'new' } })).then(() => close()).catch(error => {
      status.textContent = error instanceof Error ? error.message : String(error);
      submit.disabled = false;
    });
  });
  setTimeout(() => promptInput.focus(), 0);
}

export function openComponentPackPreview(pack: HcComponentPack, options: ComponentPreviewOptions): void {
  const values: Record<string, Record<string, string>> = {};
  for (const component of pack.components) {
    values[component.id] = Object.fromEntries(component.parameters.map(parameter => [parameter.key, parameter.default]));
  }
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop component-pack-preview-backdrop';
  const componentMarkup = pack.components.map(component => {
    const fields = component.parameters.length
      ? component.parameters.map(parameter => '<label class="field"><span>' + esc(parameter.label) + '</span>' + previewInput(component.id, parameter, values[component.id]?.[parameter.key] ?? parameter.default) + '</label>').join('')
      : '<p class="inspector-note">No adjustable parameters.</p>';
    return '<section class="pack-preview-component" data-pack-component="' + esc(component.id) + '">' +
      '<div class="pack-preview-head"><strong>' + esc(component.name) + '</strong><small>' + esc(component.kind) + ' · ' + Math.round(component.bounds.w) + '×' + Math.round(component.bounds.h) + '</small></div>' +
      '<div class="pack-preview-stage" data-preview-stage="' + esc(component.id) + '"></div>' +
      '<p class="pack-preview-error" data-preview-error="' + esc(component.id) + '" hidden></p>' +
      structureMarkup(component) +
      '<div class="pack-preview-fields">' + fields + '</div>' +
    '</section>';
  }).join('');
  const actions = options.actions.map(action =>
    '<button type="button" class="btn' + (action.primary ? ' primary' : '') + '" data-preview-action="' + esc(action.id) + '">' + esc(action.label) + '</button>'
  ).join('');
  backdrop.innerHTML = '<div class="modal pack-preview-modal" role="dialog" aria-modal="true" aria-label="' + esc(options.title || 'Component pack preview') + '">' +
    '<div class="modal-head"><div><strong>' + esc(options.title || 'Component pack preview') + '</strong><small>' + esc(pack.name) + ' · v' + esc(pack.version) + ' · ' + esc(pack.license) + '</small></div><button type="button" class="icon-btn" data-preview-close aria-label="Close dialog">×</button></div>' +
    '<div class="modal-body"><div class="pack-preview-meta"><span>' + esc(pack.id) + '</span>' + (pack.description ? '<span>' + esc(pack.description) + '</span>' : '') + (pack.tags.length ? '<span>' + pack.tags.map(tag => '#' + esc(tag)).join(' ') + '</span>' : '') + '</div>' +
      folderTreeMarkup(pack) + '<div class="pack-preview-grid">' + componentMarkup + '</div></div>' +
    '<div class="modal-foot"><button type="button" class="btn" data-preview-reset>Reset preview</button><span class="pack-preview-status" data-preview-status></span><button type="button" class="btn" data-preview-close>Close</button>' + actions + '</div></div>';
  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');

  const updatePreview = (componentId: string): void => {
    const component = pack.components.find(item => item.id === componentId);
    if (!component) return;
    const stage = Array.from(backdrop.querySelectorAll<HTMLElement>('[data-preview-stage]')).find(node => node.dataset.previewStage === componentId);
    const errorNode = Array.from(backdrop.querySelectorAll<HTMLElement>('[data-preview-error]')).find(node => node.dataset.previewError === componentId);
    if (!stage || !errorNode) return;
    try {
      const preview = renderComponentPackPreview(component, values[componentId]);
      stage.innerHTML = preview.svg;
      stage.classList.remove('has-error');
      errorNode.hidden = true;
      errorNode.textContent = '';
    } catch (error) {
      stage.innerHTML = '';
      stage.classList.add('has-error');
      errorNode.hidden = false;
      errorNode.textContent = error instanceof Error ? error.message : String(error);
    }
  };
  const close = (): void => {
    backdrop.remove();
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  backdrop.querySelectorAll<HTMLElement>('[data-preview-close]').forEach(button => button.addEventListener('click', close));
  for (const component of pack.components) updatePreview(component.id);
  backdrop.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-preview-param]').forEach(input => {
    input.addEventListener('change', () => {
      const componentId = input.dataset.previewComponent || '';
      const key = input.dataset.previewParam || '';
      if (!componentId || !key || !values[componentId]) return;
      values[componentId][key] = input.value;
      updatePreview(componentId);
    });
  });
  backdrop.querySelector('[data-preview-reset]')?.addEventListener('click', () => {
    for (const component of pack.components) {
      values[component.id] = Object.fromEntries(component.parameters.map(parameter => [parameter.key, parameter.default]));
      backdrop.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-preview-component]').forEach(input => {
        if (input.dataset.previewComponent !== component.id) return;
        const key = input.dataset.previewParam || '';
        const parameter = component.parameters.find(item => item.key === key);
        if (parameter) input.value = parameter.default;
      });
      updatePreview(component.id);
    }
    const status = backdrop.querySelector<HTMLElement>('[data-preview-status]');
    if (status) status.textContent = 'Preview reset';
  });
  backdrop.querySelectorAll<HTMLButtonElement>('[data-preview-action]').forEach(button => {
    button.addEventListener('click', () => {
      const action = options.actions.find(item => item.id === button.dataset.previewAction);
      if (!action) return;
      button.disabled = true;
      const status = backdrop.querySelector<HTMLElement>('[data-preview-status]');
      if (status) status.textContent = '';
      const snapshot = JSON.parse(JSON.stringify(values)) as Record<string, Record<string, string>>;
      Promise.resolve(action.onClick(pack, snapshot)).then(() => close()).catch(error => {
        if (status) status.textContent = error instanceof Error ? error.message : String(error);
        button.disabled = false;
      });
    });
  });
}

export function openLibrarySaveDialog(options: { defaultName: string; defaultScope: HcComponentLibraryScope; onSave(payload: LibrarySavePayload): void | Promise<void>; }): void {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop component-library-save-backdrop';
  backdrop.innerHTML = '<form class="modal small" id="componentLibrarySaveForm"><div class="modal-head"><div><strong>Save to component library</strong><small>Save the current selection or folder as a versioned pack.</small></div><button type="button" class="icon-btn" data-library-save-close aria-label="Close dialog">×</button></div>' +
    '<div class="modal-body">' +
      '<label class="field"><span>Library</span><select id="librarySaveScope"><option value="project"' + (options.defaultScope === 'project' ? ' selected' : '') + '>Project library</option><option value="user"' + (options.defaultScope === 'user' ? ' selected' : '') + '>User library</option></select></label>' +
      '<label class="field"><span>Name</span><input id="librarySaveName" autocomplete="off" value="' + esc(options.defaultName) + '"></label>' +
      '<label class="field"><span>Version</span><input id="librarySaveVersion" autocomplete="off" placeholder="Auto (1.0.0 or next patch)"></label>' +
      '<p class="muted" id="librarySaveStatus"></p>' +
    '</div><div class="modal-foot"><button type="button" class="btn" data-library-save-close>Cancel</button><button type="submit" class="btn primary" id="librarySaveConfirm">Save</button></div></form>';
  document.body.appendChild(backdrop);
  document.body.classList.add('modal-open');
  const form = backdrop.querySelector<HTMLFormElement>('#componentLibrarySaveForm')!;
  const nameInput = backdrop.querySelector<HTMLInputElement>('#librarySaveName')!;
  const scopeInput = backdrop.querySelector<HTMLSelectElement>('#librarySaveScope')!;
  const versionInput = backdrop.querySelector<HTMLInputElement>('#librarySaveVersion')!;
  const status = backdrop.querySelector<HTMLElement>('#librarySaveStatus')!;
  const submit = backdrop.querySelector<HTMLButtonElement>('#librarySaveConfirm')!;
  const close = (): void => {
    backdrop.remove();
    document.body.classList.remove('modal-open');
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    close();
  };
  document.addEventListener('keydown', onKey, true);
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(); });
  backdrop.querySelectorAll<HTMLElement>('[data-library-save-close]').forEach(button => button.addEventListener('click', close));
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) { status.textContent = 'A name is required.'; nameInput.focus(); return; }
    submit.disabled = true;
    status.textContent = '';
    Promise.resolve(options.onSave({
      scope: scopeInput.value === 'user' ? 'user' : 'project',
      name,
      version: versionInput.value.trim(),
    })).then(() => close()).catch(error => {
      status.textContent = error instanceof Error ? error.message : String(error);
      submit.disabled = false;
    });
  });
  setTimeout(() => { nameInput.focus(); nameInput.select(); }, 0);
}
