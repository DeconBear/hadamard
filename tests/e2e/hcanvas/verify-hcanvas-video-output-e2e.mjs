#!/usr/bin/env node
/**
 * Hcanvas video output E2E:
 *  - a Python cell calls display_video(path);
 *  - the Notebook renders a native <video controls> element;
 *  - the output is persisted as a workspace asset and survives a reload.
 */
import { spawn } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const port = Number(process.env.HCANVAS_VIDEO_E2E_PORT || 47010);
const SAMPLE_VIDEO_BASE64 = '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';
let browser;
let server;

function assert(name, condition, detail = '') {
  console.log((condition ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + detail : ''));
  if (!condition) throw new Error(name + (detail ? ': ' + detail : ''));
}

async function main() {
  const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-video-output-'));
  try {
    const samplePath = path.join(workspace, 'sample.mp4');
    if (process.env.HCANVAS_VIDEO_SAMPLE) await copyFile(path.resolve(process.env.HCANVAS_VIDEO_SAMPLE), samplePath);
    else await writeFile(samplePath, Buffer.from(SAMPLE_VIDEO_BASE64, 'base64'));
    await mkdir(path.join(workspace, 'extensions'), { recursive: true });
    await cp(path.join(root, 'examples/hcanvas-extensions/python-kernel'), path.join(workspace, 'extensions/python-kernel'), { recursive: true });
    server = spawn(process.execPath, ['bin/hcanvas.js', 'serve', '--workspace', workspace, '--port', String(port)], {
      cwd: root,
      env: { ...process.env, HCANVAS_CONFIG_HOME: path.join(workspace, '.config'), HCANVAS_HOME: path.join(workspace, '.home'), HADAMARD_HOME: path.join(workspace, '.home') },
      stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    });
    let output = '';
    const info = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server startup timed out: ' + output)), 20_000);
      server.stdout.on('data', chunk => {
        output += String(chunk);
        for (const line of output.split(/\r?\n/)) {
          try { const value = JSON.parse(line); if (value.url && value.token) { clearTimeout(timer); resolve(value); return; } } catch { /* startup */ }
        }
      });
      server.stderr.on('data', chunk => { output += String(chunk); });
      server.once('error', reject);
      server.once('exit', code => reject(new Error('server exited ' + code + ': ' + output)));
    });
    const base = String(info.url).replace(/\/$/, '');
    const headers = { 'x-hcanvas-token': info.token };
    const api = async (pathname, init = {}) => {
      const response = await fetch(base + pathname, { ...init, headers: { ...headers, ...(init.body ? { 'content-type': 'application/json' } : {}) } });
      return { status: response.status, body: await response.json() };
    };
    await api('/api/workspace/trust', { method: 'POST', body: JSON.stringify({ trust: 'trusted' }) });
    await api('/api/extensions/trust', { method: 'POST', body: JSON.stringify({ id: 'com.hadamard.examples.python-kernel', trusted: true }) });
    const created = await api('/api/docs', { method: 'POST', body: JSON.stringify({ title: 'Video output test', preset: { id: 'infinite', title: 'Figures', mode: 'infinite', width: 1600, height: 1000, background: '#f8f6f1', blocks: [] } }) });
    const doc = created.body.doc;
    const pythonPath = samplePath.replace(/\\/g, '/');
    const page = {
      id: 'page_video', name: 'Video', mode: 'extension', width: 1280, height: 820, background: '#ffffff',
      extension: { format: 'hadamard-notebook', data: { version: 1, defaultKernelId: 'python', variables: {}, initialVariables: {}, variablesInitialized: false, cells: [
        { id: 'video_code', kind: 'code', source: 'display_video(r"' + pythonPath + '")', language: 'python', kernelId: 'python', executable: true, outputs: [] },
      ] } },
    };
    const seeded = await api('/api/docs/' + doc.id + '/apply', { method: 'POST', body: JSON.stringify({ baseRevision: 0, ops: [{ op: 'add_page', page }] }) });
    assert('video page seeded', seeded.status === 200);

    browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
    const tab = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    tab.setDefaultTimeout(30_000);
    const errors = [];
    tab.on('pageerror', error => errors.push(error.message));
    await tab.goto(base, { waitUntil: 'domcontentloaded' });
    await tab.waitForFunction(() => Boolean(window.hcanvasAgent));
    await tab.locator('[data-sidebar-target="canvases"]').click();
    await tab.waitForTimeout(300);
    await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
    await tab.waitForTimeout(700);
    await tab.locator('[data-sidebar-target="pages"]').click();
    await tab.waitForTimeout(300);
    await tab.locator('.page-item[data-page-id="page_video"] .page-open').click();
    await tab.locator('[data-nb-cell="video_code"]').waitFor({ timeout: 30_000 });
    await tab.locator('[data-nb-cell="video_code"] [data-nb-run="video_code"]').click();

    const video = tab.locator('.nb-output video.exec-out-video').first();
    await video.waitFor({ timeout: 60_000 });
    await tab.waitForFunction(() => {
      const node = document.querySelector('.nb-output video.exec-out-video');
      return Boolean(node && node.readyState >= 2 && node.videoWidth > 0);
    }, undefined, { timeout: 20_000 });
    const playback = await video.evaluate(node => ({
      controls: node.hasAttribute('controls'),
      playsinline: node.hasAttribute('playsinline'),
      readyState: node.readyState,
      width: node.videoWidth,
      height: node.videoHeight,
      duration: node.duration,
      sourceType: node.querySelector('source')?.getAttribute('type') || '',
      src: node.currentSrc || node.getAttribute('src') || node.querySelector('source')?.getAttribute('src') || '',
    }));
    assert('video renders with native controls and the MP4 source', playback.controls && playback.playsinline && playback.sourceType === 'video/mp4', JSON.stringify(playback));
    assert('browser decodes the rendered video', playback.width > 0 && playback.height > 0 && playback.duration > 0.5, JSON.stringify(playback));

    let savedOutput;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const current = await api('/api/docs/' + doc.id);
      const savedPage = current.body.doc.pages.find(item => item.id === 'page_video');
      savedOutput = savedPage?.extension?.data?.cells?.find(cell => cell.id === 'video_code')?.outputs?.[0];
      if (savedOutput?.url?.startsWith('/api/assets/raw/')) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    assert('video output is persisted as a workspace asset', savedOutput?.kind === 'video' && savedOutput?.mime === 'video/mp4' && savedOutput?.url?.startsWith('/api/assets/raw/') && savedOutput?.size > 0, JSON.stringify(savedOutput));
    assert('saved asset URL is used by the rendered video', playback.src.includes('/api/assets/raw/') || savedOutput?.url?.includes('/api/assets/raw/'), playback.src);

    await tab.reload({ waitUntil: 'domcontentloaded' });
    await tab.waitForFunction(() => Boolean(window.hcanvasAgent));
    await tab.waitForTimeout(1000);
    await tab.locator('[data-sidebar-target="canvases"]').click();
    await tab.waitForTimeout(300);
    await tab.locator('#docsList .doc-item[data-doc-id="' + doc.id + '"]').click();
    await tab.waitForTimeout(700);
    await tab.locator('[data-sidebar-target="pages"]').click();
    await tab.waitForTimeout(300);
    await tab.locator('.page-item[data-page-id="page_video"] .page-open').click();
    const replayed = tab.locator('.nb-output video.exec-out-video').first();
    await replayed.waitFor({ timeout: 30_000 });
    await tab.waitForFunction(() => {
      const node = document.querySelector('.nb-output video.exec-out-video');
      return Boolean(node && node.readyState >= 2 && node.videoWidth > 0);
    }, undefined, { timeout: 20_000 });
    const replaySrc = await replayed.evaluate(node => node.currentSrc || node.querySelector('source')?.getAttribute('src') || '');
    assert('video output survives a page reload from its asset URL', replaySrc.includes('/api/assets/raw/'), replaySrc);

    const downloadPromise = tab.waitForEvent('download');
    await tab.locator('[data-nb-export]').click();
    const download = await downloadPromise;
    const exportedPath = await download.path();
    const exportedHtml = exportedPath ? await readFile(exportedPath, 'utf8') : '';
    assert('standalone HTML export inlines the video output', exportedHtml.includes('<video') && exportedHtml.includes('data:video/mp4;base64,'), exportedHtml.slice(0, 200));

    assert('no browser page errors', errors.length === 0, errors.join('; '));
    console.log('Hcanvas video output E2E passed');
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    if (server) server.kill();
    await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
