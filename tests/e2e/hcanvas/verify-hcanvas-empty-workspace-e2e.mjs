
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const root = process.cwd();
const rootDir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-empty-restart-'));
const workspace = path.join(rootDir, 'WPS Cloud', 'hcanvas');
await mkdir(workspace, { recursive: true });
const port = 47030;
async function start(serverPort = port) {
  const p = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(serverPort)], {
    cwd: root,
    env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let out = '';
  const info = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout ' + out)), 15000);
    p.stdout.on('data', chunk => { out += String(chunk); for (const line of out.split(/\r?\n/)) { try { const v = JSON.parse(line); if (v.url && v.token) { clearTimeout(timer); resolve(v); return; } } catch {} } });
    p.stderr.on('data', chunk => { out += String(chunk); });
    p.once('error', reject);
  });
  const api = async (pathname, init = {}) => {
    const r = await fetch(info.url.replace(/\/$/, '') + pathname, { ...init, headers: { 'x-hcanvas-token': info.token, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
    return { status: r.status, body: await r.json() };
  };
  return { p, api, url: info.url.replace(/\/$/, '') };
}
let server = await start();
const docs = (await server.api('/api/docs')).body.docs;
console.log('initial docs', docs.map(d => d.id));
const bootHtml = await (await fetch(server.url)).text();
if (!bootHtml.includes('"syncHint":"WPS Cloud Drive"')) throw new Error('WPS Cloud workspace was not detected in boot');
for (const doc of docs) console.log('delete', (await server.api('/api/docs/' + doc.id, { method: 'DELETE' })).status);
const afterDelete = await server.api('/api/docs');
const deletedRead = await server.api('/api/docs/' + docs[0].id);
const leftovers = (await readdir(path.join(workspace, 'docs'))).filter(entry => entry.endsWith('.json') || entry.includes('.tmp') || entry.includes('.deleted'));
console.log('after delete', afterDelete.body.docs.length, 'read', deletedRead.status, 'leftovers', leftovers);
if (afterDelete.body.docs.length !== 0 || deletedRead.status !== 404 || leftovers.length !== 0) throw new Error('document files or temporary artifacts remained after delete');
server.p.kill();
await new Promise(r => setTimeout(r, 1000));
server = await start(port + 1);
const afterRestart = (await server.api('/api/docs')).body.docs;
const state = (await server.api('/api/state')).body;
console.log('after restart docs', afterRestart.length, 'active', state.active);
if (afterRestart.length !== 0) throw new Error('documents reappeared after restart');
console.log('Hcanvas empty workspace restart E2E passed');
server.p.kill();
await rm(rootDir, { recursive: true, force: true }).catch(() => undefined);
