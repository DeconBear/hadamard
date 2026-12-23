import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startHcanvasServer, type HcServer } from '../src/hcanvas/server.js';
import { startHadamardGuiServer, type HadamardGuiServer } from '../src/hadamard/gui/hadamardGui.js';

let root = '';
let home = '';
let workspace = '';
let gui: HadamardGuiServer | null = null;
let hcanvas: HcServer | null = null;
let previousHome: string | undefined;
let previousIntegrationHome: string | undefined;
let previousTest: string | undefined;

async function toolsAvailable(): Promise<string[]> {
  const response = await fetch(gui!.url + 'api/state', { headers: { 'x-hadamard-token': gui!.token } });
  const state = await response.json() as { hcanvasTools?: string[] };
  return state.hcanvasTools || [];
}

async function waitForTools(predicate: (tools: string[]) => boolean, timeoutMs = 15_000): Promise<string[]> {
  const deadline = Date.now() + timeoutMs;
  let last: string[] = [];
  while (Date.now() < deadline) {
    last = await toolsAvailable();
    if (predicate(last)) return last;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  return last;
}

beforeAll(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'hd-interop-dynamic-'));
  home = path.join(root, 'home');
  workspace = path.join(root, 'workspace');
  previousHome = process.env.HADAMARD_HOME;
  previousIntegrationHome = process.env.HADAMARD_INTEGRATION_HOME;
  previousTest = process.env.HADAMARD_INTEGRATION_TEST;
  process.env.HADAMARD_HOME = home;
  process.env.HADAMARD_INTEGRATION_HOME = path.join(root, 'integration');
  process.env.HADAMARD_INTEGRATION_TEST = '1';
  await mkdir(home, { recursive: true });
  const configPath = path.join(home, 'settings.json');
  await writeFile(configPath, JSON.stringify({ env: { HADAMARD_PROVIDER: 'openai', HADAMARD_API_KEY: 'test', HADAMARD_BASE_URL: 'http://127.0.0.1:9', HADAMARD_MODEL: 'test' } }), 'utf8');
  gui = await startHadamardGuiServer({ workDir: workspace, homeDir: home, configPath, port: 0 });
});

afterAll(async () => {
  await hcanvas?.close().catch(() => undefined);
  await gui?.close().catch(() => undefined);
  if (previousHome === undefined) delete process.env.HADAMARD_HOME; else process.env.HADAMARD_HOME = previousHome;
  if (previousIntegrationHome === undefined) delete process.env.HADAMARD_INTEGRATION_HOME; else process.env.HADAMARD_INTEGRATION_HOME = previousIntegrationHome;
  if (previousTest === undefined) delete process.env.HADAMARD_INTEGRATION_TEST; else process.env.HADAMARD_INTEGRATION_TEST = previousTest;
  await rm(root, { recursive: true, force: true }).catch(() => undefined);
});

describe('dynamic Hcanvas connection', () => {
  it('adds and removes Hcanvas tools without restarting Hadamard', async () => {
    expect(await waitForTools(tools => tools.length === 0, 1000)).toEqual([]);
    hcanvas = await startHcanvasServer({ workspace, runtimeConfigHome: path.join(root, 'config'), port: 0 });
    const connected = await waitForTools(tools => tools.includes('hcanvas_apply'));
    expect(connected).toEqual(expect.arrayContaining(['hcanvas_context', 'hcanvas_list', 'hcanvas_read', 'hcanvas_search', 'hcanvas_apply']));
    await hcanvas.close();
    hcanvas = null;
    const disconnected = await waitForTools(tools => tools.length === 0);
    expect(disconnected).toEqual([]);
  });
});
