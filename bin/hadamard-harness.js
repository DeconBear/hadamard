#!/usr/bin/env node
// Standalone Hadamard Harness product. Starts the Harness composition root and
// its dedicated Electron window; no full-GUI launcher is loaded.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const rootDir = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);

if (args.includes('--web') || args.includes('--server') || args.includes('--help') || args.includes('-h')) {
  const { main } = await import('../dist/src/hadamard/harness/main.js');
  await main(args);
} else {
  const mainPath = fileURLToPath(new URL('../dist/src/hadamard/harness/desktop/electronMain.js', import.meta.url));
  const staticDir = fileURLToPath(new URL('../dist/harness', import.meta.url));
  if (!existsSync(mainPath)) {
    console.error('Hadamard Harness is not built yet. Run: npm run build');
    process.exit(1);
  }
  const electron = require('electron');
  const { ELECTRON_RUN_AS_NODE: _electronRunAsNode, ...inheritedEnv } = process.env;
  const child = spawn(electron, [mainPath, ...args], {
    stdio: process.platform === 'win32' ? 'ignore' : 'inherit',
    env: {
      ...inheritedEnv,
      HADAMARD_HARNESS_ROOT: rootDir,
      HADAMARD_HARNESS_STATIC_DIR: staticDir,
    },
    windowsHide: process.platform === 'win32',
    detached: process.platform === 'win32',
  });
  child.once('error', error => { console.error('Failed to start Hadamard Harness:', error); process.exit(1); });
  if (process.platform === 'win32') child.unref();
  else child.once('exit', code => process.exit(code ?? 0));
}
