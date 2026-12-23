import { createHash } from 'node:crypto';
import path from 'node:path';

import {
  getDefaultHadamardSettingsPath,
  persistHadamardSettingsStore,
  resolveHadamardSettingsStore,
} from '../config/hadamardSettingsStore.js';
import { resolveHadamardHome } from '../config/hadamardHome.js';
import {
  assertSafeStorageSegment,
  joinUnderStorageRoot,
  safeStorageFileName,
} from '../storage/pathSafety.js';
import type {
  HadamardCompactState,
  HadamardCompactBoundaryMetadata,
  HadamardCompactStateOptions,
  HadamardMemoryOptions,
  HadamardMemoryPaths,
  HadamardMemorySettings,
  HadamardMemoryState,
  HadamardMemoryStateOptions,
  UpdateHadamardMemorySettingsInput,
} from '../../types.js';

function sanitizeSegment(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'project';
}

function resolveProjectPath(projectPath?: string): string {
  return path.resolve(projectPath ?? process.cwd());
}

function getProjectStateDir(memoryBaseDir: string, projectPath: string): string {
  const resolvedProjectPath = resolveProjectPath(projectPath);
  const digest = createHash('sha1')
    .update(process.platform === 'win32' ? resolvedProjectPath.toLowerCase() : resolvedProjectPath)
    .digest('hex')
    .slice(0, 16);
  const label = sanitizeSegment(path.basename(resolvedProjectPath));
  return path.join(memoryBaseDir, 'projects', label + '-' + digest);
}

function normalizeDirectory(value: string): string {
  return path.resolve(value);
}

function getMemoryBaseDir(raw: Record<string, unknown>, homeDir: string): string {
  const env = raw.env;
  if (typeof process.env.HADAMARD_REMOTE_MEMORY_DIR === 'string' && process.env.HADAMARD_REMOTE_MEMORY_DIR) {
    return normalizeDirectory(process.env.HADAMARD_REMOTE_MEMORY_DIR);
  }
  if (typeof process.env.HADAMARD_CONFIG_DIR === 'string' && process.env.HADAMARD_CONFIG_DIR) {
    return normalizeDirectory(process.env.HADAMARD_CONFIG_DIR);
  }
  if (typeof env === 'object' && env !== null) {
    const values = env as Record<string, unknown>;
    if (typeof values.HADAMARD_REMOTE_MEMORY_DIR === 'string' && values.HADAMARD_REMOTE_MEMORY_DIR) {
      return normalizeDirectory(values.HADAMARD_REMOTE_MEMORY_DIR);
    }
    if (typeof values.HADAMARD_CONFIG_DIR === 'string' && values.HADAMARD_CONFIG_DIR) {
      return normalizeDirectory(values.HADAMARD_CONFIG_DIR);
    }
  }
  return resolveHadamardHome(homeDir);
}

function parseSettings(raw: Record<string, unknown>): HadamardMemorySettings {
  return {
    autoCompactEnabled: typeof raw.autoCompactEnabled === 'boolean'
      ? raw.autoCompactEnabled
      : undefined,
  };
}

function buildPaths(
  raw: Record<string, unknown>,
  configPath: string,
  homeDir: string,
  projectPath: string,
  sessionId?: string,
): HadamardMemoryPaths {
  const memoryBaseDir = getMemoryBaseDir(raw, homeDir);
  return {
    configPath,
    homeDir,
    projectPath: resolveProjectPath(projectPath),
    memoryBaseDir,
    projectStateDir: getProjectStateDir(memoryBaseDir, projectPath),
    sessionId: sessionId ? assertSafeStorageSegment('sessionId', sessionId) : undefined,
  };
}

/** Compact state facade. Durable memory and Dream consolidation are intentionally absent. */
export class HadamardMemoryApi {
  constructor(private readonly defaults: HadamardMemoryOptions = {}) {}

  async paths(options: HadamardMemoryOptions = {}): Promise<HadamardMemoryPaths> {
    const store = await resolveHadamardSettingsStore({
      configPath: options.configPath ?? this.defaults.configPath,
      homeDir: options.homeDir ?? this.defaults.homeDir,
    });
    return buildPaths(
      store.raw,
      store.configPath,
      store.homeDir,
      options.projectPath ?? this.defaults.projectPath ?? process.cwd(),
      options.sessionId ?? this.defaults.sessionId,
    );
  }

  async getSettings(options: HadamardMemoryOptions = {}): Promise<HadamardMemorySettings> {
    const store = await resolveHadamardSettingsStore({
      configPath: options.configPath ?? this.defaults.configPath,
      homeDir: options.homeDir ?? this.defaults.homeDir,
    });
    return parseSettings(store.raw);
  }

  async updateSettings(
    patch: UpdateHadamardMemorySettingsInput,
    options: HadamardMemoryOptions = {},
  ): Promise<HadamardMemorySettings> {
    const store = await resolveHadamardSettingsStore({
      configPath: options.configPath ?? this.defaults.configPath,
      homeDir: options.homeDir ?? this.defaults.homeDir,
    });
    const nextRaw = { ...store.raw };
    if (patch.autoCompactEnabled !== undefined) {
      nextRaw.autoCompactEnabled = patch.autoCompactEnabled;
    }
    await persistHadamardSettingsStore(store.configPath, nextRaw);
    return parseSettings(nextRaw);
  }

  async compactState(options: HadamardCompactStateOptions = {}): Promise<HadamardCompactState> {
    const baseState = await this.state(options);
    const sessionId = options.sessionId ?? this.defaults.sessionId;
    const transcriptPath = sessionId != null
      ? joinUnderStorageRoot(
          baseState.paths.projectStateDir,
          safeStorageFileName('sessionId', sessionId, 'jsonl'),
        )
      : undefined;
    return {
      ...baseState,
      runtimeState: options.runtimeState,
      transcriptPath,
      boundaries: undefined,
      latestBoundary: undefined,
      compactCount: 0,
      microcompactCount: 0,
      hasCompacted: false,
      pendingPostCompaction: options.runtimeState?.pendingPostCompaction,
      lastSummarizedMessageUuid: undefined,
      latestPreservedSegment: undefined,
      latestBoundarySummary: undefined,
    };
  }

  async state(options: HadamardMemoryStateOptions = {}): Promise<HadamardMemoryState> {
    const store = await resolveHadamardSettingsStore({
      configPath: options.configPath ?? this.defaults.configPath,
      homeDir: options.homeDir ?? this.defaults.homeDir,
    });
    const settings = parseSettings(store.raw);
    return {
      settings,
      enabled: {
        autoCompact: options.enabledOverrides?.autoCompact
          ?? this.defaults.enabledOverrides?.autoCompact
          ?? settings.autoCompactEnabled !== false,
      },
      paths: buildPaths(
        store.raw,
        store.configPath,
        store.homeDir,
        options.projectPath ?? this.defaults.projectPath ?? process.cwd(),
        options.sessionId ?? this.defaults.sessionId,
      ),
    };
  }
}

export function createHadamardMemoryApi(options: HadamardMemoryOptions = {}): HadamardMemoryApi {
  return new HadamardMemoryApi(options);
}

export function getHadamardCompactBoundarySummary(
  metadata: HadamardCompactBoundaryMetadata | undefined,
): string | undefined {
  if (!metadata) return undefined;
  const parts = [
    metadata.trigger ? 'trigger=' + metadata.trigger : undefined,
    typeof metadata.preTokens === 'number' ? 'preTokens=' + metadata.preTokens : undefined,
    typeof metadata.messagesSummarized === 'number'
      ? 'messagesSummarized=' + metadata.messagesSummarized
      : undefined,
    typeof metadata.preservedMessages === 'number'
      ? 'preservedMessages=' + metadata.preservedMessages
      : undefined,
    typeof metadata.droppedMessages === 'number'
      ? 'droppedMessages=' + metadata.droppedMessages
      : undefined,
    typeof metadata.retryCount === 'number' ? 'retryCount=' + metadata.retryCount : undefined,
    typeof metadata.continuationDepth === 'number'
      ? 'continuationDepth=' + metadata.continuationDepth
      : undefined,
    metadata.preservedSegment
      ? 'preservedSegment=' + metadata.preservedSegment.headUuid + '->'
        + metadata.preservedSegment.anchorUuid + '->' + metadata.preservedSegment.tailUuid
      : undefined,
    metadata.userContext ? 'userContext=' + metadata.userContext : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : undefined;
}

export function getHadamardDefaultSettingsPath(options: { homeDir?: string } = {}): string {
  return getDefaultHadamardSettingsPath(options.homeDir);
}
