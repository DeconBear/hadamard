import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const layout = JSON.parse(readFileSync(path.join(root, 'etc/repo-layout.json'), 'utf8'));
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const errors = [];

const allowedDirs = new Set(layout.allowedTopLevelDirectories);
const allowedFiles = new Set(layout.allowedTopLevelFiles);
const topLevelTracked = new Set();
for (const file of tracked) {
  const top = file.includes('/') ? file.split('/')[0] : file;
  topLevelTracked.add(top);
  for (const prefix of layout.forbiddenTrackedPrefixes || []) {
    if (file.startsWith(prefix)) errors.push('generated/local path is tracked: ' + file);
  }
}
for (const entry of topLevelTracked) {
  if (!allowedDirs.has(entry) && !allowedFiles.has(entry)) errors.push('top-level tracked entry is not allowed: ' + entry);
}

const allowedLocal = new Set([...layout.allowedLocalOnly, ...allowedDirs, ...allowedFiles]);
for (const entry of readdirSync(root)) {
  if (entry === '.git' || entry === 'node_modules') continue;
  if (!allowedLocal.has(entry)) errors.push('unexpected root entry (archive or remove it, or add it to etc/repo-layout.json): ' + entry);
}

const allowedScriptSubdirs = new Set(layout.allowedScriptSubdirectories || []);
for (const file of tracked) {
  if (!file.startsWith('scripts/')) continue;
  const parts = file.split('/');
  if (parts.length === 2) {
    if (parts[1] !== 'README.md') errors.push('script must live in an allowed scripts/ subdirectory: ' + file);
  } else if (parts.length > 2 && !allowedScriptSubdirs.has(parts[1])) {
    errors.push('script directory is not allowed: scripts/' + parts[1] + '/');
  }
  if (/^scripts\/verify-[^/]+\.mjs$/.test(file) && layout.forbidVerifyScriptsAtScriptsRoot) {
    errors.push('browser E2E script belongs under tests/e2e, not scripts/: ' + file);
  }
}

const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
for (const [name, command] of Object.entries(pkg.scripts || {})) {
  if (typeof command !== 'string') continue;
  for (const match of command.matchAll(/(?:^|[&|;]\s*)node\s+([^\s"' + "'" + ']+)/g)) {
    const target = match[1];
    if (!target || target.startsWith('-') || target.startsWith('$')) continue;
    if (!existsSync(path.join(root, target))) errors.push('npm script "' + name + '" points to a missing file: ' + target);
  }
}

if (errors.length) {
  console.error('Repository layout check failed:');
  for (const error of errors) console.error('  - ' + error);
  process.exit(1);
}
console.log('Repository layout check passed (' + topLevelTracked.size + ' top-level tracked entries, ' + tracked.length + ' tracked files).');