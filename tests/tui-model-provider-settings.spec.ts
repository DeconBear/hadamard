import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MODEL_PROVIDER_PRESETS } from '../src/hadamard/provider/modelProviderPresets.js';

const controllerPath = fileURLToPath(new URL('../src/hadamard/tui/hadamardTuiController.ts', import.meta.url));
const source = readFileSync(controllerPath, 'utf8');
const presetFlow = readFileSync(
  fileURLToPath(new URL('../src/hadamard/tui/tuiModelProviderConfig.ts', import.meta.url)),
  'utf8',
);

describe('TUI direct model provider settings', () => {
  it('offers every GUI preset with its fixed OpenAI endpoint and recommendations', () => {
    expect(MODEL_PROVIDER_PRESETS.map(preset => preset.id)).toEqual([
      'deepseek',
      'kimi-code',
      'minimax',
      'zcode',
      'kimi',
    ]);
    expect(source).toContain('items: MODEL_PROVIDER_PRESETS.map(preset =>');
    expect(source).toContain('Direct model providers for the Hadamard main loop');

    for (const preset of MODEL_PROVIDER_PRESETS) {
      expect(preset.protocol).toBe('openai');
      expect(preset.baseURL).toMatch(/^https:\/\//u);
      expect(preset.configName).toBe(`provider:${preset.id}`);
      expect(preset.recommendedModels.length).toBeGreaterThan(0);
    }
    expect(presetFlow).toContain('name: preset.configName');
    expect(presetFlow).toContain('provider: preset.protocol');
    expect(presetFlow).toContain("runtime: 'hadamard'");
    expect(presetFlow).toContain("execution: 'api'");
    expect(presetFlow).toContain('baseURL: preset.baseURL');
    expect(presetFlow).toContain('models: discovered.models');
  });

  it('discovers models before saving and never treats discovery errors as success', () => {
    const discovery = presetFlow.indexOf('discoverModelProviderModels(preset.id, apiKey)');
    const discoveryCatch = presetFlow.indexOf('} catch (error) {', discovery);
    const save = presetFlow.indexOf('ui.saveConfig(config)');
    expect(discovery).toBeGreaterThanOrEqual(0);
    expect(discoveryCatch).toBeGreaterThan(discovery);
    expect(save).toBeGreaterThan(discoveryCatch);
    expect(presetFlow.slice(discoveryCatch, save)).toContain('Cannot save');
    expect(presetFlow.slice(discoveryCatch, save)).toContain('return;');
    expect(presetFlow).toContain('model discovery returned no usable models');
    expect(presetFlow).toContain('no live model catalog was returned; config was not saved.');
    expect(presetFlow).toContain('discovered.warning');
  });

  it('uses hidden key input and credential-free error reporting', () => {
    expect(presetFlow).toContain('secret: true');
    expect(presetFlow).toContain('leave empty to keep the saved key');
    expect(presetFlow).not.toContain('${apiKey}');
    expect(presetFlow).not.toContain('console.log');
    expect(presetFlow).toContain('return error instanceof ModelProviderError ? error.message');
    expect(presetFlow).toContain("Never echo unknown");
    expect(presetFlow).toContain('Configuration saved; account query failed:');
  });

  it('keeps account refresh after persistence and delegates local usage to /usage', () => {
    const save = presetFlow.indexOf('ui.saveConfig(config)');
    const account = presetFlow.indexOf('fetchModelProviderAccountSnapshot(preset.id, apiKey)');
    expect(account).toBeGreaterThan(save);
    expect(presetFlow).toContain('DeepSeek balance:');
    expect(presetFlow).toContain('Kimi balance:');
    expect(presetFlow).toContain('Account: unsupported API · console:');
    expect(presetFlow).toContain('Local usage remains available through /usage.');
  });

  it('keeps custom APIs and external ACP Agents on the existing /bridge editor', () => {
    expect(source).toContain('const created = await editBridgeConfig();');
    expect(source).toContain('addBridgeConfig(created);');
    expect(source).toContain('custom API or Reasonix / DSH / MCode / OpenCode managed by /bridge');
    expect(source).toContain('external ACP Agents remain under /bridge');

    const runtimeMapStart = source.indexOf('const RUNTIME_MAP:');
    const runtimeMapEnd = source.indexOf('const curProvider', runtimeMapStart);
    const runtimeMap = source.slice(runtimeMapStart, runtimeMapEnd);
    for (const runtime of ['reasonix', 'dsh', 'mcode', 'opencode']) {
      expect(runtimeMap).toContain(`${runtime}: { provider:`);
    }
    for (const preset of MODEL_PROVIDER_PRESETS) {
      expect(runtimeMap).not.toContain(`${preset.id}: { provider:`);
    }
  });

  it('is reachable from both /bridge config and /model named configurations', () => {
    expect(source).toContain("if (choice === 'config') { await manageBridgeConfigs(); return; }");
    expect(source).toContain("if (selected === 'named') {");
    expect(source).toContain('await manageBridgeConfigs();');
  });
});
