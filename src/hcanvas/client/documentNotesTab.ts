import { basicSetup, EditorView } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { markdown } from '@codemirror/lang-markdown';
import type { HcDocument } from '../types.js';
import { translatePhrase } from './i18n.js';
import { esc } from './utils.js';

export interface DocumentNotesTabOptions {
  docId: string;
  title: string;
  request<T>(path: string, init?: RequestInit): Promise<T>;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  copyText(text: string, message: string): void;
  workspace?: string;
}

export function createDocumentNotesTab(options: DocumentNotesTabOptions): {
  id: string;
  title: string;
  icon?: string;
  mount(host: HTMLElement): { dispose(): void };
} {
  return {
    id: 'notes:' + options.docId,
    title: '说明 · ' + (options.title.length > 16 ? options.title.slice(0, 14) + '…' : options.title),
    icon: '📝',
    mount(host: HTMLElement) {
      host.classList.add('doc-notes-host');
      const container = document.createElement('div');
      container.className = 'doc-notes-container';
      host.appendChild(container);

      const header = document.createElement('div');
      header.className = 'doc-notes-header';
      header.innerHTML = '<div class="doc-notes-title"><strong>' + esc(translatePhrase('Document notes')) + '</strong><small>' + esc(options.title) + '</small></div>' +
        '<div class="doc-notes-actions"><button type="button" class="btn tiny" data-notes-copy-cli>' + esc(translatePhrase('Document notes CLI')) + '</button><button type="button" class="btn tiny primary" data-notes-save>' + esc(translatePhrase('Save')) + '</button></div>';
      container.appendChild(header);

      const cliHint = document.createElement('div');
      cliHint.className = 'doc-notes-cli-hint';
      cliHint.innerHTML = '<p class="muted">' + esc(translatePhrase('Agents can read this document\'s notes using the CLI command below. Use it to understand the document\'s purpose, conventions and structure.')) + '</p>' +
        '<div class="doc-notes-cli-cmd"><code id="docNotesCliCmd">hcanvas notes ' + esc(options.docId) + (options.workspace ? ' --workspace ' + esc(options.workspace) : '') + ' --pretty</code></div>' +
        '<p class="muted" style="margin-top:6px;font-size:10px">' + esc(translatePhrase('To update notes: hcanvas notes ' + options.docId + ' --set "your notes here"')) + '</p>';
      container.appendChild(cliHint);

      const editorHost = document.createElement('div');
      editorHost.className = 'doc-notes-editor-host';
      container.appendChild(editorHost);

      let editor: EditorView | null = null;
      let currentNotes = '';
      let dirty = false;

      const saveButton = header.querySelector<HTMLButtonElement>('[data-notes-save]')!;
      const copyButton = header.querySelector<HTMLButtonElement>('[data-notes-copy-cli]')!;

      const updateDirty = (): void => {
        dirty = editor ? editor.state.doc.toString() !== currentNotes : false;
        saveButton.disabled = !dirty;
        saveButton.textContent = dirty ? translatePhrase('Save') : translatePhrase('Saved');
      };

      const load = async (): Promise<void> => {
        try {
          const result = await options.request<{ doc: HcDocument }>('/api/docs/' + options.docId);
          currentNotes = result.doc.notes || '';
          if (editor) {
            editor.dispatch({ changes: { from: 0, to: editor.state.doc.length, insert: currentNotes } });
          } else {
            editor = new EditorView({
              doc: currentNotes,
              extensions: [
                basicSetup,
                markdown(),
                EditorView.updateListener.of(update => {
                  if (update.docChanged) updateDirty();
                }),
              ],
              parent: editorHost,
            });
          }
          updateDirty();
        } catch (error) {
          options.toast(error instanceof Error ? error.message : String(error), 'error');
        }
      };

      const save = async (): Promise<void> => {
        if (!editor || !dirty) return;
        try {
          const notes = editor.state.doc.toString();
          await options.request('/api/docs/' + options.docId + '/notes', {
            method: 'PATCH',
            body: JSON.stringify({ notes }),
          });
          currentNotes = notes;
          updateDirty();
          options.toast(translatePhrase('Notes saved'), 'success');
        } catch (error) {
          options.toast(error instanceof Error ? error.message : String(error), 'error');
        }
      };

      saveButton.addEventListener('click', () => { void save(); });
      copyButton.addEventListener('click', () => {
        const cmd = 'hcanvas notes ' + options.docId + (options.workspace ? ' --workspace ' + options.workspace : '') + ' --pretty';
        options.copyText(cmd, translatePhrase('Document notes CLI'));
      });

      // Expose a helper for agents to discover the notes update command.
      const helpButton = document.createElement('button');
      helpButton.type = 'button';
      helpButton.className = 'btn tiny';
      helpButton.textContent = translatePhrase('Agent guide');
      helpButton.addEventListener('click', () => {
        const guide = [
          'hcanvas notes ' + options.docId + (options.workspace ? ' --workspace ' + options.workspace : '') + ' --pretty',
          '',
          'To update notes:',
          'hcanvas notes ' + options.docId + ' --set "Your markdown notes here"',
          '',
          'The notes field is a Markdown document that describes this canvas document\'s purpose, conventions and structure. Agents should read it before editing.',
        ].join('\n');
        options.copyText(guide, translatePhrase('Agent guide copied'));
      });
      header.querySelector('.doc-notes-actions')?.insertBefore(helpButton, saveButton);

      void load();

      return {
        dispose: () => {
          editor?.destroy();
          editor = null;
        },
      };
    },
  };
}
