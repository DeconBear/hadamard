import { uploadEditorAsset, type EditorAsset } from './editorAssetBridge.js';

export interface RichDialogValue {
  value: string;
  name?: string;
  mime?: string;
}

export interface RichDialogOptions {
  title: string;
  initial?: string;
  language: 'en' | 'zh';
  assetAccept?: string;
  normalizeUrl?(value: string): string;
}

/** Sandbox-safe shared input dialog for rich editor commands. */
function openRichDialog(doc: Document, options: RichDialogOptions): Promise<RichDialogValue | null> {
  const zh = options.language === 'zh';
  return new Promise(resolve => {
    const overlay = doc.createElement('div');
    overlay.className = 'hc-rich-dialog-backdrop';
    overlay.contentEditable = 'false';
    const form = doc.createElement('form');
    form.className = 'hc-rich-dialog' + (options.assetAccept ? ' hc-rich-asset-dialog' : '');
    const title = doc.createElement('label');
    title.textContent = options.title;
    const input = doc.createElement('input');
    input.type = 'text';
    input.value = options.initial || '';
    input.setAttribute('aria-label', options.title);
    const actions = doc.createElement('div');
    actions.className = 'hc-rich-dialog-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.textContent = zh ? '取消' : 'Cancel';
    const ok = doc.createElement('button');
    ok.type = 'button';
    ok.className = 'primary';
    ok.textContent = zh ? '确定' : 'OK';
    actions.append(cancel, ok);

    let uploadedName = '';
    let uploadedMime = '';
    let uploadButton: HTMLButtonElement | null = null;
    let status: HTMLElement | null = null;
    if (options.assetAccept) {
      const uploadRow = doc.createElement('div');
      uploadRow.className = 'hc-rich-upload-row';
      uploadButton = doc.createElement('button');
      uploadButton.type = 'button';
      uploadButton.textContent = zh ? '选择本地文件' : 'Choose local file';
      const picker = doc.createElement('input');
      picker.type = 'file';
      picker.accept = options.assetAccept;
      picker.hidden = true;
      status = doc.createElement('small');
      status.className = 'hc-rich-asset-status';
      status.textContent = zh ? '单个文件最大 32 MB' : 'Maximum 32 MB per file';
      uploadRow.append(uploadButton, picker);
      form.append(title, input, uploadRow, status, actions);
      uploadButton.addEventListener('click', () => picker.click());
      picker.addEventListener('change', () => {
        const file = picker.files?.[0];
        if (!file || !uploadButton || !status) return;
        const button = uploadButton;
        const statusElement = status;
        button.disabled = true;
        ok.disabled = true;
        statusElement.textContent = zh ? '正在上传 ' + file.name + '…' : 'Uploading ' + file.name + '…';
        void uploadEditorAsset(doc, file).then((asset: EditorAsset) => {
          uploadedName = asset.name;
          uploadedMime = asset.mime;
          input.value = asset.url;
          statusElement.textContent = (zh ? '已上传 · ' : 'Uploaded · ') + asset.name;
          statusElement.dataset.uploaded = 'true';
        }).catch(error => {
          statusElement.textContent = error instanceof Error ? error.message : String(error);
          statusElement.dataset.uploaded = 'false';
        }).finally(() => {
          button.disabled = false;
          ok.disabled = false;
        });
      });
    } else {
      form.append(title, input, actions);
    }
    overlay.appendChild(form);
    let finished = false;
    const finish = (value: RichDialogValue | null): void => {
      if (finished) return;
      finished = true;
      overlay.remove();
      resolve(value);
    };
    const accept = (): void => {
      const value = options.assetAccept && options.normalizeUrl ? options.normalizeUrl(input.value) : input.value;
      if (value) finish({ value, ...(uploadedName ? { name: uploadedName } : {}), ...(uploadedMime ? { mime: uploadedMime } : {}) });
    };
    form.addEventListener('submit', event => { event.preventDefault(); event.stopPropagation(); accept(); });
    cancel.addEventListener('click', () => finish(null));
    ok.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); accept(); });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); accept(); }
      if (event.key === 'Escape') { event.preventDefault(); finish(null); }
      event.stopPropagation();
    });
    overlay.addEventListener('pointerdown', event => {
      event.stopPropagation();
      if (event.target === overlay) finish(null);
    });
    form.addEventListener('pointerdown', event => event.stopPropagation());
    doc.body.appendChild(overlay);
    setTimeout(() => { input.focus(); input.select(); }, 0);
  });
}

export function promptRichText(doc: Document, title: string, language: 'en' | 'zh', fallback = ''): Promise<string | null> {
  return openRichDialog(doc, { title, initial: fallback, language }).then(result => result?.value ?? null);
}

export function promptRichAsset(doc: Document, title: string, language: 'en' | 'zh', accept: string, fallback: string, normalizeUrl: (value: string) => string): Promise<RichDialogValue | null> {
  return openRichDialog(doc, { title, initial: fallback, language, assetAccept: accept, normalizeUrl });
}
