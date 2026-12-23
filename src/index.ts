export {
  clearLoadedJsonConfig,
  getLoadedJsonConfig,
  loadJsonConfigFile,
} from './hadamard/config/loadJsonConfigFile.js';
export {
  resolveHadamardSettingsStore,
  persistHadamardSettingsStore,
  getDefaultHadamardSettingsPath,
} from './hadamard/config/hadamardSettingsStore.js';
export { mapHadamardEnvToAnthropicEnv } from './hadamard/config/anthropicEnvMapping.js';
export {
  defaultHadamardHome,
  defaultLegacyActoviqHome,
  getHadamardHomePointerPath,
  listHadamardHomeTopLevelEntries,
  migrateHadamardHomeData,
  migrateLegacyActoviqHomeIfNeeded,
  migrateLegacyProjectActoviqDirIfNeeded,
  resolveHadamardHome,
  summarizeHadamardHome,
  writeHadamardHomePointer,
} from './hadamard/config/hadamardHome.js';
export {
  deleteAgentProfile,
  findAgentProfile,
  findSelectableAgent,
  getAgentProfilesPath,
  listAgentProfileBridgeModels,
  listAgentProfiles,
  listSelectableAgents,
  matchSelectableAgent,
  readAgentProfiles,
  resolveAgentProfileRun,
  resolveSelectableAgentRun,
  agentProfileRunOverrides,
  upsertAgentProfile,
  validateAgentProfile,
  writeAgentProfiles,
} from './hadamard/config/agentProfiles.js';
export type {
  AgentProfile,
  AgentProfileValidationResult,
  PersistedAgentProfiles,
  ResolvedAgentProfileRun,
  SelectableAgent,
} from './hadamard/config/agentProfiles.js';
export {
  resolveEffectiveAgentRunOptions,
} from './hadamard/runtime/effectiveAgentRunOptions.js';
export * from './hadamard/runtime/agentExecutionPolicy.js';
export * from './hadamard/runtime/agentModeService.js';
export { ModelRequestBudgetExceededError } from './hadamard/runtime/modelRequestBudget.js';
export type { ModelRequestBudget } from './hadamard/runtime/modelRequestBudget.js';
export * from './hadamard/design/index.js';
export {
  createSignedDeviceLinkRequest,
} from './hadamard/device-link/authorization.js';
export {
  DeviceLinkArtifactTransferService,
} from './hadamard/device-link/artifactTransferService.js';
export type {
  DeviceLinkArtifactManifest,
  DeviceLinkArtifactStatus,
  DeviceLinkArtifactTransferOptions,
  DeviceLinkArtifactTransferState,
} from './hadamard/device-link/artifactTransferService.js';
export {
  DeviceLinkService,
} from './hadamard/device-link/deviceLinkService.js';
export type {
  DeviceLinkServiceOptions,
  DeviceLinkSnapshot,
  StartDeviceLinkOptions,
} from './hadamard/device-link/deviceLinkService.js';
export {
  DeviceIdentityStore,
  normalizeFingerprint,
  withoutSecrets,
} from './hadamard/device-link/identity.js';
export {
  createPairingCompletion,
  pairingUri,
  verifyPairingOffer,
} from './hadamard/device-link/pairing.js';
export {
  DEFAULT_DEVICE_LINK_LIMITS,
  DEVICE_LINK_SCOPES,
  DEVICE_LINK_SERVICE_TYPE,
} from './hadamard/device-link/types.js';
export * from './hadamard/device-link/transports/index.js';
export type {
  DeviceIdentity,
  DeviceIdentityCredentials,
  DeviceLinkAuditRecord,
  DeviceLinkConnectionContext,
  DeviceLinkDiagnostics,
  DeviceLinkRequestAuth,
  DeviceLinkScope,
  DeviceLinkServerLimits,
  DiscoveredDevice,
  PairedDevice,
  PairingCompletion,
  PairingOffer,
  PairingResult,
  SignedDeviceLinkRequest,
} from './hadamard/device-link/types.js';
export * from './hadamard/codeact/index.js';
export type {
  AgentRunConfigurationSource,
  EffectiveAgentRunOptions,
  ResolveEffectiveAgentRunOptionsInput,
} from './hadamard/runtime/effectiveAgentRunOptions.js';
export {
  agentProfileStoreMigrated,
  deleteAgentProfileMarkdown,
  migrateAgentProfilesToMarkdown,
  profileStoredAsMarkdown,
  readAgentDefinitionMarkdown,
  readAllAgentReferenceProfiles,
  listAgentDefinitionNames,
  readProfilesFromAgentDefinitions,
  readStoredAgentDefinition,
  serializeAgentDefinitionMarkdown,
  writeAgentDefinitionMarkdown,
  writeAgentProfileMarkdown,
} from './hadamard/config/agentDefinitionMigration.js';
export type { AgentDefinitionExtraFields } from './hadamard/config/agentDefinitionMigration.js';
export * from './hadamard/issues/issueStore.js';
export * from './hadamard/issues/issueExecution.js';
export {
  HadamardBuddyApi,
  createHadamardBuddyApi,
  getHadamardBuddyIntroText,
  rollHadamardBuddy,
  rollHadamardBuddyWithSeed,
} from './hadamard/buddy/hadamardBuddy.js';
export {
  HadamardMemoryApi,
  createHadamardMemoryApi,
  getHadamardCompactBoundarySummary,
  getHadamardDefaultSettingsPath,
} from './hadamard/memory/hadamardMemory.js';
export {
  HADAMARD_SESSION_MEMORY_STATE_KEY,
  createDefaultHadamardSessionMemoryRuntimeState,
  estimateHadamardConversationTokens,
  filterHadamardMessagesForSessionMemory,
  parseHadamardSessionMemoryRuntimeState,
  redactMemorySecrets,
  serializeHadamardSessionMemoryRuntimeState,
} from './hadamard/memory/hadamardSessionMemoryState.js';
export {
  HADAMARD_PROJECT_INSTRUCTION_STATE_KEY,
  buildProjectInstructionContextKey,
  hashProjectInstructionContent,
  isHadamardProjectInstructionMessage,
  parseProjectInstructionState,
  prepareProjectInstructionContext,
  serializeProjectInstructionState,
  stripLegacyHadamardProjectContextSection,
} from './hadamard/memory/projectInstructionContext.js';
export type {
  AgentProjectInstructionOptions,
  PreparedProjectInstructionContext,
  ProjectInstructionPolicy,
  ProjectInstructionStateV1,
} from './hadamard/memory/projectInstructionContext.js';
export { buildSystemPrompt } from './hadamard/prompts/systemPrompt.js';
export { loadDefaultHadamardSettings } from './hadamard/config/loadDefaultHadamardSettings.js';
export { loadHadamardSettings } from './hadamard/config/loadHadamardSettings.js';
export { resolveRuntimeConfig } from './hadamard/config/resolveRuntimeConfig.js';
export {
  DEFAULT_AGENT_RUNTIME_CANDIDATES,
  discoverAgentRuntimes,
  detectRuntimeLocalConfig,
  updateRuntimeLocalConfig,
} from './hadamard/runtime/agentRuntimeDiscovery.js';
export type {
  AgentRuntimeCandidate,
  AgentRuntimeStatus,
  DiscoverAgentRuntimesOptions,
  DiscoveredAgentRuntime,
  RuntimeLocalConfig,
  RuntimeLocalConfigPaths,
  RuntimeLocalConfigUpdate,
  RuntimeLocalConfigUpdateResult,
} from './hadamard/runtime/agentRuntimeDiscovery.js';
export {
  encodeHadamardProjectPath,
  getHadamardProjectSessionDirectory,
  migrateLegacyHadamardProjectSessions,
} from './hadamard/config/projectSessionDirectory.js';
export {
  HadamardBrowserSession,
} from './hadamard/browser/hadamardBrowserSession.js';
export type {
  HadamardBrowserElementRef,
  HadamardBrowserSnapshot,
  HadamardBrowserSessionOptions,
  HadamardBrowserTabInfo,
} from './hadamard/browser/hadamardBrowserSession.js';
export {
  createHadamardBrowserTools,
  createHadamardBrowserUseMcpServer,
  createHadamardBrowserUseToolkit,
  sessionOptionsFromBrowserUse,
} from './hadamard/browser/hadamardBrowserTools.js';
export type {
  HadamardBrowserSessionLike,
  HadamardBrowserUseToolkit,
} from './hadamard/browser/hadamardBrowserTools.js';
export {
  readHadamardBrowserSettings,
  writeHadamardBrowserSettings,
} from './hadamard/browser/browserSettings.js';
export type { HadamardBrowserSettings } from './hadamard/browser/browserSettings.js';
export { HadamardContributionHost, defineContributionServiceKey, topoSortContributions } from './hadamard/contrib/contributionHost.js';
export type {
  ContributionApplyContext,
  ContributionDisposer,
  ContributionEvent,
  ContributionEventBus,
  ContributionEventListener,
  ContributionHandle,
  ContributionLoadOptions,
  ContributionScopeName,
  ContributionServiceKey,
  ContributionServiceRegistry,
  ContributionWaterfallListener,
  HadamardRuntimeContribution,
} from './hadamard/contrib/contributionHost.js';
export { InMemoryContributionToolRegistry, contributionRetryPolicyKey, contributionToolRegistryKey } from './hadamard/contrib/contributionServices.js';
export type { ContributionToolRegistry } from './hadamard/contrib/contributionServices.js';
export type { ExecuteConversationOptions } from './hadamard/runtime/conversationPorts.js';
export { codeDispatchFormatterKey, createCodeDispatchTranscriptContribution, defaultCodeDispatchTranscriptFormatter } from './hadamard/runtime/codeDispatchTranscript.js';
export type { CodeDispatchTranscriptFormatter, CodeDispatchTranscriptPayload } from './hadamard/runtime/codeDispatchTranscript.js';
export { createBuiltInConversationExtensions, createBuiltInConversationExtensionsContribution, conversationExtensionsFactoryKey } from './hadamard/runtime/conversationExtensions.js';
export { ToolPolicyPipeline, createBuiltInToolPolicyPipeline, createBuiltInToolPolicyContribution, toolPolicyFactoryKey, toolPolicyListenerRegistryKey, InMemoryToolPolicyListenerRegistry } from './hadamard/runtime/toolPolicyPipeline.js';
export type { ToolPolicyCall, ToolPostPolicyDecision, ToolPostPolicyListener, ToolPrePolicyListener, ToolPrePolicyState, ToolPolicyListenerRegistry } from './hadamard/runtime/toolPolicyPipeline.js';
export { BUILT_IN_EXTENSIONS, BuiltInExtensionToggles, createBuiltInExtensionsApi, getBuiltInExtensionDefinition, patchBuiltInExtensionSettings, resolveBuiltInExtensionStates } from './hadamard/extensions/builtInExtensions.js';
export type { BuiltInExtensionDefinition, BuiltInExtensionKind, BuiltInExtensionState, BuiltInExtensionsApi } from './hadamard/extensions/builtInExtensions.js';
export { createSecurityPolicyContribution, createSecurityPreListener, findDangerousCommandViolation, findProtectedPathViolation, DEFAULT_PROTECTED_PATHS } from './hadamard/extensions/securityPolicy.js';
export type { SecurityExtensionConfig } from './hadamard/extensions/securityPolicy.js';
export { createFilterOutputPolicyContribution, createFilterOutputPostListener, redactSensitiveText, truncateText as truncateFilterOutputText } from './hadamard/extensions/filterOutputPolicy.js';
export type { FilterOutputExtensionConfig } from './hadamard/extensions/filterOutputPolicy.js';
export { SessionCostTracker, readLedgerSummary } from './hadamard/extensions/sessionCostTracker.js';
export type { CostLedgerSummary, CostLedgerTotals, SessionCostModelUsage, SessionCostRecordMeta, SessionCostSnapshot, SessionCostUsage } from './hadamard/extensions/sessionCostTracker.js';
export { formatTokenCount, formatUsageBar, usageBarColorLevel, usageBarPercent } from './hadamard/extensions/usageBar.js';
export type { FormatUsageBarInput, UsageBarColorLevel } from './hadamard/extensions/usageBar.js';
export * from './hadamard/usage/index.js';
export { ElectronSecretStore } from './keyway/electronSecretStore.js';
export type { ElectronSafeStoragePort, ElectronSecretStoreOptions } from './keyway/electronSecretStore.js';
export { createEmbeddedKeyway, createHeadlessKeywaySecretStore, loadKeywaySdkModules } from './hadamard/keyway/embeddedKeyway.js';
export type { EmbeddedKeyway, EmbeddedKeywayOptions, HeadlessKeywaySecretStoreOptions } from './hadamard/keyway/embeddedKeyway.js';
export { KeywayModelApi } from './hadamard/keyway/keywayModelApi.js';
export type { KeywayModelApiOptions } from './hadamard/keyway/keywayModelApi.js';
export { resolveRoutingTargetSelection } from './keyway/routingComposition.js';
export type { HadamardRoutingTarget, RoutingSelectionInput } from './keyway/routingComposition.js';
export { UsageRoutingAdminService, usageFilterFromSearch } from './hadamard/keyway/usageRoutingAdminService.js';
export type { UsageRoutingAdminServiceOptions, UsageRoutingCatalog, UsageRoutingOverview, UsageTrendPoint } from './hadamard/keyway/usageRoutingAdminService.js';
export { KeywayLoopbackGatewayController, loadKeywayGatewayModule } from './keyway/keywayLoopbackGateway.js';
export type { KeywayLoopbackGatewayControllerOptions, KeywayLoopbackStartResult, KeywayLoopbackStatus } from './keyway/keywayLoopbackGateway.js';
export { KeywayMigrationService } from './hadamard/keyway/keywayMigrationService.js';
export type { BridgeMigrationPreview, BridgeMigrationPreviewItem, KeywayMigrationServiceOptions, PortableMigrationPreview } from './hadamard/keyway/keywayMigrationService.js';
export { HadamardKeywayProviderExecutor, bridgeUsage, keywayDataToMessageStreamEvent, keywayOutputToMessage, probeKeywayNativeTargetAuth, providerUsage } from './hadamard/keyway/keywayProviderExecutor.js';
export type { HadamardKeywayProviderExecutorOptions, ManagedModelApiFactory, NativeCliClientFactory, NativeCliClientPort, NativeCliRunStreamPort } from './hadamard/keyway/keywayProviderExecutor.js';
export type { KeywayCorePort, KeywayExecutionHandlePort, KeywayExecutionRequestPort, KeywayExecutionResultPort, KeywayExecutionTargetPort, KeywayJson, KeywayManagedTargetPort, KeywayNativeTargetPort, KeywayProviderExecutorPort, KeywayProviderHandlePort, KeywayProviderRequestPort, KeywayProviderResultPort, KeywaySdkModulesPort, KeywaySecretStorePort, KeywayStorePort, KeywayStreamEventPort } from './keyway/keywayPorts.js';
export { buildTerminalNotifySequence, formatTaskSettledNotification, resolveTaskNotificationOptions } from './hadamard/extensions/taskNotifications.js';
export type { TaskNotificationOptions, TaskSettledNotification } from './hadamard/extensions/taskNotifications.js';
export { ProgrammaticToolRuntime } from './hadamard/codeact/programmaticToolRuntime.js';
export { createRunCodeTool, serializePtcResult, RUN_CODE_TOOL_NAME } from './hadamard/codeact/runCodeTool.js';
export { resolveToolPresentation } from './hadamard/codeact/toolPresentation.js';
export type { ToolPresentationPlan } from './hadamard/codeact/toolPresentation.js';
export type { ToolPresentationMode } from './hadamard/codeact/presentationTypes.js';
export type { ConversationExtensionPoints } from './hadamard/runtime/conversationExtensions.js';
export { activateRuntimeContribution, isRuntimeContributionManifest } from './hadamard/contrib/contributionLoader.js';
export type { ActivateRuntimeContributionOptions, RuntimeContributionManifest } from './hadamard/contrib/contributionLoader.js';
export {
  HadamardSdkError,
  HadamardProviderApiError,
  HadamardBridgeProcessError,
  ConfigurationError,
  DeadlineExceededError,
  RunAbortedError,
  SessionConflictError,
  SessionDataError,
  SessionNotFoundError,
  ToolExecutionError,
} from './errors.js';
export { McpConnectionManager } from './hadamard/mcp/connectionManager.js';
export {
  mergeHadamardHooks,
  normalizeHadamardHookMessages,
  resolveHadamardPostSamplingHooks,
  resolveHadamardPostRunHooks,
  resolveHadamardSessionStartHooks,
  resolveHadamardStopHooks,
} from './hadamard/hooks/hadamardHooks.js';
export { createHadamardFileTools } from './hadamard/tools/hadamardFileTools.js';
export type { HadamardFileToolsOptions } from './hadamard/tools/hadamardFileTools.js';
export { createHadamardWebTools } from './hadamard/tools/hadamardWebTools.js';
export { createHadamardCoreTools } from './hadamard/tools/hadamardCoreTools.js';
export type { HadamardCoreToolsOptions } from './hadamard/tools/hadamardCoreTools.js';
export * from './hadamard/goal/index.js';
export * from './hadamard/checkpoint/index.js';
export * from './hadamard/sandbox/index.js';
export * from './hadamard/remote/index.js';
export * from './hadamard/context/ruleTypes.js';
export * from './hadamard/context/ruleStore.js';
export * from './hadamard/context/ruleResolver.js';
export * from './hadamard/context/ruleCommandService.js';
export * from './hadamard/memory/memoryCommandService.js';
export * from './hadamard/config/projectSettings.js';
export * from './hadamard/policy/index.js';
export * from './hadamard/app-server/index.js';
export * from './hadamard/acp/index.js';
export * from './hadamard/codeIntel/index.js';
export * from './hadamard/worktree/taskWorktreeCoordinator.js';
export * from './hadamard/review/index.js';
export * from './hadamard/hooks/hookTypes.js';
export * from './hadamard/hooks/hookRunner.js';
export * from './hadamard/hooks/hookConfig.js';
export * from './hadamard/hooks/handlers/commandHook.js';
export * from './hadamard/hooks/handlers/promptHook.js';
export * from './hadamard/hooks/handlers/httpHook.js';
export { createBashTool, BASH_TOOL_NAME } from './hadamard/tools/bash/BashTool.js';
export type { BashInput } from './hadamard/tools/bash/BashTool.js';
export { createTodoWriteTool, TODO_WRITE_TOOL_NAME } from './hadamard/tools/todo/TodoWriteTool.js';
export { createAskUserQuestionTool, ASK_USER_QUESTION_TOOL_NAME } from './hadamard/tools/askUserQuestion/AskUserQuestionTool.js';
export { createHadamardTaskTools } from './hadamard/tools/hadamardTaskTools.js';
export { createTaskCreateTool, TASK_CREATE_TOOL_NAME, TASK_UPDATE_TOOL_NAME } from './hadamard/tools/hadamardTaskTools.js';
export { createNotebookEditTool, NOTEBOOK_EDIT_TOOL_NAME } from './hadamard/tools/hadamardNotebookEdit.js';
export { createPowerShellTool, POWERSHELL_TOOL_NAME } from './hadamard/tools/hadamardShellTools.js';
export { createHadamardMiscTools, createConfigTool, createToolSearchTool, createSkillTool, CONFIG_TOOL_NAME, TOOL_SEARCH_TOOL_NAME, SKILL_TOOL_NAME } from './hadamard/tools/hadamardMiscTools.js';
export {
  HADAMARD_RECENT_FILES_KEY,
  HADAMARD_RECENT_SKILLS_KEY,
  trackRecentFile,
  trackRecentSkill,
} from './hadamard/runtime/hadamardCompact.js';
export { SessionManager } from './hadamard/runtime/sessionManager.js';
export { parallel, race } from './hadamard/runtime/parallel.js';
export { WorkflowApi, WorkflowBuilder } from './hadamard/workflow/workflowBuilder.js';
export { WorkflowEngine } from './hadamard/workflow/workflowEngine.js';
export type {
  WorkflowDefinition,
  WorkflowStepDefinition,
  WorkflowParameter,
  WorkflowStepResult,
  WorkflowRunResult,
  WorkflowRunOptions,
} from './hadamard/workflow/types.js';
export { createAgentSdk, HadamardAgentClient, AgentSessionsApi } from './hadamard/runtime/agentClient.js';
export {
  STANDARD_CONTEXT_WINDOWS,
  clampContextWindowTokens,
  formatContextWindowTokens,
  modelContextWindowLimit,
  modelContextWindowOptions,
  parseContextWindowTokens,
  readSessionContextWindow,
  resolveModelContextEntry,
} from './hadamard/config/modelContextWindow.js';
export * from './hadamard/runtime/agentExecution.js';
export * from './hadamard/runtime/hadamardAgentExecutions.js';
export {
  HadamardAgentHandle,
  HadamardAgentsApi,
  createHadamardTaskTool,
  summarizeHadamardAgentDefinition,
} from './hadamard/runtime/hadamardAgents.js';
export { loadHadamardAgentDefinitions } from './hadamard/runtime/hadamardAgentDefinitions.js';
export { getDefaultHadamardAgents } from './hadamard/runtime/defaultHadamardAgents.js';
export {
  isExternalAgentRuntime,
  runExternalAgentOnce,
} from './hadamard/runtime/externalAgentRunner.js';
export {
  getHadamardAgentTemplate,
  getHadamardAgentTemplates,
  hadamardAgentTemplateToDefinition,
} from './hadamard/runtime/agentTemplates.js';
export type { HadamardAgentTemplate } from './hadamard/runtime/agentTemplates.js';
export {
  HadamardContextApi,
  HadamardSlashCommandHandle,
  HadamardSlashCommandsApi,
  formatHadamardAgents,
  formatHadamardCompactResult,
  formatHadamardContextOverview,

  formatHadamardMemoryState,
  formatHadamardSkills,
  formatHadamardTools,
} from './hadamard/runtime/hadamardSlashCommands.js';
export {
  HadamardSkillHandle,
  HadamardSkillsApi,
  getDefaultHadamardBundledSkills,
  loadHadamardSkillDefinitionFile,
  loadHadamardSkillDefinitions,
  resolveHadamardSkillPrompt,
  skill,
  summarizeHadamardSkillDefinition,
} from './hadamard/runtime/hadamardSkills.js';

export {
  decideHadamardToolPermission,
} from './hadamard/runtime/hadamardPermissions.js';
export {
  HADAMARD_SESSION_PERMISSION_STATE_KEY,
  getPersistedHadamardSessionPermissionState,
  serializeHadamardSessionPermissionState,
} from './hadamard/runtime/hadamardSessionPermissions.js';
export {
  HadamardToolsApi,
  buildHadamardCleanToolCatalog,
  resolveHadamardCleanToolMetadata,
  summarizeHadamardResolvedTool,
} from './hadamard/runtime/hadamardToolCatalog.js';
export { getHadamardApiContextManagement } from './hadamard/runtime/hadamardApiMicrocompact.js';
export {
  HadamardBackgroundTaskHandle,
  HadamardBackgroundTaskManager,
  HadamardBackgroundTasksApi,
} from './hadamard/runtime/hadamardBackgroundTasks.js';
export {
  deleteScheduledAutomationTask,
  getScheduledAutomationTask,
  InMemoryTaskStore,
  listScheduledAutomationTasks,
  msUntilNextCron,
  nextCronTime,
  parseCron,
  recordScheduledAutomationRun,
  resolveScheduledAutomationWorkflow,
  scheduledAutomationFilePath,
  setScheduledAutomationEnabled,
  TaskScheduler,
  upsertScheduledAutomationTask,
} from './hadamard/scheduling/index.js';
export { AgentSession } from './hadamard/runtime/agentSession.js';
export { AgentRunStream } from './hadamard/runtime/agentRunStream.js';
export {
  AsyncQueueOverflowError,
  DEFAULT_AGENT_RUN_STREAM_BUFFER_CAPACITY,
} from './runtime-v2/asyncQueue.js';
export type {
  AgentRunStreamController,
  AgentRunStreamOptions,
} from './hadamard/runtime/agentRunStream.js';
export type { AsyncQueueOverflowStrategy } from './runtime-v2/asyncQueue.js';
export { HadamardModelApi, createHadamardModelApi } from './hadamard/runtime/hadamardModelApi.js';
export { OpenaiModelApi, createOpenaiModelApi } from './hadamard/provider/openai-model-api.js';
export {
  HADAMARD_MODEL_TIERS,
  isHadamardModelTier,
  resolveHadamardModelReference,
  selectDefaultHadamardModel,
} from './hadamard/config/modelTiers.js';
export {
  HadamardSwarmApi,
  HadamardSwarmTeam,
  HadamardSwarmTeammateHandle,
} from './hadamard/swarm/hadamardSwarm.js';
export { tool } from './hadamard/runtime/tools.js';
export { MailboxStore } from './hadamard/storage/mailboxStore.js';
export { AgentExecutionStore } from './hadamard/storage/agentExecutionStore.js';
export { SessionStore } from './hadamard/storage/sessionStore.js';
export * from './hadamard/storage/sessionGraph.js';
export * from './hadamard/storage/sessionForkService.js';
export * from './hadamard/storage/sessionBranchSummary.js';
export { TeammateStore } from './hadamard/storage/teammateStore.js';
export {
  HadamardWorkspace,
  createGitWorktreeWorkspace,
  createTempWorkspace,
  createWorkspace,
} from './hadamard/workspace/hadamardWorkspace.js';

// ── v0.5.0: Dynamic Workflows ─────────────────────────────────────────
export {
  WorkflowScriptRuntime,
} from './hadamard/workflow/workflowScriptRuntime.js';
export {
  loadWorkflow,
  saveWorkflow,
  listWorkflows,
  deleteWorkflow,
  isWorkflowsDisabled,
} from './hadamard/workflow/workflowPersistence.js';
export type { SavedWorkflow } from './hadamard/workflow/workflowPersistence.js';

// ── v0.5.0: Worktrees ─────────────────────────────────────────────────
export {
  WorktreeService,
  generateWorktreeName,
} from './hadamard/worktree/worktreeService.js';
export {
  parseWorktreeInclude,
  matchesPattern as matchesWorktreeIncludePattern,
} from './hadamard/worktree/worktreeInclude.js';
export {
  ENTER_WORKTREE_TOOL_NAME,
  createEnterWorktreeTool,
} from './hadamard/tools/enterWorktree.js';
export {
  EXIT_WORKTREE_TOOL_NAME,
  createExitWorktreeTool,
} from './hadamard/tools/exitWorktree.js';
export {
  executeWorktreeCreateHook,
  executeWorktreeRemoveHook,
  resolveWorktreeHooks,
  hasWorktreeHooks,
} from './hadamard/worktree/worktreeHooks.js';
export type {
  WorktreeCreateHookInput,
  WorktreeRemoveHookInput,
  WorktreeHookResult,
} from './hadamard/worktree/worktreeHooks.js';

// ── v0.5.0: Model Team ────────────────────────────────────────────────
export {
  ModelTeam,
  createModelTeam,
  askTeamDefinition,
  createTeamTool,
  formatExpertPanelReports,
  resolveGraphDisplayAnswer,
} from './hadamard/team/modelTeam.js';
export {
  AgentPool,
} from './hadamard/team/agentPool.js';
export {
  getModelPricing,
  estimateCost,
  clearPricingCache,
} from './hadamard/team/pricing.js';
export {
  loadTeamDefinition,
  saveTeamDefinition,
  listTeamDefinitions,
  deleteTeamDefinition,
  cloneTeamDefinition,
  instantiateTeamDefinition,
  BUILT_IN_TEAM_DEFINITIONS,
  getBuiltInTeamDefinition,
  listTeamAgentLabels,
  countTeamAgents,
} from './hadamard/team/teamDefinitions.js';
export type { LoadedTeamDefinition } from './hadamard/team/teamDefinitions.js';
export {
  validateTeamGraph,
  assertValidTeamGraph,
  migrateTeamDefinitionToV2,
  migrateTeamDefinitionToGraph,
  migrateTeamDefinitionToV3,
  isTeamGraphV3,
  validateTeamGraphV3,
  canonicalizeTeamDefinition,
  toPersistedTeamDefinition,
  graphNodeKind,
  isPortNode,
  orchestrateGraph,
  graphNodeRef,
  edgeConditionPasses,
  createNotifyTeammateTool,
  ensureConfiguredTeamGraph,
  resolveGraphNodeAllowedTools,
  TEAM_READ_ONLY_EXPERT_TOOL_NAMES,
  MAX_GRAPH_NODES,
  isUndirectedTeamGraphEdge,
  formatTeamGraphEdgeLabel,
  expandTeamGraphEdges,
} from './hadamard/team/teamGraph.js';
export {
  defaultEdgeBezierOffsets,
  resolveEdgeBezierPoints,
  writeEdgeBezierUi,
  clearEdgeBezierUi,
  computeTeamGraphAutoLayoutLanes,
  clearEdgeBezierUiForNodeRef,
  defaultEdgeTension,
  sanitizeEdgeBezierUi,
  getTeamGraphBezierClientScript,
} from './hadamard/team/teamGraphLayout.js';
export { orchestrateGraphV3 } from './hadamard/team/teamGraphV3.js';
export {
  TEAM_GRAPH_MEMBER_FRAMING,
  buildMemberAssignmentPrompt,
  buildMemberSystemPrompt,
  resolveGraphNodeSystemPrompt,
} from './hadamard/team/teamPrompts.js';
export type {
  OrchestrateGraphOptions,
  OrchestrateGraphResult,
  GraphNodeRunResult,
  GraphNodeRunContext,
  GraphNotifyResult,
} from './hadamard/team/teamGraph.js';
export {
  applyTeamRunEvent,
  createTeamRunViewState,
  formatTeamRunTreeLines,
  teamRunViewFromSnapshot,
} from './hadamard/team/teamRunView.js';
export type {
  TeamRunViewState,
  TeamRunMemberView,
  TeamRunEdgeView,
  TeamRunMemberStatus,
  FormatTeamRunTreeOptions,
} from './hadamard/team/teamRunView.js';
export {
  readTeamPreferences,
  writeTeamPreferences,
  DEFAULT_TEAM_PREFERENCES,
} from './hadamard/team/teamPreferences.js';
export type { TeamPreferences } from './hadamard/team/teamPreferences.js';
export {
  TeamProposalConflictError,
  TeamProposalStore,
  diffTeamDefinitions,
  mergeTeamProposalLayout,
  teamDefinitionFingerprint,
} from './hadamard/team/teamProposalService.js';
export type {
  ApplyTeamProposalResult,
  StageTeamProposalInput,
  TeamGraphProposal,
  TeamProposalDiff,
  TeamProposalStatus,
} from './hadamard/team/teamProposalService.js';
export {
  buildAssistantTeamSystemPrompt,
  createAssistantTeamTools,
} from './hadamard/team/assistantTeamTools.js';
export type {
  AssistantTeamToolHost,
  AssistantTeamToolScope,
} from './hadamard/team/assistantTeamTools.js';
export {
  SessionCatalog,
  sessionCatalogLocatorKey,
} from './hadamard/storage/sessionCatalog.js';
export {
  discoverProjectSessions,
  invalidateProjectSessionDiscovery,
} from './hadamard/storage/sessionDiscovery.js';
export type { DiscoveredProjectSession } from './hadamard/storage/sessionDiscovery.js';
export type {
  SessionCatalogAction,
  SessionCatalogActionInput,
  SessionCatalogActivity,
  SessionCatalogItem,
  SessionCatalogLocator,
  SessionCatalogOptions,
  SessionCatalogPage,
  SessionCatalogQuery,
  SessionCatalogRuntimeStatus,
  SessionCatalogType,
} from './hadamard/storage/sessionCatalog.js';

// ── Project Manager (per-project governance agent) ───────────────────
export {
  createManagerTools,
  buildDecomposeIssuePrompt,
  buildManagerSystemPrompt,
  buildUpdateDesignPrompt,
  buildUpdateProgressPrompt,
  formatManagerUpdatePreview,
  shouldIncludeGitHubDigest,
  parseGitHubRepoFromRemote,
  fetchGitHubPrDigest,
  resolveGitHubDigestForUpdate,
  readManagerConfig,
  writeManagerConfig,
  managerConfigPath,
  managerPlanPath,
  managerDesignPath,
  readProjectPlanFile,
  writeProjectPlanFile,
  readDesignFile,
  writeDesignFile,
  resolveManagerReadRoots,
  isManagerReadScope,
  MANAGER_READ_SCOPES,
  DEFAULT_MANAGER_CONFIG,
  EMPTY_PROJECT_PLAN,
} from './hadamard/manager/projectManager.js';
export type {
  ManagerConfig,
  IssueDecomposeContext,
  ManagerReadScope,
  ManagerUpdateContext,
  ProjectPlan,
  ProjectPlanMilestone,
  CreateManagerToolsOptions,
} from './hadamard/manager/projectManager.js';
export {
  createAssistantGlobalTools,
  buildAssistantGlobalSystemPrompt,
  readAssistantConfig,
  writeAssistantConfig,
  assistantConfigPath,
  listAssistantProjectBriefs,
  isAssistantScope,
  DEFAULT_ASSISTANT_CONFIG,
} from './hadamard/manager/assistantGlobalTools.js';
export {
  productCapabilities,
  getProductCapability,
  searchProductCapabilities,
} from './hadamard/help/productCapabilities.js';
export type { ProductCapability } from './hadamard/help/productCapabilities.js';
export type {
  AssistantScope,
  AssistantGlobalConfig,
  AssistantGlobalHost,
  AssistantEditorContext,
  AssistantProjectBrief,
} from './hadamard/manager/assistantGlobalTools.js';
export {
  AssistantProposalStore,
  deleteFallbackOptionsForKind,
  workflowScriptProblems,
} from './hadamard/manager/assistantProposals.js';
export type {
  ApplyAssistantProposalContext,
  ApplyAssistantProposalResult,
  AssistantDeletePayload,
  AssistantProposal,
  AssistantProposalKind,
  AssistantProposalStatus,
  AssistantWorkflowUpsertPayload,
  DeleteFallbackOption,
  StageDeleteProposalInput,
  StageWorkflowUpsertInput,
} from './hadamard/manager/assistantProposals.js';

// ── Model Router (a /model routing layer) ─────────────────────────────
export {
  classifyRoute,
  buildRouteModelApi,
  parseRouteSelection,
  loadRouterProfile,
  saveRouterProfile,
  listRouterProfiles,
  deleteRouterProfile,
} from './hadamard/router/modelRouter.js';
export type { LoadedRouterProfile, RoutedModel } from './hadamard/router/modelRouter.js';
export { resolveRoutedRun } from './hadamard/router/routedRunResolver.js';

// ── Bridge SDK ────────────────────────────────────────────────────────
export {
  HadamardBridgeAgentHandle,
  HadamardBridgeAgentsApi,
  HadamardBridgeContextApi,
  HadamardBridgeRunStream,
  HadamardBridgeSession,
  HadamardBridgeSessionsApi,
  HadamardBridgeSlashCommandsApi,
  HadamardBridgeSkillHandle,
  HadamardBridgeSkillsApi,
  HadamardBridgeSdkClient,
  HadamardBridgeToolsApi,
  createHadamardBridgeSdk,
} from './hadamard/parity/hadamardBridgeSdk.js';
export {
  HadamardCleanBridgeAgentHandle,
  HadamardCleanBridgeAgentsApi,
  HadamardCleanBridgeContextApi,
  HadamardCleanBridgeRunStream,
  HadamardCleanBridgeSession,
  HadamardCleanBridgeSessionsApi,
  HadamardCleanBridgeSlashCommandsApi,
  HadamardCleanBridgeSkillHandle,
  HadamardCleanBridgeSkillsApi,
  HadamardCleanBridgeSdkClient,
  HadamardCleanBridgeToolsApi,
  bridgePromptFromMessageContent,
  createHadamardCleanBridgeSdk,
  getHadamardCleanBridgeParityMatrix,
  normalizeCleanBridgeError,
} from './hadamard/parity/hadamardCleanBridgeCompatSdk.js';
export {
  analyzeHadamardBridgeEvents,
  extractHadamardBridgeTaskInvocations,
  extractHadamardBridgeToolRequests,
  extractHadamardBridgeToolResults,
  getHadamardBridgeTextDelta,
} from './hadamard/parity/hadamardBridgeEvents.js';
export {
  getHadamardBridgeCompactBoundaries,
  getHadamardBridgeLatestCompactBoundary,
  getHadamardBridgeSessionInfo,
  getHadamardBridgeSessionMessages,
  listHadamardBridgeSessions,
} from './hadamard/parity/hadamardTranscripts.js';
export { detectBridgeProviders } from './hadamard/parity/bridgeProviders.js';
export { detectBridgeProvidersCached } from './hadamard/parity/bridgeProviderDiscovery.js';
export {
  ExternalCliRuntimeManager,
  createExternalCliRuntimeManager,
} from './hadamard/parity/externalCliRuntimeManager.js';
export type {
  ExternalCliClientFactory,
  ExternalCliClientLike,
  ExternalCliRunEvent,
  ExternalCliRunLog,
  ExternalCliRunReplay,
  ExternalCliRunSnapshot,
  ExternalCliRunStartOptions,
  ExternalCliRunStatus,
  ExternalCliRunUpdate,
  ExternalCliRuntimeManagerOptions,
  ExternalCliSessionLike,
} from './hadamard/parity/externalCliRuntimeManager.js';
export {
  listExternalCliSessions,
  readExternalCliSession,
} from './hadamard/parity/externalCliSessions.js';
export type {
  ExternalCliRuntime,
  ExternalCliSession,
  ExternalCliSessionMessage,
  ExternalCliSessionOptions,
  ExternalCliSessionSummary,
  ExternalCliSessionRole,
  ExternalCliToolMetadata,
} from './hadamard/parity/externalCliSessions.js';
export { probeExternalCliAuth } from './hadamard/parity/externalCliAuth.js';
export type {
  ExternalCliAuthProbeOptions,
  ExternalCliAuthProbeResult,
  ExternalCliAuthRuntime,
  ExternalCliAuthState,
  ExternalCliAuthStatus,
} from './hadamard/parity/externalCliAuth.js';

export type * from './types.js';

export function localMcpServer(
  options: import('./types.js').LocalMcpServerDefinition,
): import('./types.js').LocalMcpServerDefinition {
  return options;
}

export function stdioMcpServer(
  options: import('./types.js').StdioMcpServerDefinition,
): import('./types.js').StdioMcpServerDefinition {
  return options;
}

export function streamableHttpMcpServer(
  options: import('./types.js').StreamableHttpMcpServerDefinition,
): import('./types.js').StreamableHttpMcpServerDefinition {
  return options;
}

