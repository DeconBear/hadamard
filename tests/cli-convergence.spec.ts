import { access, readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import {
  HADAMARD_INTERACTIVE_COMMANDS,
  HADAMARD_GUI_INTERACTIVE_COMMANDS,
  SUBCOMMANDS,
} from '../src/hadamard/ui/commandSurface.js';

const root = new URL('../', import.meta.url);

async function readTuiSources(): Promise<string> {
  return (await Promise.all([
    readFile(new URL('src/hadamard/tui/hadamardTui.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/hadamardTuiController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiTextPresenter.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiSystemPrompt.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiRuntimeLifecycle.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiFramePresenter.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiInputController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiMemoryCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiConfigurationCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiBasicCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiPlanCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiSessionCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiWorkflowCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiWorktreeCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiBridgeCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiTeamCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiIssueCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiAssistantCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiManagerCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiWorkspaceCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiContextCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiCatalogCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiDeviceLinkCommandHandler.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/tui/tuiUsageRoutingRuntime.ts', root), 'utf8'),
  ])).join('\n');
}

async function readGuiSources(): Promise<string> {
  return (await Promise.all([
    readFile(new URL('src/hadamard/gui/hadamardGui.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/hadamardGuiAssets.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiHttpRouter.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiShellHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiChatHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiSettingsHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiTeamHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiAgentHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiDeviceLinkHttpController.ts', root), 'utf8'),
    readFile(new URL('src/hadamard/gui/guiUsageRoutingRuntime.ts', root), 'utf8'),
  ])).join('\n');
}

function commandCase(
  source: string,
  marker: string,
  indent: string,
  command: string,
): string {
  const handlerStart = source.indexOf(marker);
  expect(handlerStart, `${marker} exists`).toBeGreaterThanOrEqual(0);
  const lines = source.slice(handlerStart).split(/\r?\n/u);
  const start = lines.findIndex(line => line.trimStart().startsWith(`case '${command}'`));
  if (start < 0) {
    const guardedHandler = lines.findIndex(line => line.includes(`name !== '${command}'`) || line.includes(`name === '${command}'`));
    expect(guardedHandler, `/${command} handler exists`).toBeGreaterThanOrEqual(0);
    return lines.slice(guardedHandler).join('\n');
  }
  const next = lines.slice(start + 1).findIndex(line => {
    const trimmed = line.trimStart();
    return trimmed.startsWith("case '") || trimmed.startsWith('default:');
  });
  return lines.slice(start, next === -1 ? undefined : start + 1 + next).join('\n');
}

describe('interactive CLI convergence', () => {
  it('publishes hadamard and actoviq as aliases for the TUI entry point', async () => {
    const pkg = JSON.parse(await readFile(new URL('package.json', root), 'utf8')) as {
      bin: Record<string, string>;
    };

    expect(pkg.bin['hadamard-tui']).toBe('./bin/hadamard-tui.js');
    expect(pkg.bin.hadamard).toBe('./bin/hadamard-tui.js');
    expect(pkg.bin.actoviq).toBe('./bin/hadamard-tui.js');
    expect(pkg.bin).not.toHaveProperty('hadamard-react');
    expect(pkg.bin).not.toHaveProperty('hadamard-interactive-agent');
    await expect(access(new URL('src/hadamard/cli/hadamard-react.ts', root))).rejects.toThrow();
    await expect(access(new URL('src/hadamard/cli/bridge-interactive-agent.ts', root))).rejects.toThrow();
    await expect(access(new URL('bin/hadamard-react.js', root))).rejects.toThrow();
    await expect(access(new URL('bin/hadamard-interactive-agent.js', root))).rejects.toThrow();
  });

  it('keeps every shared top-level and second-level command wired in TUI and GUI', async () => {
    const [tui, gui] = await Promise.all([
      readTuiSources(),
      readGuiSources(),
    ]);
    const sharedUsageCommands = new Set(['limits', 'keys', 'routes', 'gateway']);

    const tuiCases = new Map(Object.keys(HADAMARD_INTERACTIVE_COMMANDS).map(command => [
      command,
      sharedUsageCommands.has(command) ? tui : commandCase(tui, 'async function runSlashCommand(raw: string)', '        ', command),
    ]));
    const guiCases = new Map(Object.keys(HADAMARD_GUI_INTERACTIVE_COMMANDS).map(command => [
      command,
      sharedUsageCommands.has(command) ? gui : commandCase(gui, 'async function runSlashCommand(raw: string)', '      ', command),
    ]));
    const browserRouted = new Map([
      ['issues:start', "input.match(/^\\/issues\\s+start"],
      ['manager:chat', `input.startsWith('/manager chat ')`],
      ['manager:update', `input.startsWith('/manager update ')`],
      ['manager:team', `input.startsWith('/manager team ')`],
      ['assistant:chat', `input.startsWith('/assistant chat ')`],
      ['assistant:team', `input.startsWith('/assistant team ')`],
    ]);
    expect(gui).toContain("case 'resume':");
    expect(gui).toContain('/resume is TUI-only');
    for (const [command, subcommands] of Object.entries(SUBCOMMANDS)) {
      const tuiCase = tuiCases.get(command)!;
      const guiCase = guiCases.get(command)!;
      if (command === 'extensions') {
        // The extension-id subcommands are completed from the shared registry;
        // both surfaces delegate parsing/toggling to the shared view model.
        expect(tuiCase, 'TUI /extensions delegates its argument').toContain('port.extensionsCommand(args)');
        expect(guiCase, 'GUI /extensions delegates its argument').toContain('runExtensionsCommandView(sdk.builtInExtensions, args)');
        continue;
      }
      if (['limits', 'keys', 'routes', 'gateway'].includes(command)) {
        expect(tui, `TUI /${command} delegates to the shared Usage & Routing command`).toContain(
          'runUsageRoutingCommand(command, args',
        );
        expect(gui, `GUI /${command} delegates to the shared Usage & Routing command`).toContain(
          'runUsageRoutingCommand(name, args',
        );
        continue;
      }
      if (command === 'plugin') {
        expect(tuiCase, 'TUI /plugin reports the removal notice').toContain('pluginCommand');
        expect(guiCase, 'GUI /plugin reports the removal notice').toContain('Custom plugin packages were removed');
        expect(tui, 'TUI /plugin notice does not load plugin runtime').not.toContain('createManagedPluginRuntime');
        expect(gui, 'GUI /plugin notice does not load plugin runtime').not.toContain('createManagedPluginRuntime');
        continue;
      }
      if (command === 'rules') {
        expect(tuiCase, 'TUI /rules delegates its argument').toContain("port.rulesCommand(args || 'list')");
        expect(guiCase, 'GUI /rules delegates its argument').toContain(".execute(args || 'list')");
        continue;
      }
      if (command === 'memory') {
        expect(tuiCase).toContain('port.runMemoryCommand');
        expect(tui).toContain('HadamardMemoryCommandService');
        expect(guiCase).toContain('HadamardMemoryCommandService');
        expect(tuiCase).toContain("args || 'status'");
        expect(guiCase).toContain(".execute(args || 'status')");
        continue;
      }
      if (command === 'dream') {
        expect(tuiCase).toContain('runDreamCommand(action.toLowerCase(), port)');
        expect(tui).toContain("if (action === 'status')");
        expect(tui).toContain("if (action !== 'run')");
      }
      if (command === 'permissions') {
        expect(guiCase).toContain('setPermissionPreset(args.toLowerCase()');
        expect(gui).toContain("'read-only': {");
        expect(gui).toContain("'approve-for-me': { mode: 'approveForMe'");
        expect(gui).toContain("full: { mode: 'bypassPermissions'");
      }
      for (const subcommand of subcommands) {
        const token = new RegExp(`(?:['"]${subcommand}(?:\\s|['"])|\\b${subcommand}\\s*:)`, 'u');
        if (command !== 'dream') {
          expect(tuiCase, `TUI /${command} ${subcommand}`).toMatch(token);
        }
        const browserRoute = browserRouted.get(`${command}:${subcommand}`);
        if (browserRoute) {
          expect(gui, `GUI /${command} ${subcommand} is routed by the browser command dispatcher`)
            .toContain(browserRoute);
        } else if (command === 'model' && subcommand === 'context') {
          // The simplified GUI intentionally exposes no manual context-window override;
          // TUI keeps `/model context` compatibility.
          expect(guiCase).not.toContain("'context'");
        } else if (command !== 'permissions') {
          expect(guiCase, `GUI /${command} ${subcommand}`).toMatch(token);
        }
      }
    }
  });

  it('creates Automation targets from Agent-page workflows on both interactive surfaces', async () => {
    const [tui, gui] = await Promise.all([
      readTuiSources(),
      readGuiSources(),
    ]);
    const tuiAutomation = commandCase(tui, 'async function runSlashCommand(raw: string)', '        ', 'automation');
    const guiAutomation = commandCase(gui, 'async function runSlashCommand(raw: string)', '      ', 'automation');

    expect(tuiAutomation).toContain("team.definition.squadType === 'workflow'");
    expect(tuiAutomation).toContain("workflowSource = 'agent'");
    expect(tuiAutomation).toContain('upsertScheduledAutomationTask');
    expect(guiAutomation).toContain("args === 'new'");
    expect(gui).toContain("trimmed === '/automation list'");
    expect(gui).toContain("trimmed === '/automation new'");
  });
});
