import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  HADAMARD_BRAND_ICON,
  hadamardBrandIconHtml,
  hadamardBrandLogoSvgBody,
} from '../src/hadamard/gui/hadamardBrand.js';
import {
  createHadamardGuiClientScript,
  createHadamardGuiHtml,
} from '../src/hadamard/gui/hadamardGui.js';

describe('Hadamard brand mark single source', () => {
  it('uses the canonical brand mark for chrome and the default runtime status', () => {
    const html = createHadamardGuiHtml();
    const icon = hadamardBrandIconHtml();
    const brandMark = html.match(/<span class="brand-mark">([\s\S]*?)<\/span>\s*<span class="brand-name">/u)?.[1];
    expect(brandMark).toBe(icon);
    const runtimeIcon = html.match(/<span class="composer-meta-icon" id="composerMetaRuntimeIcon">([\s\S]*?)<\/span>/u)?.[1];
    expect(runtimeIcon).toBe(icon);
    expect(runtimeIcon).toContain(hadamardBrandLogoSvgBody());

    const script = createHadamardGuiClientScript();
    expect(script).toContain(`const HADAMARD_BRAND_ICON = ${JSON.stringify(HADAMARD_BRAND_ICON)};`);
    expect(script).toContain('let executionIcon = HADAMARD_BRAND_ICON;');
    expect(script).toContain('logo: ' + JSON.stringify(hadamardBrandLogoSvgBody()));
  });

  it('keeps the packaged PNG and Windows multi-size ICO derived from the shared brand data', () => {
    const root = path.resolve(import.meta.dirname, '..');
    const output = execFileSync(
      process.execPath,
      [path.join(root, 'scripts', 'build', 'generate-gui-icon.mjs'), '--check'],
      { cwd: root, encoding: 'utf8' },
    );
    expect(output).toContain('hadamard-icon.png and hadamard-icon.ico match shared brand mark data');

    const ico = readFileSync(path.join(root, 'assets', 'hadamard-icon.ico'));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBe(7);
    const sizes: number[] = [];
    for (let index = 0; index < count; index += 1) {
      const offset = 6 + index * 16;
      const width = ico[offset] || 256;
      const height = ico[offset + 1] || 256;
      expect(width).toBe(height);
      sizes.push(width);
      const bytes = ico.readUInt32LE(offset + 8);
      const imageOffset = ico.readUInt32LE(offset + 12);
      expect(bytes).toBeGreaterThan(0);
      expect(imageOffset + bytes).toBeLessThanOrEqual(ico.length);
    }
    expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
  });
});
