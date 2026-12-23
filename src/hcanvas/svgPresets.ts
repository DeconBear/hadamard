export type HcSvgPresetScope = 'builtin' | 'project' | 'user';

export interface HcSvgPreset {
  id: string;
  name: string;
  description: string;
  width: number;
  height: number;
  svg: string;
}

export interface HcSvgPresetRecord extends HcSvgPreset {
  createdAt: string;
  updatedAt: string;
}

const ARIAL = 'Arial, Helvetica, sans-serif';

function preset(id: string, name: string, description: string, width: number, height: number, body: string): HcSvgPreset {
  return {
    id, name, description, width, height,
    svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + width + ' ' + height + '">' + body + '</svg>',
  };
}

export const BUILTIN_SVG_PRESETS: readonly HcSvgPreset[] = [
  preset('arrow', 'Arrow', 'Straight arrow with editable color and stroke width', 120, 40,
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="stroke" stroke="#1f2430" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
    '<line x1="10" y1="20" x2="106" y2="20"/><polyline points="92,11 110,20 92,29"/></g>'),
  preset('connector', 'Connector line', 'Elbow connector with editable color and stroke width', 140, 76,
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="stroke" stroke="#1f2430" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">' +
    '<polyline points="10,66 10,18 122,18"/><polyline points="108,10 126,18 108,26"/></g>'),
  preset('label', 'Text label', 'Editable text label with font size and color', 200, 48,
    '<g data-field="size" data-field-label="Font size" data-field-kind="number" data-field-attr="font-size" data-field-min="8" data-field-max="96" data-field-step="1" font-size="24">' +
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="fill" fill="#111111">' +
    '<text data-field="text" data-field-label="Text" data-field-kind="text" x="6" y="32" font-family="' + ARIAL + '">Label text</text></g></g>'),
  preset('rounded-box', 'Rounded box', 'Panel or box with fill, stroke, width and corner radius', 180, 108,
    '<g data-field="fill" data-field-label="Fill color" data-field-kind="color" data-field-attr="fill" fill="#f5f7fb">' +
    '<g data-field="stroke" data-field-label="Stroke color" data-field-kind="color" data-field-attr="stroke" stroke="#1f2430" stroke-width="2">' +
    '<rect data-field="radius" data-field-label="Corner radius" data-field-kind="number" data-field-attr="rx" data-field-min="0" data-field-max="60" data-field-step="1" x="4" y="4" width="172" height="100" rx="18"/></g></g>'),
  preset('axes', 'Axes', 'X/Y axes with editable labels, color and stroke width', 160, 140,
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="stroke" stroke="#1f2430" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
    '<line x1="20" y1="18" x2="20" y2="106"/><polyline points="13,26 20,12 27,26"/><line x1="20" y1="114" x2="146" y2="114"/><polyline points="137,107 151,114 137,121"/></g>' +
    '<text data-field="xLabel" data-field-label="X label" data-field-kind="text" x="84" y="134" text-anchor="middle" font-family="' + ARIAL + '" font-size="20" fill="#1f2430">x</text>' +
    '<text data-field="yLabel" data-field-label="Y label" data-field-kind="text" x="42" y="44" font-family="' + ARIAL + '" font-size="20" fill="#1f2430">y</text>'),
  preset('curve', 'Curve', 'Cubic Bezier curve with editable color and stroke width', 180, 100,
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="stroke" stroke="#3b6ea5" fill="none" stroke-width="4" stroke-linecap="round">' +
    '<path d="M 10 80 C 44 80 52 20 90 20 C 128 20 136 80 170 80"/></g>'),
  preset('dot', 'Dot', 'Circle marker with editable fill color and radius', 48, 48,
    '<g data-field="fill" data-field-label="Fill color" data-field-kind="color" data-field-attr="fill" fill="#3b6ea5">' +
    '<circle data-field="radius" data-field-label="Radius" data-field-kind="number" data-field-attr="r" data-field-min="2" data-field-max="24" data-field-step="1" cx="24" cy="24" r="14"/></g>'),
  preset('swatch', 'Color block', 'Rounded color swatch with editable fill and corner radius', 160, 96,
    '<g data-field="fill" data-field-label="Fill color" data-field-kind="color" data-field-attr="fill" fill="#4b6b8a">' +
    '<rect data-field="radius" data-field-label="Corner radius" data-field-kind="number" data-field-attr="rx" data-field-min="0" data-field-max="48" data-field-step="1" x="4" y="4" width="152" height="88" rx="14"/></g>'),
  preset('dimension', 'Dimension line', 'Dimension line with end ticks and editable label', 200, 64,
    '<g data-field="color" data-field-label="Color" data-field-kind="color" data-field-attr="stroke" stroke="#1f2430" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">' +
    '<line x1="20" y1="22" x2="180" y2="22"/><polyline points="28,16 20,22 28,28"/><polyline points="172,16 180,22 172,28"/>' +
    '<line x1="20" y1="12" x2="20" y2="32"/><line x1="180" y1="12" x2="180" y2="32"/></g>' +
    '<text data-field="label" data-field-label="Label" data-field-kind="text" x="100" y="54" text-anchor="middle" font-family="' + ARIAL + '" font-size="20" fill="#1f2430">L</text>'),
];

export function findBuiltinSvgPreset(id: string): HcSvgPreset | undefined {
  return BUILTIN_SVG_PRESETS.find(preset => preset.id === id);
}
