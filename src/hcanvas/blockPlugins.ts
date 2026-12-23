import type { HcBlockPlugin } from './blockPluginTypes.js';
import { calloutPlugin } from './plugins/callout.js';
import { sliderPlugin } from './plugins/slider.js';
import { svgGraphicPlugin } from './plugins/svgGraphic.js';

export type { HcBlockPlugin, HcPluginField, HcPluginFieldKind } from './blockPluginTypes.js';

const registry = new Map<string, HcBlockPlugin>();

export function registerBlockPlugin(plugin: HcBlockPlugin, allowOverride = false): boolean {
  if (!plugin.type) throw new Error('Block plugin requires a type');
  if (!allowOverride && registry.has(plugin.type)) return false;
  registry.set(plugin.type, plugin);
  return true;
}

export function blockPlugin(type: string): HcBlockPlugin | null {
  return registry.get(type) || null;
}

export function listBlockPlugins(): HcBlockPlugin[] {
  return [...registry.values()];
}

export function listComponentPlugins(): HcBlockPlugin[] {
  return [...registry.values()].filter(plugin => plugin.component);
}

export function unregisterBlockPlugin(type: string): void {
  const plugin = registry.get(type);
  if (plugin && plugin.source !== 'builtin') registry.delete(type);
}

export function clearExternalBlockPlugins(): void {
  for (const [type, plugin] of registry) {
    if (plugin.source === 'project' || plugin.source === 'user') registry.delete(type);
  }
}

registerBlockPlugin(calloutPlugin as HcBlockPlugin);
registerBlockPlugin(sliderPlugin as HcBlockPlugin);
registerBlockPlugin(svgGraphicPlugin as HcBlockPlugin);
