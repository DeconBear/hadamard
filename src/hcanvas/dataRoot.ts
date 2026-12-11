import { readFileSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { isHcanvasAppearance, type HcanvasAppearance } from './appearance.js';

export type HcanvasLanguage = 'en' | 'zh';
export type HcanvasRuntimeKind = 'python' | 'octave' | 'cpp';
export type HcanvasUpdateChannel = 'stable' | 'preview';

export interface HcanvasRuntimeSettings {
  /** Absolute path or executable name; empty means auto-detect from PATH. */
  python?: string;
  octave?: string;
  cpp?: string;
}

export interface HcanvasNotebookSettings {
  defaultKernel?: string;
  outputCacheBytes?: number;
  /** Include execution outputs and images in standalone HTML exports. */
  htmlExportIncludeOutputs?: boolean;
}

export interface HcanvasUpdateSettings {
  autoCheck?: boolean;
  autoDownload?: boolean;
  channel?: HcanvasUpdateChannel;
}

export interface HcanvasAgentWindowSettings {
  bounds?: { x: number; y: number; width: number; height: number };
  alwaysOnTop?: boolean;
}
export interface HcanvasAgentProviderSettings {
  providerId?: string;
  baseUrl?: string;
  model?: string;
  secretRef?: string;
}

export interface HcanvasSettings {
  dataRoot?: string;
  language?: HcanvasLanguage;
  appearance?: HcanvasAppearance;
  runtimes?: HcanvasRuntimeSettings;
  notebook?: HcanvasNotebookSettings;
  updates?: HcanvasUpdateSettings;
  agentWindow?: HcanvasAgentWindowSettings;
  agentProvider?: HcanvasAgentProviderSettings;
}

/** Stable per-user config location; deliberately outside the install directory. */
export function hcanvasConfigDir(): string {
  if (process.env.HCANVAS_CONFIG_HOME) return path.resolve(process.env.HCANVAS_CONFIG_HOME);
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Hadamard Canvas');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Hadamard Canvas');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'hcanvas');
}

export function hcanvasSettingsPath(): string {
  return path.join(hcanvasConfigDir(), 'hcanvas-settings.json');
}

export function readHcanvasSettingsSync(): HcanvasSettings {
  try {
    const parsed = JSON.parse(readFileSync(hcanvasSettingsPath(), 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as HcanvasSettings : {};
  } catch {
    return {};
  }
}

export async function readHcanvasSettings(): Promise<HcanvasSettings> {
  try {
    const parsed = JSON.parse(await readFile(hcanvasSettingsPath(), 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as HcanvasSettings : {};
  } catch {
    return {};
  }
}

function normalizeSettingsString(value: unknown, max = 4096): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : '';
}

function normalizeRuntimeSettings(input: unknown, current: HcanvasRuntimeSettings | undefined): HcanvasRuntimeSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return current ?? {};
  const box = input as Record<string, unknown>;
  const next: HcanvasRuntimeSettings = { ...(current ?? {}) };
  for (const kind of ['python', 'octave', 'cpp'] as const) {
    if (!(kind in box)) continue;
    const value = normalizeSettingsString(box[kind]);
    if (value === undefined) continue;
    if (value) next[kind] = value; else delete next[kind];
  }
  return next;
}

function normalizeNotebookSettings(input: unknown, current: HcanvasNotebookSettings | undefined): HcanvasNotebookSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return current ?? {};
  const box = input as Record<string, unknown>;
  const next: HcanvasNotebookSettings = { ...(current ?? {}) };
  if ('defaultKernel' in box) {
    const value = normalizeSettingsString(box.defaultKernel, 200);
    if (value) next.defaultKernel = value; else delete next.defaultKernel;
  }
  if ('outputCacheBytes' in box) {
    const value = box.outputCacheBytes;
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) next.outputCacheBytes = Math.floor(value);
    else if (value === null) delete next.outputCacheBytes;
  }
  if (typeof box.htmlExportIncludeOutputs === 'boolean') next.htmlExportIncludeOutputs = box.htmlExportIncludeOutputs;
  return next;
}

function normalizeUpdateSettings(input: unknown, current: HcanvasUpdateSettings | undefined): HcanvasUpdateSettings {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return current ?? {};
  const box = input as Record<string, unknown>;
  const next: HcanvasUpdateSettings = { ...(current ?? {}) };
  if (typeof box.autoCheck === 'boolean') next.autoCheck = box.autoCheck;
  if (typeof box.autoDownload === 'boolean') next.autoDownload = box.autoDownload;
  if (box.channel === 'stable' || box.channel === 'preview') next.channel = box.channel;
  return next;
}
function normalizeAgentWindowSettings(input: unknown, current: HcanvasSettings['agentWindow']): HcanvasSettings['agentWindow'] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return current ?? {};
  const box = input as Record<string, unknown>;
  const next: HcanvasSettings['agentWindow'] = { ...(current ?? {}) };
  if (typeof box.alwaysOnTop === 'boolean') next.alwaysOnTop = box.alwaysOnTop;
  if (box.bounds && typeof box.bounds === 'object' && !Array.isArray(box.bounds)) {
    const bounds = box.bounds as Record<string, unknown>;
    const values = Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, Number(bounds[key])]));
    if (Object.values(values).every(Number.isFinite)) {
      next.bounds = {
        x: Math.round(values.x!), y: Math.round(values.y!),
        width: Math.max(360, Math.min(10000, Math.round(values.width!))),
        height: Math.max(320, Math.min(10000, Math.round(values.height!))),
      };
    }
  }
  return next;
}
function normalizeAgentProviderSettings(input: unknown, current: HcanvasSettings['agentProvider']): HcanvasSettings['agentProvider'] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return current ?? {};
  const box = input as Record<string, unknown>;
  const next: HcanvasSettings['agentProvider'] = { ...(current ?? {}) };
  const providerId = normalizeSettingsString(box.providerId, 80);
  if (providerId) next.providerId = providerId;
  const baseUrl = normalizeSettingsString(box.baseUrl, 2048);
  if (baseUrl) next.baseUrl = baseUrl.replace(/\/+$/u, '');
  const model = normalizeSettingsString(box.model, 200);
  if (model) next.model = model; else delete next.model;
  const secretRef = normalizeSettingsString(box.secretRef, 160);
  if (secretRef) next.secretRef = secretRef;
  return next;
}
/** Priority: explicit HCANVAS_HOME -> saved setting -> ~/.hcanvas. */
export function resolveDataRootSync(): string {
  if (process.env.HCANVAS_HOME) return path.resolve(process.env.HCANVAS_HOME);
  const configured = readHcanvasSettingsSync().dataRoot;
  if (typeof configured === 'string' && configured.trim()) return path.resolve(configured);
  return path.join(os.homedir(), '.hcanvas');
}

let settingsWriteQueue: Promise<unknown> = Promise.resolve();

async function renameWithRetry(from: string, to: string): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try { await rename(from, to); return true; } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') return false;
      await new Promise(resolve => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
  return false;
}

/** Merge a partial settings patch and persist atomically. Writes are serialized across windows. */
export function updateHcanvasSettings(patch: Partial<HcanvasSettings>): Promise<HcanvasSettings> {
  const run = settingsWriteQueue.then(() => applyHcanvasSettingsPatch(patch), () => applyHcanvasSettingsPatch(patch));
  settingsWriteQueue = run.then(() => undefined, () => undefined);
  return run;
}

async function applyHcanvasSettingsPatch(patch: Partial<HcanvasSettings>): Promise<HcanvasSettings> {
  const current = await readHcanvasSettings();
  const next: HcanvasSettings = { ...current };
  if ('dataRoot' in patch) {
    const value = normalizeSettingsString(patch.dataRoot);
    if (value) next.dataRoot = path.resolve(value); else delete next.dataRoot;
  }
  if (patch.language === 'zh' || patch.language === 'en') next.language = patch.language;
  if (isHcanvasAppearance(patch.appearance)) next.appearance = patch.appearance;
  if ('runtimes' in patch) next.runtimes = normalizeRuntimeSettings(patch.runtimes, current.runtimes);
  if ('notebook' in patch) next.notebook = normalizeNotebookSettings(patch.notebook, current.notebook);
  if ('updates' in patch) next.updates = normalizeUpdateSettings(patch.updates, current.updates);
  if ('agentWindow' in patch) next.agentWindow = normalizeAgentWindowSettings(patch.agentWindow, current.agentWindow);
  if ('agentProvider' in patch) next.agentProvider = normalizeAgentProviderSettings(patch.agentProvider, current.agentProvider);
  await mkdir(hcanvasConfigDir(), { recursive: true });
  const target = hcanvasSettingsPath();
  const payload = JSON.stringify(next, null, 2) + String.fromCharCode(10);
  const temporary = target + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
  await writeFile(temporary, payload, 'utf8');
  if (!(await renameWithRetry(temporary, target))) {
    await writeFile(target, payload, 'utf8');
    await rm(temporary, { force: true }).catch(() => undefined);
  }
  if (next.dataRoot) process.env.HCANVAS_HOME = next.dataRoot;
  return next;
}

export async function writeDataRootSetting(dataRoot: string): Promise<string> {
  const next = path.resolve(dataRoot);
  await updateHcanvasSettings({ dataRoot: next });
  return next;
}


export function readHcanvasLanguageSync(): HcanvasLanguage {
  return readHcanvasSettingsSync().language === 'zh' ? 'zh' : 'en';
}

export async function writeHcanvasLanguage(language: HcanvasLanguage): Promise<HcanvasLanguage> {
  const next: HcanvasLanguage = language === 'zh' ? 'zh' : 'en';
  await updateHcanvasSettings({ language: next });
  return next;
}
