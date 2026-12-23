#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cp, lstat, mkdir, rm, rmdir, symlink, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { buildHcanvasPackageJson } from '../lib/hcanvas-package.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const versionFile = path.join(root, 'hcanvas.version.json');
const platformArgIndex = process.argv.indexOf('--platform');
const requestedPlatform = platformArgIndex >= 0 ? process.argv[platformArgIndex + 1] : undefined;
const hostPlatform = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'mac' : 'linux';
const platform = requestedPlatform || hostPlatform;
const targetsByPlatform = {
  win: { allowed: new Set(['portable', 'nsis']), defaults: ['portable', 'nsis'], flag: '--win' },
  linux: { allowed: new Set(['AppImage', 'deb']), defaults: ['AppImage', 'deb'], flag: '--linux' },
  mac: { allowed: new Set(['dmg', 'zip']), defaults: ['dmg', 'zip'], flag: '--mac' },
};
const platformConfig = targetsByPlatform[platform];
if (!platformConfig) {
  console.error('Unsupported Hcanvas platform: ' + platform + ' (expected win, linux or mac)');
  process.exit(1);
}
const rawArgs = process.argv.slice(2);
const cliArgs = rawArgs.filter((value, index) => value !== '--platform' && rawArgs[index - 1] !== '--platform');
const requestedTargets = cliArgs.filter(target => platformConfig.allowed.has(target));
const targets = requestedTargets.length ? requestedTargets : platformConfig.defaults;
const hcanvasVersion = JSON.parse(readFileSync(versionFile, 'utf8')).version;
if (!/^\d+\.\d+\.\d+(?:[-+].*)?$/.test(hcanvasVersion)) {
  console.error('Invalid hcanvas version: ' + hcanvasVersion);
  process.exit(1);
}

function run(command, args, extra = {}) {
  console.log('$ ' + [command, ...args].join(' '));
  execFileSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    ...extra,
  });
}

console.log('Hcanvas version: ' + hcanvasVersion);
console.log('Target platform: ' + platform + ' (' + targets.join(', ') + ')');
run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build:hcanvas']);

// Stage an Hcanvas-only application directory with its own package metadata and
// runtime files. electron-builder collects dependencies from this manifest, so the
// desktop artifact never inherits Hadamard's root package metadata or extra deps.
const appStage = path.join(root, 'dist_electron', 'hcanvas-app');

async function removeAppStage() {
  const modules = path.join(appStage, 'node_modules');
  const info = await lstat(modules).catch(() => null);
  if (info?.isSymbolicLink()) {
    // Remove only the link itself; never recurse into the shared root node_modules.
    if (process.platform === 'win32') await rmdir(modules);
    else await unlink(modules);
  }
  await rm(appStage, { recursive: true, force: true });
}

await removeAppStage();
await mkdir(appStage, { recursive: true });
for (const relative of [
  'dist/hcanvas-node',
  'dist/hcanvas',
  'bin/hcanvas.js',
  'bin/hcanvas-desktop.js',
  'assets/hcanvas-icon.png',
  'assets/hcanvas-icon.ico',
  '.agents/skills/hcanvas',
  'hcanvas.version.json',
]) {
  await cp(path.join(root, relative), path.join(appStage, relative), { recursive: true });
}
await writeFile(
  path.join(appStage, 'package.json'),
  JSON.stringify(buildHcanvasPackageJson(hcanvasVersion), null, 2) + '\n',
  'utf8',
);
// Link dependencies so electron-builder resolves only this app manifest's production
// dependency graph instead of falling back to the repository root package graph.
await symlink(
  path.join(root, 'node_modules'),
  path.join(appStage, 'node_modules'),
  process.platform === 'win32' ? 'junction' : 'dir',
);

const builderArgs = [
  'electron-builder',
  '--config', 'electron-builder.hcanvas.yml',
  '--config.directories.app=dist_electron/hcanvas-app',
  platformConfig.flag,
  ...targets,
  '--publish', 'never',
];
if (platform === 'mac') builderArgs.push('--x64', '--arm64');
else builderArgs.push('--x64');
try {
  run(process.platform === 'win32' ? 'npx.cmd' : 'npx', builderArgs, {
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: process.env.CSC_IDENTITY_AUTO_DISCOVERY || 'false' },
  });
} finally {
  await removeAppStage();
}
