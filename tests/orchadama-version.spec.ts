import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { ORCHADAMA_VERSION } from '../src/orchadama/version.js';

describe('orchadama independent version', () => {
  it('aligns source, release JSON and package metadata', () => {
    const release = JSON.parse(readFileSync('orchadama.version.json', 'utf8')) as { version: string };
    const pkg = JSON.parse(readFileSync('packages/orchadama/package.json', 'utf8')) as { version: string };
    expect(ORCHADAMA_VERSION).toBe('0.1.0');
    expect(release.version).toBe(ORCHADAMA_VERSION);
    expect(pkg.version).toBe(ORCHADAMA_VERSION);
  });
});
