import { describe, expect, it } from 'vitest';
import {
  createHadamardGuiClientScript,
  createHadamardGuiHtml,
} from '../src/hadamard/gui/hadamardGui.js';

function panel(html: string, name: string): string {
  const start = html.indexOf(`data-settings-panel="${name}"`);
  expect(start, name).toBeGreaterThanOrEqual(0);
  const end = html.indexOf('data-settings-panel=', start + 1);
  return html.slice(start, end < 0 ? html.length : end);
}

describe('simplified model and Agent settings', () => {
  it('keeps direct providers in Models and advanced options collapsed', () => {
    const html = createHadamardGuiHtml();
    const models = panel(html, 'models');
    expect(models).toContain('id="modelProviderPresets"');
    expect(models).toContain('Connect model providers and choose which models are available in chat.');
    expect(models).toContain('<summary>Advanced model settings</summary>');
    expect(html).toContain('id="modelProviderAddModal"');
    expect(html).toContain('id="modelProviderAddKey"');
    expect(models).not.toContain('Background CLI work');
    expect(models).not.toContain('CLI conversation history');
    expect(models).not.toContain('id="bridgeModeEnabled"');
  });

  it('keeps external agents in Integrations and native history in Advanced', () => {
    const html = createHadamardGuiHtml();
    const agents = panel(html, 'agents');
    expect(agents).toContain('<h2>ACP configs</h2>');
    expect(agents).toContain('id="bridgeModeEnabled"');
    expect(agents).toContain('id="runtimeDiscoveryList"');
    expect(agents).toContain('Background CLI work');
    expect(agents).not.toContain('CLI conversation history');
    expect(agents).toContain('Only external CLI/ACP configs are listed here');
    const advanced = panel(html, 'advanced');
    expect(advanced).toContain('CLI conversation history');
    expect(advanced).toContain('Legacy shell hooks');
    expect(advanced).toContain('Language servers');
    expect(advanced).toContain('settingsDeveloperTools');
  });

  it('reuses the existing config/activation APIs in the provider card script', () => {
    const script = createHadamardGuiClientScript();
    expect(script).toContain("'/api/model-providers/models'");
    expect(script).toContain("'/api/model-providers/account'");
    expect(script).toContain("'/api/bridge/config'");
    expect(script).toContain("'/api/bridge/activate'");
    expect(script).toContain("runtime: 'hadamard'");
    expect(() => new Function(script)).not.toThrow();
  });

  it('shows built-in provider logos on the card avatar with a letter fallback', () => {
    const script = createHadamardGuiClientScript();
    expect(script).toContain('const MODEL_PROVIDER_LOGO_SVGS = {');
    for (const id of ['deepseek', 'kimi', 'minimax', 'zhipu']) {
      expect(script).toContain(id + ": '<svg viewBox=\"0 0 24 24\"");
    }
    expect(script).toContain("'kimi-code': 'kimi', zcode: 'zhipu'");
    expect(script).toContain("model-provider-avatar' + (providerLogoSvg ? ' has-logo' : '')");
    expect(script).toContain("avatar.textContent = String(item.label || item.id || '?').slice(0, 1).toUpperCase();");
  });
});
