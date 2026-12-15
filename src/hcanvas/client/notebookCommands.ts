/** Shared command registry for the Notebook + menu and the / slash menu. */

export type NotebookCommandGroup = 'Basic' | 'Figures' | 'Runnable';

export interface NotebookCommand {
  id: string;
  label: string;
  zh: string;
  icon: string;
  group: NotebookCommandGroup;
  aliases?: string[];
}

export interface NotebookKernelChoice {
  id: string;
  label: string;
}

export const NOTEBOOK_BLOCK_COMMANDS: NotebookCommand[] = [
  { id: 'text', label: 'Text', zh: '文本', icon: 'T', group: 'Basic', aliases: ['paragraph', 'p'] },
  { id: 'h1', label: 'Heading 1', zh: '标题 1', icon: 'H1', group: 'Basic', aliases: ['heading1', 'title'] },
  { id: 'h2', label: 'Heading 2', zh: '标题 2', icon: 'H2', group: 'Basic', aliases: ['heading2'] },
  { id: 'h3', label: 'Heading 3', zh: '标题 3', icon: 'H3', group: 'Basic', aliases: ['heading3'] },
  { id: 'ul', label: 'Bullet list', zh: '无序列表', icon: '•', group: 'Basic', aliases: ['bullet', 'unordered'] },
  { id: 'ol', label: 'Numbered list', zh: '有序列表', icon: '1.', group: 'Basic', aliases: ['numbered', 'ordered'] },
  { id: 'task', label: 'Task list', zh: '任务列表', icon: '☑', group: 'Basic', aliases: ['todo', 'checkbox'] },
  { id: 'quote', label: 'Quote', zh: '引用', icon: '❝', group: 'Basic', aliases: ['blockquote'] },
  { id: 'code', label: 'Code block', zh: '代码块', icon: '</>', group: 'Basic', aliases: ['pre'] },
  { id: 'table', label: 'Table', zh: '表格', icon: '▦', group: 'Basic', aliases: ['grid'] },
  { id: 'divider', label: 'Divider', zh: '分割线', icon: '—', group: 'Basic', aliases: ['hr', 'line'] },
  { id: 'link', label: 'Link', zh: '链接', icon: '↗', group: 'Basic', aliases: ['url'] },
  { id: 'highlight', label: 'Highlight', zh: '高亮', icon: '▮', group: 'Basic', aliases: ['mark'] },
  { id: 'note', label: 'Note block', zh: '笔记块', icon: '▤', group: 'Basic', aliases: ['notes', 'callout'] },
  { id: 'formula', label: 'Formula', zh: '公式', icon: 'fx', group: 'Basic', aliases: ['math', 'latex'] },
  { id: 'image', label: 'Image', zh: '图片', icon: '🖼', group: 'Basic', aliases: ['img', 'picture'] },
  { id: 'columns', label: 'Columns', zh: '分栏', icon: '▥', group: 'Basic', aliases: ['cols', 'layout'] },
  { id: 'button', label: 'Button', zh: '按钮', icon: '▣', group: 'Basic', aliases: ['btn'] },
  { id: 'template', label: 'Template', zh: '模板', icon: '▤', group: 'Basic', aliases: ['tpl'] },
  { id: 'subdoc', label: 'Sub-document', zh: '子文档', icon: '📄', group: 'Basic', aliases: ['sub', 'child'] },
  { id: 'file', label: 'File', zh: '文件', icon: '📎', group: 'Basic', aliases: ['attachment', 'upload'] },
  { id: 'video', label: 'Video', zh: '视频', icon: '🎬', group: 'Basic', aliases: ['movie', 'mp4', 'media'] },
  { id: 'sync', label: 'Sync block', zh: '同步块', icon: '⟳', group: 'Basic', aliases: ['syncblock'] },
];

export const NOTEBOOK_FIGURE_COMMANDS: NotebookCommand[] = [
  { id: 'figure:svg', label: 'SVG diagram', zh: 'SVG 示意图', icon: '◇', group: 'Figures', aliases: ['svg'] },
  { id: 'figure:html', label: 'Interactive HTML', zh: '交互 HTML', icon: '▣', group: 'Figures', aliases: ['html'] },
  { id: 'figure:canvas', label: 'Canvas drawing', zh: '画布绘图', icon: '✎', group: 'Figures', aliases: ['canvas', 'draw', 'drawing'] },
];

export function notebookCommandLabel(command: NotebookCommand, language: 'en' | 'zh'): string {
  return language === 'zh' ? command.zh : command.label;
}

export function notebookGroupLabel(group: NotebookCommandGroup, language: 'en' | 'zh'): string {
  if (language !== 'zh') return group;
  return group === 'Basic' ? '基础' : group === 'Figures' ? '图形' : '可运行代码';
}

export function runnableNotebookCommands(kernels: NotebookKernelChoice[]): NotebookCommand[] {
  return kernels.map(kernel => ({
    id: 'runnable:' + kernel.id,
    label: kernel.label,
    zh: kernel.label,
    icon: '▶',
    group: 'Runnable' as const,
    aliases: ['run', 'runnable', kernel.id],
  }));
}

export function notebookCommandMatches(command: NotebookCommand, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return command.id.toLowerCase().startsWith(normalized)
    || command.label.toLowerCase().includes(normalized)
    || command.zh.includes(normalized)
    || Boolean(command.aliases?.some(alias => alias.toLowerCase().includes(normalized)));
}
