import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  desktopCliNoticeCopy,
  desktopCliPaths,
  markDesktopCliNoticeSeen,
  mergeUserPathEntry,
  provisionDesktopCli,
  readDesktopCliState,
  removeUserPathEntry,
  unprovisionDesktopCli,
  type DesktopCliOptions,
} from '../src/hcanvas/desktopCli.js';

const describeWindows = process.platform === 'win32' ? describe : describe.skip;

let temp = '';
let appPath = '';
let homeDir = '';
let configDir = '';
let pathCalls: Array<{ cliDir: string; mode: string }> = [];

function skillContent(version: string, extra = ''): string {
  return '---\nname: hcanvas\ndescription: Desktop bundled skill ' + version + '.\n---\n\n# Hcanvas ' + version + '\n' + extra;
}

async function writeBundled(version: string, extra = ''): Promise<void> {
  await mkdir(path.join(appPath, 'bin'), { recursive: true });
  await mkdir(path.join(appPath, '.agents', 'skills', 'hcanvas'), { recursive: true });
  await writeFile(path.join(appPath, 'bin', 'hcanvas.js'), '// cli entry\n');
  await writeFile(path.join(appPath, 'bin', 'hcanvas-desktop.js'), '// desktop entry\n');
  await writeFile(path.join(appPath, '.agents', 'skills', 'hcanvas', 'SKILL.md'), skillContent(version, extra), 'utf8');
}

function options(overrides: Partial<DesktopCliOptions> = {}): DesktopCliOptions {
  return {
    appPath,
    executablePath: path.join(temp, 'Hadamard Canvas', 'HadamardCanvas.exe'),
    version: '1.0.0',
    platform: 'win32',
    homeDir,
    configDir,
    env: { APPDATA: path.join(temp, 'AppData', 'Roaming') },
    pathUpdater: async (cliDir, mode) => { pathCalls.push({ cliDir, mode }); return { updated: true }; },
    npmCli: null,
    now: new Date('2026-12-20T00:00:00.000Z'),
    ...overrides,
  };
}

beforeEach(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-desktop-cli-'));
  appPath = path.join(temp, 'app');
  homeDir = path.join(temp, 'home');
  configDir = path.join(temp, 'config');
  pathCalls = [];
  await writeBundled('1.0.0');
});
afterEach(async () => { await rm(temp, { recursive: true, force: true }); });

describe('desktop PATH helpers', () => {
  it('prepends cliDir, preserves order and removes case-insensitive duplicates', () => {
    const current = 'C:\\Tools;C:\\Users\\me\\AppData\\Roaming\\Hadamard Canvas\\CLI\\;C:\\Other;C:\\Tools';
    const merged = mergeUserPathEntry('C:\\Users\\me\\AppData\\Roaming\\Hadamard Canvas\\cli', current);
    expect(merged.changed).toBe(true);
    expect(merged.value).toBe('C:\\Users\\me\\AppData\\Roaming\\Hadamard Canvas\\cli;C:\\Tools;C:\\Other;C:\\Tools');
    expect(mergeUserPathEntry('C:\\Tools', 'C:\\Tools;C:\\Other').changed).toBe(false);
    expect(removeUserPathEntry('C:\\Tools', 'C:\\Tools;C:\\Other').value).toBe('C:\\Other');
  });
});

describeWindows('desktop-bundled CLI provisioning', () => {
  it('writes cmd + Git Bash wrappers and updates the user PATH', async () => {
    const result = await provisionDesktopCli(options());
    expect(result.ok).toBe(true);
    expect(result.pathUpdated).toBe(true);
    expect(pathCalls).toEqual([{ cliDir: path.join(configDir, 'cli'), mode: 'add' }]);
    expect(result.wrappers).toEqual(expect.arrayContaining(['hcanvas.cmd', 'hcanvas']));
    const cliDir = path.join(configDir, 'cli');
    const cmd = await readFile(path.join(cliDir, 'hcanvas.cmd'), 'utf8');
    expect(cmd).toContain('ELECTRON_RUN_AS_NODE=1');
    expect(cmd).toContain('HadamardCanvas.exe');
    expect(cmd).toContain(path.join(appPath, 'bin', 'hcanvas.js'));
    const sh = await readFile(path.join(cliDir, 'hcanvas'), 'utf8');
    expect(sh.startsWith('#!/bin/sh')).toBe(true);
    expect(sh).toContain('ELECTRON_RUN_AS_NODE=1');
    expect(await readFile(path.join(cliDir, 'hadamard-canvas.cmd'), 'utf8')).toContain('hcanvas.js');
  });

  it('syncs the bundled skill, preserves edits at the same version, backs up then updates on a version bump', async () => {
    const first = await provisionDesktopCli(options());
    expect(first.skill?.updated).toBe(true);
    const target = desktopCliPaths({ homeDir, configDir }).skillTarget;
    expect(await readFile(path.join(target, 'SKILL.md'), 'utf8')).toBe(skillContent('1.0.0'));
    const meta = JSON.parse(await readFile(path.join(target, '_hcanvas_meta.json'), 'utf8')) as Record<string, unknown>;
    expect(meta).toMatchObject({ managedBy: 'hcanvas-desktop', source: 'hcanvas-desktop', version: '1.0.0' });

    await writeFile(path.join(target, 'SKILL.md'), skillContent('1.0.0', '\nUser edit.\n'), 'utf8');
    const sameVersion = await provisionDesktopCli(options());
    expect(sameVersion.skill).toMatchObject({ updated: false, preserved: true });
    expect(await readFile(path.join(target, 'SKILL.md'), 'utf8')).toContain('User edit.');
    expect((await readdir(path.dirname(target))).filter(name => name.includes('.backup-'))).toHaveLength(0);

    await writeBundled('1.1.0', '\nNew bundled text.\n');
    const upgraded = await provisionDesktopCli(options({ version: '1.1.0', now: new Date('2026-12-21T00:00:00.000Z') }));
    expect(upgraded.skill?.updated).toBe(true);
    expect(upgraded.skill?.backedUp).toBeTruthy();
    expect(await readFile(path.join(target, 'SKILL.md'), 'utf8')).toContain('New bundled text.');
    expect(await readFile(path.join(upgraded.skill!.backedUp!, 'SKILL.md'), 'utf8')).toContain('User edit.');
    expect(JSON.parse(await readFile(path.join(target, '_hcanvas_meta.json'), 'utf8')).version).toBe('1.1.0');
  });

  it('detects an npm global CLI and keeps a one-time pending notice until acknowledged', async () => {
    const npmDir = path.join(temp, 'AppData', 'Roaming', 'npm', 'node_modules', 'hadamard-canvas');
    await mkdir(npmDir, { recursive: true });
    await writeFile(path.join(npmDir, 'package.json'), JSON.stringify({ name: 'hadamard-canvas', version: '0.1.29' }), 'utf8');
    const first = await provisionDesktopCli({ ...options(), npmCli: undefined });
    expect(first.npmCli?.version).toBe('0.1.29');
    expect(first.noticePending).toBe(true);
    expect(first.notice).toMatchObject({ pending: true, appVersion: '1.0.0', npmVersion: '0.1.29' });
    let state = await readDesktopCliState({ homeDir, configDir });
    expect(state?.notice?.pending).toBe(true);

    const second = await provisionDesktopCli({ ...options(), npmCli: undefined });
    expect(second.noticePending).toBe(true);
    expect((await readDesktopCliState({ homeDir, configDir }))?.notice?.pending).toBe(true);

    await markDesktopCliNoticeSeen({ homeDir, configDir }, new Date('2026-12-20T01:00:00.000Z'));
    state = await readDesktopCliState({ homeDir, configDir });
    expect(state?.notice?.pending).toBe(false);
    expect(state?.notice?.seenAt).toBe('2026-12-20T01:00:00.000Z');
    const third = await provisionDesktopCli({ ...options(), npmCli: undefined });
    expect(third.noticePending).toBe(false);
    expect(await readFile(path.join(temp, 'nope'), 'utf8').catch(() => null)).toBe(null);
  });

  it('does not create a notice when no npm CLI exists and renders localized notice copy', async () => {
    const result = await provisionDesktopCli(options());
    expect(result.noticePending).toBe(false);
    const zh = desktopCliNoticeCopy('zh', { appVersion: '1.0.0', npmVersion: '0.1.29', npmPath: 'x' });
    expect(zh.message).toContain('1.0.0');
    expect(zh.detail).toContain('0.1.29');
    expect(zh.detail).toContain('npm uninstall -g hadamard-canvas');
    const en = desktopCliNoticeCopy('en', { appVersion: '1.0.0', npmVersion: '0.1.29', npmPath: 'x' });
    expect(en.message.toLowerCase()).toContain('desktop app');
    expect(en.title.toLowerCase()).toContain('desktop bundled');
  });

  it('unprovisions wrappers and PATH but leaves the skill in place', async () => {
    await provisionDesktopCli(options());
    const cliDir = path.join(configDir, 'cli');
    expect((await readdir(cliDir)).length).toBeGreaterThan(0);
    pathCalls = [];
    const removed = await unprovisionDesktopCli(options());
    expect(removed.ok).toBe(true);
    expect(pathCalls).toEqual([{ cliDir, mode: 'remove' }]);
    expect(await readdir(cliDir).catch(() => null)).toBe(null);
    expect(await readFile(path.join(desktopCliPaths({ homeDir, configDir }).skillTarget, 'SKILL.md'), 'utf8')).toContain('Hcanvas 1.0.0');
  });

  it('skips non-Windows platforms without touching files or PATH', async () => {
    const result = await provisionDesktopCli(options({ platform: 'linux' }));
    expect(result).toMatchObject({ ok: true, skipped: true });
    expect(pathCalls).toEqual([]);
    expect(await readdir(configDir).catch(() => null)).toBe(null);
  });
});
