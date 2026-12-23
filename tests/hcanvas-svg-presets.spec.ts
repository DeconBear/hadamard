import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { applySvgFieldValue, inspectSvgFields, normalizeSvgHexColor } from '../src/hcanvas/svgFields.js';
import { svgGraphicPlugin } from '../src/hcanvas/plugins/svgGraphic.js';
import { BUILTIN_SVG_PRESETS, findBuiltinSvgPreset } from '../src/hcanvas/svgPresets.js';
import { HcSvgPresetStore } from '../src/hcanvas/svgPresetsStore.js';
import { sanitizeSvgMarkup } from '../src/hcanvas/svgMarkup.js';
import { shapeSvgMarkup, shapeTextMarkup } from '../src/hcanvas/shapes.js';
import { renderBlockBody } from '../src/hcanvas/builtinBlocks.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import type { HcBlock } from '../src/hcanvas/types.js';

const roots: string[] = [];
const servers: HcServer[] = [];
const originalConfigHome = process.env.HCANVAS_CONFIG_HOME;

afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
  if (originalConfigHome === undefined) delete process.env.HCANVAS_CONFIG_HOME;
  else process.env.HCANVAS_CONFIG_HOME = originalConfigHome;
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

function svgBlock(svg: string, extra: Partial<HcBlock> = {}): HcBlock {
  return { id: 'block_svg', type: 'svg', x: 0, y: 0, w: 200, h: 100, z: 1, name: 'Figure', data: { title: 'Figure', background: 'transparent', svg }, ...extra };
}

describe('hcanvas SVG field extraction', () => {
  const explicit = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">' +
    '<rect data-field="bg" data-field-label="Panel fill" data-field-kind="color" data-field-attr="fill" x="0" y="0" width="200" height="100" fill="#AABBCC"/>' +
    '<text data-field="title" data-field-label="Heading" data-field-kind="text" x="100" y="60" text-anchor="middle" fill="#111111">Hello</text>' +
    '<g data-field="width" data-field-label="Line width" data-field-kind="number" data-field-attr="stroke-width" data-field-min="1" data-field-max="10" stroke-width="2">' +
    '<path data-field="line" data-field-label="Line color" data-field-kind="color" data-field-attr="stroke" d="M0 0L200 100" stroke="#222222"/></g>' +
    '<rect data-field="tone" data-field-label="Tone" data-field-kind="select" data-field-attr="fill" data-field-options="soft:#eef|deep:#123" fill="#eef"/>' +
    '</svg>';

  it('reads explicit text, color, number and select fields with normalized values', () => {
    const fields = inspectSvgFields(explicit);
    expect(fields.map(field => field.key)).toEqual(['bg', 'title', 'width', 'line', 'tone']);
    expect(fields.map(field => field.kind)).toEqual(['color', 'text', 'number', 'color', 'select']);
    expect(fields[0]).toMatchObject({ label: 'Panel fill', value: '#aabbcc', explicit: true, attr: 'fill' });
    expect(fields[1]).toMatchObject({ value: 'Hello', explicit: true });
    expect(fields[2]).toMatchObject({ value: '2', min: 1, max: 10, attr: 'stroke-width' });
    expect(fields[4]?.options).toEqual([{ value: 'soft', label: '#eef' }, { value: 'deep', label: '#123' }, { value: '#eef', label: '#eef' }]);
  });

  it('writes explicit field edits back into the SVG source', () => {
    const fill = applySvgFieldValue(explicit, 'bg', '#FF0000');
    expect(fill).toContain('fill="#ff0000"');
    expect(fill).not.toContain('fill="#AABBCC"');
    const text = applySvgFieldValue(explicit, 'title', 'A & <B>');
    expect(text).toContain('>A &amp; &lt;B&gt;</text>');
    const width = applySvgFieldValue(explicit, 'width', '6.5');
    expect(width).toContain('stroke-width="6.5"');
    const line = applySvgFieldValue(explicit, 'line', '#00ff88');
    expect(line).toContain('stroke="#00ff88"');
  });

  it('ignores invalid colors, out-of-range numbers and unknown select values', () => {
    expect(applySvgFieldValue(explicit, 'bg', 'red')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'bg', '#12')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'width', '20')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'width', '0')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'width', 'wide')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'tone', 'unknown')).toBe(explicit);
    expect(applySvgFieldValue(explicit, 'tone', 'deep')).toContain('fill="deep"');
  });

  it('binds one explicit key to several elements and attributes', () => {
    const source = '<svg viewBox="0 0 100 100"><rect data-field="ink" data-field-kind="color" data-field-attr="fill" fill="#111111"/><circle data-field="ink" data-field-kind="color" data-field-attr="stroke" stroke="#222222" fill="none"/></svg>';
    const next = applySvgFieldValue(source, 'ink', '#336699');
    expect(next).toContain('fill="#336699"');
    expect(next).toContain('stroke="#336699"');
  });

  it('auto-extracts unmarked text elements with stable keys', () => {
    const single = '<svg viewBox="0 0 100 100"><text x="10" y="20">Only &amp; one</text></svg>';
    expect(inspectSvgFields(single)).toMatchObject([{ key: 'auto-text', label: 'Text', value: 'Only & one', kind: 'text' }]);
    expect(applySvgFieldValue(single, 'auto-text', 'Updated')).toContain('>Updated</text>');
    const multi = '<svg viewBox="0 0 100 100"><text x="10" y="20">First</text><text x="10" y="40">Second</text></svg>';
    const fields = inspectSvgFields(multi);
    expect(fields.map(field => [field.key, field.value])).toEqual([['auto-text-1', 'First'], ['auto-text-2', 'Second']]);
    const next = applySvgFieldValue(multi, 'auto-text-2', 'Changed');
    expect(next).toContain('>First</text>');
    expect(next).toContain('>Changed</text>');
  });

  it('auto-extracts primary fill, stroke, stroke width and gradient colors', () => {
    const source = '<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#00ff00"/></linearGradient></defs>' +
      '<rect fill="#123456" stroke="#222222" stroke-width="4"/><rect fill="#123456" stroke="#222222" stroke-width="4"/><circle fill="#abcdef" stroke="#333333" stroke-width="2"/></svg>';
    const fields = inspectSvgFields(source);
    expect(fields.find(field => field.key === 'auto-fill')).toMatchObject({ value: '#123456', kind: 'color' });
    expect(fields.find(field => field.key === 'auto-stroke')).toMatchObject({ value: '#222222' });
    expect(fields.find(field => field.key === 'auto-stroke-width')).toMatchObject({ value: '4', min: 0, max: 50 });
    expect(fields.find(field => field.key === 'auto-stop-color-1')).toMatchObject({ value: '#ff0000' });
    expect(fields.find(field => field.key === 'auto-stop-color-2')).toMatchObject({ value: '#00ff00' });
    const fill = applySvgFieldValue(source, 'auto-fill', '#000000');
    expect(fill).not.toContain('#123456');
    expect(fill).toContain('fill="#000000"');
    expect(fill).toContain('fill="#abcdef"');
    const width = applySvgFieldValue(source, 'auto-stroke-width', '8');
    expect((width.match(/stroke-width="8"/g) || []).length).toBe(2);
    expect(width).toContain('stroke-width="2"');
    const stop = applySvgFieldValue(source, 'auto-stop-color-2', '#0000ff');
    expect(stop).toContain('stop-color="#0000ff"');
  });

  it('skips auto fields that are covered by explicit markers', () => {
    const source = '<svg viewBox="0 0 100 100"><text data-field="label" data-field-kind="text">Label</text>' +
      '<rect data-field="ink" data-field-kind="color" data-field-attr="fill" fill="#123456"/></svg>';
    const keys = inspectSvgFields(source).map(field => field.key);
    expect(keys).toEqual(['label', 'ink']);
  });

  it('normalizes hex colors', () => {
    expect(normalizeSvgHexColor('#ABC')).toBe('#aabbcc');
    expect(normalizeSvgHexColor('#11223344')).toBe('#11223344');
    expect(normalizeSvgHexColor('rgb(0,0,0)')).toBeNull();
  });
});

describe('hcanvas SVG graphic parameter bridge', () => {
  it('exposes dynamic parameter fields with current values and writes edits back', () => {
    const svg = '<svg viewBox="0 0 100 60"><rect width="100" height="60" fill="#eeeeee"/><text x="50" y="35">Part label</text></svg>';
    const block = svgBlock(svg);
    const fields = svgGraphicPlugin.fieldsForBlock(block);
    expect(fields.map(field => field.key)).toEqual(['title', 'background', 'param:auto-text', 'param:auto-fill', 'svg']);
    expect(fields.find(field => field.key === 'param:auto-text')).toMatchObject({ value: 'Part label', kind: 'text', section: 'SVG parameters' });
    expect(fields.find(field => field.key === 'param:auto-fill')).toMatchObject({ value: '#eeeeee', kind: 'color' });
    expect(fields.find(field => field.key === 'svg')).toMatchObject({ rows: 10, section: 'SVG source' });
    const nextData = svgGraphicPlugin.applyField(block, 'param:auto-text', 'New label');
    expect(nextData?.svg).toContain('>New label</text>');
    expect(svgGraphicPlugin.applyField(block, 'param:auto-fill', '#112233')?.svg).toContain('fill="#112233"');
    expect(svgGraphicPlugin.applyField(block, 'param:auto-text', 'Part label')).toBeNull();
    const edited = svgBlock(String(nextData?.svg));
    expect(svgGraphicPlugin.fieldsForBlock(edited).find(field => field.key === 'param:auto-text')?.value).toBe('New label');
    const rescan = svgGraphicPlugin.fieldsForBlock(svgBlock('<svg viewBox="0 0 20 20"><text data-field="codeLabel">Code</text></svg>'));
    expect(rescan.some(field => field.key === 'param:codeLabel')).toBe(true);
  });
});

describe('hcanvas built-in SVG presets', () => {
  it('ships the full generic starter set with sanitized markup and editable fields', () => {
    expect(BUILTIN_SVG_PRESETS.map(preset => preset.id)).toEqual(['arrow', 'connector', 'label', 'rounded-box', 'axes', 'curve', 'dot', 'swatch', 'dimension']);
    for (const preset of BUILTIN_SVG_PRESETS) {
      expect(preset.width).toBeGreaterThan(20);
      expect(preset.height).toBeGreaterThan(20);
      expect(() => sanitizeSvgMarkup(preset.svg)).not.toThrow();
      expect(inspectSvgFields(preset.svg).length).toBeGreaterThanOrEqual(2);
      expect(findBuiltinSvgPreset(preset.id)?.name).toBe(preset.name);
    }
    const box = findBuiltinSvgPreset('rounded-box')!;
    expect(applySvgFieldValue(box.svg, 'radius', '8')).toContain('rx="8"');
    const arrow = findBuiltinSvgPreset('arrow')!;
    expect(applySvgFieldValue(arrow.svg, 'color', '#ff0000')).toContain('stroke="#ff0000"');
    const label = findBuiltinSvgPreset('label')!;
    expect(applySvgFieldValue(label.svg, 'text', 'A label')).toContain('>A label</text>');
    expect(applySvgFieldValue(label.svg, 'size', '32')).toContain('font-size="32"');
  });
});

describe('hcanvas SVG preset store', () => {
  it('saves, renames, lists and deletes project/user presets with validation', async () => {
    const dir = await tempDir('hcanvas-presets-');
    const store = new HcSvgPresetStore(dir);
    const svg = '<svg viewBox="0 0 120 60"><rect width="120" height="60" fill="#123456"/></svg>';
    const saved = await store.save({ name: ' My box ', description: ' desc ', width: 120.4, height: '60', svg });
    expect(saved.id).toMatch(/^svgpreset_/);
    expect(saved).toMatchObject({ name: 'My box', description: 'desc', width: 120, height: 60 });
    expect(await store.list()).toHaveLength(1);
    const renamed = await store.save({ id: saved.id, name: 'Renamed', description: 'desc', width: 120, height: 60, svg });
    expect(renamed.id).toBe(saved.id);
    expect(renamed.createdAt).toBe(saved.createdAt);
    expect((await store.list())[0]?.name).toBe('Renamed');
    await store.delete(saved.id);
    expect(await store.list()).toEqual([]);
    await expect(store.save({ name: '   ', svg })).rejects.toThrow(/name/i);
    await expect(store.save({ name: 'Bad', svg: '<svg><script>alert(1)</script></svg>' })).rejects.toThrow();
    await expect(store.delete('bad id')).rejects.toThrow(/id/i);
    await expect(store.delete('svgpreset_missing')).rejects.toThrow(/not found/i);
  });
});

describe('hcanvas SVG preset HTTP routes', () => {
  async function api<T>(server: HcServer, route: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(server.url.replace(/\/$/, '') + route, {
      ...init,
      headers: { 'x-hcanvas-token': server.token, 'content-type': 'application/json', ...(init.headers ?? {}) },
    });
    const text = await response.text();
    const payload = text ? JSON.parse(text) as T : {} as T;
    if (!response.ok) throw new Error(JSON.stringify(payload));
    return payload;
  }

  it('lists, saves, renames and deletes project and user presets', async () => {
    const workspace = await tempDir('hcanvas-preset-ws-');
    const configHome = await tempDir('hcanvas-preset-cfg-');
    process.env.HCANVAS_CONFIG_HOME = configHome;
    const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
    servers.push(server);
    const initial = await api<{ project: unknown[]; user: unknown[] }>(server, '/api/svg-presets');
    expect(initial).toMatchObject({ project: [], user: [] });
    const svg = '<svg viewBox="0 0 80 40"><text data-field="label">Hi</text></svg>';
    const project = await api<{ preset: { id: string; name: string } }>(server, '/api/svg-presets', { method: 'POST', body: JSON.stringify({ scope: 'project', name: 'Project box', width: 80, height: 40, svg }) });
    const user = await api<{ preset: { id: string; name: string } }>(server, '/api/svg-presets', { method: 'POST', body: JSON.stringify({ scope: 'user', name: 'User box', width: 80, height: 40, svg }) });
    expect(project.preset.id).toMatch(/^svgpreset_/);
    expect(user.preset.id).not.toBe(project.preset.id);
    const listed = await api<{ project: Array<{ id: string }>; user: Array<{ id: string }> }>(server, '/api/svg-presets');
    expect(listed.project.map(item => item.id)).toEqual([project.preset.id]);
    expect(listed.user.map(item => item.id)).toEqual([user.preset.id]);
    await api(server, '/api/svg-presets', { method: 'POST', body: JSON.stringify({ scope: 'project', id: project.preset.id, name: 'Renamed box', width: 80, height: 40, svg }) });
    const renamed = await api<{ project: Array<{ name: string }> }>(server, '/api/svg-presets');
    expect(renamed.project[0]?.name).toBe('Renamed box');
    await api(server, '/api/svg-presets/project/' + project.preset.id, { method: 'DELETE' });
    await api(server, '/api/svg-presets/user/' + user.preset.id, { method: 'DELETE' });
    const empty = await api<{ project: unknown[]; user: unknown[] }>(server, '/api/svg-presets');
    expect(empty).toMatchObject({ project: [], user: [] });
    const badScope = await fetch(server.url.replace(/\/$/, '') + '/api/svg-presets', { method: 'POST', headers: { 'x-hcanvas-token': server.token, 'content-type': 'application/json' }, body: JSON.stringify({ scope: 'global', name: 'Nope', svg }) });
    expect(badScope.status).toBe(400);
    const missing = await fetch(server.url.replace(/\/$/, '') + '/api/svg-presets/project/svgpreset_missing', { method: 'DELETE', headers: { 'x-hcanvas-token': server.token } });
    expect(missing.status).toBe(404);
  });
});

describe('hcanvas transparent frame containers', () => {
  it('omits hidden frame chrome and text from editor svg and exports', () => {
    const hidden: HcBlock = { id: 'block_frame', type: 'shape', shape: 'frame', name: 'Container', x: 0, y: 0, w: 300, h: 200, z: 1, text: 'Group label', style: { fill: 'transparent', frameChrome: 'hidden' } };
    expect(shapeSvgMarkup(hidden)).toBe('');
    expect(shapeTextMarkup(hidden)).toBe('');
    const exported = renderBlockBody(hidden, 'export');
    expect(exported).not.toContain('<svg');
    expect(exported).not.toContain('Container');
    expect(exported).not.toContain('Group label');
    const visible: HcBlock = { ...hidden, style: { fill: 'transparent' } };
    expect(shapeSvgMarkup(visible)).toContain('<svg');
    expect(renderBlockBody(visible, 'export')).toContain('Container');
  });
});
