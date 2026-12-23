import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import WebSocket from 'ws';

import { createRelayToken } from '../relay/relayServer.js';

export interface DeviceRelayConfig {
  url: string;
  secret: string;
  verifiedAt: string;
}

export interface DeviceRelayPublicStatus {
  configured: boolean;
  url: string;
  keyConfigured: boolean;
  verifiedAt?: string;
  setupPrompt: string;
}

export const DEVICE_RELAY_SETUP_PROMPT = [
  'Help me configure a self-hosted Hadamard relay on this machine so my phone can reach this computer from outside the LAN.',
  'Use the relay from this repo: start it with `HADAMARD_RELAY_SECRET=<at-least-32-byte-secret>` and run `node bin/hadamard-relay.js --host 0.0.0.0 --port 21117 --allow-public` (or put it behind a TLS reverse proxy and use wss://).',
  'Verify `GET /health` returns `{"ok":true,"protocol":"hadamard-relay-v1"}` and that WebSocket endpoint `/v1/relay` is reachable.',
  'Keep the secret safe, then tell me the relay WebSocket address (ws:// or wss://, path /v1/relay) and the secret so I can paste them into Settings → Devices → Relay.',
].join('\n');

export function normalizeDeviceRelayUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Relay server address is required.');
  let value = raw.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//iu.test(value)) value = `wss://${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Relay server address is not a valid URL.');
  }
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error('Relay server address must use ws:// or wss://.');
  }
  if (!url.pathname || url.pathname === '/') url.pathname = '/v1/relay';
  url.search = '';
  url.hash = '';
  return url.toString();
}

export function validateDeviceRelaySecret(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Relay key is required.');
  const secret = raw.trim();
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw new Error('Relay key must contain at least 32 bytes.');
  }
  return secret;
}

export function relayConfigPath(rootDirectory: string): string {
  return path.join(rootDirectory, 'relay.json');
}

export async function readDeviceRelayConfig(rootDirectory: string): Promise<DeviceRelayConfig | null> {
  try {
    const parsed = JSON.parse(await readFile(relayConfigPath(rootDirectory), 'utf8')) as Record<string, unknown>;
    if (typeof parsed.url !== 'string' || typeof parsed.secret !== 'string') return null;
    return {
      url: normalizeDeviceRelayUrl(parsed.url),
      secret: parsed.secret,
      verifiedAt: typeof parsed.verifiedAt === 'string' ? parsed.verifiedAt : '',
    };
  } catch {
    return null;
  }
}

export async function saveDeviceRelayConfig(
  rootDirectory: string,
  input: { url: string; secret: string },
): Promise<DeviceRelayConfig> {
  const url = normalizeDeviceRelayUrl(input.url);
  const secret = validateDeviceRelaySecret(input.secret);
  const config: DeviceRelayConfig = { url, secret, verifiedAt: new Date().toISOString() };
  await mkdir(rootDirectory, { recursive: true });
  await writeFile(relayConfigPath(rootDirectory), JSON.stringify(config, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  return config;
}

export function publicDeviceRelayStatus(config: DeviceRelayConfig | null): DeviceRelayPublicStatus {
  return {
    configured: Boolean(config),
    url: config?.url ?? '',
    keyConfigured: Boolean(config?.secret),
    ...(config?.verifiedAt ? { verifiedAt: config.verifiedAt } : {}),
    setupPrompt: DEVICE_RELAY_SETUP_PROMPT,
  };
}

/** Connect once with a signed probe token and wait for relay/ready. */
export async function verifyDeviceRelayServer(urlInput: unknown, secretInput: unknown): Promise<{ url: string; secret: string }> {
  const url = normalizeDeviceRelayUrl(urlInput);
  const secret = validateDeviceRelaySecret(secretInput);
  const target = new URL(url);
  const deviceId = `probe-${randomBytes(4).toString('hex')}`;
  const roomId = `probe-${randomBytes(4).toString('hex')}`;
  const expires = Date.now() + 60_000;
  target.searchParams.set('deviceId', deviceId);
  target.searchParams.set('roomId', roomId);
  target.searchParams.set('expires', String(expires));
  target.searchParams.set('token', createRelayToken(secret, { deviceId, roomId, expires }));
  await new Promise<void>((resolve, reject) => {
    const socket = new WebSocket(target.toString(), { perMessageDeflate: false });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.close(1000, 'Verified'); } catch { /* ignore */ }
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => finish(new Error('Relay server did not respond in time.')), 5_000);
    socket.on('message', (data) => {
      try {
        const frame = JSON.parse(String(data)) as { type?: string; message?: string };
        if (frame.type === 'relay/ready') finish();
        else if (frame.type === 'relay/error') finish(new Error(frame.message || 'Relay server rejected the probe.'));
      } catch { /* ignore malformed frame */ }
    });
    socket.once('error', (error) => finish(new Error(`Could not reach relay server: ${error instanceof Error ? error.message : String(error)}`)));
    socket.once('close', (code) => {
      if (!settled) finish(new Error(code === 1008 ? 'Relay server rejected the key.' : 'Relay server closed the connection.'));
    });
  });
  return { url, secret };
}
