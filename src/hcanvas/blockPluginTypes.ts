import type { HcBlock } from './types.js';
import type { HcPluginAction, HcPluginRendererDefinition } from './pluginManifest.js';

export type HcPluginFieldKind = 'text' | 'textarea' | 'color' | 'select' | 'number';

export interface HcPluginField {
  key: string;
  label: string;
  kind: HcPluginFieldKind;
  options?: Array<{ value: string; label: string }>;
  rows?: number;
  section?: string;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  /** Current value for dynamically resolved fields (takes precedence over block data). */
  value?: string;
}

export interface HcBlockPlugin {
  type: string;
  label: string;
  hint?: string;
  defaultSize?: { w: number; h: number };
  defaultData(): Record<string, unknown>;
  renderHtml(block: HcBlock): string;
  fields?: HcPluginField[];
  /** Dynamic inspector fields for the current block (overrides fields when present). */
  fieldsForBlock?(block: HcBlock): HcPluginField[];
  /** Applies an inspector field change; return the next data payload, or null to ignore. */
  applyField?(block: HcBlock, key: string, value: unknown): Record<string, unknown> | null;
  actions?: HcPluginAction[];
  runtime?: 'iframe';
  script?: string;
  renderers?: HcPluginRendererDefinition[];
  pluginId?: string;
  pluginName?: string;
  version?: string;
  source?: 'builtin' | 'project' | 'user';
  component?: boolean;
}
