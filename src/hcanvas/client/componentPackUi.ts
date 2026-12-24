import type { HcComponentPack } from '../componentPack.js';
import type { HcBlock } from '../types.js';

export function componentPackExportMarkup(block: HcBlock): string {
  if (block.type !== 'svg' && block.shape !== 'frame') return '';
  return '<section class="inspector-section component-pack-section"><div class="inspector-title">Offline component pack</div>' +
    '<button type="button" class="btn tiny" id="componentPackExportBtn">Export .hcanvas-pack</button>' +
    '<p class="inspector-note">Exports this component with its structure, parameters and metadata. No server account required.</p></section>';
}

export function componentPackImportMarkup(): string {
  return '<section class="inspector-section component-pack-section"><div class="inspector-title">Offline component pack</div>' +
    '<div class="actions-row"><button type="button" class="btn tiny" id="componentPackImportBtn">Import .hcanvas-pack</button></div>' +
    '<input id="componentPackFileInput" type="file" accept=".hcanvas-pack,.json,application/json" hidden></section>';
}

export function bindComponentPackExport(root: HTMLElement, onExport: () => void): void {
  root.querySelector<HTMLButtonElement>('#componentPackExportBtn')?.addEventListener('click', onExport);
}

export function bindComponentPackImport(root: HTMLElement, onImport: (pack: unknown) => void | Promise<void>): void {
  const input = root.querySelector<HTMLInputElement>('#componentPackFileInput');
  root.querySelector<HTMLButtonElement>('#componentPackImportBtn')?.addEventListener('click', () => input?.click());
  input?.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await onImport(JSON.parse(text) as unknown);
    } finally {
      input.value = '';
    }
  });
}

export function downloadComponentPack(pack: HcComponentPack, filename?: string): void {
  const safeName = filename || pack.id.replace(/^@/u, '').replace(/[^a-zA-Z0-9._-]+/gu, '-') + '.hcanvas-pack';
  const blob = new Blob([JSON.stringify(pack, null, 2) + '\n'], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => { URL.revokeObjectURL(url); anchor.remove(); }, 1000);
}
