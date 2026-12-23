import type { BridgeProviderDetection } from '../../types.js';
import { detectBridgeProviders } from './bridgeProviders.js';

let detectionCache: Promise<BridgeProviderDetection[]> | undefined;

/** Shared startup/picker discovery. Refresh explicitly after installing or removing an Agent. */
export function detectBridgeProvidersCached(
  options: { probeTimeoutMs?: number; refresh?: boolean } = {},
): Promise<BridgeProviderDetection[]> {
  if (options.refresh || !detectionCache) {
    const pending = detectBridgeProviders(options);
    detectionCache = pending;
    void pending.catch(() => {
      if (detectionCache === pending) detectionCache = undefined;
    });
  }
  return detectionCache;
}

/** Test-only cache reset; production callers use refresh instead. */
export function _clearBridgeProviderDetectionCache(): void {
  detectionCache = undefined;
}
