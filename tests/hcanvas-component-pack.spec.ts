import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { buildComponentPack, normalizeComponentPack, HCANVAS_PACK_SCHEMA, type HcComponentPack } from '../src/hcanvas/componentPack.js';
import { componentPackFromSvgPreset, instantiateComponentPack } from '../src/hcanvas/componentPackStore.js';
import { BUILTIN_SVG_PRESETS } from '../src/hcanvas/svgPresets.js';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import type { HcBlock } from '../src/hcanvas/types.js';

const roots: string[] = [];
const servers: HcServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close().catch(() => undefined)));
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })));
});

function svgBlock(id: string, name: string, x: number, y: number, frameId: string | null = null): HcBlock {
  return {
    id, type: 'svg', name, x, y, w: 80, h: 60, z: 10,
    frameId,
    data: {
      title: name,
      background: 'transparent',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 60"><defs><linearGradient id="paint"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></linearGradient></defs><rect width="80" height="60" fill="url(#paint)" stroke="#111111" stroke-width="2"/><text data-field="label" data-field-label="Text" data-field-kind="text" x="8" y="32" fill="#111111">' + name + '</text></svg>',
    },
  };
}

function frame(id: string, name: string, x: number, y: number, frameId: string | null = null): HcBlock {
  return { id, type: 'shape', shape: 'frame', name, x, y, w: 300, h: 320, z: 0, frameId, style: { fill: 'transparent', frameChrome: 'hidden' } };
}

function groupBlocks(): HcBlock[] {
  const root = frame('frame_root', 'Optical arrow group', 100, 100);
  const nested = { ...frame('frame_nested', 'Arrow module', 120, 140, 'frame_root'), z: 1 };
  const label = svgBlock('block_label', '606 nm', 150, 180, 'frame_nested');
  return [root, nested, label];
}

describe('hcanvas component pack', () => {
  it('exports and imports an atomic SVG with parameters and instance metadata', () => {
    const block = svgBlock('block_label', 'Text label', 10, 20);
    const pack = buildComponentPack([block], [block.id], { name: 'Text label' });
    expect(pack).toMatchObject({ schema: HCANVAS_PACK_SCHEMA, id: 'local/text-label', version: '1.0.0', license: 'LicenseRef-Proprietary' });
    expect(pack.components[0]).toMatchObject({ kind: 'svg', bounds: { x: 0, y: 0, w: 80, h: 60 } });
    expect(pack.components[0]?.block?.frameId).toBeNull();
    expect(pack.components[0]?.parameters.map(parameter => parameter.key)).toContain('label');
    expect(pack.components[0]?.preview?.svg).toContain('<linearGradient');
    let sequence = 0;
    const instance = instantiateComponentPack(pack, { position: { x: 100, y: 50 }, nextZ: 20, createId: prefix => prefix + '_' + ++sequence });
    expect(instance.rootBlockIds).toEqual(['block_1']);
    expect(instance.blocks[0]).toMatchObject({ x: 100, y: 50, z: 20 });
    expect(instance.blocks[0]?.data?.component).toMatchObject({ id: pack.id, componentId: 'text-label', version: '1.0.0', values: { label: 'Text label' } });
    expect(instance.blocks[0]?.data?.componentBinding).toContainEqual({ parameterKey: 'label', fieldKey: 'label' });
    const exportedAgain = buildComponentPack(instance.blocks, instance.rootBlockIds);
    expect(exportedAgain.components[0]?.block?.data?.svg).toBe(pack.components[0]?.block?.data?.svg);
  });

  it('preserves nested frames, relative coordinates, previews and bindings on group round trips', () => {
    const blocks = groupBlocks();
    const pack = buildComponentPack(blocks, ['frame_root'], { name: 'Optical group' });
    expect(pack.components[0]).toMatchObject({ kind: 'group', bounds: { x: 0, y: 0, w: 300, h: 320 } });
    expect(pack.components[0]?.root).toMatchObject({ x: 0, y: 0, frameId: null });
    expect(pack.components[0]?.children?.[0]).toMatchObject({ id: 'frame_nested', x: 20, y: 40, frameId: 'frame_root' });
    expect(pack.components[0]?.children?.[1]).toMatchObject({ id: 'block_label', x: 50, y: 80, frameId: 'frame_nested' });
    expect(pack.components[0]?.preview?.svg).toContain('viewBox="0 0 300 320"');
    expect(pack.components[0]?.preview?.svg).toContain('component-0-paint');
    let sequence = 0;
    const instance = instantiateComponentPack(pack, { position: { x: 500, y: 600 }, nextZ: 100, createId: prefix => prefix + '_' + ++sequence });
    expect(instance.rootBlockIds).toEqual(['block_1']);
    expect(instance.blocks[0]).toMatchObject({ id: 'block_1', x: 500, y: 600, frameId: null });
    expect(instance.blocks[1]).toMatchObject({ id: 'block_2', x: 520, y: 640, frameId: 'block_1' });
    expect(instance.blocks[2]).toMatchObject({ id: 'block_3', x: 550, y: 680, frameId: 'block_2' });
    expect(instance.blocks[0]?.data?.component).toMatchObject({ id: pack.id, componentId: 'optical-arrow-group', version: '1.0.0' });
    expect(instance.blocks[2]?.data?.componentBinding).toContainEqual({ parameterKey: 'label', fieldKey: 'label' });
    const exportedAgain = buildComponentPack(instance.blocks, instance.rootBlockIds);
    expect(exportedAgain.components[0]?.children?.[0]?.frameId).toBe(exportedAgain.components[0]?.root?.id);
    expect(exportedAgain.components[0]?.children?.[1]?.frameId).toBe(exportedAgain.components[0]?.children?.[0]?.id);
    expect(exportedAgain.components[0]?.children?.map(block => [block.x, block.y])).toEqual(pack.components[0]?.children?.map(block => [block.x, block.y]));
    expect(exportedAgain.components[0]?.preview?.svg).toBe(pack.components[0]?.preview?.svg);
  });

  it('synthesizes a transparent root for multi-block selections', () => {
    const blocks = [svgBlock('block_a', 'A', 100, 120), svgBlock('block_b', 'B', 180, 160)];
    const pack = buildComponentPack(blocks, ['block_a', 'block_b'], { name: 'Selection' });
    expect(pack.components[0]?.kind).toBe('group');
    expect(pack.components[0]?.root).toMatchObject({ shape: 'frame', frameId: null, style: { fill: 'transparent', frameChrome: 'hidden' } });
    expect(pack.components[0]?.children?.map(block => [block.x, block.y])).toEqual([[16, 16], [96, 56]]);
  });

  it('migrates legacy presets without changing their source record', () => {
    const preset = BUILTIN_SVG_PRESETS.find(item => item.id === 'arrow')!;
    const pack = componentPackFromSvgPreset(preset, 'builtin');
    expect(pack.id).toBe('builtin/arrow');
    expect(pack.components[0]).toMatchObject({ kind: 'svg', name: preset.name, bounds: { x: 0, y: 0, w: preset.width, h: preset.height } });
    expect(pack.components[0]?.parameters.map(parameter => parameter.key)).toContain('color');
    expect(preset.svg).not.toContain('component');
  });

  it('rejects dangerous or structurally invalid packs', () => {
    const valid = buildComponentPack(groupBlocks(), ['frame_root']);
    expect(() => normalizeComponentPack(valid)).not.toThrow();
    expect(() => normalizeComponentPack({ ...valid, license: '' })).toThrow(/license/);
    expect(() => normalizeComponentPack({ ...valid, schema: 'wrong' })).toThrow(/schema/);
    const script = buildComponentPack(groupBlocks(), ['frame_root']);
    script.components[0]!.children![1]!.data = { svg: '<svg><script>alert(1)</script></svg>' };
    expect(() => normalizeComponentPack(script)).toThrow();
    const missingParent = buildComponentPack(groupBlocks(), ['frame_root']);
    missingParent.components[0]!.children![0]!.frameId = 'missing';
    expect(() => normalizeComponentPack(missingParent)).toThrow(/unknown frame parent/);
  });
});

describe('hcanvas component pack HTTP routes', () => {
  it('exports, validates and imports a group with revision checks and preset conversion', async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-pack-routes-'));
    roots.push(workspace);
    const server = await startHcanvasServer({ workspace, port: 0, staticDir: path.resolve('dist/hcanvas') });
    servers.push(server);
    const base = server.url.replace(/\/$/, '');
    const headers = { 'x-hcanvas-token': server.token, 'content-type': 'application/json' };
    const state = await (await fetch(base + '/api/state', { headers })).json() as { active: { docId: string } };
    const docId = state.active.docId;
    const current = (await (await fetch(base + '/api/docs/' + docId, { headers })).json()).doc;
    const page = current.pages.find((item: { mode: string }) => item.mode === 'infinite')!;
    const pageId = page.id;
    const ops = groupBlocks().map(block => ({ op: 'add_block', pageId, block }));
    const applied = await (await fetch(base + '/api/docs/' + docId + '/apply', { method: 'POST', headers, body: JSON.stringify({ baseRevision: current.revision, actor: 'test', ops }) })).json();
    const revision = applied.doc.revision;

    const exported = await (await fetch(base + '/api/component-pack/export', { method: 'POST', headers, body: JSON.stringify({ docId, pageId, blockIds: ['frame_root'], name: 'Route group' }) })).json();
    expect(exported.ok).toBe(true);
    expect(exported.filename).toContain('.hcanvas-pack');
    expect(exported.pack.components[0].kind).toBe('group');
    const validated = await fetch(base + '/api/component-pack/validate', { method: 'POST', headers, body: JSON.stringify({ pack: exported.pack }) });
    expect(validated.status).toBe(200);
    const imported = await (await fetch(base + '/api/component-pack/import', { method: 'POST', headers, body: JSON.stringify({ docId, pageId, baseRevision: revision, pack: exported.pack, position: { x: 400, y: 400 } }) })).json();
    expect(imported.ok).toBe(true);
    expect(imported.rootBlockIds).toHaveLength(1);
    expect(imported.rootBlockIds[0]).not.toBe('frame_root');
    const importedRoot = imported.doc.pages.find((item: { id: string }) => item.id === pageId).blocks.find((block: { id: string }) => block.id === imported.rootBlockIds[0]);
    expect(importedRoot).toMatchObject({ x: 400, y: 400, shape: 'frame', frameId: null });
    expect(importedRoot.data.component).toMatchObject({ id: exported.pack.id, version: '1.0.0' });

    const preset = await (await fetch(base + '/api/component-pack/from-preset', { method: 'POST', headers, body: JSON.stringify({ scope: 'builtin', id: 'arrow' }) })).json();
    expect(preset.ok).toBe(true);
    expect(preset.pack.id).toBe('builtin/arrow');
    const invalid = await fetch(base + '/api/component-pack/validate', { method: 'POST', headers, body: JSON.stringify({ pack: { ...exported.pack, license: '' } }) });
    expect(invalid.status).toBe(400);
  }, 30_000);
});
