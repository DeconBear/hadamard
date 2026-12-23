import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Script } from 'node:vm';

import { describe, expect, it } from 'vitest';

import {
  createHadamardGuiClientScript,
  createHadamardGuiHtml,
  createHadamardGuiStyles,
} from '../src/hadamard/gui/hadamardGui.js';

describe('GUI Project Agent execution view', () => {
  it('emits syntactically valid browser JavaScript', () => {
    expect(() => new Script(createHadamardGuiClientScript())).not.toThrow();
  });

  it('ships a dedicated project tab with a persistent execution-tree contract', () => {
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();
    const html = createHadamardGuiHtml();

    expect(js).toContain("['agents', 'Agent monitor']");
    expect(js).toContain("'/api/agent-executions?path='");
    expect(js).toContain("'project-tab-agents'");
    expect(js).toContain("'agent-executions-panel'");
    expect(js).toContain("tabs.setAttribute('role', 'tablist')");
    expect(js).toContain("btn.setAttribute('role', 'tab')");
    expect(js).toContain("panel.setAttribute('role', 'tabpanel')");
    expect(js).toContain("const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']");
    expect(js).toContain("btn.tabIndex = state.projectDetailTab === tab[0] ? 0 : -1");
    expect(js).toContain('btn.tabIndex = active ? 0 : -1');
    expect(js).toContain('function revealActiveProjectDetailTab()');
    expect(js).toContain('tabs.scrollLeft += Math.ceil(activeRect.right - tabsRect.right)');
    expect(js).toContain('requestAnimationFrame(revealActiveProjectDetailTab)');
    expect(js).toContain('function toggleDetailConversationDrawer()');
    expect(js).toContain("sidebar?.classList.toggle('mobile-open', expanded && overlay)");
    expect(js).toContain("if (expanded) requestAnimationFrame(() => el('detailConvSearch')?.focus())");
    expect(js).toContain("sidebar.id = 'projectDetailSidebar'");
    expect(js).toContain("'agent-execution-root-' + root.rootExecutionId");
    expect(js).toContain("'agent-execution-node-' + node.id");
    expect(js).toContain("'agent-node-open-session-' + node.sessionId");
    expect(js).toContain("'agent-conversation-' + conversation.id");
    expect(js).toContain('function appendAgentConversation(host, conversation)');
    expect(js).toContain("head.textContent = 'Conversations (' + conversations.length + ')'");
    expect(js).toContain("conversation.kind === 'manager'");
    expect(js).toContain("conversation.isWaiting");
    expect(js).toContain('const activity = conversation.isRunning || conversation.isWaiting');
    expect(js).toContain("setManagerUiMode('compact')");
    expect(js).toContain("conversation.isCurrent && conversation.isRunning ? 'View live' : 'Open conversation'");
    expect(js).toContain("'agent-edge-' + edge.callId");
    expect(js).toContain('renderAgentExecutionsPanel');
    expect(js).toContain('appendAgentExecutionRoot');
    expect(js).toContain('appendAgentNode');
    expect(js).toContain("resumeSession(node.sessionId)");
    expect(js).toContain("'Detached agents'");
    expect(js).toContain('agentEdgeStatusLabel');
    expect(js).toContain("aria-expanded");
    expect(js).toContain("aria-live', 'polite'");
    expect(js).toContain("head.textContent = 'Running (' + view.active.length + ')'");
    expect(js).toContain("head.textContent = 'Waiting / suspended (' + view.waiting.length + ')'");
    expect(js).toContain("return 'Last activity: ' + summary");

    expect(css).toContain('.agent-execution-panel');
    expect(css).toContain('.agent-execution-node');
    expect(css).toContain('.agent-execution-edge');
    expect(css).toContain('.agent-conversation-row.running');
    expect(css).toContain('.agent-conversation-row.waiting');
    expect(css).toContain('.detail-conversations-toggle:focus-visible');
    expect(css).toContain('@media (max-width: 860px)');
    for (const [id, label] of [
      ['navProject', 'Workspaces'],
      ['navTeam', 'Agents'],
      ['navAutomation', 'Automation'],
      ['navPlugins', 'Customize'],
      ['settingsBtn', 'Settings'],
      ['detailConversationsBtn', 'Hide conversations'],
      ['detailNewConversationBtn', '+ New conversation'],
    ]) {
      if (id === 'detailNewConversationBtn') {
        expect(html).toContain(`id="${id}"`);
        expect(html).toContain('+ New conversation');
        continue;
      }
      expect(html).toMatch(new RegExp(`id="${id}"[^>]*aria-label="${label}"`));
    }
    expect(html).not.toContain('id="newSession"');
    expect(js).toContain('createNewSession');
    expect(js).not.toContain("el('newSession')");
  });

  it('keeps the project Agent workspace usable at tablet and narrow widths', () => {
    const css = createHadamardGuiStyles();
    const tabletStart = css.indexOf('@media (max-width: 1120px)');
    const tablet = css.slice(tabletStart, css.indexOf('.context-menu', tabletStart));
    const compactStart = css.lastIndexOf('@media (max-width: 860px)');
    const compact = css.slice(compactStart, css.indexOf('@media (max-width: 640px)', compactStart));
    const narrowStart = css.indexOf('@media (max-width: 640px)', compactStart);
    const narrow = css.slice(narrowStart, css.indexOf('.context-bar', narrowStart));

    expect(tablet).toContain('.detail-conversations-toggle { display: inline-grid; }');
    expect(tablet).toContain('.detail-sidebar.mobile-open');
    expect(tablet).toContain('visibility: visible;');
    expect(compact).toContain('.sidebar { width: 56px; flex-basis: 56px; padding: 12px 8px; }');
    expect(compact).toContain('.sidebar-recents');
    expect(compact).toContain('.nav-btn > span:not(.nav-icon) { display: none !important; }');
    expect(narrow).toContain('.project-detail > .region-header');
    expect(narrow).toContain('grid-template-columns: minmax(100px, .65fr) minmax(0, 1.35fr);');
    expect(narrow).toContain('flex-wrap: nowrap;');
    expect(narrow).toContain('.project-detail-tabs::-webkit-scrollbar { display: none; }');
  });

  it('reflows project document actions according to the available panel width', () => {
    const css = createHadamardGuiStyles();
    const compactStart = css.indexOf('@container project-detail-main (max-width: 680px)');
    const compact = css.slice(compactStart, css.indexOf('.design-html-frame', compactStart));

    expect(css).toContain('container-name: project-detail-main;');
    expect(css).toContain('.project-detail > .region-header .region-titles { overflow: hidden; }');
    expect(compactStart).toBeGreaterThan(-1);
    expect(compact).toContain('.project-doc-actions { flex-wrap: wrap; row-gap: 6px; }');
    expect(compact).toContain('flex: 1 1 100%; width: 100%; max-width: 100%;');
    expect(compact).toContain('.project-doc-command-right { margin-left: 0; justify-content: flex-end; flex-wrap: wrap; }');
  });

  it('guards polling and response commits to the visible project Agent tab', () => {
    const js = createHadamardGuiClientScript();

    expect(js).toContain('const AGENT_EXECUTION_POLL_MS = 2000');
    expect(js).toContain('const AGENT_EXECUTION_IDLE_POLL_MS = 5000');
    expect(js).toContain('function stopAgentExecutionPolling()');
    expect(js).toContain('function scheduleAgentExecutionPolling()');
    expect(js).toContain('!agentExecutionViewIsVisible()');
    expect(js).toContain('state.snapshot?.workDir !== projectPath');
    expect(js).toContain('state.agentExecutionsRequestSeq');
    expect(js).toContain('// The request owns this loading flag even if the user left Agents while it');
    expect(js).toContain('state.agentExecutionsLoading = false;');
    expect(js).toContain('if (state.agentExecutionsLoading) return;');
    expect(js).toContain('if (!state.agentExecutionsLoading) scheduleAgentExecutionPolling();');
    expect(js).toContain('state.agentCompletedLimit += 10');
    expect(js).toContain("'completed-toggle'");
    expect(js).toContain("'agent-executions-empty-refresh'");
    expect(js).toContain('? AGENT_EXECUTION_POLL_MS\n    : AGENT_EXECUTION_IDLE_POLL_MS');

    const switchRegion = js.slice(
      js.indexOf('async function switchRegion(name)'),
      js.indexOf('async function renderAutomationRegion()', js.indexOf('async function switchRegion(name)')),
    );
    expect(switchRegion).toContain("if (name !== 'project') stopAgentExecutionPolling()");
    expect(switchRegion).toContain("state.projectDetailTab === 'agents'");
    expect(switchRegion).toContain('void refreshAgentExecutions(true)');

    const refresh = js.slice(
      js.indexOf('async function refreshAgentExecutions(force)'),
      js.indexOf('function setProjectDetailTab(tab)'),
    );
    expect(refresh.indexOf('state.agentExecutionsLoading = false')).toBeLessThan(
      refresh.lastIndexOf('if (!agentExecutionViewIsVisible()'),
    );
  });

  it('provides direct provider models with cascading config controls', () => {
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();

    expect(html).toContain('id="modelPickerBtn"');
    expect(html).toContain('id="agentOverviewBtn"');
    expect(html).toContain('data-aux="overview"');
    expect(html).toContain('Agent overview');
    expect(js).toContain('async function renderAuxOverview');
    expect(js).toContain("api('/api/agent-overview')");
    expect(js).toContain("openAuxView('overview')");
    expect(html).toContain('id="composerMetaRuntime"');
    expect(html).toContain('id="composerMetaRuntimeLabel"');
    expect(html).not.toContain('id="composerMetaEnv"');
    expect(html).not.toContain('id="teamEnvSelect"');
    expect(html).toContain('aria-haspopup="listbox"');
    expect(html).toContain('placeholder="Search configured models"');
    expect(html).toContain('data-shortcut-action="cycleModel"');
    expect(js).toContain('function formatShortcutLabel');
    expect(js).toContain("isMacPlatform() ? '⌘' : 'Ctrl'");
    expect(js).toContain("appendPickerRouterSection(items, targets.routers");
    expect(js).toContain("executionLabel = 'External CLI · '");
    expect(js).toContain("executionLabel = 'Direct API · '");
    expect(js).toContain("executionLabel = 'Router · '");
    expect(js).toContain("el('composerMetaRuntime').addEventListener('click'");
    expect(js).toContain("appendPickerSection(items, 'Configured models'");
    expect(js).toContain('appendPickerAgentSection(items, targets.agents');
    expect(js).not.toContain("appendPickerSection(items, 'Agents'");
    expect(js).toContain('routers: [],');
    expect(js).toContain('agents: [],');
    expect(js).toContain('snap.configuredModels');
    expect(js).toContain("api('/api/session/model'");
    expect(js).not.toContain("label.textContent = 'Auto'");
    expect(js).not.toContain("Use this conversation’s default model");
    expect(js).toContain("modelHeading.textContent = 'Model'");
    expect(js).toContain("effortHeading.textContent = 'Reasoning'");
    expect(js).toContain("ev.key === 'ArrowRight'");
    expect(js).toContain("event.key !== 'ArrowLeft'");
    expect(js).toContain('bridgeConfig: target?.name');
    expect(js).toContain("cycleModel: 'Mod+/'");
    expect(js).toContain("event.key === 'ArrowDown'");
    expect(js).toContain('current < 0 ? 0 : Math.min(current + 1');
    expect(js).toContain('current < 0 ? rows.length - 1');
    expect(js).toContain("event.key === 'Home' || event.key === 'End'");
    expect(js).toContain('state.pickerSelectionSequence');
    expect(js).toContain('function positionModelPickerFlyout()');
    expect(js).toContain("button.closest('.workbench-chat')");
    expect(js).toContain('Stop or wait for the active response before switching models.');
    expect(css).toContain('.picker-detail-item');
    expect(css).toContain('.picker-row-trailing');
    expect(css).toContain('.model-picker-btn-copy');
    expect(css).toContain('#composerMetaRuntime { display: none !important; }');
    expect(css).toContain('border-radius: 999px');
    expect(css).toContain('var(--model-picker-menu-width');
    expect(css).toContain('.model-picker-flyout {\n  position: absolute;\n  right: 0;');
    expect(css).toContain('left: calc(100% + 6px)');
    expect(css).toContain('min-height: 30px');
    expect(css).toContain('font-size: 11px');
    expect(js).toContain('const menuWidth = Math.min(300');
    expect(js).toContain('const submenuWidth = Math.min(280');
  });

  it('provides a functional add-context catalog from the composer plus button', () => {
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();

    expect(html).toContain('id="fileUploadBtn"');
    expect(html).toContain('aria-label="Add context"');
    expect(html).toContain('id="addContextMenu"');
    expect(html).toContain('id="folderInput"');
    expect(html).toContain('webkitdirectory');
    expect(js).toContain("title: 'Files'");
    expect(js).toContain("title: 'Folder'");
    expect(js).not.toContain("title: 'Plugins'");
    expect(js).toContain("title: 'Skills'");
    expect(js).toContain("title: 'Reference conversation'");
    expect(js).toContain("title: 'Search task history'");
    expect(js).toContain("api('/api/session-center/reference'");
    expect(js).toContain('state.snapshot?.skills');
    expect(js).toContain('invoke the registered Skill tool');
    expect(js).toContain('<hadamard-context type="');
    expect(js).toContain("event.key === 'ArrowLeft'");
    expect(css).toContain('.add-context-menu');
    expect(css).toContain('.add-context-row');
    expect(css).toContain('font-size: 12px');
  });

  it('does not let stale state requests overwrite a newer mutation', () => {
    const js = createHadamardGuiClientScript();

    expect(js).toContain('let stateSnapshotLoadSequence = 0');
    expect(js).toContain('const requestSequence = ++stateSnapshotLoadSequence');
    expect(js).toContain('if (requestSequence !== stateSnapshotLoadSequence) return');
    expect(js).toContain('if (requestVersion !== apiMutationVersion)');
    expect(js).toContain('return loadState()');
  });

  it('provides a capability center with skills, tools, MCP and web search settings', () => {
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    const css = createHadamardGuiStyles();
    const source = readFileSync(join(import.meta.dirname, '..', 'src', 'hadamard', 'gui', 'hadamardGui.ts'), 'utf8');

    expect(html).toContain('<h1>Capabilities</h1>');
    expect(html).not.toContain('id="pluginsViewPluginsBtn"');
    expect(html).toContain('id="pluginsViewSkillsBtn"');
    expect(html).toContain('id="pluginsViewToolsBtn"');
    expect(html).toContain('id="pluginsViewMcpBtn"');
    expect(js).toContain("api('/api/customize/search'");
    expect(js).toContain('function renderWebSearchCard');
    expect(js).toContain('function saveWebSearchProvider');
    expect(js).toContain('function renderCapabilityCollection');
    expect(js).not.toContain("'/api/customize/plugins'");
    expect(source).toContain('settingsRaw,');
    expect(source).toContain('browserUse: browserUseSettings');
    expect(source).toContain('webSearch: publicWebSearchSettings');
    expect(css).toContain('.web-search-card');
    expect(css).toContain('.capability-layout');
    expect(css).toContain('.device-mode-tabs');
    expect(css).toContain('.region-body { flex: 1; min-height: 0; overflow: auto');
  });

  it('reconnects foreground runs with sequenced replay and lightweight polling', () => {
    const js = createHadamardGuiClientScript();
    const source = readFileSync(join(import.meta.dirname, '..', 'src', 'hadamard', 'gui', 'hadamardGui.ts'), 'utf8');

    expect(js).toContain("api('/api/runs')");
    expect(js).toContain("api('/api/rail-live')");
    expect(js).toContain("'/api/run/events?runId='");
    expect(js).toContain('if (event.sequence <= state.activeRunSequence) return;');
    expect(js).toContain('body: JSON.stringify({ text, clientRequestId, sessionId })');
    expect(js).toContain('async function initializeGui()');
    expect(js).toContain('await recoverDisconnectedRun(sessionId, true');
    expect(js).toContain("T.applyEvent({ type: 'response.retry' })");
    expect(source).toContain("event.sourceType === 'model.interrupted'");
    expect(source).toContain("type: 'reconnecting'");
    expect(source).toContain('const runReplayTombstones = new Map<string, GuiRunRecord>()');
    expect(source).toContain('retainRunReplay(run)');
    expect(source).toContain('runReplayTombstones.get(runId)');
    expect(source).toContain('if (replayEvents.length > 2_000) replayEvents.shift()');
  });

  it('serializes cached child-session switches before enabling sends', () => {
    const js = createHadamardGuiClientScript();
    const start = js.indexOf('function setSessionResumePending(pending)');
    const end = js.indexOf('function refreshProjectDetailSidebar()', start);
    const resume = js.slice(start, end);
    const activate = resume.slice(
      resume.indexOf('async function activateResumedSession'),
      resume.indexOf('async function reconcileResumedSession'),
    );
    const reconcile = resume.slice(
      resume.indexOf('async function reconcileResumedSession'),
      resume.indexOf('async function performResumeSession'),
    );
    const request = resume.slice(resume.indexOf("const res = await api('/api/session/resume'"));

    expect(js).toContain('let sessionResumeQueue = Promise.resolve()');
    expect(resume).toContain('if (state.sessionResumePending)');
    expect(resume).toContain('.then(() => performResumeSession(id, requestSequence))');
    expect(resume).not.toContain('refreshSessionInBackground');
    expect(activate).toContain("switchProjectView('conversation')");
    expect(request.indexOf('const snapshot = await res.json()')).toBeLessThan(
      request.indexOf('await activateResumedSession(snapshot, requestSequence)'),
    );
    expect(request).toContain('if (res.status < 500)');
    expect(request).toContain('await reconcileResumedSession(id, requestSequence)');
    expect(reconcile).toContain("api('/api/session/active',");
    expect(reconcile).toContain('while (requestSequence === sessionResumeSequence && attempt < 5)');
    expect(reconcile).toContain('await new Promise(resolve => setTimeout');

    const send = js.slice(
      js.indexOf('async function sendText(text)'),
      js.indexOf('function handleEvent(event)'),
    );
    expect(send).toContain('if (state.sessionResumePending)');
  });

  it('serializes new-conversation creation like resume before enabling sends', () => {
    const js = createHadamardGuiClientScript();
    const create = js.slice(
      js.indexOf('async function performCreateSession(requestSequence, projectPath, mode)'),
      js.indexOf('function createNewSession(projectPath, mode)'),
    );
    const entry = js.slice(
      js.indexOf('function createNewSession(projectPath, mode)'),
      js.indexOf('function setDetailConversationDrawer', js.indexOf('function createNewSession(projectPath, mode)')),
    );
    const send = js.slice(
      js.indexOf('async function sendText(text)'),
      js.indexOf('function handleEvent(event)'),
    );

    expect(entry).not.toContain('if (state.running)');
    expect(entry).toContain('if (mode === undefined)');
    expect(entry).toContain('openNewConversationDialog(projectPath)');
    expect(entry).toContain('if (state.sessionResumePending)');
    expect(entry).toContain('.then(() => performCreateSession(requestSequence, projectPath, mode))');
    expect(create).toContain("api('/api/session/new'");
    expect(create).toContain("mode: mode || 'react'");
    expect(create).toContain('delete state.transcriptCache[nextSessionId]');
    expect(create.indexOf('const snapshot = await res.json()')).toBeLessThan(
      create.indexOf('await activateResumedSession(snapshot, requestSequence)'),
    );
    expect(create).toContain("api('/api/session/active',");
    expect(send).toContain('sessionId');
    expect(send).toContain('res.status === 409');
  });

  it('allows conversation navigation while another session keeps running', () => {
    const js = createHadamardGuiClientScript();
    const resume = js.slice(
      js.indexOf('function resumeSession(id)'),
      js.indexOf('function setDetailConversationDrawer', js.indexOf('function resumeSession(id)')),
    );
    expect(resume).not.toContain('Stop the current foreground run');
    expect(resume).toContain('AbortSignal.timeout(15_000)');
    expect(js).toContain('activeRequestSessionId');
    expect(js).toContain('session-unread-dot');
    expect(js).toContain('session-running-mark');
    expect(js).not.toContain('Another conversation is still running');
    expect(js).toContain("if (event.type === 'permission.request') showPermission(event)");
  });

  it('keeps a single auxiliary panel toggle per visible surface', () => {
    const html = createHadamardGuiHtml();
    const js = createHadamardGuiClientScript();
    expect(html).not.toContain('id="auxFocusBtn"');
    expect(html).not.toContain('id="auxToggleBtn"');
    expect(html).toContain('id="auxPanelToggleBtn"');
    expect(html).toContain('id="detailAuxPanelToggleBtn"');
    expect(js).not.toContain('toggleAuxFocus');
  });

  it('forces the transcript to the bottom after the conversation view becomes visible', () => {
    const js = createHadamardGuiClientScript();
    const switchView = js.slice(
      js.indexOf('function switchProjectView(view)'),
      js.indexOf('function renderOverview()', js.indexOf('function switchProjectView(view)')),
    );

    expect(js).toContain('function forceScrollTranscriptToBottom()');
    expect(js).toContain('T.scrollToBottom()');
    expect(switchView).toContain("if (view === 'conversation' && prev !== 'conversation')");
    expect(switchView.indexOf("cv.classList.toggle('hidden', view !== 'conversation')")).toBeLessThan(
      switchView.indexOf('requestAnimationFrame(forceScrollTranscriptToBottom)'),
    );
  });

  it('keeps workflow draft edits clean until the node dialog is saved', () => {
    const js = createHadamardGuiClientScript();
    const save = js.slice(
      js.indexOf('async function saveTeamDefinition()'),
      js.indexOf('function renderTeamGraph()', js.indexOf('async function saveTeamDefinition()')),
    );
    const dialog = js.slice(
      js.indexOf('function openWfNodeDialog(node, def, isNew, onCreate)'),
      js.indexOf('function wfDefaultChild()', js.indexOf('function openWfNodeDialog')),
    );

    expect(save).not.toContain("view === 'chats'");
    expect(js).toContain('function teFieldLive(label, value, onChange, textarea, markDirty = true)');
    expect(js).toContain('if (markDirty) setTeamSavedStatus(false)');
    expect(dialog).toContain("function (v) { draft.label = v; }, false, false");
    expect(dialog).toContain("function (v) { draft.prompt = v; },\n        true,\n        false");
    expect(dialog).toContain("function (v) { draft.condition = v; },\n        false");
  });

  it('limits new Automation tasks to Hadamard prompts while preserving legacy targets', () => {
    const js = createHadamardGuiClientScript();
    const dialog = js.slice(
      js.indexOf('function openAutomationDialog(task)'),
      js.indexOf('async function loadManagedPluginCatalog(action)'),
    );

    expect(dialog).toContain("teamListForRegion()\n        .filter(function (team) { return team.squadType === 'workflow'; })");
    expect(dialog).not.toContain('state.snapshot.workflows');
    expect(dialog).toContain('const state0 = task\n    ? { ...task }');
    expect(dialog).toContain(": { kind: 'prompt', trigger: 'schedule'");
    expect(dialog).toContain("editing ? [state0.kind] : ['prompt']");
    expect(dialog).toContain("kindControl.querySelector('select').disabled = true");
    expect(dialog).toContain('return teFieldLive(label, value, onChange, textarea, false)');
    expect(dialog).toContain("const legacyName = state0.workflowName || '';");
    expect(dialog).toContain('Legacy workflow target preserved');
    expect(dialog).toContain('new tasks must use a Hadamard prompt');
  });

  it('waits for server-side resume mutations before returning reconciliation state', () => {
    const source = readFileSync(join(import.meta.dirname, '..', 'src', 'hadamard', 'gui', 'hadamardGui.ts'), 'utf8');
    const activeRoute = source.slice(
      source.indexOf("url.pathname === '/api/session/active'"),
      source.indexOf("url.pathname === '/api/agent-executions'"),
    );
    const resumeRoute = source.slice(
      source.indexOf('resumeSession: req =>'),
      source.indexOf('resolvePermission:', source.indexOf('resumeSession: req =>')),
    );

    expect(source).toContain('let serverSessionResumeQueue: Promise<void> = Promise.resolve()');
    expect(activeRoute).toContain('await serverSessionResumeQueue');
    expect(resumeRoute).toContain('enqueueServerSessionResume(async () =>');
    expect(resumeRoute.indexOf('enqueueServerSessionResume')).toBeLessThan(resumeRoute.indexOf('readJson(req)'));
  });
});
