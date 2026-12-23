import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';

const root = process.cwd();
const outDir = path.join(root, 'dist', 'orchadama');
await rm(outDir, { recursive: true, force: true });
await mkdir(path.join(outDir, 'assets'), { recursive: true });
const typecheck = spawnSync(process.execPath, [
  path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
  '-p', path.join(root, 'tsconfig.orchadama.json'),
], { cwd: root, stdio: 'inherit' });
if (typecheck.status !== 0) process.exit(typecheck.status ?? 1);
await build({
  entryPoints: [path.join(root, 'src', 'orchadama', 'client', 'main.ts')],
  outfile: path.join(outDir, 'assets', 'app.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  sourcemap: false,
  minify: false,
  logLevel: 'warning',
});
await copyFile(path.join(root, 'src', 'orchadama', 'client', 'index.html'), path.join(outDir, 'index.html'));
await copyFile(path.join(root, 'src', 'orchadama', 'client', 'styles.css'), path.join(outDir, 'assets', 'app.css'));
console.log('orchadama bundle: dist/orchadama');
