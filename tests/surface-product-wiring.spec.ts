import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

const PRODUCT_SURFACES = [
  ['src/hadamard/tui/hadamardTui.ts', 'tui'],
  ['src/hadamard/gui/hadamardGui.ts', 'gui'],
  ['src/hadamard/parity/hadamardCleanBridgeCompatSdk.ts', 'bridge'],
] as const;

async function readSurfaceSource(file: string): Promise<string> {
  const files = file === 'src/hadamard/tui/hadamardTui.ts'
    ? [
        file,
        'src/hadamard/tui/hadamardTuiController.ts',
        'src/hadamard/tui/tuiRuntimeLifecycle.ts',
        'src/hadamard/tui/tuiFramePresenter.ts',
        'src/hadamard/tui/tuiInputController.ts',
        'src/hadamard/tui/tuiMemoryCommandHandler.ts',
        'src/hadamard/tui/tuiConfigurationCommandHandler.ts',
        'src/hadamard/tui/tuiBasicCommandHandler.ts',
        'src/hadamard/tui/tuiPlanCommandHandler.ts',
        'src/hadamard/tui/tuiSessionCommandHandler.ts',
        'src/hadamard/tui/tuiWorkflowCommandHandler.ts',
        'src/hadamard/tui/tuiWorktreeCommandHandler.ts',
        'src/hadamard/tui/tuiBridgeCommandHandler.ts',
        'src/hadamard/tui/tuiTeamCommandHandler.ts',
        'src/hadamard/tui/tuiIssueCommandHandler.ts',
        'src/hadamard/tui/tuiAssistantCommandHandler.ts',
        'src/hadamard/tui/tuiManagerCommandHandler.ts',
        'src/hadamard/tui/tuiWorkspaceCommandHandler.ts',
        'src/hadamard/tui/tuiContextCommandHandler.ts',
        'src/hadamard/tui/tuiCatalogCommandHandler.ts',
      ]
    : [file];
  return (await Promise.all(files.map(source =>
    readFile(new URL(`../${source}`, import.meta.url), 'utf8')))).join('\n');
}

describe('product RunEvent wiring boundary', () => {
  it.each(PRODUCT_SURFACES)('%s projects legacy events through shared %s semantics', async (file, target) => {
    const source = await readSurfaceSource(file);

    expect(source).toContain('LegacySurfaceEventPipeline');
    expect(source).toContain('new LegacySurfaceEventPipeline(');
    expect(source).toMatch(new RegExp(`\\.projectFor\\([^)]*, ['\"]${target}['\"]\\)`));
  });

  it('keeps the native bridge as an AgentRuntime adapter, not a createAgentSdk facade', async () => {
    const source = await readFile(
      new URL('../src/hadamard/surfaces/runtimeBridgeAdapter.ts', import.meta.url),
      'utf8',
    );

    expect(source).toContain('this.runtime.stream(this.agent');
    expect(source).toContain('this.runtime.run(this.agent');
    expect(source).not.toContain('createAgentSdk');
    expect(source).not.toMatch(/new\s+AgentRuntime\s*\(/);
  });

  it('routes GUI issue dispatch through durable spawn/checkpoint coordination', async () => {
    const source = await readFile(
      new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url),
      'utf8',
    );

    expect(source).toContain('new DurableIssueCoordinator(');
    expect(source).toContain('new SqliteDurableChildStore(');
    expect(source).toContain('await coordinator.run({');
    expect(source).toContain("prefix: 'gui-issue:'");
  });

  it.each([
    'src/hadamard/tui/hadamardTui.ts',
    'src/hadamard/gui/hadamardGui.ts',
  ])('%s passes settings to the shared SDK runtime without plugin loading', async (file) => {
    const source = await readSurfaceSource(file);
    expect(source).toContain('settingsRaw');
    expect(source).not.toContain('createManagedPluginRuntime');
    expect(source).not.toContain('PluginPackageManager');
  });

  it('does not inject managed-plugin tools or Skills outside the SDK', async () => {
    const tui = await readSurfaceSource('src/hadamard/tui/hadamardTui.ts');
    const gui = await readSurfaceSource('src/hadamard/gui/hadamardGui.ts');
    expect(tui).not.toContain('skills: managedPluginRuntime?.skills ?? []');
    expect(gui).not.toContain('skills: managedPluginSkills');
  });

  it('commits completion-selected TUI commands to input history', async () => {
    const tui = await readSurfaceSource('src/hadamard/tui/hadamardTui.ts');
    expect(tui).toContain('editor.setText(selectedCommand);');
    expect(tui).toContain('editor.submit();');
  });

  it('TUI closes the SDK on shutdown without managed plugin cleanup', async () => {
    const source = await readSurfaceSource('src/hadamard/tui/hadamardTui.ts');
    expect(source).toContain('await sdk.close()');
    expect(source).not.toContain('closeManagedPluginsForExit');
    expect(source).toContain('exitCode = 1');
  });

  it('reports GUI and Electron cleanup failures instead of always exiting successfully', async () => {
    const gui = await readFile(
      new URL('../src/hadamard/gui/hadamardGui.ts', import.meta.url),
      'utf8',
    );
    const electron = await readFile(
      new URL('../src/hadamard/gui/electronMain.ts', import.meta.url),
      'utf8',
    );

    expect(gui).toContain('SDK runtime cleanup attempt ${attempt}/2 failed');
    expect(gui).toContain("process.exit(1)");
    expect(gui).not.toContain('close().finally(() => process.exit(0))');
    expect(electron).toContain('quittingAfterCleanup');
    expect(electron).toContain("app.exit(1)");
    expect(electron).toContain('dialog.showErrorBox');
    expect(electron).not.toContain('server.close().finally(() => app.quit())');
  });

  it('shows the Electron window after the GUI URL loads even if ready-to-show does not fire', async () => {
    const electron = await readFile(
      new URL('../src/hadamard/gui/electronMain.ts', import.meta.url),
      'utf8',
    );
    const loadIndex = electron.indexOf('await window.loadURL(guiServer.url);');
    const fallbackIndex = electron.indexOf('if (!window.isVisible()) {');
    expect(loadIndex).toBeGreaterThan(0);
    expect(fallbackIndex).toBeGreaterThan(loadIndex);
    expect(electron).toContain('let mainWindow: BrowserWindow | null = null;');
    expect(electron).toContain('mainWindow = window;');
    expect(electron).toContain('if (mainWindow === window) mainWindow = null;');
    expect(electron).toContain('show: false,');
    expect(electron).toContain('skipTaskbar: true');
    expect(electron.indexOf('show: false,')).toBeLessThan(electron.indexOf('window.setAppDetails({'));
    expect(electron.indexOf('window.setAppDetails({')).toBeLessThan(electron.indexOf("window.once('ready-to-show'"));
    expect(electron.indexOf('window.setAppDetails({')).toBeLessThan(electron.indexOf('window.setSkipTaskbar(false)'));
  });
});
