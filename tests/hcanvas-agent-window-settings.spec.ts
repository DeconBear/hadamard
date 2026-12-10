import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readHcanvasSettings, updateHcanvasSettings } from '../src/hcanvas/dataRoot.js';

const temps: string[] = [];
const previous = process.env.HCANVAS_CONFIG_HOME;
afterEach(async () => {
  if (previous === undefined) delete process.env.HCANVAS_CONFIG_HOME;
  else process.env.HCANVAS_CONFIG_HOME = previous;
  await Promise.all(temps.splice(0).map(dir => rm(dir, { recursive: true, force: true })));
});

describe('Hcanvas Agent window settings', () => {
  it('persists and clamps independent window bounds and pin state', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'hcanvas-agent-window-settings-'));
    temps.push(dir);
    process.env.HCANVAS_CONFIG_HOME = dir;
    await updateHcanvasSettings({ agentWindow: { bounds: { x: 40, y: 60, width: 100, height: 200 }, alwaysOnTop: true } });
    const settings = await readHcanvasSettings();
    expect(settings.agentWindow?.alwaysOnTop).toBe(true);
    expect(settings.agentWindow?.bounds).toEqual({ x: 40, y: 60, width: 360, height: 320 });
    const raw = await readFile(path.join(dir, 'hcanvas-settings.json'), 'utf8');
    expect(raw).toContain('agentWindow');
  });
});
