import { uploadEditorAsset } from './editorAssetBridge.js';
import { sanitizeMarkdownHtml } from './markdownSanitize.js';
import { createEnhancedTable } from './enhancedTable.js';

export type RichBlockLanguage = 'en' | 'zh';

export interface RichBlockResult {
  element: HTMLElement;
  after?: HTMLElement;
  caret?: HTMLElement;
}

export const RICH_BLOCK_COMMAND_IDS = new Set(['link', 'image', 'columns', 'button', 'template', 'subdoc', 'file', 'video', 'table', 'sync']);

function paragraph(doc: Document): HTMLElement {
  const p = doc.createElement('p');
  p.appendChild(doc.createElement('br'));
  return p;
}

function text(value: string | null, fallback: string): string {
  const trimmed = value?.trim() || '';
  return trimmed || fallback;
}

export function normalizeRichUrl(value: string): string {
  const url = value.trim();
  if (!url) return '';
  if (new RegExp('^(?:https?:|mailto:|hc:|file:|data:|blob:|/|#)', 'i').test(url)) return url;
  return 'https://' + url;
}

function prompt(doc: Document, language: RichBlockLanguage, zh: string, en: string, fallback = ''): Promise<string | null> {
  return new Promise(resolve => {
    const overlay = doc.createElement('div');
    overlay.className = 'hc-rich-dialog-backdrop';
    overlay.contentEditable = 'false';
    const form = doc.createElement('form');
    form.className = 'hc-rich-dialog';
    const title = doc.createElement('label');
    title.textContent = language === 'zh' ? zh : en;
    const input = doc.createElement('input');
    input.type = 'text';
    input.value = fallback;
    input.setAttribute('aria-label', language === 'zh' ? zh : en);
    const actions = doc.createElement('div');
    actions.className = 'hc-rich-dialog-actions';
    const cancel = doc.createElement('button');
    cancel.type = 'button';
    cancel.textContent = language === 'zh' ? '取消' : 'Cancel';
    const ok = doc.createElement('button');
    // Sandboxed Markdown iframes do not allow form submission; use a direct
    // button action instead of relying on the form submit event.
    ok.type = 'button';
    ok.className = 'primary';
    ok.textContent = language === 'zh' ? '确定' : 'OK';
    actions.append(cancel, ok);
    form.append(title, input, actions);
    overlay.appendChild(form);
    const finish = (value: string | null): void => {
      overlay.remove();
      resolve(value);
    };
    form.addEventListener('submit', event => {
      event.preventDefault();
      event.stopPropagation();
      finish(input.value);
    });
    cancel.addEventListener('click', () => finish(null));
    ok.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      finish(input.value);
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); finish(input.value); }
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

interface AssetPromptValue {
  url: string;
  name?: string;
  mime?: string;
}

function promptAsset(doc: Document, language: RichBlockLanguage, accept: string, fallback: string): Promise<AssetPromptValue | null> {
  const zh = language === 'zh';
  return new Promise(resolve => {
    const overlay = doc.createElement('div');
    overlay.className = 'hc-rich-dialog-backdrop';
    overlay.contentEditable = 'false';
    const form = doc.createElement('form');
    form.className = 'hc-rich-dialog hc-rich-asset-dialog';
    const title = doc.createElement('label');
    title.textContent = zh ? '输入资源地址，或选择本地文件上传' : 'Enter a URL or upload a local file';
    const input = doc.createElement('input');
    input.type = 'text';
    input.value = fallback;
    input.setAttribute('aria-label', zh ? '资源地址' : 'Asset URL');
    const uploadRow = doc.createElement('div');
    uploadRow.className = 'hc-rich-upload-row';
    const uploadButton = doc.createElement('button');
    uploadButton.type = 'button';
    uploadButton.textContent = zh ? '选择本地文件' : 'Choose local file';
    const picker = doc.createElement('input');
    picker.type = 'file';
    picker.accept = accept;
    picker.hidden = true;
    const status = doc.createElement('small');
    status.className = 'hc-rich-asset-status';
    status.textContent = zh ? '单个文件最大 32 MB' : 'Maximum 32 MB per file';
    uploadRow.append(uploadButton, picker);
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
    form.append(title, input, uploadRow, status, actions);
    overlay.appendChild(form);
    let uploadedName = '';
    let uploadedMime = '';
    let finished = false;
    const finish = (value: AssetPromptValue | null): void => {
      if (finished) return;
      finished = true;
      overlay.remove();
      resolve(value);
    };
    cancel.addEventListener('click', () => finish(null));
    ok.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      const url = normalizeRichUrl(input.value);
      if (url) finish({ url, ...(uploadedName ? { name: uploadedName } : {}), ...(uploadedMime ? { mime: uploadedMime } : {}) });
    });
    uploadButton.addEventListener('click', () => picker.click());
    picker.addEventListener('change', () => {
      const file = picker.files?.[0];
      if (!file) return;
      uploadButton.disabled = true;
      ok.disabled = true;
      status.textContent = zh ? '正在上传 ' + file.name + '…' : 'Uploading ' + file.name + '…';
      void uploadEditorAsset(doc, file).then(asset => {
        uploadedName = asset.name;
        uploadedMime = asset.mime;
        input.value = asset.url;
        status.textContent = (zh ? '已上传 · ' : 'Uploaded · ') + asset.name;
        status.dataset.uploaded = 'true';
      }).catch(error => {
        status.textContent = error instanceof Error ? error.message : String(error);
        status.dataset.uploaded = 'false';
      }).finally(() => {
        uploadButton.disabled = false;
        ok.disabled = false;
      });
    });
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); ok.click(); }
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

async function linkedText(doc: Document, language: RichBlockLanguage, kind: 'link' | 'button'): Promise<{ text: string; url: string } | null> {
  const label = await prompt(doc, language, kind === 'button' ? '输入按钮文字:' : '输入链接文字:', kind === 'button' ? 'Button text:' : 'Link text:', kind === 'button' ? '查看详情' : '示例链接');
  if (label === null) return null;
  const rawUrl = await prompt(doc, language, '输入链接地址（支持 https://、mailto:、hc:）:', 'Link URL (https://, mailto: or hc: supported):', 'https://example.com');
  if (rawUrl === null) return null;
  return { text: text(label, kind === 'button' ? '查看详情' : rawUrl), url: normalizeRichUrl(rawUrl) };
}

interface SavedRichTemplate {
  name: string;
  html: string;
  updatedAt: string;
}

const TEMPLATE_STORAGE_KEY = 'hc-user-templates-v1';

function savedTemplates(doc: Document): SavedRichTemplate[] {
  try {
    const parsed = JSON.parse(doc.defaultView?.localStorage.getItem(TEMPLATE_STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is SavedRichTemplate => Boolean(item && typeof item === 'object' && typeof (item as SavedRichTemplate).name === 'string' && typeof (item as SavedRichTemplate).html === 'string'));
  } catch { return []; }
}

function addTemplateToolbar(template: HTMLElement, language?: RichBlockLanguage): void {
  if (template.querySelector(':scope > .hc-template-toolbar')) return;
  const doc = template.ownerDocument;
  const toolbar = doc.createElement('div');
  toolbar.className = 'hc-template-toolbar';
  toolbar.contentEditable = 'false';
  const save = doc.createElement('button');
  const zh = language ? language === 'zh' : (doc.documentElement.lang || '').toLowerCase().startsWith('zh');
  save.type = 'button';
  save.dataset.templateSave = 'true';
  save.textContent = zh ? '保存为模板' : 'Save as template';
  save.title = zh ? '保存为可复用模板' : 'Save as reusable template';
  toolbar.appendChild(save);
  template.prepend(toolbar);
}

export function installTemplateToolbars(root: ParentNode, language?: RichBlockLanguage): void {
  root.querySelectorAll<HTMLElement>('.hc-template').forEach(template => addTemplateToolbar(template, language));
}

export function handleTemplateClick(event: MouseEvent, language?: RichBlockLanguage): boolean {
  const target = event.target as Element | null;
  const button = target?.closest<HTMLButtonElement>('[data-template-save]');
  const template = button?.closest<HTMLElement>('.hc-template');
  if (!button || !template) return false;
  event.preventDefault();
  event.stopPropagation();
  const doc = template.ownerDocument;
  const editorLanguage: RichBlockLanguage = language || ((doc.documentElement.lang || '').toLowerCase().startsWith('zh') ? 'zh' : 'en');
  void (async () => {
    const name = await prompt(doc, editorLanguage, '输入自定义模板名称:', 'Custom template name:', template.dataset.templateName || '我的模板');
    if (!name?.trim()) return;
    const clone = template.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.hc-template-toolbar').forEach(toolbar => toolbar.remove());
    const record: SavedRichTemplate = { name: name.trim(), html: sanitizeMarkdownHtml(clone.innerHTML), updatedAt: new Date().toISOString() };
    const records = savedTemplates(doc).filter(item => item.name !== record.name);
    records.push(record);
    try {
      doc.defaultView?.localStorage.setItem(TEMPLATE_STORAGE_KEY, JSON.stringify(records));
      const notice = doc.createElement('div');
      notice.className = 'hc-rich-notice';
      notice.textContent = editorLanguage === 'zh' ? '模板已保存：' + record.name : 'Template saved: ' + record.name;
      doc.body.appendChild(notice);
      setTimeout(() => notice.remove(), 2200);
    } catch {
      // Storage can be unavailable in a restricted embedded context.
    }
  })();
  return true;
}

export async function createRichBlock(doc: Document, id: string, language: RichBlockLanguage): Promise<RichBlockResult | null> {
  if (id === 'link') {
    const value = await linkedText(doc, language, 'link');
    if (!value) return null;
    const p = paragraph(doc);
    p.replaceChildren();
    const link = doc.createElement('a');
    link.href = value.url;
    link.textContent = value.text;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    p.appendChild(link);
    return { element: p };
  }

  if (id === 'image') {
    const selected = await promptAsset(doc, language, 'image/*', 'https://images.unsplash.com/photo-1518005020951-eccb494ad742?w=1200&q=80');
    if (!selected) return null;
    const alt = await prompt(doc, language, '输入图片描述和替代文字:', 'Image caption and alt text:', selected.name || '示例图片');
    if (alt === null) return null;
    const figure = doc.createElement('figure');
    figure.className = 'hc-image-block';
    const img = doc.createElement('img');
    img.src = selected.url;
    img.alt = text(alt, 'Image');
    if (selected.mime) img.dataset.mediaMime = selected.mime;
    img.loading = 'lazy';
    const caption = doc.createElement('figcaption');
    caption.textContent = text(alt, 'Image caption');
    caption.contentEditable = 'true';
    figure.append(img, caption);
    return { element: figure, after: paragraph(doc) };
  }

  if (id === 'table') return createEnhancedTable(doc, language);

  if (id === 'columns') {
    const raw = await prompt(doc, language, '输入列数（2–4）:', 'Number of columns (2–4):', '2');
    if (raw === null) return null;
    const count = Math.max(2, Math.min(4, Number.parseInt(raw, 10) || 2));
    const container = doc.createElement('div');
    container.className = 'hc-columns';
    container.dataset.columns = String(count);
    for (let index = 0; index < count; index += 1) {
      const col = doc.createElement('div');
      col.className = 'hc-column';
      col.contentEditable = 'true';
      col.innerHTML = '<p>' + (language === 'zh' ? '第 ' + (index + 1) + ' 栏' : 'Column ' + (index + 1)) + '</p>';
      container.appendChild(col);
    }
    return { element: container, after: paragraph(doc), caret: container.querySelector('.hc-column p') as HTMLElement };
  }

  if (id === 'button') {
    const value = await linkedText(doc, language, 'button');
    if (!value) return null;
    const p = paragraph(doc);
    p.replaceChildren();
    const button = doc.createElement('a');
    button.className = 'hc-button';
    button.href = value.url;
    button.textContent = value.text;
    button.target = '_blank';
    button.rel = 'noopener noreferrer';
    p.appendChild(button);
    return { element: p, after: paragraph(doc) };
  }

  if (id === 'template') {
    const customTemplates = savedTemplates(doc);
    const customHint = customTemplates.length ? (language === 'zh' ? '；自定义：' + customTemplates.map(item => item.name).join('、') : '; custom: ' + customTemplates.map(item => item.name).join(', ')) : '';
    const kind = await prompt(doc, language, '选择模板：1 会议纪要，2 项目计划，3 研究记录' + customHint + ':', 'Template: 1 Meeting notes, 2 Project plan, 3 Research log' + customHint + ':', '1');
    if (kind === null) return null;
    const saved = customTemplates.find(item => item.name === kind.trim());
    if (saved) {
      const custom = doc.createElement('section');
      custom.className = 'hc-template';
      custom.dataset.template = 'custom';
      custom.dataset.templateName = saved.name;
      custom.innerHTML = sanitizeMarkdownHtml(saved.html);
      addTemplateToolbar(custom, language);
      return { element: custom, after: paragraph(doc), caret: custom.querySelector('p') as HTMLElement };
    }
    const template = doc.createElement('section');
    template.className = 'hc-template';
    template.dataset.template = kind === '2' ? 'project-plan' : kind === '3' ? 'research-log' : 'meeting-notes';
    const title = kind === '2' ? (language === 'zh' ? '项目计划' : 'Project plan') : kind === '3' ? (language === 'zh' ? '研究记录' : 'Research log') : (language === 'zh' ? '会议纪要' : 'Meeting notes');
    const heading = doc.createElement('h2');
    heading.textContent = title;
    template.appendChild(heading);
    const entries = kind === '2'
      ? (language === 'zh' ? ['目标与验收标准', '任务与负责人', '里程碑', '风险与依赖'] : ['Goals and acceptance criteria', 'Tasks and owners', 'Milestones', 'Risks and dependencies'])
      : kind === '3'
        ? (language === 'zh' ? ['研究问题', '方法与数据', '实验结果', '结论与后续'] : ['Research question', 'Method and data', 'Results', 'Conclusions and next steps'])
        : (language === 'zh' ? ['会议信息', '讨论要点', '决定事项', '后续任务'] : ['Meeting details', 'Discussion notes', 'Decisions', 'Action items']);
    for (const entry of entries) {
      const h3 = doc.createElement('h3');
      h3.textContent = entry;
      const p = paragraph(doc);
      template.append(h3, p);
    }
    addTemplateToolbar(template, language);
    return { element: template, after: paragraph(doc), caret: template.querySelector('p') as HTMLElement };
  }

  if (id === 'subdoc') {
    const docId = await prompt(doc, language, '输入要链接的文档 ID（doc_…）:', 'Document ID to link (doc_…):', 'doc_');
    if (docId === null) return null;
    let normalizedId = docId.trim();
    if (normalizedId.startsWith('hc://doc/')) normalizedId = normalizedId.slice('hc://doc/'.length);
    if (normalizedId.endsWith('/')) normalizedId = normalizedId.slice(0, -1);
    if (!/^doc_[A-Za-z0-9]+$/.test(normalizedId)) {
      const notice = doc.createElement('div');
      notice.className = 'hc-rich-notice';
      notice.textContent = language === 'zh' ? '文档 ID 格式应为 doc_…' : 'Document ID must look like doc_…';
      doc.body.appendChild(notice);
      setTimeout(() => notice.remove(), 2400);
      return null;
    }
    const title = await prompt(doc, language, '输入子文档显示名称:', 'Sub-document display name:', normalizedId);
    if (title === null) return null;
    const link = doc.createElement('a');
    link.className = 'hc-subdoc';
    link.href = 'hc://doc/' + normalizedId;
    link.dataset.hcDoc = normalizedId;
    const icon = doc.createElement('span');
    icon.className = 'hc-subdoc-icon';
    icon.textContent = '📄';
    const label = doc.createElement('span');
    label.textContent = text(title, normalizedId);
    link.append(icon, label);
    return { element: link, after: paragraph(doc) };
  }

  if (id === 'file' || id === 'video') {
    const selected = await promptAsset(doc, language, id === 'video' ? 'video/*' : '*/*', id === 'video' ? 'https://example.com/video.mp4' : 'https://example.com/file.pdf');
    if (!selected) return null;
    const isVideo = id === 'video' || selected.mime?.startsWith('video/') || /.(?:mp4|webm|mov|mkv|ogg)(?:$|[?#])/i.test(selected.url);
    if (isVideo) {
      const caption = await prompt(doc, language, '输入视频说明:', 'Video caption:', selected.name || '视频');
      if (caption === null) return null;
      const figure = doc.createElement('figure');
      figure.className = 'hc-video-block';
      const video = doc.createElement('video');
      video.src = selected.url;
      video.controls = true;
      video.preload = 'metadata';
      video.setAttribute('playsinline', '');
      if (selected.mime) video.dataset.mediaMime = selected.mime;
      const figcaption = doc.createElement('figcaption');
      figcaption.textContent = text(caption, selected.name || 'Video');
      figcaption.contentEditable = 'true';
      figure.append(video, figcaption);
      return { element: figure, after: paragraph(doc) };
    }
    const name = await prompt(doc, language, '输入文件显示名称:', 'File display name:', selected.name || '附件');
    if (name === null) return null;
    const file = doc.createElement('div');
    file.className = 'hc-file';
    const icon = doc.createElement('span');
    icon.textContent = '📎';
    const link = doc.createElement('a');
    link.href = selected.url;
    link.textContent = text(name, selected.name || selected.url.split('/').pop() || 'File');
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.setAttribute('download', '');
    file.append(icon, link);
    return { element: file, after: paragraph(doc) };
  }

  if (id === 'sync') {
    const syncId = await prompt(doc, language, '输入同步组 ID；相同 ID 的同步块会共享内容:', 'Sync group ID; blocks with the same ID share content:', 'shared-notes');
    if (syncId === null) return null;
    const sync = doc.createElement('section');
    sync.className = 'hc-sync-block';
    sync.dataset.syncId = syncId.trim() || 'shared-notes';
    const header = doc.createElement('div');
    header.className = 'hc-sync-label';
    header.contentEditable = 'false';
    header.textContent = language === 'zh' ? '⟳ 同步块 · ' + sync.dataset.syncId : '⟳ Sync block · ' + sync.dataset.syncId;
    const body = doc.createElement('div');
    body.className = 'hc-sync-body';
    body.contentEditable = 'true';
    body.innerHTML = '<p>' + (language === 'zh' ? '在这里输入共享内容' : 'Write shared content here') + '</p>';
    sync.append(header, body);
    return { element: sync, after: paragraph(doc), caret: body.querySelector('p') as HTMLElement };
  }

  return null;
}

/** Insert a rich block without nesting it inside a list item or replacing the whole list. */
export function placeRichBlock(block: HTMLElement, result: RichBlockResult): void {
  const container = block.closest('.hc-sync-block, .hc-template, .hc-columns, .hc-file, .hc-image-block, .hc-video-block');
  if (container && container !== block) {
    // Slash commands inside an existing rich block insert a sibling after it,
    // rather than nesting another rich block or replacing its text paragraph.
    container.after(result.element);
  } else if (block.tagName.toLowerCase() === 'li' && block.parentElement) {
    block.parentElement.after(result.element);
    block.remove();
  } else if (/^(?:ul|ol)$/i.test(block.tagName)) {
    block.after(result.element);
  } else {
    block.replaceWith(result.element);
  }
  if (result.after) result.element.after(result.after);
}

export function broadcastSyncBlockUpdate(block: HTMLElement, pageId: string): void {
  const syncId = block.dataset.syncId || '';
  const body = block.querySelector<HTMLElement>('.hc-sync-body');
  if (!syncId || !body) return;
  const doc = block.ownerDocument;
  const html = body.innerHTML;
  doc.querySelectorAll<HTMLElement>('.hc-sync-block[data-sync-id]').forEach(mirror => {
    if (mirror === block || mirror.dataset.syncId !== syncId) return;
    const mirrorBody = mirror.querySelector<HTMLElement>('.hc-sync-body');
    if (!mirrorBody || mirrorBody.innerHTML === html) return;
    mirrorBody.innerHTML = html;
    mirrorBody.dispatchEvent(new Event('input', { bubbles: true }));
  });
  doc.defaultView?.parent.postMessage({ type: 'hcanvas:sync-block-update', syncId, html, pageId }, '*');
}

export function installTaskCheckboxes(root: ParentNode): void {
  root.querySelectorAll<HTMLLIElement>('li[data-checked]').forEach(item => {
    const checkbox = item.querySelector<HTMLInputElement>('input[type="checkbox"]');
    if (checkbox) checkbox.checked = item.dataset.checked === 'true';
  });
}

export function handleRichBlockClick(event: MouseEvent, pageId: string): boolean {
  const target = event.target as Element | null;
  const external = target?.closest<HTMLAnchorElement>('a[href]:not([data-hc-doc])');
  if (external) {
    const href = external.getAttribute('href') || '';
    if (/^(?:https?:|mailto:)/i.test(href) || href.startsWith('/api/assets/')) {
      event.preventDefault();
      event.stopPropagation();
      const view = (event.currentTarget as Document).defaultView || window;
      const url = href.startsWith('/api/assets/') ? new URL(href, view.location.href).href : href;
      view.parent.postMessage({ type: 'hcanvas:open-external', url, pageId }, '*');
      return true;
    }
  }
  const link = target?.closest<HTMLAnchorElement>('a[data-hc-doc]');
  if (!link) return false;
  event.preventDefault();
  event.stopPropagation();
  const docId = link.dataset.hcDoc || '';
  (event.currentTarget as Document | HTMLElement)?.dispatchEvent(new CustomEvent('hcanvas:rich-open-document', { bubbles: true, detail: { docId, pageId } }));
  const view = (event.currentTarget as Document).defaultView || window;
  view.parent.postMessage({ type: 'hcanvas:rich-open-document', docId, pageId }, '*');
  return true;
}

export async function handleRichBlockContextMenu(event: MouseEvent, language: RichBlockLanguage, onChange: () => void): Promise<boolean> {
  const target = event.target as Element | null;
  if (!target) return false;
  const doc = target.ownerDocument;
  const image = target.closest('.hc-image-block');
  if (image) {
    event.preventDefault();
    event.stopPropagation();
    const img = image.querySelector('img');
    const raw = await prompt(doc, language, '编辑图片地址:', 'Edit image URL:', img?.getAttribute('src') || '');
    if (raw !== null && img) img.src = normalizeRichUrl(raw);
    const caption = image.querySelector('figcaption');
    const alt = await prompt(doc, language, '编辑图片说明:', 'Edit image caption:', caption?.textContent || '');
    if (alt !== null && caption) caption.textContent = alt;
    if (img && alt !== null) img.alt = alt;
    onChange();
    return true;
  }
  const anchor = target.closest<HTMLAnchorElement>('a[href]');
  if (!anchor) return false;
  event.preventDefault();
  event.stopPropagation();
  if (anchor.dataset.hcDoc) {
    const id = await prompt(doc, language, '编辑文档 ID:', 'Edit document ID:', anchor.dataset.hcDoc);
    if (id && /^doc_[A-Za-z0-9]+$/.test(id.trim())) {
      anchor.dataset.hcDoc = id.trim();
      anchor.href = 'hc://doc/' + id.trim();
      const title = await prompt(doc, language, '编辑显示名称:', 'Edit display name:', anchor.textContent || id);
      if (title !== null) anchor.textContent = title;
      onChange();
    }
    return true;
  }
  const url = await prompt(doc, language, '编辑链接地址:', 'Edit link URL:', anchor.href);
  if (url !== null) anchor.href = normalizeRichUrl(url);
  const label = await prompt(doc, language, '编辑链接文字:', 'Edit link text:', anchor.textContent || '');
  if (label !== null) anchor.textContent = label;
  onChange();
  return true;
}