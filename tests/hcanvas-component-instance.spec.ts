import { describe, expect, it } from 'vitest';

import { buildComponentPack } from '../src/hcanvas/componentPack.js';
import { instantiateComponentPack } from '../src/hcanvas/componentPackStore.js';
import { buildComponentInstanceOps, componentInstanceInspectorMarkup, componentParameterDefaults, currentComponentValues, readComponentInstanceMeta } from '../src/hcanvas/client/componentInstanceUi.js';
import type { HcBlock } from '../src/hcanvas/types.js';

function svgWithLabel(id: string, name: string, x: number, y: number, frameId: string | null, label: string): HcBlock {
  return {
    id, type: 'svg', name, x, y, w: 120, h: 50, z: 10, frameId,
    data: {
      title: name, background: 'transparent',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 50"><text data-field="label" data-field-label="Label" data-field-kind="text" x="8" y="30" fill="#111111">' + label + '</text></svg>',
    },
  };
}

function groupFixture(): HcBlock[] {
  return [
    { id: 'frame_root', type: 'shape', shape: 'frame', name: 'Diagram', x: 100, y: 100, w: 300, h: 220, z: 0, frameId: null, style: { fill: 'transparent', frameChrome: 'hidden' } },
    svgWithLabel('svg_a', 'Label A', 120, 120, 'frame_root', 'Alpha'),
    svgWithLabel('svg_b', 'Label B', 120, 200, 'frame_root', 'Beta'),
  ];
}

describe('hcanvas component instance parameters', () => {
  it('stores parameter metadata on instances and updates every bound descendant SVG', () => {
    const blocks = groupFixture();
    const pack = buildComponentPack(blocks, ['frame_root'], { id: 'local/diagram', version: '1.0.0', name: 'Diagram' });
    const labelParameter = pack.components[0]?.parameters.find(parameter => parameter.key === 'label');
    expect(labelParameter?.bindings).toHaveLength(2);
    const instance = instantiateComponentPack(pack, { position: { x: 50, y: 60 }, nextZ: 20 });
    const root = instance.blocks.find(block => block.id === instance.rootBlockIds[0])!;
    const meta = readComponentInstanceMeta(root);
    expect(meta?.parameters.length).toBeGreaterThan(0);
    expect(meta?.parameters.find(parameter => parameter.key === 'label')).toMatchObject({ key: 'label', label: 'Label', type: 'text', default: 'Alpha' });
    expect(meta?.id).toBe('local/diagram');
    const initialSvgBlocks = instance.blocks.filter(block => block.type === 'svg');
    expect(initialSvgBlocks).toHaveLength(2);
    for (const svg of initialSvgBlocks) {
      expect(String(svg.data?.svg)).toContain('Alpha');
      expect(String(svg.data?.svg)).not.toContain('Beta');
    }
    const rendered = componentInstanceInspectorMarkup(root);
    expect(rendered).toContain('data-component-param="label"');
    expect(rendered).toContain('Reset parameters');

    const ops = buildComponentInstanceOps('page_test', instance.blocks, root, { label: 'Updated' }, ['label']);
    expect(ops.filter(op => op.op === 'update_block')).toHaveLength(3);
    const updatedById = new Map(instance.blocks.map(block => [block.id, block]));
    for (const op of ops) {
      if (op.op !== 'update_block') continue;
      const existing = updatedById.get(op.blockId)!;
      updatedById.set(op.blockId, { ...existing, ...op.patch });
    }
    const rootUpdated = updatedById.get(root.id)!;
    expect(currentComponentValues(rootUpdated)).toMatchObject({ label: 'Updated' });
    const svgBlocks = [...updatedById.values()].filter(block => block.type === 'svg');
    expect(svgBlocks).toHaveLength(2);
    for (const svg of svgBlocks) expect(String(svg.data?.svg)).toContain('Updated');
    expect(JSON.stringify(root.data)).toContain('Alpha');
    expect(componentParameterDefaults(rootUpdated)).toMatchObject({ label: 'Alpha' });
    const resetOps = buildComponentInstanceOps('page_test', [...updatedById.values()], rootUpdated, componentParameterDefaults(rootUpdated), ['label']);
    const resetRoot = resetOps.find(op => op.op === 'update_block' && op.blockId === root.id);
    expect(resetRoot?.op === 'update_block' && JSON.stringify(resetRoot.patch)).toContain('Alpha');
  });

  it('supports atomic SVG instances and legacy instances without stored definitions', () => {
    const block = svgWithLabel('svg_atomic', 'Atomic', 10, 20, null, 'Hello');
    const pack = buildComponentPack([block], ['svg_atomic'], { id: 'local/atomic', name: 'Atomic' });
    const instance = instantiateComponentPack(pack, { position: { x: 0, y: 0 }, nextZ: 1 });
    const root = instance.blocks[0]!;
    const ops = buildComponentInstanceOps('page_test', instance.blocks, root, { label: 'Changed' }, ['label']);
    expect(ops).toHaveLength(1);
    const patch = ops[0]?.op === 'update_block' ? ops[0].patch.data as Record<string, unknown> : {};
    expect(String(patch.svg)).toContain('Changed');
    expect((patch.component as { values?: unknown }).values).toMatchObject({ label: 'Changed' });

    const legacy: HcBlock = {
      ...root,
      data: { ...(root.data || {}), component: { id: 'local/legacy', componentId: 'legacy', version: '1.0.0', values: { caption: 'Old' } } },
    };
    const legacyMeta = readComponentInstanceMeta(legacy);
    expect(legacyMeta?.parameters).toEqual([{ key: 'caption', label: 'caption', type: 'text', default: 'Old' }]);
    expect(componentInstanceInspectorMarkup(legacy)).toContain('data-component-param="caption"');
  });
});
