import { describe, expect, it } from 'vitest';
import { listNotebookKernelChoices, MANAGE_NOTEBOOK_KERNELS } from '../src/hcanvas/client/notebookKernelChoices.js';
import { loadExtensionCatalog } from '../src/hcanvas/client/extensionCatalog.js';

function extension(id: string, language: string, enabled: boolean, trusted: boolean) {
  return { id, name: id, enabled, trusted, compatible: true, contributes: { kernels: [{ id: language, label: language + ' 3', language, sidecar: 'sidecar' }] } };
}

describe('Notebook kernel choices', () => {
  it('keeps disabled and untrusted kernels visible with a setup explanation', async () => {
    await loadExtensionCatalog((async () => ({
      extensions: [
        extension('python-extension', 'python', true, true),
        extension('cpp-extension', 'cpp', false, false),
        extension('octave-extension', 'octave', true, false),
      ],
      trust: 'trusted',
    })) as Parameters<typeof loadExtensionCatalog>[0]);
    const choices = listNotebookKernelChoices();
    expect(choices).toHaveLength(3);
    expect(choices.find(kernel => kernel.id === 'python')?.disabled).toBeUndefined();
    expect(choices.find(kernel => kernel.id === 'cpp')).toMatchObject({ disabled: true, statusLabel: 'enable in Extensions' });
    expect(choices.find(kernel => kernel.id === 'octave')).toMatchObject({ disabled: true, statusLabel: 'trust required' });
    expect(MANAGE_NOTEBOOK_KERNELS).toBe('__manage_notebook_kernels__');
  });
});
