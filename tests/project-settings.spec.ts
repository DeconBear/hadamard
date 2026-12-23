import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  DEFAULT_PROJECT_SETTINGS,
  appendProjectSettingsToPrompt,
  projectSettingsPath,
  readProjectSettings,
  writeProjectSettings,
} from '../src/hadamard/config/projectSettings.js';

describe('projectSettings', () => {
  let homeDir = '';
  let workDir = '';

  afterEach(async () => {
    if (homeDir) await rm(homeDir, { recursive: true, force: true }).catch(() => undefined);
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
    homeDir = '';
    workDir = '';
  });

  it('defaults to coding with empty prompts', async () => {
    homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-home-'));
    workDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-work-'));
    await expect(readProjectSettings(workDir, homeDir)).resolves.toEqual({
      ...DEFAULT_PROJECT_SETTINGS,
    });
  });

  it('persists workMode and customPrompt', async () => {
    homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-home-'));
    workDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-work-'));
    const saved = await writeProjectSettings(workDir, homeDir, {
      workMode: 'daily',
      customPrompt: 'Be brief',
    });
    expect(saved.workMode).toBe('daily');
    expect(saved.customPrompt).toBe('Be brief');
    expect(saved.updatedAt).toBeTruthy();

    const raw = JSON.parse(await readFile(projectSettingsPath(workDir, homeDir), 'utf8'));
    expect(raw.workMode).toBe('daily');
    await expect(readProjectSettings(workDir, homeDir)).resolves.toMatchObject({
      workMode: 'daily',
      customPrompt: 'Be brief',
    });
  });

  it('keeps CodeAct available and persists the project execution mode and backend settings', async () => {
    homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-home-'));
    workDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-work-'));

    await expect(readProjectSettings(workDir, homeDir)).resolves.toMatchObject({
      agentMode: 'react',
      codeAct: { enabled: true, backend: 'process', securityMode: 'trusted' },
    });

    const saved = await writeProjectSettings(workDir, homeDir, {
      agentMode: 'hybrid',
      codeAct: {
        enabled: true,
        backend: 'container',
        securityMode: 'enforce',
        executionTimeoutMs: 12_000,
        idleTimeoutMs: 45_000,
      },
    });

    expect(saved).toMatchObject({
      agentMode: 'hybrid',
      codeAct: {
        enabled: true,
        backend: 'container',
        securityMode: 'enforce',
        executionTimeoutMs: 12_000,
        idleTimeoutMs: 45_000,
      },
    });
  });

  it('normalizes legacy CodeAct opt-out values to the mode-driven behavior', async () => {
    homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-home-'));
    workDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-work-'));
    await mkdir(path.dirname(projectSettingsPath(workDir, homeDir)), { recursive: true });
    await writeFile(projectSettingsPath(workDir, homeDir), JSON.stringify({
      codeAct: { enabled: false, backend: 'process', securityMode: 'trusted' },
    }));

    await expect(readProjectSettings(workDir, homeDir)).resolves.toMatchObject({
      codeAct: { enabled: true },
    });
  });

  it('defaults project instructions to AGENTS.md and persists compatibility modes', async () => {
    homeDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-home-'));
    workDir = await mkdtemp(path.join(os.tmpdir(), 'hadamard-ps-work-'));
    await expect(readProjectSettings(workDir, homeDir)).resolves.toMatchObject({
      context: { instructionMode: 'agents' },
    });

    const saved = await writeProjectSettings(workDir, homeDir, {
      context: { instructionMode: 'both' },
    });
    expect(saved.context.instructionMode).toBe('both');
    await expect(readProjectSettings(workDir, homeDir)).resolves.toMatchObject({
      context: { instructionMode: 'both' },
    });
  });

  it('appends custom instructions section', () => {
    const out = appendProjectSettingsToPrompt('BASE', {
      workMode: 'coding',
      customPrompt: '  Custom  ',
    });
    expect(out).toContain('BASE');
    expect(out).toContain('# Custom instructions');
    expect(out).toContain('Custom');
  });

  it('skips empty prompt sections', () => {
    expect(appendProjectSettingsToPrompt('BASE', DEFAULT_PROJECT_SETTINGS)).toBe('BASE');
  });









});
