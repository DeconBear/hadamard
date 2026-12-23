import { cp, mkdir, readdir, rm, writeFile, readFile, access } from 'node:fs/promises';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { buildHcanvasPackageJson } from '../lib/hcanvas-package.mjs';

const root = process.cwd();
const staging = path.join(root, 'packages', 'hadamard-canvas');

async function exists(target) {
  return access(target).then(() => true, () => false);
}

async function main() {
  // Ensure an independent Hcanvas build (no root/Hadamard build step).
  console.log('Building Hcanvas...');
  execSync('npm run build:hcanvas', { cwd: root, stdio: 'inherit' });

  // Clean generated staging outputs, but keep the tracked package source files
  // (package.json / npm-README.md / CHANGELOG.md) so the script can be run repeatedly.
  console.log('Staging package...');
  for (const name of ['.agents', 'bin', 'dist', 'assets', 'README.md']) {
    await rm(path.join(staging, name), { recursive: true, force: true });
  }
  for (const name of await readdir(staging).catch(() => [])) {
    if (name.endsWith('.tgz')) await rm(path.join(staging, name), { force: true });
  }
  await mkdir(path.join(staging, 'bin'), { recursive: true });

  // Copy Hcanvas launchers.
  await cp(path.join(root, 'bin', 'hcanvas.js'), path.join(staging, 'bin', 'hcanvas.js'));
  await cp(path.join(root, 'bin', 'hcanvas-desktop.js'), path.join(staging, 'bin', 'hcanvas-desktop.js'));

  // The portable Agent Skill shipped with the CLI (hcanvas skill install).
  await cp(
    path.join(root, '.agents', 'skills', 'hcanvas'),
    path.join(staging, '.agents', 'skills', 'hcanvas'),
    { recursive: true },
  );

  // Copy only the independent Hcanvas node closure (Hcanvas + neutral shared modules).
  const builtNode = path.join(root, 'dist', 'hcanvas-node');
  for (const forbidden of ['hadamard', 'orchadama']) {
    if (await exists(path.join(builtNode, forbidden))) {
      throw new Error('Hcanvas build closure unexpectedly contains product directory: ' + forbidden);
    }
  }
  await cp(builtNode, path.join(staging, 'dist', 'hcanvas-node'), { recursive: true });
  await cp(path.join(root, 'dist', 'hcanvas'), path.join(staging, 'dist', 'hcanvas'), { recursive: true });

  // Ship the single version source beside the compiled server and package root.
  await cp(path.join(root, 'hcanvas.version.json'), path.join(staging, 'hcanvas.version.json'));

  // Copy app icons
  await mkdir(path.join(staging, 'assets'), { recursive: true });
  for (const icon of ['hcanvas-icon.ico', 'hcanvas-icon.png']) {
    await cp(path.join(root, 'assets', icon), path.join(staging, 'assets', icon)).catch(() => {});
  }

  // Copy docs
  const readme = await readFile(path.join(root, 'packages', 'hadamard-canvas', 'npm-README.md'), 'utf8').catch(() => '');
  if (readme) {
    await writeFile(path.join(staging, 'README.md'), readme, 'utf8');
  }
  // Generate package.json
  const hcanvasVersion = JSON.parse(await readFile(path.join(root, 'hcanvas.version.json'), 'utf8')).version;
  const pkg = buildHcanvasPackageJson(hcanvasVersion);
  await writeFile(path.join(staging, 'package.json'), JSON.stringify(pkg, null, 2) + '\n', 'utf8');

  // Build the actual tarball consumed by npm publish or a manual upload.
  console.log('\nPacking npm tarball:');
  execSync('npm pack', { cwd: staging, stdio: 'inherit' });
  const tarball = 'hadamard-canvas-' + hcanvasVersion + '.tgz';
  console.log('\nPackage staged at: ' + staging);
  console.log('Tarball: ' + path.join(staging, tarball));
  console.log('Publish with: npm publish ' + path.join(staging, tarball) + ' --access public');
}

main().catch(error => { console.error(error); process.exit(1); });
