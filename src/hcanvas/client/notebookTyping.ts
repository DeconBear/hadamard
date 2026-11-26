import type { KernelDescriptor } from './kernelManager.js';
import { attachMarkdownWysiwyg } from './markdownWysiwyg.js';
import { getLanguage } from './i18n.js';

export function installNotebookTyping(root: HTMLElement, scopeKey: string, kernels: KernelDescriptor[]): () => void {
  return attachMarkdownWysiwyg(document, scopeKey, getLanguage(), {
    root,
    editableSelector: '[data-nb-markdown-view]',
    runnableKernels: () => kernels.map(kernel => ({ id: kernel.id, label: kernel.label || kernel.language || kernel.id })),
    openFormula: math => {
      math.dispatchEvent(new CustomEvent('hcanvas:notebook-formula-open', { bubbles: true }));
    },
    insertRunnable: (kernelId, block) => {
      block.dispatchEvent(new CustomEvent('hcanvas:notebook-insert-code', { bubbles: true, detail: { kernelId, block } }));
    },
  });
}
