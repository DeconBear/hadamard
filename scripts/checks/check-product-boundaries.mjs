import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const sourceRoot = path.resolve(process.argv[2] ?? 'src');
const productRoots = new Set(['hadamard', 'hcanvas', 'orchadama']);
const neutralRoots = new Set([
  'core',
  'runtime-v2',
  'providers-v2',
  'storage-v2',
  'keyway',
  'integrations',
  'canvas',
]);
const extensions = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);
const violations = [];

async function walk(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (['node_modules', 'dist', 'dist_electron', 'plan', '.git'].includes(entry.name)) continue;
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) result.push(...await walk(file));
    else if (entry.isFile() && extensions.has(path.extname(file))) result.push(file);
  }
  return result;
}

for (const file of await walk(sourceRoot)) {
  const relative = path.relative(sourceRoot, file).split(path.sep).join('/');
  const owner = relative.split('/')[0];
  const source = await readFile(file, 'utf8');
  const imports = [
    ...source.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g),
    ...source.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g),
    ...source.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g),
  ].map(match => match[1]);
  for (const specifier of imports) {
    let target;
    if (specifier.startsWith('.')) {
      target = path.relative(sourceRoot, path.resolve(path.dirname(file), specifier)).split(path.sep).join('/');
    } else if (specifier === 'actoviq-agent-sdk' || specifier.startsWith('actoviq-agent-sdk/')) {
      target = 'hadamard' + specifier.slice('actoviq-agent-sdk'.length);
    } else if (specifier === 'hadamard-canvas' || specifier.startsWith('hadamard-canvas/')) {
      target = 'hcanvas' + specifier.slice('hadamard-canvas'.length);
    } else {
      const alias = specifier.match(/^(?:@\/)?(hadamard|hcanvas|orchadama)(\/.*)?$/u);
      if (!alias) continue;
      target = alias[1] + (alias[2] ?? '');
    }
    const targetOwner = target.split('/')[0];
    if (productRoots.has(owner) && productRoots.has(targetOwner) && targetOwner !== owner) {
      violations.push({ kind: 'product-import', target: relative, specifier, targetOwner });
      continue;
    }
    if (neutralRoots.has(owner) && productRoots.has(targetOwner)) {
      violations.push({ kind: 'shared-to-product', target: relative, specifier, targetOwner });
      continue;
    }
    if (neutralRoots.has(owner) && targetOwner && !neutralRoots.has(targetOwner)) {
      violations.push({ kind: 'shared-to-non-shared', target: relative, specifier, targetOwner });
    }
  }
}

console.log(JSON.stringify({ sourceRoot, violations, passed: violations.length === 0 }, null, 2));
if (violations.length > 0) process.exitCode = 1;
