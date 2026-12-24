import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { HcAssetService } from '../src/hcanvas/assets.js';
import { buildSiteExport, exportFile } from '../src/hcanvas/export.js';
import { SITE_VIEWER_JS } from '../src/hcanvas/siteViewerAssets.js';
import { startHcSiteServer } from '../src/hcanvas/siteServer.js';
import { HCANVAS_SCHEMA, type HcBlock, type HcDocument, type HcPage } from '../src/hcanvas/types.js';

const roots: string[] = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

function block(id: string, extra: Partial<HcBlock> = {}): HcBlock {
  return { id, type: 'shape', shape: 'rect', x: 0, y: 0, w: 80, h: 60, z: 1, ...extra };
}

function makeDoc(pages: HcPage[]): HcDocument {
  return {
    schema: HCANVAS_SCHEMA, id: 'doc_site_test', title: 'Site <Demo> & "Test"', revision: 7,
    createdAt: '2026-12-24T00:00:00.000Z', updatedAt: '2026-12-24T00:00:00.000Z',
    pages, proposals: [], history: [],
  };
}

const PNG_BYTES = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==', 'base64');

function demoDoc(): HcDocument {
  const canvas: HcPage = {
    id: 'page_canvas', name: 'Finite <canvas>', mode: 'canvas', width: 640, height: 360, background: '#ffffff',
    blocks: [
      { id: 'block_text', type: 'text', x: 20, y: 20, w: 220, h: 40, z: 1, text: 'Hello canvas', style: { fontSize: 20 } },
      { id: 'block_image', type: 'image', x: 20, y: 80, w: 120, h: 80, z: 2, src: '/api/assets/raw/tok/asset_demo01', alt: 'Demo image' },
    ],
  };
  const infinite: HcPage = {
    id: 'page_infinite', name: 'Infinite board', mode: 'infinite', width: 4800, height: 3200, background: '#f8f6f1',
    blocks: [
      block('block_left', { x: -100, y: -50, w: 200, h: 100, type: 'text', text: 'Left' }),
      block('block_right', { x: 300, y: 200, w: 150, h: 80 }),
    ],
  };
  const html: HcPage = {
    id: 'page_html', name: 'HTML page', mode: 'html', width: 800, height: 450, background: '#ffffff',
    html: '<!doctype html><html><head><style>body{background:#eef}</style></head><body><h1>Live page</h1><img src="/api/assets/raw/tok/asset_demo01" alt="asset"><script>document.body.dataset.ran="1";</script></body></html>',
  };
  const notebook: HcPage = {
    id: 'page_notebook', name: 'Notebook demo', mode: 'extension', width: 1280, height: 820, background: '#ffffff',
    extension: {
      format: 'hadamard-notebook',
      data: {
        defaultKernelId: 'python',
        cells: [
          { id: 'md1', kind: 'markdown', source: '# Notes\n\nHello **math**.' },
          { id: 'code1', kind: 'code', source: 'print("hi <tag>")', language: 'python', executionCount: 2, outputs: [
            { id: 'o1', kind: 'stream', name: 'stdout', text: 'hi <tag>\n' },
            { id: 'o2', kind: 'image', mime: 'image/png', url: '/api/assets/raw/tok/asset_demo01', alt: 'plot' },
            { id: 'o3', kind: 'error', ename: 'ValueError', evalue: 'bad value', traceback: ['Traceback (most recent call last):', 'ValueError: bad value'] },
          ] },
          { id: 'code2', kind: 'code', source: '1 + 1', language: 'python', hideOutput: true, outputs: [{ id: 'o4', kind: 'text', text: 'HIDDEN_OUTPUT' }] },
        ],
      },
    },
  };
  const unknown: HcPage = {
    id: 'page_unknown', name: 'Custom extension', mode: 'extension', width: 900, height: 600, background: '#ffffff',
    extension: { format: 'custom-view', data: {} },
  };
  return makeDoc([canvas, infinite, html, notebook, unknown]);
}

function assetReader() {
  const calls: string[] = [];
  const reader = async (id: string) => {
    calls.push(id);
    return id === 'asset_demo01' ? { data: PNG_BYTES, mime: 'image/png' } : null;
  };
  return { calls, reader };
}

describe('hcanvas static site export', () => {
  it('builds page payloads for finite, infinite, html, notebook and unsupported pages', async () => {
    const { calls, reader } = assetReader();
    const built = await buildSiteExport(demoDoc(), { assetReader: reader });
    expect(built.payload).toMatchObject({ version: 1, title: 'Site <Demo> & "Test"', revision: 7 });
    expect(built.payload.pages.map(page => page.mode)).toEqual(['canvas', 'infinite', 'html', 'notebook', 'notice']);
    expect(calls).toEqual(['asset_demo01']);
    expect(Object.keys(built.files)).toEqual(['assets/asset_demo01.png']);
    expect(built.files['assets/asset_demo01.png']?.mime).toBe('image/png');
    expect(built.payload.pages[0]?.html).toContain('Hello canvas');
    expect(built.payload.pages[0]?.html).toContain('src="assets/asset_demo01.png"');
    const infinite = built.payload.pages[1]!;
    expect(infinite.width).toBe(710);
    expect(infinite.height).toBe(490);
    expect(infinite.html).toContain('left:80px;top:80px');
    expect(built.payload.pages[2]?.srcdoc).toContain('src="assets/asset_demo01.png"');
    expect(built.payload.pages[2]?.srcdoc).toContain('<script>document.body.dataset.ran="1";</script>');
    const notebook = built.payload.pages[3]!;
    expect(notebook.html).toContain('Read-only notebook snapshot');
    expect(notebook.html).toContain('<h1>Notes</h1>');
    expect(notebook.html).toContain('print(&quot;hi &lt;tag&gt;&quot;)');
    expect(notebook.html).toContain('hi &lt;tag&gt;');
    expect(notebook.html).toContain('src="assets/asset_demo01.png"');
    expect(notebook.html).toContain('ValueError: bad value');
    expect(notebook.html).not.toContain('HIDDEN_OUTPUT');
    expect(notebook.html).not.toContain('data-nb-run');
    expect(notebook.html).not.toContain('/api/kernels');
    expect(notebook.html).not.toContain('/api/assets/raw');
    expect(built.payload.pages[4]).toMatchObject({ mode: 'notice' });
    expect(built.payload.pages[4]?.notice).toContain('custom-view');
    expect(JSON.stringify(built.payload)).not.toContain('/api/assets/raw');
    expect(built.warnings).toEqual([]);
  });

  it('embeds assets as data URIs in single-file builds and warns when assets are unavailable', async () => {
    const { reader } = assetReader();
    const single = await buildSiteExport(demoDoc(), { singleFile: true, assetReader: reader });
    expect(single.files).toEqual({});
    expect(single.payload.pages[0]?.html).toContain('data:image/png;base64,');
    expect(single.payload.pages[2]?.srcdoc).toContain('data:image/png;base64,');
    expect(single.payload.pages[3]?.html).toContain('data:image/png;base64,');
    expect(JSON.stringify(single.payload)).not.toContain('/api/assets/raw');
    const missing = await buildSiteExport(demoDoc());
    expect(missing.warnings.length).toBeGreaterThan(0);
    expect(missing.payload.pages[0]?.html).toContain('/api/assets/raw/tok/asset_demo01');
    const missingAsset = await buildSiteExport(demoDoc(), { assetReader: async () => null });
    expect(missingAsset.warnings[0]).toContain('asset_demo01');
  });

  it('escapes JSON embedded in scripts and keeps html pages sandboxed', async () => {
    const doc = makeDoc([{
      id: 'page_html', name: 'Danger', mode: 'html', width: 400, height: 300, background: '#fff',
      html: '</script><script>window.top.__pwned = true;</script>',
    }]);
    const built = await buildSiteExport(doc, { singleFile: true });
    expect(built.payloadJson).not.toContain('</script>');
    expect(built.payloadJson).toContain('\\u003cscript\\u003ewindow.top');
    expect(built.payloadJson.toLowerCase()).toContain('u003c/script');
    expect(SITE_VIEWER_JS).toContain("setAttribute('sandbox', 'allow-scripts allow-forms')");
    expect(SITE_VIEWER_JS).not.toContain('allow-same-origin');
  });

  it('writes directory and single-file site bundles', async () => {
    const outDir = await tempDir('hcanvas-site-out-');
    const { reader } = assetReader();
    const dirResult = await exportFile(demoDoc(), 'site', outDir, { assetReader: reader });
    expect(dirResult).toMatchObject({ format: 'site', files: 5, warnings: [] });
    expect(dirResult.path).toBe(path.join(outDir, 'doc_site_test-site'));
    expect(dirResult.entryPath).toBe(path.join(dirResult.path, 'index.html'));
    const index = await readFile(path.join(dirResult.path, 'index.html'), 'utf8');
    expect(index).toContain('<link rel="stylesheet" href="viewer.css">');
    expect(index).toContain('<script src="data.js"></script><script src="viewer.js"></script>');
    expect(index).toContain('Site &lt;Demo&gt; &amp; &quot;Test&quot;');
    const css = await readFile(path.join(dirResult.path, 'viewer.css'), 'utf8');
    expect(css).toContain('.site-sidebar');
    expect(css).toContain('.board-viewport');
    const dataJs = await readFile(path.join(dirResult.path, 'data.js'), 'utf8');
    expect(dataJs.startsWith('window.__HC_SITE__ = ')).toBe(true);
    expect(dataJs).toContain('"mode":"infinite"');
    expect(dataJs).not.toContain('/api/assets/raw');
    const viewer = await readFile(path.join(dirResult.path, 'viewer.js'), 'utf8');
    expect(viewer).toContain('function renderPage');
    const assetStat = await stat(path.join(dirResult.path, 'assets', 'asset_demo01.png'));
    expect(assetStat.size).toBe(PNG_BYTES.byteLength);
    expect((await readFile(path.join(dirResult.path, 'assets', 'asset_demo01.png'))).equals(PNG_BYTES)).toBe(true);

    const singlePath = path.join(outDir, 'single-demo');
    const singleResult = await exportFile(demoDoc(), 'site', outDir, { singleFile: true, outPath: singlePath, assetReader: reader });
    expect(singleResult.path).toBe(singlePath + '.html');
    expect(singleResult.entryPath).toBe(singleResult.path);
    expect(singleResult.files).toBe(1);
    const html = await readFile(singleResult.path, 'utf8');
    expect(html).toContain('<style data-hc-site>');
    expect(html).toContain('data:image/png;base64,');
    expect(html).not.toContain('<script src="');
    expect((html.match(/<\/script>/g) || []).length).toBe(2);
    expect(html).toContain('u003c/script');
    expect(html).not.toContain('/api/assets/raw');
  });

  it('still rejects extension pages for older export formats', async () => {
    const outDir = await tempDir('hcanvas-site-old-');
    await expect(exportFile(demoDoc(), 'html', outDir)).rejects.toThrow(/Extension pages cannot be exported yet/);
  });

  it('reads stored assets through HcAssetService', async () => {
    const workspace = await tempDir('hcanvas-site-assets-');
    const assets = new HcAssetService(workspace);
    await assets.init();
    const saved = await assets.save({ name: 'pixel.png', mime: 'image/png', data: PNG_BYTES });
    const loaded = await assets.read(saved.id);
    expect(loaded?.mime).toBe('image/png');
    expect(loaded?.data.equals(PNG_BYTES)).toBe(true);
    expect(await assets.read('asset_missing')).toBeNull();
  });
});

describe('hcanvas static site preview server', () => {
  it('serves a directory bundle read-only without APIs or traversal', async () => {
    const root = await tempDir('hcanvas-site-serve-');
    const siteDir = path.join(root, 'site');
    await mkdir(path.join(siteDir, 'assets'), { recursive: true });
    await writeFile(path.join(root, 'secret.txt'), 'SECRET', 'utf8');
    await writeFile(path.join(siteDir, 'index.html'), '<!doctype html><title>Site</title><h1>Hello</h1>', 'utf8');
    await writeFile(path.join(siteDir, 'viewer.js'), 'console.log(1);', 'utf8');
    await writeFile(path.join(siteDir, 'assets', 'pixel.png'), PNG_BYTES);
    const server = await startHcSiteServer(siteDir, { port: 0 });
    try {
      const index = await fetch(server.url);
      expect(index.status).toBe(200);
      expect(index.headers.get('content-type')).toContain('text/html');
      expect(await index.text()).toContain('Hello');
      const js = await fetch(server.url + 'viewer.js');
      expect(js.status).toBe(200);
      expect(js.headers.get('content-type')).toContain('text/javascript');
      const png = await fetch(server.url + 'assets/pixel.png');
      expect(png.status).toBe(200);
      expect(png.headers.get('content-type')).toBe('image/png');
      const head = await fetch(server.url + 'index.html', { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(await head.text()).toBe('');
      const post = await fetch(server.url, { method: 'POST', body: 'x' });
      expect(post.status).toBe(405);
      expect(await (await fetch(server.url + '..%2fsecret.txt')).text()).not.toContain('SECRET');
      expect((await fetch(server.url + '..%2fsecret.txt')).status).toBe(404);
      expect((await fetch(server.url + 'api/kernels', { method: 'POST' })).status).toBe(405);
      expect((await fetch(server.url + 'api/kernels')).status).toBe(404);
      expect((await fetch(server.url + 'missing.html')).status).toBe(404);
    } finally {
      await server.close();
    }
  });

  it('serves a single-file site and rejects invalid targets', async () => {
    const root = await tempDir('hcanvas-site-serve-single-');
    const file = path.join(root, 'demo.html');
    await writeFile(file, '<!doctype html><h1>Single</h1>', 'utf8');
    const server = await startHcSiteServer(file, { port: 0 });
    try {
      expect(await (await fetch(server.url)).text()).toContain('Single');
      expect((await fetch(server.url + 'index.html')).status).toBe(200);
      expect((await fetch(server.url + 'other.html')).status).toBe(404);
    } finally {
      await server.close();
    }
    await expect(startHcSiteServer(path.join(root, 'missing'))).rejects.toThrow(/not found/i);
    const emptyDir = path.join(root, 'empty');
    await mkdir(emptyDir);
    await expect(startHcSiteServer(emptyDir)).rejects.toThrow(/index\.html/i);
    await expect(startHcSiteServer(path.join(root, 'nope.txt'))).rejects.toThrow(/not found/i);
  });
});

describe('hcanvas site export HTTP route', () => {
  it('returns a downloadable single-file site and writes directory exports', async () => {
    const { startHcanvasServer } = await import('../src/hcanvas/server.js');
    const workspace = await tempDir('hcanvas-site-ws-');
    const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
    try {
      const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
      const base = server.url.replace(/\/$/, '');
      const state = await (await fetch(base + '/api/state', { headers })).json() as { active?: { docId?: string } };
      const docId = state.active?.docId;
      expect(docId).toBeTruthy();
      const single = await (await fetch(base + '/api/export', { method: 'POST', headers, body: JSON.stringify({ docId, format: 'site', singleFile: true }) })).json() as { ok?: boolean; format?: string; path?: string; downloadUrl?: string };
      expect(single.ok).toBe(true);
      expect(single.format).toBe('site');
      expect(single.downloadUrl).toBeTruthy();
      const downloaded = await fetch(base + single.downloadUrl! + '&token=' + encodeURIComponent(server.token));
      expect(downloaded.status).toBe(200);
      const html = await downloaded.text();
      expect(html).toContain('window.__HC_SITE__ =');
      expect(html).toContain('<style data-hc-site>');
      const outPath = path.join(workspace, 'exported-site');
      const dirResponse = await (await fetch(base + '/api/export', { method: 'POST', headers, body: JSON.stringify({ docId, format: 'site', outPath }) })).json() as { ok?: boolean; path?: string; entryPath?: string; downloadUrl?: string; files?: number };
      expect(dirResponse.ok).toBe(true);
      expect(dirResponse.path).toBe(outPath);
      expect(dirResponse.entryPath).toBe(path.join(outPath, 'index.html'));
      expect(dirResponse.downloadUrl).toBeUndefined();
      expect(dirResponse.files || 0).toBeGreaterThanOrEqual(4);
      expect((await stat(path.join(outPath, 'index.html'))).isFile()).toBe(true);
    } finally {
      await server.close();
    }
  }, 60_000);
});
