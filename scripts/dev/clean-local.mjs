import { existsSync, mkdirSync, readdirSync, renameSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const apply = process.argv.includes('--apply');
const archiveRoot = path.join(root, 'plan', 'archive', 'local-root');
const fixed = ['coverage', '.tmp-test', '.playwright-cli', 'output', 'tmp', 'bug', 'spike'];
const dynamic = readdirSync(root).filter(name => /^\.codex-tui-test-home-/.test(name));
const targets = [...fixed, ...dynamic].filter(name => existsSync(path.join(root, name)));
const stamp = new Date().toISOString().replace(/[:.]/g, '-');

for (const name of targets) {
  const source = path.join(root, name);
  let destination = path.join(archiveRoot, name);
  if (existsSync(destination)) destination = destination + '-' + stamp;
  console.log((apply ? 'archive ' : '[dry-run] would archive ') + name + ' -> ' + path.relative(root, destination));
  if (!apply) continue;
  mkdirSync(path.dirname(destination), { recursive: true });
  renameSync(source, destination);
}
if (!targets.length) console.log('No obsolete local root artifacts found.');
else if (!apply) console.log('Run with --apply to move these ignored artifacts into plan/archive/local-root (nothing is deleted).');
