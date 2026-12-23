import { describe, expect, it } from 'vitest';

import {
  createHadamardGuiClientScript,
  createHadamardGuiHtml,
  createHadamardGuiStyles,
} from '../src/hadamard/gui/hadamardGui.js';

describe('GUI workspace creation and Customize polish', () => {
  it('ships the New workspace / Open folder dialog without legacy sidebar ids', () => {
    const html = createHadamardGuiHtml();
    for (const id of [
      'sidebarWorkspaceAddBtn',
      'workspaceModal',
      'workspaceModeCreate',
      'workspaceModeOpen',
      'workspaceCreatePanel',
      'workspaceParentInput',
      'workspaceParentBrowseBtn',
      'workspaceNameInput',
      'workspaceTargetPreview',
      'workspaceOpenPanel',
      'workspaceChoices',
      'workspacePathInput',
      'workspaceBrowseBtn',
      'workspaceDialogClose',
      'openWorkspaceBtn',
    ]) {
      expect(html).toContain(`id="${id}"`);
    }
    expect(html).toContain('<span class="customize-kicker">Customize</span>');
    expect(html).toContain('<h1>Capabilities</h1>');
    expect(html).toContain('class="customize-tabs"');
    expect(html).not.toContain('id="newWorkspaceBtn"');
    expect(html).not.toContain('id="addProjectBtn"');
  });

  it('wires workspace creation and mode switching through the real API', () => {
    const js = createHadamardGuiClientScript();
    expect(js).toContain("api('/api/workspace/create'");
    expect(js).toContain('function openWorkspaceDialog(mode = ');
    expect(js).toContain('function setWorkspaceDialogMode(mode)');
    expect(js).toContain('function updateWorkspaceTargetPreview()');
    expect(js).toContain("localStorage.setItem('hadamard.gui.workspaceParent'");
    expect(js).toContain("el('sidebarWorkspaceAddBtn')?.addEventListener('click', addWorkspace)");
    expect(js).toContain("action.className = 'sidebar-empty-action'");
    expect(js).toContain("addSession.className = 'sr-project-action sr-project-add'");
    expect(js).toContain("srow.className = 'sr-session-row'");
  });

  it('keeps the MCode/Codex-style Customize and capability layout styles', () => {
    const css = createHadamardGuiStyles();
    expect(css).toContain('.workspace-mode-tab.active');
    expect(css).toContain('.sidebar-recents-head');
    expect(css).toContain('.customize-tabs');
    expect(css).toContain('.web-search-card');
    expect(css).toContain('.web-search-provider');
    expect(css).toContain('.capability-row { width: 100%; min-height: 54px; display: flex; flex-direction: row;');
    expect(css).toContain('.capability-meta-item');
  });
});
