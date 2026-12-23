import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function readVersion(): string {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(moduleDir, '..', '..', 'orchadama.version.json'),
    path.resolve(moduleDir, '..', '..', '..', 'orchadama.version.json'),
    path.resolve(process.cwd(), 'orchadama.version.json'),
  ];
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(readFileSync(candidate, 'utf8')) as { version?: unknown };
      if (typeof value.version === 'string' && /^\d+\.\d+\.\d+(?:[-+].*)?$/u.test(value.version)) return value.version;
    } catch {
      // Try the next known source/package location.
    }
  }
  throw new Error('Cannot resolve orchadama.version.json from the source tree or package root.');
}

export const ORCHADAMA_VERSION = readVersion();
