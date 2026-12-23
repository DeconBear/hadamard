import type { HadamardAgentDefinition } from '../../types.js';
import { readBridgeConfigs, isManagedExternalCliRuntime, type PersistedBridgeConfig } from '../parity/bridgeConfigs.js';
import { detectBridgeProviders } from '../parity/bridgeProviders.js';

export interface BridgeRuntimeProbeEntry {
  runtime: string;
  available: boolean;
}

export interface BridgeAgentSubagentBuildResult {
  definitions: HadamardAgentDefinition[];
  configs: Map<string, PersistedBridgeConfig>;
}

/**
 * Build synthetic Agent/Task subagent definitions for bridge-managed external
 * CLI agents: saved execution=cli configs become bridge:<configName>; installed
 * runtimes without a CLI config become bridge:<runtime> (native auth).
 */
const DEFAULT_PROBE_TTL_MS = 5 * 60_000;
const availabilityCache = new Map<string, { at: number; entries: BridgeRuntimeProbeEntry[] }>();

export async function buildBridgeAgentSubagents(options: {
  homeDir?: string;
  runtimeProbe?: () => Promise<BridgeRuntimeProbeEntry[]>;
}): Promise<BridgeAgentSubagentBuildResult> {
  const cliConfigs = readBridgeConfigs(options.homeDir).configs.filter(config =>
    config.execution === 'cli' && isManagedExternalCliRuntime(config.runtime),
  );
  const definitions: HadamardAgentDefinition[] = [];
  const configs = new Map<string, PersistedBridgeConfig>();
  const seen = new Set<string>();
  const configuredRuntimes = new Set<string>();

  for (const config of cliConfigs) {
    const configName = config.name.trim();
    if (!configName) continue;
    const name = `bridge:${configName}`;
    if (seen.has(name)) continue;
    seen.add(name);
    configuredRuntimes.add(config.runtime);
    configs.set(name, config);
    const modelPart = config.model?.trim() ? `, model ${config.model.trim()}` : '';
    definitions.push({
      name,
      description: `External CLI agent "${configName}" (runtime ${config.runtime}${modelPart}) configured in bridge. Delegates one task to that agent and returns its final answer.`,
      runtime: config.runtime,
      ...(config.model?.trim() ? { model: config.model.trim() } : {}),
      subagent: true,
    });
  }

  let availability: BridgeRuntimeProbeEntry[] = [];
  try {
    if (options.runtimeProbe) {
      availability = await options.runtimeProbe();
    } else {
      // Availability only: never spawn `--version` probes during SDK creation,
      // and cache PATH results so settings saves / workspace switches stay fast.
      const cacheKey = options.homeDir ?? '';
      const cached = availabilityCache.get(cacheKey);
      if (cached && Date.now() - cached.at < DEFAULT_PROBE_TTL_MS) {
        availability = cached.entries;
      } else {
        const detected = await detectBridgeProviders({ skipVersionProbe: true });
        availability = detected.map(entry => ({ runtime: entry.id, available: entry.available }));
        availabilityCache.set(cacheKey, { at: Date.now(), entries: availability });
      }
    }
  } catch {
    availability = [];
  }

  for (const entry of availability) {
    if (!entry.available) continue;
    const runtime = entry.runtime.trim();
    if (!runtime || configuredRuntimes.has(runtime)) continue;
    if (!(new Set<string>([
      'claude', 'codewhale', 'pi', 'codex', 'reasonix', 'crush', 'cursor', 'dsh', 'mcode', 'opencode',
    ])).has(runtime)) continue;
    const name = `bridge:${runtime}`;
    if (seen.has(name)) continue;
    seen.add(name);
    definitions.push({
      name,
      description: `Detected local CLI agent (runtime ${runtime}, native CLI login) available through the bridge. Delegates one task to that agent and returns its final answer.`,
      runtime,
      subagent: true,
    });
  }

  return { definitions, configs };
}
