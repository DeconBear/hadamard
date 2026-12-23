import { describe, expect, it } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TUI_SLASH_COMMANDS, filterSlashCommands } from '../src/hadamard/tui/hadamardTui.js';
import {
  HADAMARD_INTERACTIVE_COMMANDS,
  HADAMARD_GUI_INTERACTIVE_COMMANDS,
  SUBCOMMANDS,
  filterInteractiveCommands,
  interactiveCommandUsage,
} from '../src/hadamard/ui/commandSurface.js';
import {
  createHadamardGuiClientScript,
  createHadamardGuiHtml,
  createHadamardGuiStyles,
} from '../src/hadamard/gui/hadamardGui.js';

function readGuiSources(root: string): string {
  return [
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'hadamardGui.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'hadamardGuiAssets.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiHttpRouter.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiShellHttpController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiChatHttpController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiSettingsHttpController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiTeamHttpController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'gui', 'guiAgentHttpController.ts'), 'utf8'),
  ].join('\n');
}

function readTuiSources(root: string): string {
  return [
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'hadamardTui.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'hadamardTuiController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiTextPresenter.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiSystemPrompt.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiRuntimeLifecycle.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiFramePresenter.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiInputController.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiMemoryCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiConfigurationCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiBasicCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiPlanCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiSessionCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiWorkflowCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiWorktreeCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiBridgeCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiTeamCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiIssueCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiAssistantCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiManagerCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiWorkspaceCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiContextCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiCatalogCommandHandler.ts'), 'utf8'),
    readFileSync(join(root, 'src', 'hadamard', 'tui', 'tuiDeviceLinkCommandHandler.ts'), 'utf8'),
  ].join('\n');
}

describe('TUI and GUI parity', () => {
  it('keeps the TUI slash command surface on the shared command registry', () => {
    expect(TUI_SLASH_COMMANDS).toBe(HADAMARD_INTERACTIVE_COMMANDS);
    expect(filterSlashCommands('/wo')).toEqual(filterInteractiveCommands('/wo'));
    expect(filterSlashCommands('/agents r')).toEqual(['agents runs']);
    expect(SUBCOMMANDS.agents).toEqual(['list', 'runs', 'show', 'open']);
    expect(Object.keys(HADAMARD_INTERACTIVE_COMMANDS)).toEqual([
      'help',
      'clear',
      'init',
      'compact',
      'memory',
      'document',
      'rules',
      'context',
      'devices',
      'cost',
      'usage',
      'limits',
      'keys',
      'routes',
      'gateway',
      'doctor',
      'batch',
      'goal',
      'review',
      'diff',
      'stats',
      'export',
      'model',
      'effort',
      'mode',
      'presentation',
      'permissions',
      'plan',
      'rewind',
      'checkpoint',
      'sessions',
      'session',
      'resume',
      'tools',
      'skills',
      'agents',
      'mcp',
      'lsp',
      'hooks',
      'plugins',
      'plugin',
      'extensions',
      'automation',
      'workflows',
      'worktree',
      'team',
      'issues',
      'manager',
      'assistant',
      'bridge',
      'exit',
    ]);
  });

  it('keeps Session switching on GUI controls instead of the GUI slash menu', () => {
    expect(HADAMARD_GUI_INTERACTIVE_COMMANDS).not.toHaveProperty('resume');
    expect(HADAMARD_GUI_INTERACTIVE_COMMANDS).not.toHaveProperty('exit');
    expect(createHadamardGuiHtml()).toContain('id="sessionCenterList"');
  });

  it('keeps every Settings navigation item paired with a non-empty panel', () => {
    const html = createHadamardGuiHtml();
    const tabs = [...html.matchAll(/data-settings-tab="([^"]+)"/gu)].map(match => match[1]);
    const groups = [...html.matchAll(/data-settings-group="([^"]+)"/gu)].map(match => match[1]);
    const panels = [...html.matchAll(/data-settings-panel="([^"]+)"/gu)].map(match => match[1]);
    expect(new Set(tabs)).toEqual(new Set(['general', 'models', 'integrations', 'workspace', 'appearance', 'advanced']));
    expect(new Set(groups)).toEqual(new Set(tabs));
    for (const panel of panels) {
      expect(html).toMatch(new RegExp(
        `data-settings-panel="${panel}"[^>]*>[\\s\\S]*?<h1>[^<]+</h1>`,
        'u',
      ));
    }
  });

  it('places Usage & Routing under the main Configuration region', () => {
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    expect(html).toContain('id="configurationUsageTab"');
    expect(html).toContain('id="configurationUsagePage"');
    expect(html).toContain('data-configuration-usage-panel');
    expect(html).not.toContain('data-settings-tab="usage-routing"');
    expect(html).toContain('id="usageGatewayStart"');
    expect(html).toContain('id="usageBridgeMigrationPreview"');
    expect(js).toContain('/api/usage-routing/gateway/start');
    expect(js).toContain('/api/usage-routing/migration/bridge');
    const gatewayStartHandler = js.slice(js.indexOf("el('usageGatewayStart')"), js.indexOf("el('usageGatewayStop')"));
    expect(gatewayStartHandler.indexOf('await refreshUsageRouting()'))
      .toBeLessThan(gatewayStartHandler.indexOf('Client key (shown once)'));
  });

  it('renders GUI shell controls for the interactive surface', () => {
    const html = createHadamardGuiHtml();
    const css = createHadamardGuiStyles();
    const js = createHadamardGuiClientScript();
    const gui = readGuiSources(join(import.meta.dirname, '..'));
    const tui = readTuiSources(join(import.meta.dirname, '..'));

    expect(html).not.toContain('id="commands"');
    expect(html).not.toContain('class="command-section"');
    expect(html).not.toContain('id="projects"');
    expect(html).not.toContain('id="newWorkspaceBtn"');
    expect(html).not.toContain('id="newProjectSessionBtn"');
    expect(html).not.toContain('id="commandSearch"');
    expect(html).not.toContain('class="project-section"');
    expect(html).not.toContain('id="newChatInlineBtn"');
    expect(html).not.toContain('id="showMoreSessions"');
    expect(html).not.toContain('id="sessions"');
    expect(html).not.toContain('id="projectMenuBtn"');
    expect(html).toContain('id="sidebarRecents"');
    expect(html).toContain('id="overviewNewWorkspaceBtn"');
    expect(html).toContain('id="projectChats"');
    expect(html).toContain('id="sessionCenterList"');
    expect(js).toContain("if (view === 'chats')");
    expect(js).toContain('void refreshSessionCenter();');
    expect(js).toContain("if (item.type === 'assistant-project') switchProjectView('detail');");
    expect(html).toContain('id="managerSessionSelect"');
    expect(html).toContain('id="workspaceModal"');
    expect(html).toContain('id="workspaceChoices"');
    expect(html).toContain('id="workspacePathInput"');
    expect(html).toContain('id="workspaceBrowseBtn"');
    expect(html).not.toContain('id="workspaceBrowserList"');
    expect(html).not.toContain('id="workspaceBrowseUp"');
    expect(html).toContain('id="openWorkspaceBtn"');
    expect(html).toContain('id="fileUploadBtn"');
    expect(html).toContain('id="fileInput"');
    expect(html).toContain('id="attachmentTray"');
    expect(html).toContain('id="dropOverlay"');
    expect(html).toContain('id="surfaceDrawer"');
    expect(html).toContain('id="slashMenu"');
    expect(html).toContain('id="queueList"');
    expect(html).toContain('id="permissionModal"');
    expect(html).toContain('id="settingsBtn"');
    expect(html).toContain('id="settingsModal"');
    expect(html).not.toContain('id="settingsApiKey"');
    expect(html).toContain('id="defaultModelOnboarding"');
    expect(html).toContain('id="onboardingApiKey"');
    expect(html).toContain('id="onboardingBaseUrl"');
    expect(html).toContain('id="onboardingModel"');
    expect(html).toContain('id="onboardingEffort"');
    expect(html).toContain('id="onboardingContext1M"');
    expect(html).toContain('id="onboardingMultimodal"');
    expect(html).toContain('data-settings-tab="general"');
    expect(html).toContain('data-settings-tab="models"');
    expect(html).toContain('data-settings-tab="integrations"');
    expect(html).toContain('data-settings-tab="workspace"');
    expect(html).toContain('data-settings-tab="appearance"');
    expect(html).toContain('data-settings-tab="advanced"');
    expect(html).not.toContain('data-settings-tab="capabilities"');
    expect(html).not.toContain('data-settings-panel="capabilities"');
    expect(html).not.toContain('data-settings-tab="devices"');
    expect(html).toContain('data-settings-panel="devices"');
    expect(html).not.toContain('data-settings-tab="automation"');
    expect(html).not.toContain('data-settings-tab="sessions"');
    expect(html).not.toContain('data-settings-tab="memory"');
    expect(html).not.toContain('data-settings-panel="memory"');
    expect(html).not.toContain('id="settingsRouterStatus"');
    expect(html).not.toContain('id="settingsDisableRouter"');
    expect(html).not.toContain('id="settingsRoutersList"');
    expect(html).not.toContain('id="agentProfilesList"');
    expect(html).not.toContain('id="agentProfileNew"');
    expect(html).toContain('id="agentProfileEditorPanel"');
    expect(html).toContain('id="agentEditorActions"');
    expect(html).not.toContain('id="agentProfileEditorModal"');
    expect(html).toContain('id="agentProfileModelPicker"');
    expect(html).toContain('id="agentProfilePromptMode"');
    // Custom model override removed (user decision, 09 Aug 2026) — models come
    // from Settings → Models via the Configuration / model picker only.
    expect(html).not.toContain('id="agentProfileModelCustom"');
    // Runtime selector removed from Agent UI (user decision, 09 Aug 2026) —
    // pick Configuration/model from Settings instead; runtime derives from config.
    expect(html).not.toContain('id="agentProfileRuntime"');
    expect(html).toContain('Configuration / model');
    expect(html).not.toContain('id="agentProfileScope"');
    expect(html).toContain('id="agentProfileSubagent"');
    // Subagent options section removed (user decision, 09 Aug 2026).
    expect(html).not.toContain('id="agentProfileSubagentOptions"');
    expect(html).not.toContain('id="agentProfileAllowedAgents"');
    expect(html).not.toContain('id="agentProfileSkills"');
    expect(html).not.toContain('id="agentProfileMemory"');
    expect(html).not.toContain('id="agentProfileIsolation"');
    expect(html).not.toContain('id="agentProfileBackground"');
    expect(html).not.toContain('id="agentProfileInitialPrompt"');
    expect(js).toContain('openAgentTemplatePicker');
    expect(js).toContain('agentProfilePickerIsInherit');
    expect(js).toContain('te-tool-grid-head');
    expect(html).not.toContain('id="routerNewProfile"');
    expect(html).toContain('id="routerEditorModal"');
    expect(html).toContain('id="routerCfgSave"');
    expect(html).toContain('id="bridgeNewModelContextWindow"');
    expect(html).not.toContain('id="bridgeNewModel1M"');
    expect(html).toContain('<h1>Models</h1>');
    expect(html).toContain('>Models</button>');
    expect(js).toContain('selectAgentEntry');
    expect(js).toContain("label: 'Agent'");
    expect(js).toContain("label: 'Router'");
    expect(js).toContain('openSquadAsAgentEditor');
    expect(js).toContain('openAgentDefinitionInEditor');
    expect(js).toContain('renderRouterPane');
    expect(js).toContain('saveRouterFormDraft');
    expect(js).toContain('router-form-body');
    expect(js).toContain('createAgentTargetSelect');
    expect(js).toContain('agent:');
    expect(js).toContain('nearestContextWindowOption');
    expect(html).not.toContain('id="settingsRuntimeModel"');
    expect(html).not.toContain('id="settingsRuntimeEffort"');
    expect(html).not.toContain('id="settingsRouterSelect"');
    expect(html).not.toContain('id="settingsToolsList"');
    expect(html).not.toContain('id="settingsSkillsList"');
    expect(html).not.toContain('id="settingsAgentsList"');
    expect(html).not.toContain('id="settingsDefaultPermission"');
    expect(html).not.toContain('id="settingsPermissionPreset"');
    expect(html).not.toContain('id="settingsSandboxTitle"');
    expect(html).not.toContain('id="settingsPolicyTitle"');
    expect(html).not.toContain('id="settingsWorkflowsList"');
    expect(js).not.toContain("createAutomationSection('Workflows'");
    expect(js).not.toContain('renderAutomationWorkflowCard');
    expect(html).toContain('Scheduled and webhook-driven tasks');
    expect(html).not.toContain('Workflow scripts and scheduled runs');
    expect(html).not.toContain('id="settingsTeamsList"');
    expect(html).toContain('<span>Agents</span>');
    expect(html).toContain('aria-label="Agents"');
    expect(html).toContain('<h1>Agents</h1>');
    expect(html).toContain('id="navTeam"');
    expect(html).not.toContain('data-settings-tab="profile"');
    expect(html).not.toContain('data-settings-panel="profile"');
    expect(html).not.toContain('data-settings-tab="env"');
    expect(html).not.toContain('data-settings-panel="env"');
    expect(html).not.toContain('data-settings-tab="browser"');
    expect(html).not.toContain('data-settings-tab="computer"');
    expect(html).toContain('data-settings-tab="workspace"');
    expect(html).toContain('data-settings-panel="worktree"');
    expect(html).toContain('id="navAutomation"');
    expect(html).toContain('id="regionAutomation"');
    expect(gui).toContain('settingsRaw,');
    expect(tui).toContain('settingsRaw,');
    expect(gui).toContain('browserUse: browserUseSettings');
    expect(tui).toContain('browserUse: browserUseSettings');
    expect(gui).not.toContain('createManagedPluginRuntime');
    expect(tui).not.toContain('createManagedPluginRuntime');
    expect(gui).toContain("event.type === 'team.proposal'");
    expect(tui).toContain('createAssistantTeamTools');
    expect(SUBCOMMANDS.assistant).toEqual(['chat', 'sessions', 'new', 'resume', 'team']);
    expect(SUBCOMMANDS.session).toEqual([
      'tree',
      'fork',
      'clone',
      'label',
      'rename',
      'pin',
      'archive',
      'restore',
      'delete',
    ]);
    expect(gui).not.toContain('readManagedPluginCatalog');
    expect(tui).not.toContain('readManagedPluginCatalog');
    expect(gui).toContain('publicWebSearchSettings');
    expect(tui).toContain('readWebSearchSettings');
    expect(html).not.toContain('wip-hidden');
    expect(html).not.toContain('settings-wip-note');
    expect(css).toContain('.te-check input { width: auto; }');
    expect(css).toContain('.pane-stub');
    expect(js).toContain('function makeStub(');
    expect(js).toContain('Graph (team)');
    expect(js).toContain("label: 'Graph (team)'");
    expect(js).toContain("label: 'Blank'");
    expect(js).toContain("label: 'Parallel panel'");
    expect(js).toContain("label: 'Review loop'");
    expect(js).toContain('/api/team/scaffold');
    expect(js).toContain('/api/team/apply-block');
    expect(js).toContain('/api/team/validate');
    expect(js).toContain('Insert Parallel');
    expect(js).toContain('Insert Loop');
    expect(js).toContain('openInsertParallelDialog');
    expect(js).toContain('openInsertLoopDialog');
    expect(js).toContain('pickAutoEdgeRoute');
    expect(js).toContain('spreadGraphPortIndex');
    expect(js).toContain('Need Dispatch → agents → Exit');
    expect(js).not.toContain('Design with agent');
    expect(js).not.toContain('/api/team/propose');
    expect(js).not.toContain('openTeamDesignerDrawer');
    expect(js).toContain("pointerBtn.dataset.graphControlMode = 'pointer'");
    expect(js).toContain("handBtn.dataset.graphControlMode = 'hand'");
    expect(js).toContain("pointerBtn.setAttribute('aria-label', 'Pointer tool (V)')");
    expect(js).toContain("handBtn.setAttribute('aria-label', 'Hand tool (H)')");
    expect(js).not.toContain('First Return reached ends the graph');
    expect(js).toContain('squadTypeLabel');
    expect(gui).toContain('/api/team/scaffold');
    expect(gui).toContain('/api/team/apply-block');
    expect(gui).toContain('/api/team/validate');
    expect(gui).toContain('buildGraphTeamFromTemplate');
    expect(gui).toContain('insertParallelBlock');
    expect(gui).toContain('insertLoopBlock');
    expect(html).not.toContain('id="settingsSessionsList"');
    expect(html).toContain('id="settingsArchivedList"');
    expect(html).not.toContain('id="settingsMemoryStatusBtn"');
    expect(gui).not.toContain('id="projectDreamProfile"');
    expect(gui).not.toContain('id="projectDreamEffort"');
    expect(gui).toContain('id="settingsWindowsTerminalShell"');
    expect(html).toContain('id="conversationIssuePill"');
    expect(html).toContain('class="settings-icon"');
    expect(html).not.toContain('<span>mdl</span>');
    expect(html).not.toContain('<span>cap</span>');
    expect(html).not.toContain('<span>chat</span>');
    expect(html).not.toContain('<span>mem</span>');
    expect(html).toContain('id="squadRoster"');
    expect(html).not.toContain('id="convActionBar"');
    expect(html).toContain('id="contextRail"');
    expect(html).toContain('id="sendBtn"');
    expect(html).toContain('id="settingsStatus"');
    expect(html).toContain('settings-autosave-status');
    expect(html).not.toContain('id="saveSettingsBtn"');
    expect(html).not.toContain('id="cancelSettings"');
    expect(html).toContain('id="backToAppBtn"');
    expect(html).toContain('id="openLocationBtn"');
    // The command-palette / tools / abort (×) / top-bar Terminal & Git buttons were
    // removed; Git lives in the aux side panel, abort moved onto the send button.
    expect(html).not.toContain('id="abortBtn"');
    expect(html).not.toContain('id="commandPaletteBtn"');
    expect(html).not.toContain('id="toolsBtn"');
    expect(html).not.toContain('id="gitBtn"');
    expect(html).not.toContain('id="terminalToggleBtn"');
    expect(html).toContain('data-aux="git"');
    expect(html).toContain('id="contextMenu"');
    expect(html).toContain('id="settingsGitTreeBtn"');
    expect(html).toContain('class="brand"');
    expect(html).not.toContain('id="settingsOutputStyle"');
    expect(html).not.toContain('data-settings-tab="personalization"');
    expect(html).not.toContain('id="settingsWorkModeCoding"');
    expect(js).toContain('projectSettingsPanel');
    expect(js).toContain('mountProjectSettingsPanel');
    expect(html).toContain('id="composerAgentMode"');
    expect(html).toContain('id="agentProfileMode"');
    expect(js).toContain('id="projectAgentMode"');
    expect(js).toContain('Default agent mode for new sessions');
    expect(js).not.toContain('id="projectCodeActEnabled"');
    expect(js).toContain("['inherit', 'react', 'codeact', 'hybrid', 'single']");
    expect(js).toContain('Single mode supports at most one ordinary tool.');
    expect(js).toContain('setToolChecklistDisabled');
    expect(js).toContain("api('/api/session-agent-mode'");
    expect(readFileSync(new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url), 'utf8')).toContain("Agent profiles support only 'react', 'codeact', or 'hybrid'");
    expect(html).toContain('id="settingsShortcutsList"');
    expect(html).not.toContain('Remapping is not supported yet.');
    expect(html).toContain('id="settingsHooksList"');
    expect(html).toContain('id="settingsTypedHooksList"');
    expect(html).toContain('id="typedHookEditorModal"');
    expect(html).toContain('id="settingsTypedHookAdd"');
    expect(html).toContain('id="settingsProjectGitBtn"');
    expect(html).toContain('id="settingsShowBranchInComposer"');
    expect(html).toContain('id="settingsShowProviderConfigsInComposer"');
    expect(html).toContain('id="settingsShowAgentProfilesInComposer"');
    expect(html).toContain('id="settingsShowRouterProfilesInComposer"');
    expect(html).not.toContain('<h2>Default model</h2>');
    expect(html).toContain('<h2>ACP configs</h2>');
    expect(html).toContain('data-settings-panel="agents"');
    expect(html).toContain('id="modelProviderPresets"');
    expect(html).not.toContain('id="settingsMinModel"');
    expect(html).not.toContain('id="settingsMediumModel"');
    expect(html).not.toContain('id="settingsMaxModel"');
    expect(html).toContain('id="bridgeDefaultEffortField"');
    expect(js).toContain('defaultBridgeConfigView');
    expect(js).toContain('editingDefaultBridgeConfig');
    expect(js).toContain("setField('bridgeCfgApiKey', '')");
    expect(js).not.toContain("setField('bridgeCfgApiKey', cfg ? (cfg.apiKey");
    // Dedicated first-level Bridge region: bridge-mode switch + configs live outside Settings.
    expect(html).toContain('id="navBridge"');
    expect(html).toContain('data-region="bridge" id="regionBridge"');
    expect(html).not.toContain('id="bridgeBtn"');
    expect(html).not.toContain('data-settings-tab="bridge"');
    expect(html).not.toContain('data-settings-panel="bridge"');
    expect(html).toContain('id="bridgeModeEnabled"');
    expect(html).toContain('id="bridgeModeStatus"');
    expect(js).toContain('{ bridge: { enabled } }');
    expect(js).toContain("else if (name === 'bridge')");
    // Simplified GUI never exposes manual context-window selection; the
    // automatic 1M/highest-supported default lives in the controller/runtime.
    expect(js).not.toContain('pickerContextOptions');
    expect(js).not.toContain('above declared');
    expect(js).not.toContain('may be rejected by the provider. Continue?');
    expect(readFileSync(new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url), 'utf8'))
      .toContain('const contextWindowTokens = activeContextWindow()');
    expect(js).toContain('/api/hooks');
    expect(js).toContain('refreshHooksSettings');
    expect(js).toContain('openTypedHookEditor');
    expect(js).toContain('persistTypedHooksCache');
    expect(js).toContain('renderShortcutsPanel');
    expect(js).toContain('DEFAULT_SHORTCUTS');
    expect(js).toContain('eventToShortcut');
    expect(js).toContain('dispatchShortcut');
    expect(js).toContain("api('/api/screenshot'");
    expect(js).toContain("captureScreenshotContext('region')");
    expect(js).toContain("title: 'Screenshot'");
    expect(js).toContain("title: 'Full screen'");
    expect(js).toContain('Drag to select a region');
    expect(readFileSync(new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url), 'utf8')).toContain('withHiddenGuiWindows');
    expect(readFileSync(new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url), 'utf8')).toContain('captureDesktopRegionScreenshot');
    expect(js).toContain('showBranchInComposer');
    expect(js).toContain('showProviderConfigsInComposer');
    expect(js).toContain('showAgentProfilesInComposer');
    expect(js).toContain('showRouterProfilesInComposer');
    expect(js).toContain('syncDefaultModelOnboarding');
    expect(css).toContain('.sidebar');
    expect(html).toContain('id="sidebarRecents"');
    expect(html).toContain('id="sidebarPinnedList"');
    expect(html).toContain('id="sidebarRecentList"');
    expect(css).toContain('.sidebar-recents');
    expect(css).toContain('.sr-project-row');
    expect(js).toContain('renderSidebarRecents');
    expect(js).toContain('/api/project/pin');
    expect(js).toContain('setProjectPinned');
    expect(js).toMatch(/async function openSidebarProject[\s\S]*?await switchRegion\('project'\);[\s\S]*?switchProjectView\('detail'\);/);
    expect(js).toMatch(/async function openSidebarSession[\s\S]*?await switchRegion\('project'\);[\s\S]*?switchProjectView\('conversation'\);/);
    expect(html).not.toContain('id="addProjectBtn"');
    expect(html).not.toContain('id="workspaceMeta"');
    expect(css).toContain('.pc-badge.status-planning');
    expect(css).toContain('.pc-badge.status-not_started');
    expect(js).toContain("status-' + status");
    expect(js).not.toContain('pc-current-chip');
    expect(js).not.toContain('pc-active-badge');
    expect(css).not.toContain('.proj-card.active');
    expect(html).toContain('All statuses');
    expect(html).not.toContain('全部状态');
    expect(html).not.toContain('规划中');
    expect(css).toContain('.composer');
    expect(css).toContain('.workspace-choice-list');
    expect(css).toContain('.tool-card');
    expect(css).toContain('@keyframes spin');
    expect(css).toContain('.attachment-tray');
    expect(css).toContain('.drop-overlay');
    expect(css).toContain('.slash-menu');
    expect(css).toContain('.queue-list');
    expect(css).toContain('.surface-drawer');
    expect(css).toContain('.settings-view');
    expect(css).toContain('.settings-main');
    expect(css).toContain('.settings-card-list');
    expect(css).toContain('.settings-command-row');
    expect(css).toContain('.ui-icon');
    expect(css).toContain('.settings-icon');
    expect(js).toContain('/api/send');
    expect(js).toContain('/api/permission');
    expect(js).toContain('/api/settings');
    expect(js).toContain('/api/open-location');
    expect(js).toContain('/api/project/open');
    expect(js).toContain("view === 'conversation'");
    expect(js).toContain('void hydrateTranscript()');
    expect(gui).toContain('state({ light: true })');
    expect(gui).toContain('projectSessionOverview');
    expect(js).toContain('/api/pick-folder');
    expect(js).toContain('pickFolderViaApi');
    expect(js).toContain('createNewSession');
    expect(js).toContain('submitWorkspace');
    expect(js).toContain('renderWorkspaceChoices');
    expect(js).toContain('addToolActivity');
    expect(js).toContain('updateToolActivity');
    expect(js).toContain('addFiles');
    expect(js).toContain('buildSubmissionText');
    expect(js).toContain('renderSettingsCommandPanels');
    expect(js).toContain('runSettingsCommand');
    expect(js).toContain('wireSettingsAutosave');
    expect(js).toContain('persistSettingsNow');
    expect(js).toContain('openRouterEditor');
    expect(js).toContain('saveRouterProfileViaApi');
    expect(js).toContain('renderAgentProfiles');
    expect(js).toContain('saveAgentProfileViaApi');
    expect(js).toContain('/api/agent-profiles');
    expect(html).toContain('id="agentProfileAdvanced"');
    expect(html).toContain('id="agentProfileTopP"');
    expect(js).toContain('/api/router/profile');
    expect(js).not.toContain('settingsApplyRuntimeModel');
    expect(js).toContain('/model router ');
    expect(js).toContain('/workflows run ');
    expect(js).toContain('/team attach ');
    expect(js).not.toContain('/api/project-dream/run');
    expect(js).toContain("void enqueueText(text, 'steer')");
    expect(js).toContain("event.submitter === el('sendBtn')");
    expect(js).toContain('function formatRunFeedback(');
    expect(js).toContain('state.runToolIds.add(String(event.id))');
    expect(js).toContain('st.pendingInput.sessionId');
    expect(js).toContain('overviewNewWorkspaceBtn');
    expect(js).toContain('completeSlash');
    expect(js).toContain('processQueue');
    expect(js).toContain('/api/git');
    expect(js).toContain('/api/session/delete');
    expect(js).toContain('/api/project/forget');
    expect(js).toContain('openGitSurface');
    expect(js).toContain('showContextMenu');
    expect(js).toContain('deleteChat');
    expect(js).toContain('forgetWorkspace');
    expect(js).toContain('updateSendButton');
    expect(css).toContain('.context-menu');
    expect(css).toContain('.git-section');
    expect(css).toContain('.settings-autosave-status');
    expect(css).not.toContain('.settings-savebar');
    expect(css).toContain('.brand ');
    expect(css).toContain('.chat-chrome');
    expect(css).toContain('.workspace-path-row');
    expect(css).toContain('.workspace-path-input');
    expect(js).toContain('pickFolderViaApi');
    expect(js).toContain('workspaceBrowseBtn');
    expect(css).toContain('.md-prose');
    expect(css).toContain('.message-row .md-prose h2.md-h');
    expect(css).toContain('.message-row .message.user');
    expect(css).toContain('.pill-btn.primary:hover');
    expect(css).toContain('.system-event');
    expect(css).toContain('.context-rail');
    expect(js).toContain('renderContextRail');
    expect(js).toContain('renderSquadRoster');
    expect(js).toContain('addMemberMessage');
    expect(js).toContain('TRANSCRIPT_CACHE_TTL_MS');
    expect(js).toContain('transcriptCacheFresh');
    expect(js).toContain('let sessionResumeQueue = Promise.resolve()');
    expect(js).toContain('function setSessionResumePending');
    expect(js).toContain('async function performResumeSession');
    expect(js).toContain("api('/api/session/active'");
    expect(html).not.toContain('id="sidebarSessionsBlock"');
    expect(js).not.toContain('state.snapshot?.unregisteredSessions');
    expect(js).toContain('sidebarExpandedWorkspaces');
    expect(js).toContain('project.allSessions');
    expect(js).not.toContain('refreshSessionInBackground');
    expect(js).toContain('renderMarkdownInto');
    expect(js).toContain('updateStreamingToolInput');
    expect(js).toContain("event.type === 'tool.input.delta'");
    expect(js).toContain("event.type === 'thinking.delta'");
    expect(js).toContain('detailArchivedExpanded');
    expect(js).toContain('mountProjectDoc');
    expect(js).toContain('renderProjectDocPreview');
    expect(js).toContain('project-doc-view');
    expect(js).toContain('/api/issues');
    expect(js).toContain('/api/issues/start');

    const managerUpdateStart = tui.indexOf('const conversationSummaries = stored');
    const managerUpdateEnd = tui.indexOf('const plan =', managerUpdateStart);
    expect(tui.slice(managerUpdateStart, managerUpdateEnd)).toContain(".filter((s) => s.kind !== 'manager')");
    expect(js).toContain('renderProjectIssuesPanel');
    expect(js).toContain('ISSUE_CREATE_TITLE_REQUIRED');
    expect(js).toContain('aria-required="true" aria-label="New issue title"');
    expect(js).toContain('issueDispatchAgent');
    expect(js).toContain('startIssueWithAgent');
    expect(js).toContain('Start with agent');
    expect(js).toContain('issue.dispatched');
    expect(js).toContain('updateConversationIssuePill');
    expect(js).toContain('buildIssueSessionsPanel');
    expect(js).toContain('openLinkedIssue');
    expect(js).toContain('openIssueSession');
    expect(gui).toContain('streamIssueDispatch');
    expect(gui).toContain('buildDecomposeIssuePrompt');
    expect(gui).toContain('IssueReport');
    expect(gui).toContain('resolveSelectableAgentRun');
    expect(gui).toContain("case 'tool.input.delta'");
    expect(tui).toContain("case 'tool.input.delta'");
    expect(tui).toContain('preparing ${name}');
    expect(css).toContain('.project-issues-panel');
    expect(css).toContain('.issue-board');
    expect(css).toContain('.issue-dispatch-row');
    expect(css).toContain('.issue-sessions-panel');
    expect(css).toContain('.conv-issue-pill');
    expect(js).toContain('conv-sidebar-row');
    expect(js).toContain('renderConvSidebarDetail');
    expect(js).toContain('/api/design');
    expect(js).toContain('/api/design/entry');
    expect(js).toContain('projectDocumentSelect');
    expect(js).toContain('projectDocImportBtn');
    expect(js).toContain('projectDocExportBtn');
    expect(js).not.toContain('projectDocShareBtn');
    expect(css).toContain('.project-doc-panel');
    expect(css).toContain('.conv-sidebar-detail');
    expect(js).toContain('sessionConfigDisplay');
    expect(js).not.toContain('Core Squad');
    expect(js).not.toContain('Test Runner');
    expect(js).toContain('updateLocalBridgeConfig');

    // Assistant FAB (global entry + Global/Project scope).
    expect(html).toContain('id="managerPanel"');
    expect(html).toContain('id="managerFab"');
    expect(html).toContain('id="managerShell"');
    expect(html).toContain('id="managerUpdateBtn"');
    expect(html).toContain('id="managerChatInput"');
    expect(html).toContain('id="managerTranscript"');
    expect(html).toContain('id="managerScopeGlobal"');
    expect(html).toContain('id="managerScopeProject"');
    expect(html).toContain('Assistant');
    expect(html).toContain('id="managerFab"');
    expect(gui).toContain("manager-fab-icon\">${guiIcon('chat')}");
    expect(gui).toContain('id="managerScopeGlobal"');
    expect(html).not.toContain('id="settingsTeamAutoInvoke"');
    expect(html).not.toContain('id="settingsTeamDefaultAttached"');
    expect(html).not.toContain('id="settingsTeamPrefsSave"');
    expect(js).not.toContain('saveTeamPreferencesFromSettings');
    expect(css).toContain('.manager-widget');
    expect(css).toContain('.manager-fab');
    expect(css).toContain('.manager-transcript');
    expect(css).toContain('.manager-scope-bar');
    expect(js).toContain('/api/manager/state');
    expect(js).toContain('/api/manager/update');
    expect(js).toContain('/api/manager/chat');
    expect(js).toContain('refreshManagerState');
    expect(js).toContain('setManagerUiMode');
    expect(js).toContain('managerBoundWorkDir');
    expect(js).toContain('resetManagerClientState');
    expect(js).toContain('assistantScope');
    expect(js).toContain('canUseProjectAssistantScope');
    expect(js).toContain('setAssistantScope');
    expect(js).toMatch(/function managerShellVisible\(\)\s*\{\s*return true;/);
    expect(js).toContain('managerAddMsg');
    expect(js).toContain('managerAddToolActivity');
    expect(js).toContain('managerTranscriptHydrated');
    expect(js).toContain('hydrateManagerTranscript');
    expect(js).toContain("item.kind === 'manager'");
    expect(css).toContain('.manager-transcript .message.md-prose');
    expect(js).toContain('/api/project-status');
    expect(js).toContain('projectStatusSelect');
    expect(js).toContain('PROJECT_STATUS_LABELS');
    expect(html).toContain('id="managerCfgModelPicker"');
    expect(html).toContain('id="settingsShowBuiltInSubagents"');
    expect(js).toContain('showBuiltInSubagents');
    expect(js).toContain('agentTemplateAddBtn');
    expect(html).not.toContain('id="managerConfigBtn"');
    // No client-side fake built-in team placeholders (real list comes from the server).
    expect(js).not.toContain("mode: 'built-in'");
  });

  it('keeps /issues available in the TUI and GUI (project issue workflow)', () => {
    const root = join(import.meta.dirname, '..');
    expect(SUBCOMMANDS.issues).toEqual(['list', 'show', 'create', 'start', 'review', 'done', 'block']);
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    for (const source of [tui, gui]) {
      expect(source).toContain('/issues [list|show <id>|create <title>|start <id> [agent-profile]|review <id>|done <id>|block <id>]');
      expect(source).toContain('createProjectIssue');
      expect(source).toContain('transitionProjectIssue');
      expect(source).toContain('listProjectIssues');
    }
    expect(tui).toContain('executeProjectIssue');
    expect(gui).toContain('streamIssueDispatch');
  });

  it('keeps /extensions and /lsp available in the TUI and GUI', () => {
    const root = join(import.meta.dirname, '..');
    expect(SUBCOMMANDS.extensions).toEqual(['security', 'filterOutput', 'costTracker', 'usageBar', 'notifications']);
    expect(interactiveCommandUsage('extensions')).toContain('on|off');
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    // Both surfaces render through the same shared view models.
    for (const source of [tui, gui]) {
      expect(source).toContain('runExtensionsCommandView');
      expect(source).toContain('runLspCommandView');
    }
    expect(tui).toContain('extensionsCommand');
    expect(tui).toContain('lspCommand');
    expect(gui).toContain("case 'extensions'");
    expect(gui).toContain("case 'lsp'");
    const html = createHadamardGuiHtml();
    expect(html).not.toContain('data-settings-tab="extensions"');
    expect(html).toContain('data-settings-panel="general"');
    expect(html).toContain('id="settingsExtensionsList"');
    expect(html).toContain('id="settingsAutoDetectLanguageServers"');
    expect(createHadamardGuiClientScript()).toContain("renderExtensionSettings(state.snapshot?.settings || {})");
    expect(createHadamardGuiStyles()).toContain('body.settings-open .manager-shell { display: none; }');
  });

  it('keeps /manager chat available in the TUI and GUI (plan §4.6)', () => {
    const root = join(import.meta.dirname, '..');
    expect(SUBCOMMANDS.manager).toContain('chat');
    expect(SUBCOMMANDS.manager).toContain('update');
    // Each surface must both parse the chat subcommand and show it in usage.
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    for (const source of [tui, gui]) {
      expect(source).toContain('/manager chat <message>');
    }
    expect(tui).toContain("args === 'chat' || args.startsWith('chat ')");
    expect(gui).toContain("input.startsWith('/manager chat ')");
  });

  it('controls External CLI background work and native history from the TUI', () => {
    const root = join(import.meta.dirname, '..');
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    const managedRuntimes = [
      'claude',
      'codex',
      'pi',
      'codewhale',
      'reasonix',
      'dsh',
      'mcode',
      'opencode',
      'crush',
      'cursor',
    ];
    expect(gui).toContain('void detectBridgeProvidersCached()');
    expect(tui).toContain('void detectBridgeProvidersCached()');
    expect(SUBCOMMANDS.bridge).toEqual([
      'run',
      'background',
      'runs',
      'stop',
      'status',
      'history',
      'resume',
      'switch',
      'model',
      'config',
      'setup',
      'off',
      'help',
    ]);
    expect(tui).toContain('new ExternalCliRuntimeManager()');
    expect(tui).toContain('listExternalCliSessions({');
    expect(tui).toContain('readExternalCliSession(summary.path');
    expect(tui).toContain("const RUNTIME_METADATA_KEY = '__hadamardRuntime'");
    expect(tui).toContain("const EXTERNAL_SESSIONS_METADATA_KEY = '__hadamardExternalSessions'");
    expect(tui).toContain("targetSession.id + '\\u0000' + externalSessionBindingKey");
    expect(tui).toContain('await client.resumeSession(boundNativeSessionId');
    expect(tui).toContain('await rememberExternalNativeSession(externalConfig, externalBridge.session.id)');
    expect(tui).toContain('await persistSessionRuntimeMetadata(session, externalConfig, bridgeModelLabel)');
    expect(tui).toContain("args === 'background' || args.startsWith('background ')");
    expect(tui).toContain("args === 'runs'");
    expect(tui).toContain("args === 'stop' || args.startsWith('stop ')");
    expect(tui).toContain("args === 'status'");
    expect(tui).toContain("args === 'history' || args.startsWith('history ')");
    expect(tui).toContain("args === 'resume' || args.startsWith('resume ')");
    expect(tui).toContain('externalCliRuntimeManager.close()');

    const selectSource = (id: string): string => {
      const start = html.indexOf(`<select id="${id}"`);
      expect(start, id).toBeGreaterThanOrEqual(0);
      const end = html.indexOf('</select>', start);
      expect(end, id).toBeGreaterThan(start);
      return html.slice(start, end);
    };
    const configRuntimeSelect = selectSource('bridgeCfgRuntime');
    const historyRuntimeSelect = selectSource('externalCliHistoryRuntime');
    for (const runtime of managedRuntimes) {
      expect(configRuntimeSelect, `${runtime} config option`)
        .toContain(`<option value="${runtime}">`);
      expect(historyRuntimeSelect, `${runtime} history option`)
        .toContain(`<option value="${runtime}">`);
    }
    expect(historyRuntimeSelect).not.toContain('Claude Code + Codex');

    const runtimeProviderStart = js.indexOf('const RUNTIME_PROVIDER =');
    const runtimeProviderEnd = js.indexOf('function toggleCredentialFields', runtimeProviderStart);
    const runtimeProviderSource = js.slice(runtimeProviderStart, runtimeProviderEnd);
    const authStart = js.indexOf('async function refreshExternalCliAuth');
    const authEnd = js.indexOf('function populateExternalCliRunConfigs', authStart);
    const authSource = js.slice(authStart, authEnd);
    for (const runtime of managedRuntimes) {
      expect(runtimeProviderSource, `${runtime} GUI config gate`).toContain(runtime);
      expect(authSource, `${runtime} GUI auth gate`).toContain(runtime);
    }

    const tuiRuntimeMapStart = tui.indexOf('const RUNTIME_MAP:');
    const tuiRuntimeMapEnd = tui.indexOf('const curProvider', tuiRuntimeMapStart);
    const tuiRuntimeMap = tui.slice(tuiRuntimeMapStart, tuiRuntimeMapEnd);
    for (const runtime of managedRuntimes) {
      expect(tuiRuntimeMap, `${runtime} TUI config gate`).toContain(`${runtime}:`);
    }

    const identityBeforeApiKeyBranch = /authSource:[^\n]+\r?\n\s+credentialProvider: config\.credentialProvider,\r?\n\s+profileName: config\.name,\r?\n\s+\.\.\.\(config\.authSource === 'apiKey'/gu;
    expect(tui.match(identityBeforeApiKeyBranch)).toHaveLength(2);
    expect(gui.match(identityBeforeApiKeyBranch)).toHaveLength(2);

    const editStart = tui.indexOf("if (choice === 'edit')");
    const editEnd = tui.indexOf("if (choice === 'remove')", editStart);
    expect(tui.slice(editStart, editEnd)).toContain('await activateBridgeConfig(updated)');
    const removeEnd = tui.indexOf('// Single-page config editor', editEnd);
    expect(tui.slice(editEnd, removeEnd)).toContain('await disableBridge()');

    const runsStart = tui.indexOf('function printExternalCliRuns');
    const runsEnd = tui.indexOf('function stopExternalCliRun', runsStart);
    const stopEnd = tui.indexOf('async function runBridgePrompt', runsEnd);
    expect(tui.slice(runsStart, runsEnd)).not.toContain('requireActiveExternalCliConfig');
    expect(tui.slice(runsEnd, stopEnd)).not.toContain('requireActiveExternalCliConfig');

    const conflictStart = tui.indexOf('function findConflictingExternalCliRun');
    const conflictEnd = tui.indexOf('function externalCliDisplayText', conflictStart);
    const conflictSource = tui.slice(conflictStart, conflictEnd);
    expect(conflictSource).toContain('run.hadamardSessionId !== targetSession.id');
    expect(conflictSource).toContain('!sameWorkspace(run.cwd, targetWorkDir)');
    expect(conflictSource).toContain("run.status !== 'queued' && run.status !== 'running'");
    expect(conflictSource).toContain('label?.configName === config.name');

    const foregroundStart = tui.indexOf('async function startRun(text: string)');
    const foregroundMarkedRunning = tui.indexOf('running = true', foregroundStart);
    expect(tui.slice(foregroundStart, foregroundMarkedRunning)).toContain('findConflictingExternalCliRun');
    expect(tui.slice(foregroundStart, foregroundMarkedRunning)).toContain('/bridge runs and /bridge stop');

    const startupStart = tui.indexOf('screen.start()');
    const startupEnd = tui.indexOf('renderDynamic()', startupStart);
    expect(tui.slice(startupStart, startupEnd)).toContain('await restoreSessionRuntimeSelection()');

    const statusStart = tui.indexOf('function printBridgeStatus');
    const statusEnd = tui.indexOf('async function printExternalCliHistory', statusStart);
    const statusSource = tui.slice(statusStart, statusEnd);
    expect(statusSource).not.toContain('config.apiKey');
    expect(statusSource).not.toContain('config.baseURL');
    expect(statusSource).not.toContain('config.env');

    const historyStart = statusEnd;
    const historyEnd = tui.indexOf('async function startExternalCliBackgroundRun', historyStart);
    const historySource = tui.slice(historyStart, historyEnd);
    expect(historySource).not.toContain('item.path');
    expect(tui).toContain('parseCrushSessionReferenceDetails(summary.path)');
    expect(historySource).toContain('externalCliHistorySourceLabel(item)');
    expect(historySource).toContain('sourceLabel ?');
    expect(historySource).not.toContain(
      "config.runtime === 'claude' ? 'Claude Code' : 'Codex'",
    );

    const splitHistoryRoots = /homeDir: pointerHomeDir\(\),\r?\n\s+hadamardHomeDir: resolveGuiHomeDir\(\),/gu;
    expect(gui.match(splitHistoryRoots)).toHaveLength(6);

    const guiHistoryStart = js.indexOf('async function loadExternalCliHistory');
    const guiHistoryEnd = js.indexOf('async function openExternalCliHistorySession', guiHistoryStart);
    expect(js.slice(guiHistoryStart, guiHistoryEnd)).toContain("item.sourceLabel || ''");
    expect(js).toContain("nativeSession.summary.sourceLabel || ''");
    expect(gui).toContain('isExternalCliHistoryConfigCompatible(externalSession.summary, config)');
    expect(tui).toContain('externalCliSessionMatchesConfig(item, {');
    const guiHistoryDetailStart = js.indexOf('async function openExternalCliHistorySession');
    const guiHistoryDetailEnd = js.indexOf('function renderBridgeConfigs', guiHistoryDetailStart);
    const guiHistoryDetail = js.slice(guiHistoryDetailStart, guiHistoryDetailEnd);
    expect(guiHistoryDetail).toContain('payload.compatibleConfigNames');
    expect(guiHistoryDetail).toMatch(
      /state\.snapshot = payload;\s+applyLoadedState\(\);\s+renderBridgeConfigs\(\);/u,
    );
  });

  it('keeps /team clone available in the TUI and GUI (plan Phase 1)', () => {
    const root = join(import.meta.dirname, '..');
    expect(SUBCOMMANDS.team).toContain('clone');
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    for (const source of [tui, gui]) {
      expect(source).toContain('cloneTeamDefinition');
      expect(source).toContain("startsWith('clone ')");
    }
  });

  it('exposes /team delete and /workflows save|delete on TUI and GUI', () => {
    const root = join(import.meta.dirname, '..');
    expect(SUBCOMMANDS.team).toContain('delete');
    expect(SUBCOMMANDS.workflows).toEqual(expect.arrayContaining(['list', 'run', 'save', 'delete']));
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    for (const source of [tui, gui]) {
      expect(source).toContain('deleteTeamDefinition');
      expect(source).toContain('deleteWorkflow');
      expect(source).toContain('saveWorkflow');
      expect(source).toContain("startsWith('delete ')");
    }
  });

  it('keeps manager model and read-scope configuration in the TUI and GUI', () => {
    const root = join(import.meta.dirname, '..');
    const tui = readTuiSources(root);
    expect(tui).toContain("startsWith('config set ')");
    expect(tui).toContain('writeManagerConfig');
    expect(tui).toContain('read-only regardless of model');
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();
    expect(html).toContain('id="managerConfigForm"');
    expect(html).toContain('id="managerCfgScope"');
    expect(html).not.toContain('id="managerCfgMirror"');
    expect(html).toContain('id="managerCfgModelPicker"');
    expect(html).toContain('value="full-access"');
    expect(html).toContain('writes only plan/progress files');
    expect(js).toContain('/api/manager/config');
    expect(js).toContain('bridgeConfig');
    expect(js).toContain('assistantScope');
    expect(html).toContain('id="managerScopeGlobal"');
    expect(html).toContain('id="managerThinking"');
    expect(html).toContain('id="managerThinkingLabel"');
    expect(css).toContain('.manager-thinking');
    expect(css).toContain('align-items: stretch');
    expect(js).toContain('setManagerThinking');
    expect(js).toContain('mountManagerConfigModelPicker');
  });

  it('renders the Team Run tree + graph editor surfaces in the GUI (plan Phase 4/5)', () => {
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();
    const gui = readGuiSources(join(import.meta.dirname, '..'));
    // Phase 5: TeamEvent-driven run tree (hidden with no team run) + edge lines.
    expect(js).toContain('renderTeamRunTree');
    expect(js).toContain("event.type === 'team.edge.triggered'");
    expect(css).toContain('.team-tree-row');
    // Phase 4: graph editor (nodes/edges/entry/allowedTools + risky-tool confirm
    // + save target + engine-validated save) and the graph-mode canvas.
    expect(js).toContain('renderTeamNodeEditorPanel');
    expect(js).toContain('renderTeamEdgeEditorPanel');
    expect(js).toContain('openTeamNodeEditor');
    expect(js).toContain('teamAgentModal');
    expect(js).toContain('teamEdgeModal');
    expect(js).toContain('teamSquadModal');
    expect(js).toContain('closeTeamNodeEditor');
    expect(js).toContain('refreshTeamsSnapshot');
    expect(js).toContain('teamGraphEditable');
    expect(gui).toContain('migrateTeamDefinitionToGraph');
    expect(js).toContain('graphPortNodeEl');
    expect(js).toContain('renderTeamReturnEditorPanel');
    expect(js).toContain('removeGraphAgentNode');
    expect(js).toContain('Remove agent');
    expect(js).toContain('formatTeamGraphEdgeLabel');
    expect(js).toContain("Direction");
    expect(js).toContain('graph-edge-arrow');
    expect(js).toContain('graph-edge-handle');
    expect(js).toContain('defaultEdgeBezierOffsets');
    expect(js).toContain('graphNodeRef');
    expect(js).toContain('computeTeamGraphAutoLayoutLanes');
    expect(js).toContain('computeTeamGraphAutoLayout');
    expect(js).toContain('resolveEdgeBezierPoints');
    expect(js).toContain('Reset curve');
    expect(js).toContain('RISKY_NODE_TOOLS');
    expect(js).not.toContain('/api/team/upgrade');
    expect(gui).toContain('/api/team/upgrade');
    expect(js).toContain('showTeamGraphProblems');
    expect(js).toContain('renderGraphModeCanvas');
    expect(js).toContain('applyGraphAutoLayout');
    expect(js).toContain('wireGraphBoardConnect');
    expect(js).toContain('scheduleGraphBoardGeometryUpdate');
    expect(js).toContain('graphDefinitionViewportStates');
    expect(js).not.toContain('applySmartSidesToEdges');
    expect(js).toContain('graph-board');
    // Save-to selector removed (user decision, 09 Aug 2026): squads always
    // save personal; the server preserves an existing squad's location.
    expect(js).not.toContain('saveTargetField');
    expect(js).not.toContain('teamSaveTarget');
  });

  it('keeps Team Run tree formatting in the TUI and GUI (plan Phase 5)', () => {
    const root = join(import.meta.dirname, '..');
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    expect(tui).toContain('formatTeamRunTreeLines');
    expect(tui).toContain('applyTeamRunEvent');
    const js = createHadamardGuiClientScript();
    expect(js).toContain('renderTeamRunTree');
    expect(js).toContain("event.type === 'team.edge.triggered'");
    expect(gui).toContain('forwardTeamEvent');
    expect(gui).toContain("case 'team.returned':");
  });

  it('emits syntactically valid GUI client script (template-literal regex escapes)', () => {
    const js = createHadamardGuiClientScript();
    const file = join(tmpdir(), `hadamard-gui-client-${process.pid}.js`);
    writeFileSync(file, js);
    expect(() => execSync(`node --check ${JSON.stringify(file)}`)).not.toThrow();
  });

  it('client script can auto-layout squads missing agent ui positions', () => {
    const js = createHadamardGuiClientScript();
    expect(js).toContain('function graphNodeRef(');
    expect(js.indexOf('function graphNodeRef(')).toBeLessThan(js.indexOf('function computeTeamGraphAutoLayoutLanes('));
  });

  it('ships GUI taskbar icon assets for Electron', () => {
    const root = join(import.meta.dirname, '..');
    expect(existsSync(join(root, 'assets', 'hadamard-icon.png'))).toBe(true);
    expect(existsSync(join(root, 'assets', 'hadamard-icon.ico'))).toBe(true);
    const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      files?: string[];
      build?: { win?: { icon?: string; signAndEditExecutable?: boolean } };
    };
    expect(packageJson.build?.win?.icon).toBe('assets/hadamard-icon.ico');
    expect(packageJson.build?.win?.signAndEditExecutable).not.toBe(false);
    expect(packageJson.files).toContain('scripts/build/prepare-gui-launcher.mjs');

    const iconGenerator = readFileSync(join(root, 'scripts', 'build', 'generate-gui-icon.mjs'), 'utf8');
    const brandMark = JSON.parse(readFileSync(join(root, 'src', 'hadamard', 'gui', 'hadamardBrandMark.json'), 'utf8')) as {
      strokeWidth: number;
      spark: number[][];
      icon: { tileStart: number[]; tileEnd: number[] };
    };
    expect(brandMark.icon.tileStart).toEqual([82, 82, 91]);
    expect(brandMark.icon.tileEnd).toEqual([113, 113, 122]);
    expect(brandMark.strokeWidth).toBe(1.8);
    expect(brandMark.spark).toContainEqual([18.3, 4.2]);
    expect(iconGenerator).toContain('hadamardBrandMark.json');
    expect(iconGenerator).toContain('circleStrokeCoverage(');
    expect(iconGenerator).not.toContain('diagonal blue → green');

    const launcher = readFileSync(join(root, 'bin', 'hadamard-gui.js'), 'utf8');
    expect(launcher).toContain('const prep = spawnSync(process.execPath, [prepareLauncher]');
    expect(launcher).not.toContain('if (!existsSync(brandedLauncher)) {');
    expect(launcher).toContain("createHash('sha256')");
    expect(launcher).toContain(".digest('hex').slice(0, 12)");
    expect(launcher).toContain('launcherName: `Hadamard-${iconFingerprint}.exe`');
    expect(launcher).toContain("HADAMARD_GUI_DEVELOPMENT: '1'");
    expect(launcher).toContain('HADAMARD_GUI_APP_USER_MODEL_ID: developmentIdentity.appUserModelId');
    expect(launcher).toContain('HADAMARD_GUI_NODE: process.execPath');

    const prepareLauncher = readFileSync(join(root, 'scripts', 'build', 'prepare-gui-launcher.mjs'), 'utf8');
    expect(prepareLauncher).toContain("createHash('sha256')");
    expect(prepareLauncher).toContain(".digest('hex').slice(0, 12)");
    expect(prepareLauncher).toContain('const launcherName = `Hadamard-${iconFingerprint}.exe`');

    const electronMain = readFileSync(join(root, 'src', 'hadamard', 'gui', 'electronMain.ts'), 'utf8');
    expect(electronMain).toContain('function resolveWindowsAppUserModelId()');
    expect(electronMain).toContain('process.env.HADAMARD_GUI_APP_USER_MODEL_ID?.trim()');
    expect(electronMain).toContain("if (process.env.HADAMARD_GUI_DEVELOPMENT === '1') return 'com.hadamard.desktop.dev';");
    expect(electronMain).toContain('if (!app.isPackaged)');
    expect(electronMain).toContain("return \`com.hadamard.desktop.dev.\${fingerprint}\`;");
    expect(electronMain).toContain("return 'com.hadamard.desktop';");
    expect(electronMain).toContain('const windowsAppUserModelId = resolveWindowsAppUserModelId()');
    expect(electronMain).toContain('app.setAppUserModelId(windowsAppUserModelId)');
    expect(electronMain.indexOf('app.setAppUserModelId')).toBeLessThan(electronMain.indexOf('app.whenReady()'));
    expect(electronMain).toContain('window.setAppDetails({');
    expect(electronMain).toContain('appId: windowsAppUserModelId');
    expect(electronMain).toContain('appIconPath: hasIcon && iconPath ? iconPath : process.execPath');
    expect(electronMain).toContain('appIconIndex: 0');
    expect(electronMain).toContain('skipTaskbar: true');
    expect(electronMain).toContain('relaunchCommand: getWindowsRelaunchCommand()');
    expect(electronMain).toContain("relaunchDisplayName: 'Hadamard'");
    expect(electronMain).toContain("window.setSkipTaskbar(false)");
  });

  it('keeps project instructions out of system builders and passes the same SDK option', () => {
    const root = join(import.meta.dirname, '..');
    const tui = readTuiSources(root);
    const gui = readGuiSources(root);
    const systemPrompt = readFileSync(join(root, 'src', 'hadamard', 'prompts', 'systemPrompt.ts'), 'utf8');
    expect(tui).not.toContain('# Project context (AGENTS.md)');
    expect(gui).not.toContain('# Project context (AGENTS.md)');
    expect(systemPrompt).not.toContain('# Project context (AGENTS.md)');
    expect(tui).toContain('projectInstructions:');
    expect(gui).toContain('projectInstructions:');
    expect(tui).not.toContain('function buildAgentContext');
    expect(tui).toMatch(/project instructions/i);
    expect(gui).toContain('Project instructions:');
  });
});

describe('GUI collapsible shell panels (sidebar + context rail)', () => {
  it('ships sidebar collapse/expand controls and an overview rail toggle', () => {
    const html = createHadamardGuiHtml();
    // Left sidebar: named aside + in-brand collapse button + floating expander.
    expect(html).toContain('<aside class="sidebar" id="appSidebar">');
    expect(html).toContain('id="sidebarCollapseBtn"');
    expect(html).toContain('aria-label="Collapse sidebar"');
    expect(html).toContain('id="sidebarExpandBtn"');
    expect(html).toContain('class="sidebar-expand-fab hidden"');
    expect(html).toContain('aria-label="Expand sidebar"');
    expect(html).toContain('aria-controls="appSidebar"');
    // Right context rail: toggle lives in the project overview header actions.
    expect(html).toContain('id="overviewRailToggleBtn"');
    expect(html).toContain('aria-controls="contextRail"');
  });

  it('styles the collapsed sidebar, floating expander, and narrow-screen guards', () => {
    const css = createHadamardGuiStyles();
    expect(css).toContain('.sidebar.collapsed { display: none; }');
    expect(css).toContain('.sidebar-expand-fab { position: absolute;');
    // The narrow-screen icon-rail design wins over the collapsed class and
    // hides both shell panel buttons so no dead affordance is shown.
    expect(css).toContain('.sidebar.collapsed { display: flex; }');
    expect(css).toContain('.sidebar .sidebar-collapse-btn, .sidebar-expand-fab { display: none; }');
  });

  it('defaults sidebar expanded and context rail collapsed, both persisted', () => {
    const js = createHadamardGuiClientScript();
    // Default state: sidebar expanded, rail collapsed.
    expect(js).toContain('sidebarCollapsed: false,');
    expect(js).toContain('railCollapsed: true,');
    // Restore logic: sidebar collapses only on stored '1'; rail opens only on stored '0'.
    expect(js).toContain("localStorage.getItem('hadamard.gui.sidebarCollapsed') === '1'");
    expect(js).toContain("localStorage.getItem('hadamard.gui.railCollapsed') !== '0'");
    // Persistence on toggle.
    expect(js).toContain("localStorage.setItem('hadamard.gui.sidebarCollapsed'");
    expect(js).toContain("localStorage.setItem('hadamard.gui.railCollapsed'");
    // The rail stays hidden off-overview and now also respects the collapse pref.
    expect(js).toContain("state.projectView !== 'overview' || state.railCollapsed");
    // Wiring + startup restoration.
    expect(js).toContain("el('sidebarCollapseBtn').addEventListener('click', () => setSidebarCollapsed(true))");
    expect(js).toContain("el('sidebarExpandBtn').addEventListener('click', () => setSidebarCollapsed(false))");
    expect(js).toContain("el('overviewRailToggleBtn').addEventListener('click', () => setContextRailCollapsed(!state.railCollapsed))");
    expect(js).toContain('loadSidebarCollapsed();');
    expect(js).toContain('loadContextRailCollapsed();');
    // Rail toggle chrome mirrors the drawer pattern (icon follows the action).
    expect(js).toContain("guiIcon(expanded ? 'panelRight' : 'panelLeft')");
  });
});
