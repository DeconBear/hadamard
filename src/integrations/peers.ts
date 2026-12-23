import { randomUUID } from 'node:crypto';
import { chmod, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const INTEGRATION_SCHEMA_VERSION = 1 as const;
export const INTEGRATION_API_VERSION = 1 as const;
export type IntegrationApp = 'hadamard' | 'hcanvas';

export interface IntegrationPeerManifest {
  schemaVersion: typeof INTEGRATION_SCHEMA_VERSION;
  app: IntegrationApp;
  appVersion: string;
  integrationApi: typeof INTEGRATION_API_VERSION;
  url: string;
  token: string;
  tokenHeader: string;
  workspace: string;
  pid: number;
  instanceId: string;
  startedAt: string;
  capabilities?: string[];
}

export function integrationRoot(): string {
  const configured = process.env.HADAMARD_INTEGRATION_HOME?.trim();
  if (configured) return path.resolve(configured);
  const home = process.env.HADAMARD_HOME?.trim() || path.join(os.homedir(), '.hadamard');
  return path.join(path.resolve(home), 'integration');
}

export function peerDirectory(): string {
  return path.join(integrationRoot(), 'peers');
}

export function peerPath(app: IntegrationApp, pid: number = process.pid, instanceId?: string): string {
  return path.join(peerDirectory(), app + '-' + pid + (instanceId ? '-' + instanceId : '') + '.json');
}

export function defaultTokenHeader(app: IntegrationApp): 'x-hadamard-token' | 'x-hcanvas-token' {
  return app === 'hadamard' ? 'x-hadamard-token' : 'x-hcanvas-token';
}

function integrationDisabled(): boolean {
  return process.env.HADAMARD_DISABLE_INTEGRATION === '1'
    || (process.env.VITEST === 'true' && process.env.HADAMARD_INTEGRATION_TEST !== '1');
}

function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  return trimmed.endsWith('/') ? trimmed : trimmed + '/';
}

function normalizeCapabilities(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const capabilities = [...new Set(value.filter((item): item is string => typeof item === 'string')
    .map(item => item.trim()).filter(Boolean).map(item => item.slice(0, 128)))].slice(0, 64);
  return capabilities.length ? capabilities : undefined;
}

function validatePeer(value: unknown): IntegrationPeerManifest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const peer = value as Partial<IntegrationPeerManifest>;
  if (peer.app !== 'hadamard' && peer.app !== 'hcanvas') return null;
  if (peer.schemaVersion !== INTEGRATION_SCHEMA_VERSION || peer.integrationApi !== INTEGRATION_API_VERSION) return null;
  if (typeof peer.appVersion !== 'string' || !peer.appVersion) return null;
  if (typeof peer.url !== 'string' || !/^http:\/\/(127\.0\.0\.1|localhost):\d+\//u.test(normalizeUrl(peer.url))) return null;
  if (typeof peer.token !== 'string' || peer.token.length < 16) return null;
  if (typeof peer.tokenHeader !== 'string' || !peer.tokenHeader) return null;
  if (typeof peer.workspace !== 'string' || !peer.workspace) return null;
  if (typeof peer.pid !== 'number' || !Number.isInteger(peer.pid) || peer.pid <= 0) return null;
  if (typeof peer.startedAt !== 'string' || !peer.startedAt) return null;
  return {
    schemaVersion: INTEGRATION_SCHEMA_VERSION,
    app: peer.app,
    appVersion: peer.appVersion,
    integrationApi: INTEGRATION_API_VERSION,
    url: normalizeUrl(peer.url),
    token: peer.token,
    tokenHeader: peer.tokenHeader,
    workspace: peer.workspace,
    pid: peer.pid,
    instanceId: typeof peer.instanceId === 'string' && peer.instanceId ? peer.instanceId : String(peer.pid),
    startedAt: peer.startedAt,
    ...(normalizeCapabilities(peer.capabilities) ? { capabilities: normalizeCapabilities(peer.capabilities) } : {}),
  };
}

export async function writePeerManifest(input: {
  app: IntegrationApp;
  appVersion: string;
  url: string;
  token: string;
  workspace: string;
  pid?: number;
  instanceId?: string;
  tokenHeader?: string;
  capabilities?: readonly string[];
}): Promise<IntegrationPeerManifest> {
  const manifest: IntegrationPeerManifest = {
    schemaVersion: INTEGRATION_SCHEMA_VERSION,
    app: input.app,
    appVersion: input.appVersion,
    integrationApi: INTEGRATION_API_VERSION,
    url: normalizeUrl(input.url),
    token: input.token,
    tokenHeader: input.tokenHeader || defaultTokenHeader(input.app),
    workspace: input.workspace,
    pid: input.pid ?? process.pid,
    instanceId: input.instanceId || randomUUID(),
    startedAt: new Date().toISOString(),
    ...(normalizeCapabilities(input.capabilities) ? { capabilities: normalizeCapabilities(input.capabilities) } : {}),
  };
  if (integrationDisabled()) return manifest;
  await mkdir(peerDirectory(), { recursive: true });
  const target = peerPath(input.app, manifest.pid, manifest.instanceId);
  const temporary = target + '.tmp';
  await writeFile(temporary, JSON.stringify(manifest, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  await rename(temporary, target);
  await chmod(target, 0o600).catch(() => undefined);
  return manifest;
}

export async function removePeerManifest(app: IntegrationApp, pid: number = process.pid, instanceId?: string): Promise<void> {
  if (instanceId) {
    await rm(peerPath(app, pid, instanceId), { force: true }).catch(() => undefined);
    return;
  }
  try {
    const files = await readdir(peerDirectory());
    await Promise.all(files
      .filter(file => (file === app + '-' + pid + '.json' || file.startsWith(app + '-' + pid + '-')) && file.endsWith('.json'))
      .map(file => rm(path.join(peerDirectory(), file), { force: true }).catch(() => undefined)));
  } catch {
    await rm(peerPath(app, pid), { force: true }).catch(() => undefined);
  }
}

export async function listPeerManifests(app: IntegrationApp): Promise<IntegrationPeerManifest[]> {
  if (integrationDisabled()) return [];
  let files: string[] = [];
  try {
    files = (await readdir(peerDirectory())).filter(file => file.startsWith(app + '-') && file.endsWith('.json'));
  } catch {
    return [];
  }
  const peers: IntegrationPeerManifest[] = [];
  for (const file of files) {
    try {
      const peer = validatePeer(JSON.parse(await readFile(path.join(peerDirectory(), file), 'utf8')));
      if (peer) peers.push(peer);
    } catch { /* ignore corrupt manifests */ }
  }
  return peers.sort((left, right) => right.startedAt.localeCompare(left.startedAt));
}

export async function readPeerManifest(app: IntegrationApp): Promise<IntegrationPeerManifest | null> {
  const peers = await listPeerManifests(app);
  return peers[0] ?? null;
}

function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

export async function probePeer(peer: IntegrationPeerManifest, timeoutMs = 1500): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(new URL('api/integration/v1/health', normalizeUrl(peer.url)), {
      headers: { [peer.tokenHeader]: peer.token },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    const payload = await response.json().catch(() => null) as { ok?: boolean; app?: string; integrationApi?: number } | null;
    return payload?.ok === true && payload.app === peer.app && payload.integrationApi === INTEGRATION_API_VERSION;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Read peers, discard dead ones, and return every healthy instance newest-first. */
export async function readLivePeers(app: IntegrationApp, options: { removeWhenDead?: boolean; timeoutMs?: number } = {}): Promise<IntegrationPeerManifest[]> {
  const peers = await listPeerManifests(app);
  const live: IntegrationPeerManifest[] = [];
  for (const peer of peers) {
    if (!processAlive(peer.pid)) {
      if (options.removeWhenDead !== false) await removePeerManifest(app, peer.pid);
      continue;
    }
    if (await probePeer(peer, options.timeoutMs)) live.push(peer);
  }
  return live;
}

export async function readLivePeer(app: IntegrationApp, options: { removeWhenDead?: boolean; timeoutMs?: number } = {}): Promise<IntegrationPeerManifest | null> {
  return (await readLivePeers(app, options))[0] ?? null;
}

export async function readAnyLivePeer(app: IntegrationApp): Promise<IntegrationPeerManifest | null> {
  return await readLivePeer(app);
}
