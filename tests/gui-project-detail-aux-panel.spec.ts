import { describe, expect, it } from 'vitest';

import { createHadamardGuiClientScript, createHadamardGuiHtml } from '../src/hadamard/gui/hadamardGuiAssets.js';

describe('GUI Project detail auxiliary panel', () => {
  it('starts collapsed in both conversation and project workbenches', () => {
    const html = createHadamardGuiHtml();
    const script = createHadamardGuiClientScript();

    expect(html).toContain('id="detailAuxPanelToggleBtn" class="icon-btn" title="Show panel" aria-label="Show panel" aria-pressed="false"');
    expect(script).toContain("conversation: { auxWidth: 340, terminalHeight: 260, auxView: null, auxCollapsed: true");
    expect(script).toContain("project: { auxWidth: 340, terminalHeight: 260, auxView: null, auxCollapsed: true");
  });

  it('migrates the old empty-launcher expanded default once and then preserves user choice', () => {
    const script = createHadamardGuiClientScript();

    expect(script).toContain("surface !== 'project' || parsed.version >= 2");
    expect(script).toContain('parsed.version !== 3');
    expect(script).toContain('legacyEmptyLauncher');
    expect(script).toContain('JSON.stringify({ version: 3, ...state.workbenchLayouts })');
    expect(script).toContain('function openAuxView(kind, reveal = true)');
    expect(script).toContain('if (reveal) ensureAuxVisible();');
    expect(script).toContain('openAuxView(state.auxView, !state.auxCollapsed)');
  });
});
