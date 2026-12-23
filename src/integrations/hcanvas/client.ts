import path from 'node:path';
import { readLivePeers, type IntegrationPeerManifest } from '../peers.js';
import type { HcanvasReferenceV1, HcanvasSnapshotRequestV1 } from './references.js';

export class HcanvasIntegrationUnavailableError extends Error {
  constructor(message = 'Hcanvas is not running. Open Hcanvas, then retry.') {
    super(message);
    this.name = 'HcanvasIntegrationUnavailableError';
  }
}

export class HcanvasIntegrationError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly hint?: string;
  constructor(message: string, status: number, code?: string, hint?: string) {
    super(message);
    this.name = 'HcanvasIntegrationError';
    this.status = status;
    this.code = code;
    this.hint = hint;
  }
}

export interface HcanvasContext {
  ok: boolean;
  workspace: string;
  active: { docId?: string; pageId?: string; blockIds: string[] };
  selection?: unknown;
  target?: unknown;
  prompt?: string;
  updatedAt: string | null;
}

export class HcanvasIntegrationClient {
  constructor(readonly peer: IntegrationPeerManifest) {}

  private url(pathname: string): URL {
    return new URL(pathname, this.peer.url);
  }

  async request<T>(pathname: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(this.url(pathname), {
        ...init,
        headers: {
          [this.peer.tokenHeader]: this.peer.token,
          'x-hcanvas-client': 'agent',
          'x-hcanvas-actor': 'hadamard-agent',
          ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: controller.signal,
      });
      const raw = await response.text();
      let payload: unknown = null;
      try { payload = raw ? JSON.parse(raw) : null; } catch { payload = null; }
      if (!response.ok) {
        const record = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload as Record<string, unknown> : {};
        throw new HcanvasIntegrationError(
          typeof record.error === 'string' ? record.error : 'Hcanvas request failed (' + response.status + ')',
          response.status,
          typeof record.code === 'string' ? record.code : undefined,
          typeof record.hint === 'string' ? record.hint : undefined,
        );
      }
      return payload as T;
    } finally {
      clearTimeout(timer);
    }
  }

  hasCapability(capability: string): boolean { return this.peer.capabilities?.includes(capability) === true; }
  snapshot(input: HcanvasSnapshotRequestV1): Promise<{ ok: true; reference: HcanvasReferenceV1 }> {
    return this.request('api/integration/v1/snapshot', { method: 'POST', body: JSON.stringify(input) });
  }
  context(): Promise<HcanvasContext> { return this.request<HcanvasContext>('api/integration/v1/context'); }
  listDocuments(): Promise<{ ok: boolean; docs: unknown[] }> { return this.request('api/docs'); }
  readDocument(docId: string): Promise<{ ok: boolean; doc: unknown }> { return this.request('api/docs/' + encodeURIComponent(docId)); }
  search(query: string, kind: string, limit: number): Promise<unknown> {
    const url = 'api/content/search?q=' + encodeURIComponent(query) + '&kind=' + encodeURIComponent(kind) + '&limit=' + String(limit);
    return this.request(url);
  }
  apply(docId: string, body: Record<string, unknown>): Promise<unknown> {
    return this.request('api/docs/' + encodeURIComponent(docId) + '/apply', { method: 'POST', body: JSON.stringify(body) }, 30_000);
  }
}

export function selectHcanvasPeer(peers: IntegrationPeerManifest[], preferredWorkspace?: string): IntegrationPeerManifest | null {
  if (!peers.length) return null;
  if (!preferredWorkspace) return peers[0] ?? null;
  const preferred = path.resolve(preferredWorkspace);
  return peers.find(peer => {
    const workspace = path.resolve(peer.workspace);
    return workspace === preferred
      || workspace === path.join(preferred, '.hcanvas')
      || path.dirname(workspace) === preferred;
  }) ?? peers[0] ?? null;
}

export async function liveHcanvasClient(preferredWorkspace?: string): Promise<HcanvasIntegrationClient> {
  const peers = await readLivePeers('hcanvas');
  const peer = selectHcanvasPeer(peers, preferredWorkspace);
  if (!peer) throw new HcanvasIntegrationUnavailableError();
  return new HcanvasIntegrationClient(peer);
}

export async function hcanvasIntegrationStatus(preferredWorkspace?: string): Promise<{
  connected: boolean;
  peer: IntegrationPeerManifest | null;
  capabilities: string[];
}> {
  const peers = await readLivePeers('hcanvas', { removeWhenDead: true });
  const peer = selectHcanvasPeer(peers, preferredWorkspace);
  return { connected: Boolean(peer), peer, capabilities: peer?.capabilities ?? [] };
}
