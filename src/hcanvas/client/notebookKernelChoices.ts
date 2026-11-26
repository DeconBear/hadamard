import type { KernelDescriptor } from './kernelManager.js';
import { extensionContributions, getExtensionCatalog, type ExtensionKernelContribution } from './extensionCatalog.js';

export const MANAGE_NOTEBOOK_KERNELS = '__manage_notebook_kernels__';

export function listNotebookKernelChoices(): KernelDescriptor[] {
  const active = new Map(extensionContributions<ExtensionKernelContribution>('kernels').map(item => [item.contribution.id, item.contribution]));
  const choices: KernelDescriptor[] = [];
  for (const extension of getExtensionCatalog().extensions) {
    for (const kernel of extension.contributes.kernels) {
      const current = active.get(kernel.id);
      const disabled = !current || !extension.trusted || !extension.compatible;
      const status = !extension.compatible ? 'incompatible' : !current ? 'enable in Extensions' : !extension.trusted ? 'trust required' : '';
      choices.push({
        ...(current || kernel),
        ...(disabled ? { disabled: true } : {}),
        ...(status ? { statusLabel: status } : {}),
      });
    }
  }
  return choices;
}
