import { cp, mkdir, readdir, rm } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const staging = path.join(root, 'packages', 'orchadama');
const build = spawnSync(process.execPath, [path.join(root, 'scripts', 'build', 'build-orchadama.mjs')], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);
for (const name of ['bin', 'dist', 'orchadama.version.json']) {
  await rm(path.join(staging, name), { recursive: true, force: true });
}
for (const name of await readdir(staging)) {
  if (name.endsWith('.tgz')) await rm(path.join(staging, name), { force: true });
}
await mkdir(path.join(staging, 'bin'), { recursive: true });
await cp(path.join(root, 'bin', 'orchadama.js'), path.join(staging, 'bin', 'orchadama.js'));
await cp(path.join(root, 'dist', 'orchadama'), path.join(staging, 'dist', 'orchadama'), { recursive: true });
await cp(path.join(root, 'orchadama.version.json'), path.join(staging, 'orchadama.version.json'));
console.log('orchadama package staged: ' + staging);
