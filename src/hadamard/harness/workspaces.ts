import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { resolveHadamardHome } from '../config/hadamardHome.js';
import { nodeSqliteDriverFactory } from '../../storage-v2/sqliteDriver.js';
import type { ModelProvider } from '../../providers-v2/index.js';
import type {
  HarnessModelOption,
  HarnessPermissionMode,
  HarnessState,
  HarnessWorkspaceSummary,
} from './contracts.js';
import { createHarnessEngine, type HarnessEngine } from './engine.js';
import { HarnessFileJournal } from './fileJournal.js';
import { HarnessStorage } from './storage.js';
import { HarnessTaskService } from './taskService.js';

const RECENT_LIMIT = 20;
const RECENT_FILE = 'workspaces.json';

interface WorkspaceStack {
  path: string;
  storage: HarnessStorage;
  journal: HarnessFileJournal;
  engine: HarnessEngine;
  service: HarnessTaskService;
  models: HarnessModelOption[];
  defaultModel: string;
  provider: string;
  permissionMode: HarnessPermissionMode;
}

export interface HarnessWorkspaceManagerOptions {
  initialWorkspace: string;
  /** Root for workspaces.json and all per-workspace data directories. */
  dataDir?: string;
  provider?: ModelProvider;
  providerModel?: string;
  providerModels?: string[];
  permissionMode?: HarnessPermissionMode;
  /** Open the most recent workspace when it still exists instead of the supplied initial path. */
  preferRecentWorkspace?: boolean;
}

export class HarnessWorkspaceManager {
  private readonly stacks = new Map<string, Promise<WorkspaceStack>>();
  private readonly openStacks = new Map<string, WorkspaceStack>();
  private readonly rootDir: string;
  private activeKey = '';
  private recent: HarnessWorkspaceSummary[] = [];

  private constructor(
    private readonly options: HarnessWorkspaceManagerOptions,
    rootDir: string,
  ) {
    this.rootDir = rootDir;
  }

  static async open(options: HarnessWorkspaceManagerOptions): Promise<HarnessWorkspaceManager> {
    const rootDir = path.resolve(options.dataDir ?? path.join(resolveHadamardHome(), 'harness'));
    await mkdir(rootDir, { recursive: true });
    const manager = new HarnessWorkspaceManager(options, rootDir);
    await manager.loadRecent();
    if (options.preferRecentWorkspace && manager.recent[0]) {
      try {
        await manager.openWorkspace(manager.recent[0].path, { create: false });
        return manager;
      } catch {
        /* fall back to the explicit initial workspace below */
      }
    }
    await manager.openWorkspace(options.initialWorkspace, { create: true });
    return manager;
  }

  get service(): HarnessTaskService {
    return this.activeStack().service;
  }

  get workspace(): string {
    return this.activeStack().path;
  }

  get root(): string {
    return this.rootDir;
  }

  workspaces(): readonly HarnessWorkspaceSummary[] {
    return this.recent;
  }

  state(): HarnessState {
    const stack = this.activeStack();
    return {
      apiVersion: 1,
      product: 'hadamard-harness',
      workspace: stack.path,
      model: stack.defaultModel,
      provider: stack.provider,
      permissionMode: stack.permissionMode,
      tasks: stack.service.listTasks(),
      models: stack.models,
      defaultModel: stack.defaultModel,
      workspaces: [...this.recent],
    };
  }

  async openWorkspace(input: string, options: { create?: boolean } = {}): Promise<HarnessState> {
    const workspacePath = await this.resolveWorkspacePath(input, options.create !== false);
    const key = workspaceKey(workspacePath);
    let stack = this.openStacks.get(key);
    if (!stack) {
      let pending = this.stacks.get(key);
      if (!pending) {
        pending = this.createStack(workspacePath, key, input);
        this.stacks.set(key, pending);
        pending.catch(() => this.stacks.delete(key));
      }
      stack = await pending;
      this.openStacks.set(key, stack);
    }
    this.activeKey = key;
    this.touchRecent(stack);
    await this.saveRecent().catch(() => undefined);
    return this.state();
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.stacks.values()]);
    await this.saveRecent().catch(() => undefined);
    for (const stack of [...this.openStacks.values()].reverse()) {
      await stack.service.close().catch(() => undefined);
      await stack.engine.close().catch(() => undefined);
      stack.storage.close();
    }
    this.openStacks.clear();
    this.stacks.clear();
  }

  private activeStack(): WorkspaceStack {
    const stack = this.openStacks.get(this.activeKey);
    if (!stack) throw new Error('No Harness workspace is open.');
    return stack;
  }

  private async createStack(workspacePath: string, key: string, legacyInput?: string): Promise<WorkspaceStack> {
    const dataDir = path.join(this.rootDir, 'workspaces', createHash('sha1').update(key).digest('hex').slice(0, 16));
    const artifactsDir = path.join(dataDir, 'artifacts');
    await mkdir(dataDir, { recursive: true });
    try {
      await migrateLegacyWorkspaceData(this.rootDir, workspacePath, dataDir, legacyInput);
    } catch (error) {
      throw new Error('Legacy workspace data migration failed: ' + (error instanceof Error ? error.message : String(error)));
    }
    const storage = await HarnessStorage.open({ filePath: path.join(dataDir, 'harness.sqlite') });
    const journal = new HarnessFileJournal({ workspace: workspacePath, storageRoot: path.join(dataDir, 'checkpoints') });
    let engine: HarnessEngine;
    try {
      engine = await createHarnessEngine({
        workspace: workspacePath,
        storage,
        journal,
        artifactsDir,
        ...(this.options.provider ? { provider: this.options.provider } : {}),
        ...(this.options.providerModel ? { providerModel: this.options.providerModel } : {}),
        ...(this.options.providerModels ? { providerModels: this.options.providerModels } : {}),
      });
    } catch (error) {
      storage.close();
      throw error;
    }
    const service = new HarnessTaskService({
      storage,
      engine,
      journal,
      workspace: workspacePath,
      artifactsDir,
      ...(this.options.permissionMode ? { defaultPermissionMode: this.options.permissionMode } : {}),
    });
    await service.recover();
    return {
      path: workspacePath,
      storage,
      journal,
      engine,
      service,
      models: engine.models,
      defaultModel: engine.defaultModel,
      provider: engine.providerLabel,
      permissionMode: this.options.permissionMode ?? 'default',
    };
  }

  private async resolveWorkspacePath(input: string, create: boolean): Promise<string> {
    const trimmed = expandWorkspaceInput(input);
    if (!trimmed) throw new Error('A workspace directory is required.');
    const absolute = path.resolve(trimmed);
    try {
      const info = await stat(absolute);
      if (!info.isDirectory()) throw new Error('The selected workspace path is not a directory: ' + absolute);
      return await realpathPortable(absolute);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (!create) throw new Error('Workspace directory does not exist: ' + absolute);
      await mkdir(absolute, { recursive: true });
      return await realpathPortable(absolute);
    }
  }

  private touchRecent(stack: WorkspaceStack): void {
    const entry: HarnessWorkspaceSummary = {
      path: stack.path,
      name: path.basename(stack.path) || stack.path,
      lastOpenedAt: new Date().toISOString(),
    };
    const key = workspaceKey(stack.path);
    this.recent = [entry, ...this.recent.filter(item => workspaceKey(item.path) !== key)].slice(0, RECENT_LIMIT);
  }

  private async loadRecent(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(path.join(this.rootDir, RECENT_FILE), 'utf8')) as unknown;
      if (!Array.isArray(raw)) return;
      const seen = new Set<string>();
      const entries: HarnessWorkspaceSummary[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const record = item as Record<string, unknown>;
        if (typeof record.path !== 'string' || !record.path.trim()) continue;
        const resolved = path.resolve(record.path);
        const key = workspaceKey(resolved);
        if (seen.has(key)) continue;
        seen.add(key);
        entries.push({
          path: resolved,
          name: typeof record.name === 'string' && record.name.trim() ? record.name : (path.basename(resolved) || resolved),
          lastOpenedAt: typeof record.lastOpenedAt === 'string' ? record.lastOpenedAt : new Date().toISOString(),
        });
      }
      this.recent = entries.slice(0, RECENT_LIMIT);
    } catch {
      /* missing or corrupt recent list is not fatal */
    }
  }

  private async saveRecent(): Promise<void> {
    const target = path.join(this.rootDir, RECENT_FILE);
    const temporary = target + '.' + process.pid + '.tmp';
    await writeFile(temporary, JSON.stringify(this.recent, null, 2), 'utf8');
    await rename(temporary, target);
  }
}

function workspaceKey(workspacePath: string): string {
  const resolved = path.resolve(workspacePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function expandWorkspaceInput(input: string): string {
  let value = String(input ?? '').trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1).trim();
  }
  if (value === '~') return os.homedir();
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(os.homedir(), value.slice(2));
  return value;
}

/** Migrate the pre-workspace-manager single-workspace data directory (0.1 layout). */
async function migrateLegacyWorkspaceData(rootDir: string, workspacePath: string, dataDir: string, legacyInput?: string): Promise<void> {
  const target = path.join(dataDir, 'harness.sqlite');
  try {
    const info = await stat(target);
    if (info.isFile()) return;
  } catch { /* no new database yet */ }
  const aliases = new Set([
    path.resolve(workspacePath),
    ...(legacyInput ? [path.resolve(expandWorkspaceInput(legacyInput))] : []),
  ]);
  const legacyKeys = [...aliases].flatMap(alias => [
    createHash('sha1').update(alias).digest('hex').slice(0, 12),
    createHash('sha1').update(workspaceKey(alias)).digest('hex').slice(0, 12),
  ]);
  let migrationError: unknown;
  for (const legacyKey of new Set(legacyKeys)) {
    const legacyDir = path.join(rootDir, legacyKey);
    const legacyFile = path.join(legacyDir, 'harness.sqlite');
    let legacyDatabase;
    try {
      legacyDatabase = await stat(legacyFile);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      migrationError = error;
      continue;
    }
    if (!legacyDatabase.isFile()) continue;
    try {
      await rm(target, { force: true });
      const legacy = await nodeSqliteDriverFactory.open(legacyFile);
      try {
        legacy.exec("VACUUM INTO '" + target.replace(/'/gu, "''") + "'");
      } finally {
        legacy.close();
      }
      const entries = await readdir(legacyDir);
      for (const entry of entries) {
        if (entry === 'harness.sqlite' || entry === 'harness.sqlite-wal' || entry === 'harness.sqlite-shm') continue;
        await cp(path.join(legacyDir, entry), path.join(dataDir, entry), { recursive: true, force: true });
      }
      return;
    } catch (error) {
      migrationError = error;
    }
  }
  if (migrationError) throw migrationError;
}

async function realpathPortable(target: string): Promise<string> {
  try {
    const { realpath } = await import('node:fs/promises');
    return await realpath(target);
  } catch {
    return path.resolve(target);
  }
}
