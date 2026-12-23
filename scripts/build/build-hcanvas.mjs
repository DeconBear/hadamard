import { spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { existsSync } from 'node:fs';
import { copyFile, cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const nodeOutDir = path.join(root, 'dist', 'hcanvas-node');
const uiOutDir = path.join(root, 'dist', 'hcanvas');
await rm(nodeOutDir, { recursive: true, force: true });
await rm(uiOutDir, { recursive: true, force: true });

// Compile only the Hcanvas product and its neutral shared closure.
const typecheck = spawnSync(process.execPath, [
  path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
  '-p', path.join(root, 'tsconfig.hcanvas.json'),
  '--noEmit', 'false',
], { cwd: root, stdio: 'inherit' });
if (typecheck.status !== 0) process.exit(typecheck.status ?? 1);
for (const forbidden of ['hadamard', 'orchadama']) {
  if (existsSync(path.join(nodeOutDir, forbidden))) {
    throw new Error('Hcanvas build closure must not compile another product: ' + forbidden);
  }
}
if (existsSync(path.join(nodeOutDir, 'types.js'))) {
  throw new Error('Hcanvas build closure must not include the Hadamard root types facade.');
}

await mkdir(path.join(uiOutDir, 'assets'), { recursive: true });
await build({
  entryPoints: [path.join(root, 'src', 'hcanvas', 'client', 'main.ts')],
  outfile: path.join(uiOutDir, 'assets', 'app.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020'],
  sourcemap: false,
  minify: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
});
// Viewer SDK: standalone browser IIFE served by the host as
// /api/extension-sdk/hc-extension-api.js?v=1 (global name HcanvasView).
await build({
  entryPoints: [path.join(root, 'src', 'hcanvas', 'clientSdk', 'hcExtensionApi.ts')],
  outfile: path.join(uiOutDir, 'assets', 'hc-extension-api.js'),
  bundle: true,
  format: 'iife',
  globalName: 'HcanvasView',
  platform: 'browser',
  target: ['es2020'],
  sourcemap: false,
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
});
await writeFile(
  path.join(uiOutDir, 'assets', 'app.css'),
  (await readFile(path.join(root, 'src', 'canvas', 'agentChat', 'theme.css'), 'utf8')) + '\n' + (await readFile(path.join(root, 'src', 'hcanvas', 'client', 'styles.css'), 'utf8')),
);
await copyFile(path.join(root, 'node_modules', '@xterm', 'xterm', 'css', 'xterm.css'), path.join(uiOutDir, 'assets', 'xterm.css'));
await mkdir(path.join(uiOutDir, 'assets', 'katex'), { recursive: true });
await copyFile(path.join(root, 'node_modules', 'katex', 'dist', 'katex.min.css'), path.join(uiOutDir, 'assets', 'katex', 'katex.css'));
await cp(path.join(root, 'node_modules', 'katex', 'dist', 'fonts'), path.join(uiOutDir, 'assets', 'katex', 'fonts'), { recursive: true });
await copyFile(path.join(root, 'src', 'hcanvas', 'client', 'index.html'), path.join(uiOutDir, 'index.html'));
await copyFile(path.join(root, 'assets', 'hcanvas-icon.svg'), path.join(uiOutDir, 'assets', 'hcanvas-icon.svg'));
await cp(path.join(root, 'src', 'hcanvas', 'client', 'fonts'), path.join(uiOutDir, 'assets', 'fonts'), { recursive: true });

// Non-TypeScript runtime assets beside the compiled server.
const nodeProductDir = path.join(nodeOutDir, 'hcanvas');
await mkdir(nodeProductDir, { recursive: true });
await copyFile(path.join(root, 'src', 'hcanvas', 'preload.cjs'), path.join(nodeProductDir, 'preload.cjs'));
await cp(path.join(root, 'src', 'hcanvas', 'builtinExtensions'), path.join(nodeProductDir, 'builtinExtensions'), { recursive: true });
console.log('hcanvas node bundle: dist/hcanvas-node');
console.log('hcanvas UI bundle: dist/hcanvas');
