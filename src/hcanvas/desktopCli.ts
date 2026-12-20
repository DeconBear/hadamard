import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hcanvasConfigDir } from './dataRoot.js';

export const DESKTOP_CLI_STATE_SCHEMA = 1;
export const DESKTOP_CLI_STATE_FILE = 'desktop-cli-state.json';
export const HCANVAS_SKILL_META_FILE = '_hcanvas_meta.json';
const DESKTOP_CLI_DIR_NAME = 'cli';
const SKILL_NAME = 'hcanvas';

export interface NpmCliInfo {
  version?: string;
  path: string;
}

export interface DesktopCliNotice {
  pending: boolean;
  firstSeenAt: string;
  appVersion: string;
  npmVersion?: string;
  npmPath?: string;
  seenAt?: string;
}

export interface DesktopCliState {
  schema: number;
  lastProvisionedVersion?: string;
  lastProvisionedAt?: string;
  cliDir?: string;
  notice?: DesktopCliNotice;
}

export interface DesktopCliOptions {
  /** resources/app directory (app.getAppPath()). */
  appPath?: string;
  /** HadamardCanvas.exe (process.execPath). */
  executablePath?: string;
  version: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
  configDir?: string;
  env?: NodeJS.ProcessEnv;
  /** Override PATH management in tests. */
  pathUpdater?: (cliDir: string, mode: 'add' | 'remove') => Promise<{ updated: boolean }>;
  /** Override npm CLI detection in tests; undefined means detect normally. */
  npmCli?: NpmCliInfo | null;
  now?: Date;
}

export interface DesktopCliProvisionResult {
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  error?: string;
  cliDir?: string;
  wrappers?: string[];
  pathUpdated?: boolean;
  pathWarning?: string;
  skill?: {
    path: string;
    updated: boolean;
    version: string;
    backedUp?: string;
    preserved?: boolean;
  };
  skillWarning?: string;
  npmCli?: NpmCliInfo;
  noticePending?: boolean;
  notice?: DesktopCliNotice;
}

export interface DesktopCliUnprovisionResult {
  ok: boolean;
  skipped?: boolean;
  pathUpdated?: boolean;
  pathWarning?: string;
}

function defaultConfigDir(): string {
  try { return hcanvasConfigDir(); }
  catch { return path.join(os.homedir(), '.hcanvas'); }
}

interface ResolvedDesktopCliPaths {
  configDir: string;
  homeDir: string;
  cliDir: string;
  statePath: string;
  skillTarget: string;
}

export function desktopCliPaths(options: Pick<DesktopCliOptions, 'homeDir' | 'configDir'> = {}): ResolvedDesktopCliPaths {
  const configDir = path.resolve(options.configDir || defaultConfigDir());
  const homeDir = path.resolve(options.homeDir || os.homedir());
  return {
    configDir,
    homeDir,
    cliDir: path.join(configDir, DESKTOP_CLI_DIR_NAME),
    statePath: path.join(configDir, DESKTOP_CLI_STATE_FILE),
    skillTarget: path.join(homeDir, '.agents', 'skills', SKILL_NAME),
  };
}

function normalizePathToken(value: string): string {
  return value.trim().replace(/^"+|"+$/g, '').replace(/[\\/]+$/g, '').toLowerCase();
}

/** Put cliDir first in the Windows user PATH, removing case-insensitive duplicates. */
export function mergeUserPathEntry(cliDir: string, current: string | undefined): { value: string; changed: boolean } {
  const parts = (current || '').split(';').map(part => part.trim()).filter(Boolean);
  const wanted = normalizePathToken(cliDir);
  const seenWanted = new Set<string>();
  const rest: string[] = [];
  for (const part of parts) {
    const normalized = normalizePathToken(part);
    if (normalized === wanted) {
      if (seenWanted.has(normalized)) continue;
      seenWanted.add(normalized);
      continue;
    }
    rest.push(part);
  }
  const next = [cliDir.trim(), ...rest].join(';');
  return { value: next, changed: next !== (current || '') };
}

export function removeUserPathEntry(cliDir: string, current: string | undefined): { value: string; changed: boolean } {
  const parts = (current || '').split(';').map(part => part.trim()).filter(Boolean);
  const wanted = normalizePathToken(cliDir);
  const kept = parts.filter(part => normalizePathToken(part) !== wanted);
  const next = kept.join(';');
  return { value: next, changed: next !== (current || '') };
}

function quoteCmd(value: string): string {
  return '"' + value.replace(/%/g, '%%') + '"';
}

function quoteSh(value: string): string {
  return "'" + value.replace(/'/g, "'\\''") + "'";
}

function buildWrapperFiles(options: DesktopCliOptions): Array<{ name: string; content: string }> {
  const exe = options.executablePath || process.execPath;
  const appPath = options.appPath || process.cwd();
  const cliMain = path.join(appPath, 'bin', 'hcanvas.js');
  const desktopMain = path.join(appPath, 'bin', 'hcanvas-desktop.js');
  const cmdFor = (script: string): string => [
    '@echo off',
    'setlocal',
    'set "ELECTRON_RUN_AS_NODE=1"',
    quoteCmd(exe) + ' ' + quoteCmd(script) + ' %*',
    '',
  ].join('\r\n');
  const shFor = (script: string): string => '#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec ' + quoteSh(exe) + ' ' + quoteSh(script) + ' "$@"\n';
  return [
    { name: 'hcanvas.cmd', content: cmdFor(cliMain) },
    { name: 'hcanvas', content: shFor(cliMain) },
    { name: 'hadamard-canvas.cmd', content: cmdFor(cliMain) },
    { name: 'hadamard-canvas', content: shFor(cliMain) },
    { name: 'hcanvas-desktop.cmd', content: cmdFor(desktopMain) },
    { name: 'hcanvas-desktop', content: shFor(desktopMain) },
  ];
}

async function writeIfChanged(filePath: string, content: string): Promise<boolean> {
  try {
    const current = await readFile(filePath, 'utf8');
    if (current === content) return false;
  } catch { /* write below */ }
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, content, 'utf8');
  return true;
}

async function readStateFile(statePath: string): Promise<DesktopCliState | null> {
  try {
    const parsed = JSON.parse(await readFile(statePath, 'utf8')) as Partial<DesktopCliState>;
    if (!parsed || parsed.schema !== DESKTOP_CLI_STATE_SCHEMA) return null;
    return parsed as DesktopCliState;
  } catch { return null; }
}

export async function readDesktopCliState(options: Pick<DesktopCliOptions, 'homeDir' | 'configDir'> = {}): Promise<DesktopCliState | null> {
  return readStateFile(desktopCliPaths(options).statePath);
}

async function readJson(filePath: string): Promise<Record<string, unknown> | null> {
  try {
    const value = JSON.parse(await readFile(filePath, 'utf8')) as unknown;
    return value && typeof value === 'object' ? value as Record<string, unknown> : null;
  } catch { return null; }
}

async function detectNpmCli(env: NodeJS.ProcessEnv, homeDir: string): Promise<NpmCliInfo | null> {
  const candidates: string[] = [];
  if (env.APPDATA) candidates.push(path.join(env.APPDATA, 'npm', 'node_modules', 'hadamard-canvas', 'package.json'));
  if (env.npm_config_prefix) candidates.push(path.join(env.npm_config_prefix, 'node_modules', 'hadamard-canvas', 'package.json'));
  if (homeDir) candidates.push(path.join(homeDir, 'AppData', 'Roaming', 'npm', 'node_modules', 'hadamard-canvas', 'package.json'));
  for (const candidate of [...new Set(candidates)]) {
    if (!existsSync(candidate)) continue;
    const pkg = await readJson(candidate);
    if (!pkg) continue;
    const version = typeof pkg.version === 'string' ? pkg.version : undefined;
    return { ...(version ? { version } : {}), path: path.dirname(candidate) };
  }
  return null;
}

async function listRelativeFiles(root: string, relative = ''): Promise<string[]> {
  const result: string[] = [];
  let entries: import('node:fs').Dirent[] = [];
  try { entries = await readdir(path.join(root, relative), { withFileTypes: true }); } catch { return result; }
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    const child = relative ? path.join(relative, entry.name) : entry.name;
    if (entry.isDirectory()) result.push(...await listRelativeFiles(root, child));
    else result.push(child);
  }
  return result;
}

async function skillFingerprint(root: string): Promise<string | null> {
  if (!existsSync(root)) return null;
  const files = (await listRelativeFiles(root)).filter(file => path.basename(file) !== HCANVAS_SKILL_META_FILE).sort();
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.replace(/\\/g, '/')).update('\0');
    try { hash.update(await readFile(path.join(root, file))); } catch { return null; }
    hash.update('\0');
  }
  return hash.digest('hex');
}

function backupStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-');
}

async function chooseBackupDirectory(targetDir: string, date: Date): Promise<string> {
  const base = targetDir + '.backup-' + backupStamp(date);
  if (!existsSync(base)) return base;
  let index = 2;
  while (existsSync(base + '-' + index)) index += 1;
  return base + '-' + index;
}

async function syncBundledSkill(appPath: string, options: DesktopCliOptions, now: Date): Promise<DesktopCliProvisionResult['skill']> {
  const sourceDir = path.join(appPath, '.agents', 'skills', SKILL_NAME);
  const sourceSkill = path.join(sourceDir, 'SKILL.md');
  if (!existsSync(sourceSkill)) {
    throw new Error('Bundled Hcanvas Agent Skill is missing from the desktop package: ' + sourceSkill);
  }
  const { skillTarget } = desktopCliPaths(options);
  const sourceHash = await skillFingerprint(sourceDir);
  if (!sourceHash) throw new Error('Could not fingerprint the bundled Hcanvas Agent Skill.');
  const targetHash = await skillFingerprint(skillTarget);
  const metaFile = path.join(skillTarget, HCANVAS_SKILL_META_FILE);
  const previousMeta = await readJson(metaFile);
  const managedVersion = typeof previousMeta?.version === 'string' ? previousMeta.version : undefined;
  const managedBy = typeof previousMeta?.managedBy === 'string' ? previousMeta.managedBy : undefined;
  const nowIso = now.toISOString();
  const writeMeta = async (installedAt?: string): Promise<void> => {
    await writeFile(metaFile, JSON.stringify({
      schema: 1,
      managedBy: 'hcanvas-desktop',
      source: 'hcanvas-desktop',
      version: options.version,
      skillHash: sourceHash,
      ...(installedAt ? { installedAt } : {}),
      updatedAt: nowIso,
    }, null, 2) + '\n', 'utf8');
  };

  if (targetHash === sourceHash) {
    await writeMeta(typeof previousMeta?.installedAt === 'string' ? previousMeta.installedAt : nowIso);
    return { path: skillTarget, updated: false, version: options.version };
  }

  // Same app version: assume the user edited the managed skill. Preserve the edit
  // instead of overwriting it on every app launch.
  if (targetHash && managedBy === 'hcanvas-desktop' && managedVersion === options.version) {
    return { path: skillTarget, updated: false, version: options.version, preserved: true };
  }

  let backedUp: string | undefined;
  if (targetHash) {
    backedUp = await chooseBackupDirectory(skillTarget, now);
    await cp(skillTarget, backedUp, { recursive: true, force: true });
  }
  await mkdir(path.dirname(skillTarget), { recursive: true });
  await rm(skillTarget, { recursive: true, force: true });
  await cp(sourceDir, skillTarget, { recursive: true, force: true });
  await writeMeta(typeof previousMeta?.installedAt === 'string' ? previousMeta.installedAt : nowIso);
  return { path: skillTarget, updated: true, version: options.version, ...(backedUp ? { backedUp } : {}) };
}

const PATH_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "$dir = [IO.Path]::GetFullPath($env:HCANVAS_CLI_DIR).TrimEnd([IO.Path]::DirectorySeparatorChar).TrimEnd('/')",
  "$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
  "if ($null -eq $key) { $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('Environment') }",
  "$current = [string]$key.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "$kind = [Microsoft.Win32.RegistryValueKind]::ExpandString",
  "if ($key.GetValueNames() -contains 'Path') { $kind = $key.GetValueKind('Path') }",
  "$parts = @()",
  "if ($current) { $parts = @($current -split ';' | Where-Object { $_.Trim().Length -gt 0 }) }",
  "$norm = { param($v) $v.Trim().Trim('\"').TrimEnd([IO.Path]::DirectorySeparatorChar).TrimEnd('/').ToLowerInvariant() }",
  "$want = & $norm $dir",
  "$rest = @($parts | Where-Object { (& $norm $_) -ne $want })",
  "$mode = $env:HCANVAS_PATH_MODE",
  "if ($mode -eq 'remove') { $next = $rest -join ';' }",
  "else { $first = if ($parts.Count -gt 0) { & $norm $parts[0] } else { '' }; $dupes = @($parts | Where-Object { (& $norm $_) -eq $want }).Count; if ($first -eq $want -and $dupes -eq 1 -and $rest.Count -eq ($parts.Count - 1)) { $next = $current } else { $next = (@($dir) + $rest) -join ';' } }",
  "if ($next -eq $current) { $key.Close(); Write-Output 'unchanged'; exit 0 }",
  "$key.SetValue('Path', $next, $kind)",
  "$key.Close()",
  "try {",
  "  Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class HcanvasEnvBroadcast { [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult); }' -ErrorAction Stop",
  "  $result = [UIntPtr]::Zero",
  "  [void][HcanvasEnvBroadcast]::SendMessageTimeout([IntPtr]0xffff, 0x001a, [UIntPtr]::Zero, 'Environment', 3, 1000, [ref]$result)",
  "} catch { }",
  "Write-Output 'updated'",
].join('\n');

function runCommand(command: string, args: string[], env: NodeJS.ProcessEnv): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise(resolve => {
    const child = spawn(command, args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => { try { child.kill(); } catch { /* ignore */ } }, 30_000);
    child.stdout.on('data', chunk => { stdout += String(chunk); });
    child.stderr.on('data', chunk => { stderr += String(chunk); });
    child.once('error', error => { clearTimeout(timer); resolve({ code: -1, stdout, stderr: error.message }); });
    child.once('exit', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
}

async function defaultPathUpdater(cliDir: string, mode: 'add' | 'remove'): Promise<{ updated: boolean }> {
  if (process.platform !== 'win32') return { updated: false };
  const env = { ...process.env, HCANVAS_CLI_DIR: cliDir, HCANVAS_PATH_MODE: mode };
  const result = await runCommand('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PATH_SCRIPT], env);
  if (result.code !== 0) throw new Error((result.stderr || result.stdout).trim() || 'PowerShell PATH update failed');
  return { updated: result.stdout.trim() === 'updated' };
}

export function desktopCliNoticeCopy(language: 'en' | 'zh', input: Pick<DesktopCliNotice, 'appVersion' | 'npmVersion' | 'npmPath'>): { title: string; message: string; detail: string; button: string } {
  if (language === 'zh') {
    return {
      title: 'Hcanvas CLI 已切换为桌面内置版本',
      message: '从 Hcanvas ' + input.appVersion + ' 起，hcanvas CLI 随桌面端安装并优先使用。',
      detail: '已检测到你之前通过 npm 全局安装的 hadamard-canvas' + (input.npmVersion ? ' ' + input.npmVersion : '') + '。\n\n以后新开的终端会使用桌面内置 CLI；旧 npm 包没有被删除，如不再需要可运行 npm uninstall -g hadamard-canvas。\n\nHcanvas Agent Skill 也已同步到 ~/.agents/skills/hcanvas。',
      button: '知道了',
    };
  }
  return {
    title: 'Hcanvas CLI now uses the desktop bundled version',
    message: 'Starting with Hcanvas ' + input.appVersion + ', the hcanvas CLI ships with the desktop app and is preferred.',
    detail: 'An existing npm global hadamard-canvas' + (input.npmVersion ? ' ' + input.npmVersion : '') + ' was detected.\n\nNew terminals will prefer the desktop bundled CLI. The old npm package was not removed; run npm uninstall -g hadamard-canvas if you do not need it.\n\nThe Hcanvas Agent Skill was synced to ~/.agents/skills/hcanvas as well.',
    button: 'Got it',
  };
}

export async function provisionDesktopCli(options: DesktopCliOptions): Promise<DesktopCliProvisionResult> {
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return { ok: true, skipped: true, reason: 'Bundled desktop CLI provisioning is currently Windows-only.' };
  const appPath = path.resolve(options.appPath || process.cwd());
  const now = options.now || new Date();
  const { configDir, cliDir, statePath } = desktopCliPaths(options);
  const cliMain = path.join(appPath, 'bin', 'hcanvas.js');
  if (!existsSync(cliMain)) return { ok: false, error: 'Bundled CLI entry is missing from the desktop package: ' + cliMain };
  await mkdir(cliDir, { recursive: true });
  const changed: string[] = [];
  for (const file of buildWrapperFiles({ ...options, appPath })) {
    if (await writeIfChanged(path.join(cliDir, file.name), file.content)) changed.push(file.name);
  }
  let pathUpdated = false;
  let pathWarning: string | undefined;
  try {
    const update = await (options.pathUpdater || defaultPathUpdater)(cliDir, 'add');
    pathUpdated = update.updated;
  } catch (error) {
    pathWarning = error instanceof Error ? error.message : String(error);
  }
  let skill: DesktopCliProvisionResult['skill'];
  let skillWarning: string | undefined;
  try { skill = await syncBundledSkill(appPath, options, now); }
  catch (error) { skillWarning = error instanceof Error ? error.message : String(error); }

  const previousState = await readStateFile(statePath) || { schema: DESKTOP_CLI_STATE_SCHEMA };
  const npmCli = options.npmCli === null ? undefined : (options.npmCli ?? (await detectNpmCli(options.env || process.env, options.homeDir || os.homedir())) ?? undefined);
  if (!previousState.notice) {
    if (npmCli) {
      previousState.notice = {
        pending: true,
        firstSeenAt: now.toISOString(),
        appVersion: options.version,
        ...(npmCli.version ? { npmVersion: npmCli.version } : {}),
        npmPath: npmCli.path,
      };
    }
  }
  previousState.schema = DESKTOP_CLI_STATE_SCHEMA;
  previousState.lastProvisionedVersion = options.version;
  previousState.lastProvisionedAt = now.toISOString();
  previousState.cliDir = cliDir;
  await mkdir(configDir, { recursive: true });
  await writeFile(statePath, JSON.stringify(previousState, null, 2) + '\n', 'utf8');
  return {
    ok: true,
    cliDir,
    wrappers: changed,
    pathUpdated,
    ...(pathWarning ? { pathWarning } : {}),
    ...(skill ? { skill } : {}),
    ...(skillWarning ? { skillWarning } : {}),
    ...(npmCli ? { npmCli } : {}),
    noticePending: previousState.notice?.pending === true,
    ...(previousState.notice ? { notice: previousState.notice } : {}),
  };
}

export async function markDesktopCliNoticeSeen(options: Pick<DesktopCliOptions, 'homeDir' | 'configDir'>, now = new Date()): Promise<DesktopCliState | null> {
  const { statePath } = desktopCliPaths(options);
  const state = await readStateFile(statePath);
  if (!state?.notice) return state;
  state.notice = { ...state.notice, pending: false, seenAt: now.toISOString() };
  await mkdir(path.dirname(statePath), { recursive: true });
  await writeFile(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
  return state;
}

export async function unprovisionDesktopCli(options: DesktopCliOptions): Promise<DesktopCliUnprovisionResult> {
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return { ok: true, skipped: true };
  const { cliDir } = desktopCliPaths(options);
  try { await rm(cliDir, { recursive: true, force: true }); } catch { /* best effort */ }
  let pathUpdated = false;
  let pathWarning: string | undefined;
  try {
    const update = await (options.pathUpdater || defaultPathUpdater)(cliDir, 'remove');
    pathUpdated = update.updated;
  } catch (error) {
    pathWarning = error instanceof Error ? error.message : String(error);
  }
  return { ok: true, pathUpdated, ...(pathWarning ? { pathWarning } : {}) };
}
