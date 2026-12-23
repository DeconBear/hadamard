import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { orchadamaDocumentPath, resolveOrchadamaDataRoot } from '../src/orchadama/dataRoot.js';

describe('orchadama data root', () => {
  it('uses only orchadama-specific environment variables', () => {
    const configured = path.join(os.tmpdir(), 'orchadama-configured');
    expect(resolveOrchadamaDataRoot({ ORCHADAMA_CONFIG_HOME: configured })).toBe(path.resolve(configured));
    expect(resolveOrchadamaDataRoot({ ORCHADAMA_HOME: configured })).toBe(path.resolve(configured));
    expect(resolveOrchadamaDataRoot({ HADAMARD_HOME: path.join(os.tmpdir(), 'must-not-be-used') }))
      .toBe(path.resolve(os.homedir(), '.orchadama'));
  });

  it('keeps the fixed document under the independent state root', () => {
    const root = path.join(os.tmpdir(), 'orchadama-state');
    const document = orchadamaDocumentPath(root);
    expect(document.startsWith(path.resolve(root))).toBe(true);
    expect(document).not.toContain('.hadamard');
    expect(document.endsWith(path.join('documents', 'main.json'))).toBe(true);
  });
});
