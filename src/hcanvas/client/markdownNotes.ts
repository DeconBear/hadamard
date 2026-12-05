/**
 * Collapsible Markdown note blocks.
 *
 * Source syntax (rendered by renderMarkdownHtml):
 *
 *   :::note Optional title
 *   Markdown body…
 *   :::
 *
 * A leading `collapsed` keyword after `note` starts the block folded. The
 * rendered element is a native <details class="hc-note"> so it stays keyboard
 * accessible; this module owns the in-editor interactions (click to fold,
 * double-click the title to rename) and the insertion helper shared by the
 * Markdown page slash menu and the notebook toolbar.
 */

export interface NoteInteractionsOptions {
  /** Called after a fold/unfold so the surface can persist the new state. */
  onChange?(details: HTMLElement): void;
}

export function createNoteBlock(doc: Document, language: 'en' | 'zh' = 'en', title?: string): HTMLElement {
  const details = doc.createElement('details');
  details.className = 'hc-note';
  details.setAttribute('data-hc-note', '1');
  details.open = true;
  const summary = doc.createElement('summary');
  summary.className = 'hc-note-summary';
  summary.setAttribute('aria-expanded', 'true');
  const caret = doc.createElement('span');
  caret.className = 'hc-note-caret';
  caret.setAttribute('aria-hidden', 'true');
  const titleNode = doc.createElement('span');
  titleNode.className = 'hc-note-title';
  titleNode.textContent = title || (language === 'zh' ? '笔记' : 'Note');
  summary.append(caret, titleNode);
  const body = doc.createElement('div');
  body.className = 'hc-note-body';
  const paragraph = doc.createElement('p');
  paragraph.appendChild(doc.createElement('br'));
  body.appendChild(paragraph);
  details.append(summary, body);
  return details;
}

function noteDetails(target: Element | null): { summary: HTMLElement; details: HTMLElement } | null {
  const summary = target?.closest<HTMLElement>('.hc-note-summary');
  const details = summary?.parentElement;
  if (!summary || !details || !details.classList.contains('hc-note')) return null;
  return { summary, details };
}

function clearEditing(doc: Document, except?: HTMLElement): void {
  doc.querySelectorAll<HTMLElement>('.hc-note[data-note-editing]').forEach(details => {
    if (details !== except) delete details.dataset.noteEditing;
  });
}

function focusTitle(doc: Document, details: HTMLElement): void {
  const title = details.querySelector<HTMLElement>('.hc-note-title');
  const editable = details.closest<HTMLElement>('[contenteditable="true"]');
  if (!title || !editable) return;
  editable.focus({ preventScroll: true });
  const selection = doc.getSelection();
  if (!selection) return;
  const range = doc.createRange();
  // Select the whole title so typing renames it instead of appending.
  range.selectNodeContents(title);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function installNoteInteractions(doc: Document, options: NoteInteractionsOptions = {}): () => void {
  const onClick = (event: Event): void => {
    const found = noteDetails(event.target as Element | null);
    if (!found) return;
    const { summary, details } = found;
    // Double-click enters title editing; keep the caret usable until the user
    // clicks outside the note again.
    if (details.dataset.noteEditing === '1' && (event.target as Element | null)?.closest('.hc-note-title')) return;
    event.preventDefault();
    event.stopPropagation();
    clearEditing(doc, details);
    details.toggleAttribute('open', !details.hasAttribute('open'));
    summary.setAttribute('aria-expanded', String(details.hasAttribute('open')));
    options.onChange?.(details);
  };
  const onDoubleClick = (event: Event): void => {
    const found = noteDetails(event.target as Element | null);
    if (!found) return;
    event.preventDefault();
    event.stopPropagation();
    clearEditing(doc, found.details);
    found.details.dataset.noteEditing = '1';
    focusTitle(doc, found.details);
  };
  const onPointerDown = (event: PointerEvent): void => {
    if (!(event.target as Element | null)?.closest('.hc-note[data-note-editing]')) clearEditing(doc);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' && event.key !== 'Enter') return;
    const editing = (event.target as Element | null)?.closest<HTMLElement>('.hc-note[data-note-editing]');
    if (!editing) return;
    if (event.key === 'Enter') event.preventDefault();
    delete editing.dataset.noteEditing;
  };
  doc.addEventListener('click', onClick);
  doc.addEventListener('dblclick', onDoubleClick);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('dblclick', onDoubleClick);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
  };
}
