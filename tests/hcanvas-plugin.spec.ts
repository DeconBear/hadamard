import { describe, expect, it } from 'vitest';
import { blockPlugin, listBlockPlugins, registerBlockPlugin } from '../src/hcanvas/blockPlugins.js';
import type { HcBlock } from '../src/hcanvas/types.js';
import { renderDeclarativeTemplate, validatePluginManifest } from '../src/hcanvas/pluginManifest.js';
import { materializePluginPagePreset } from '../src/hcanvas/client/pluginBlocks.js';
import { listComponentPlugins } from '../src/hcanvas/blockPlugins.js';
import { renderBlockBody } from '../src/hcanvas/builtinBlocks.js';
import { openSourceEditorFor } from '../src/hcanvas/client/sourceEditor.js';

function calloutBlock(data: Record<string, unknown>): HcBlock {
  return {
    id: 'block_test',
    type: 'callout',
    x: 0, y: 0, w: 360, h: 170, z: 1,
    data,
  };
}

describe('hcanvas block plugins', () => {
  it('registers the built-in Callout plugin', () => {
    const plugin = blockPlugin('callout');
    expect(plugin?.label).toBe('Callout');
    expect(plugin?.defaultSize).toEqual({ w: 360, h: 170 });
    expect(plugin?.defaultData()).toMatchObject({ title: 'Key insight', tone: 'violet' });
    expect(listBlockPlugins().some(item => item.type === 'callout')).toBe(true);
  });

  it('renders plugin HTML safely', () => {
    const plugin = blockPlugin('callout')!;
    const html = plugin.renderHtml(calloutBlock({ title: '<script>alert(1)</script>', body: 'A & B', tone: 'amber' }));
    expect(html).toContain('A &amp; B');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('#b7791f');
  });

  it('falls back to null for unknown block types', () => {
    expect(blockPlugin('not-installed')).toBeNull();
  });

  it('allows a third-party plugin to register', () => {
    registerBlockPlugin({
      type: 'test-custom',
      label: 'Test custom',
      defaultData: () => ({ value: 'x' }),
      renderHtml: () => '<div>custom</div>',
    });
    expect(blockPlugin('test-custom')?.renderHtml(calloutBlock({}))).toBe('<div>custom</div>');
  });
});
describe('hcanvas declarative plugin manifests', () => {
  const base = {
    schema: 'hcanvas-plugin/1',
    id: 'sticky-notes',
    name: 'Sticky Notes',
    version: '1.0.0',
    apiVersion: 'hcanvas-plugin/1',
    blocks: [{ type: 'sticky-note', label: 'Sticky note', render: '<div>{{title}}</div>', fields: [{ key: 'title', label: 'Title', kind: 'text' }] }],
  };

  it('validates a declarative manifest', () => {
    const manifest = validatePluginManifest(base);
    expect(manifest.id).toBe('sticky-notes');
    expect(manifest.blocks[0]?.type).toBe('sticky-note');
  });

  it('rejects active content in a template', () => {
    expect(() => validatePluginManifest({ ...base, blocks: [{ ...base.blocks[0], render: '<script>alert(1)</script>' }] })).toThrow(/active content/);
    expect(() => validatePluginManifest({ ...base, blocks: [{ ...base.blocks[0], render: '<div onclick="x()">x</div>' }] })).toThrow(/active content/);
  });

  it('escapes data interpolated into a template', () => {
    const html = renderDeclarativeTemplate('<div>{{title}}</div>', { title: '<b>A & B</b>' });
    expect(html).toBe('<div>&lt;b&gt;A &amp; B&lt;/b&gt;</div>');
  });

  it('rejects invalid plugin ids and empty block lists', () => {
    expect(() => validatePluginManifest({ ...base, id: 'Bad Id' })).toThrow(/lowercase/);
    expect(() => validatePluginManifest({ ...base, blocks: [] })).toThrow(/blocks, shapes, renderers or pagePresets/);
  });
});
describe('hcanvas plugin page presets', () => {
  it('validates page-only manifests and materializes canvas pages', () => {
    const manifest = validatePluginManifest({
      schema: 'hcanvas-plugin/1', id: 'starter-pages', name: 'Starter Pages', version: '1.0.0', apiVersion: 'hcanvas-plugin/1',
      pagePresets: [{
        id: 'brief', label: 'Brief', mode: 'canvas', width: 1280, height: 720, background: '#fffdf8',
        blocks: [
          { type: 'text', x: 10, y: 20, w: 300, h: 60, text: 'Hello', style: { fontSize: 24 } },
          { type: 'shape', x: 10, y: 100, w: 300, h: 160, shape: 'rect' },
        ],
      }],
    });
    expect(manifest.blocks).toEqual([]);
    expect(manifest.pagePresets).toHaveLength(1);
    const page = materializePluginPagePreset(manifest.pagePresets[0]!, prefix => prefix + '_test');
    expect(page.mode).toBe('canvas');
    expect(page.name).toBe('Brief');
    expect(page.blocks).toHaveLength(2);
    expect(page.blocks?.[0]?.id).toBe('block_test');
    expect(page.blocks?.[0]?.text).toBe('Hello');
  });

  it('validates html page presets', () => {
    const html = validatePluginManifest({
      schema: 'hcanvas-plugin/1', id: 'html-pages', pagePresets: [{
        id: 'one-pager', label: 'One pager', mode: 'html', width: 1280, height: 720, background: '#fff', html: '<h1>Hello</h1>',
      }],
    });
    expect(html.pagePresets[0]?.html).toContain('Hello');
    expect(() => validatePluginManifest({ schema: 'hcanvas-plugin/1', id: 'bad-pages', pagePresets: [{ id: 'x', label: 'X', mode: 'html', width: 1280, height: 720 }] })).toThrow(/html is required/);
  });
});
describe('hcanvas style-linked components', () => {
  it('registers the slider component with linked style fields', () => {
    const slider = listComponentPlugins().find(plugin => plugin.type === 'slider');
    expect(slider?.label).toBe('Slider');
    expect(slider?.fields?.map(field => field.key)).toEqual(['label', 'value', 'min', 'max', 'accent', 'track', 'ink']);
    const html = slider!.renderHtml({ id: 'block_slider', type: 'slider', x: 0, y: 0, w: 360, h: 120, z: 1, data: { label: 'Speed', value: 75, min: 0, max: 100, accent: '#0ea5e9' } });
    expect(html).toContain('Speed');
    expect(html).toContain('75');
    expect(html).toContain('#0ea5e9');
  });
});
describe('hcanvas SVG graphic code component', () => {
  const render = (svg: string, background = '#ffffff') => {
    const plugin = blockPlugin('svg')!;
    return plugin.renderHtml({ id: 'block_svg', type: 'svg', x: 0, y: 0, w: 480, h: 270, z: 1, data: { title: 'Chart', background, svg } });
  };

  it('registers a reusable component with linked code fields', () => {
    const svg = listComponentPlugins().find(plugin => plugin.type === 'svg');
    expect(svg?.label).toBe('SVG graphic');
    expect(svg?.component).toBe(true);
    expect(svg?.fields?.map(field => field.key)).toEqual(['title', 'background', 'svg']);
    expect(svg?.defaultData().svg).toContain('<svg');
  });

  it('renders sanitized SVG code with gradients and filter definitions', () => {
    const source = '<svg viewBox="0 0 100 100"><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient><filter id="f"><feGaussianBlur stdDeviation="2"/></filter></defs><rect width="100" height="100" fill="url(#g)" filter="url(#f)"/></svg>';
    const html = render(source);
    expect(html).toContain('hc-svg-graphic');
    expect(html).toContain('<linearGradient id="g">');
    expect(html).toContain('feGaussianBlur');
    expect(html).toContain('background:#ffffff');
  });

  it('rejects script, event handlers and external references without throwing', () => {
    const script = render('<svg viewBox="0 0 100 100"><script>alert(1)</script><rect width="10" height="10"/></svg>');
    expect(script).toContain('SVG graphic error');
    expect(script).not.toContain('<script>alert(1)</script>');
    expect(render('<svg viewBox="0 0 10 10" onload="alert(1)"></svg>')).toContain('SVG graphic error');
    expect(render('<svg viewBox="0 0 10 10"><image href="https://example.com/a.png"/></svg>')).toContain('SVG graphic error');
    expect(render('<svg viewBox="0 0 10 10"><rect fill="url(https://example.com/a.svg#x)"/></svg>')).toContain('SVG graphic error');
  });

  it('renders through the shared block renderer used by exports', () => {
    const html = renderBlockBody({ id: 'block_svg', type: 'svg', x: 0, y: 0, w: 480, h: 270, z: 1, data: { title: 'Curve', background: 'transparent', svg: '<svg viewBox="0 0 10 10"><path d="M0 0L10 10" stroke="#000"/></svg>' } });
    expect(html).toContain('<path d="M0 0L10 10"');
    expect(html).toContain('background:transparent');
  });

  it('opens SVG code in the human source editor and saves through update_block', async () => {
    const captured: Array<{ title: string; kind: string; value: string; language: string; save: (next: string) => Promise<boolean> }> = [];
    const ops: unknown[] = [];
    openSourceEditorFor({
      page: { id: 'page_1', name: 'Figures', mode: 'canvas', width: 400, height: 300, background: '#ffffff', blocks: [] },
      block: { id: 'block_svg', type: 'svg', x: 0, y: 0, w: 400, h: 300, z: 1, data: { title: 'Figure', background: '#ffffff', svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>' } },
      openCodeModal: options => { captured.push(options); },
      applyOps: async nextOps => { ops.push(...nextOps); return { id: 'doc_1' } as never; },
    });
    const opened = captured[0]!;
    expect(opened.kind).toBe('svg');
    expect(opened.language).toBe('xml');
    expect(opened.value).toContain('<rect width="10" height="10"/>');
    const saved = await opened.save('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>');
    expect(saved).toBe(true);
    expect(ops[0]).toMatchObject({
      op: 'update_block', pageId: 'page_1', blockId: 'block_svg',
      patch: { data: { title: 'Figure', background: '#ffffff', svg: '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>' } },
    });
  });
});
