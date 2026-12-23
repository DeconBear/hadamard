import path from 'node:path';
import { readLivePeers, type IntegrationPeerManifest } from '../peers.js';
import type { HadamardComposerDraftRequestV1 } from './drafts.js';

export class HadamardIntegrationClient {
  constructor(readonly peer: IntegrationPeerManifest) {}
  hasCapability(capability: string): boolean { return this.peer.capabilities?.includes(capability) === true; }
  async request<T>(pathname: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(new URL(pathname, this.peer.url), {
      ...init,
      headers: {
        [this.peer.tokenHeader]: this.peer.token,
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    });
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const error = new Error(typeof payload.error === 'string' ? payload.error : `Hadamard request failed (${response.status}).`) as Error & { status?: number; code?: string };
      error.status = response.status;
      if (typeof payload.code === 'string') error.code = payload.code;
      throw error;
    }
    return payload as T;
  }
  sessions(): Promise<{ ok: true; activeSessionId: string; sessions: unknown[] }> {
    return this.request('api/integration/v1/sessions?limit=50');
  }
  draft(input: HadamardComposerDraftRequestV1): Promise<{ ok: true; draftId: string; sessionId: string }> {
    return this.request('api/integration/v1/composer/draft', { method: 'PUT', body: JSON.stringify(input) });
  }
}
export async function liveHadamardClient(preferredWorkspace?: string): Promise<HadamardIntegrationClient> {
  const peers = await readLivePeers('hadamard');
  const preferred = preferredWorkspace ? path.resolve(preferredWorkspace) : undefined;
  const peer = (preferred ? peers.find(candidate => {
    const workspace = path.resolve(candidate.workspace);
    return workspace === preferred || path.dirname(workspace) === preferred;
  }) : undefined) ?? peers[0];
  if (!peer) throw new Error('Hadamard is not running. Open Hadamard, then retry.');
  return new HadamardIntegrationClient(peer);
}
