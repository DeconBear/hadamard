#!/usr/bin/env node
import { spawn } from 'node:child_process';

const scriptName = process.argv[2];
const attempts = Math.max(1, Number(process.env.HCANVAS_E2E_ATTEMPTS || 3));
if (!scriptName) {
  console.error('Usage: node tests/e2e/shared/run-e2e-retry.mjs <npm-script>');
  process.exit(2);
}
const run = () => new Promise(resolve => {
  const child = spawn('npm', ['run', scriptName], { stdio: 'inherit', shell: process.platform === 'win32', env: process.env });
  child.once('error', () => resolve(1));
  child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
});
for (let attempt = 1; attempt <= attempts; attempt += 1) {
  console.log(`[e2e-retry ${attempt}/${attempts}] npm run ${scriptName}`);
  const code = await run();
  if (code === 0) process.exit(0);
  console.error(`[e2e-retry ${attempt}/${attempts}] ${scriptName} failed with exit ${code}`);
  if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 2000));
}
process.exit(1);