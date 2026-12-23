import type { HcBlock } from '../types.js';
import type { HcPluginField } from '../blockPluginTypes.js';
import { sanitizeSvgMarkup, svgMarkupTextSummary } from '../svgMarkup.js';
import { applySvgFieldValue, inspectSvgFields } from '../svgFields.js';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function safeBackground(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw || raw.toLowerCase() === 'transparent') return 'transparent';
  if (/^(?:#[0-9a-fA-F]{3,8}|rgba?\([0-9\s.,%/]+\)|hsla?\([0-9\s.,%/deg]+\)|[a-zA-Z]{3,20})$/.test(raw)) return raw;
  return 'transparent';
}

const DEFAULT_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 270">' +
  '<rect data-field="background" data-field-label="Panel fill" data-field-kind="color" data-field-attr="fill" x="16" y="16" width="448" height="238" rx="22" fill="#f5f7fb" stroke="#c9d3e0" stroke-width="2"/>' +
  '<path data-field="curve" data-field-label="Curve color" data-field-kind="color" data-field-attr="stroke" d="M64 190 C132 190 150 84 240 84 C330 84 348 190 416 190" fill="none" stroke="#3b6ea5" stroke-width="4" stroke-linecap="round"/>' +
  '<circle cx="240" cy="84" r="7" fill="#3b6ea5"/>' +
  '<text data-field="label" data-field-label="Text" data-field-kind="text" x="240" y="224" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="15" fill="#64748b">Edit the SVG code in the Inspector</text>' +
  '</svg>';

function svgData(block: HcBlock): { title: string; background: string; svg: string } {
  const value = block.data || {};
  return {
    title: String(value.title ?? 'Vector figure'),
    background: safeBackground(value.background ?? '#ffffff'),
    svg: String(value.svg ?? ''),
  };
}

export const svgGraphicPlugin = {
  type: 'svg',
  label: 'SVG graphic',
  hint: 'Code-drawn vector graphic; edit parameters above, double-click the block or use Edit SVG code for the source editor',
  component: true,
  defaultSize: { w: 480, h: 270 },
  defaultData: () => ({ title: 'Vector figure', background: '#ffffff', svg: DEFAULT_SVG }),
  fields: [
    { key: 'title', label: 'Title', kind: 'text' as const },
    { key: 'background', label: 'Background', kind: 'color' as const },
    { key: 'svg', label: 'SVG code', kind: 'textarea' as const },
  ],
  fieldsForBlock(block: HcBlock): HcPluginField[] {
    const fields: HcPluginField[] = [
      { key: 'title', label: 'Title', kind: 'text' },
      { key: 'background', label: 'Background', kind: 'color' },
    ];
    let params: ReturnType<typeof inspectSvgFields> = [];
    try { params = inspectSvgFields(String(block.data?.svg ?? '')); } catch { params = []; }
    params.forEach((param, index) => {
      fields.push({
        key: 'param:' + param.key,
        label: param.label,
        kind: param.kind,
        value: param.value,
        ...(param.options ? { options: param.options } : {}),
        ...(param.min !== undefined ? { min: param.min } : {}),
        ...(param.max !== undefined ? { max: param.max } : {}),
        ...(param.step !== undefined ? { step: param.step } : {}),
        ...(index === 0 ? { section: 'SVG parameters' } : {}),
      });
    });
    fields.push({ key: 'svg', label: 'SVG code', kind: 'textarea', rows: 10, section: 'SVG source' });
    return fields;
  },
  applyField(block: HcBlock, key: string, value: unknown): Record<string, unknown> | null {
    const data = { ...(block.data || {}) };
    if (key.startsWith('param:')) {
      const fieldKey = key.slice('param:'.length);
      const current = String(data.svg ?? '');
      const next = applySvgFieldValue(current, fieldKey, String(value ?? ''));
      if (next === current) return null;
      return { ...data, svg: next };
    }
    if (typeof value === 'number' && !Number.isFinite(value)) return null;
    if (key === 'background' && value !== undefined) {
      return { ...data, background: safeBackground(value) };
    }
    return { ...data, [key]: value };
  },
  renderHtml(block: HcBlock): string {
    const value = svgData(block);
    try {
      const svg = sanitizeSvgMarkup(value.svg);
      const label = value.title || svgMarkupTextSummary(block);
      return '<div class="hc-svg-graphic" role="img" aria-label="' + escapeHtml(label) + '" style="box-sizing:border-box;width:100%;height:100%;display:flex;align-items:center;justify-content:center;overflow:hidden;background:' + escapeHtml(value.background) + '">' + svg + '</div>';
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return '<div style="box-sizing:border-box;height:100%;display:grid;place-items:center;padding:14px;border:1px dashed #e3b4ad;border-radius:12px;background:#fff6f5;color:#9b2c20;font:12px/1.55 Inter,Arial,sans-serif;text-align:center">SVG graphic error: ' + escapeHtml(message) + '</div>';
    }
  },
  summary(block: HcBlock): string {
    return svgMarkupTextSummary(block);
  },
};
