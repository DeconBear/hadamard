/**
 * External-CLI delegation runner.
 *
 * A .md agent definition with `runtime:` set to an external CLI runtime id
 * (≠ 'hadamard') or a synthetic bridge:<name> subagent runs its Agent/Task
 * delegation on that CLI instead of the in-process Hadamard SDK. The run is a
 * one-shot bridge call: the task prompt becomes the user input, the definition
 * body becomes the system prompt, and the CLI's final text is the result.
 */
import type {
  ExternalAgentRunRequest,
  ExternalAgentRunResult,
  HadamardBridgePermissionMode,
  RuntimeProviderId,
} from '../../types.js';
import { createHadamardBridgeSdk } from '../parity/hadamardBridgeSdk.js';
import { detectBridgeProviders } from '../parity/bridgeProviders.js';

export function isExternalAgentRuntime(runtime: string | undefined): boolean {
  return Boolean(runtime?.trim()) && runtime !== 'hadamard';
}

const BRIDGE_PERMISSION_MODES: ReadonlySet<string> = new Set([
  'acceptEdits',
  'bypassPermissions',
  'default',
  'dontAsk',
  'plan',
]);

/** Headless delegation must never block on interactive approval. */
function bridgePermissionMode(definitionMode: string | undefined): HadamardBridgePermissionMode {
  return definitionMode && BRIDGE_PERMISSION_MODES.has(definitionMode)
    ? (definitionMode as HadamardBridgePermissionMode)
    : 'bypassPermissions';
}

export async function runExternalAgentOnce(
  request: ExternalAgentRunRequest,
): Promise<ExternalAgentRunResult> {
  const runtime = request.runtime.trim();
  const detected = await detectBridgeProviders({ skipVersionProbe: true }).catch(() => []);
  const entry = detected.find(candidate => candidate.id === runtime);
  if (!entry?.available) {
    throw new Error(
      `Agent "${request.agentName}" requires the "${runtime}" runtime, which is not installed `
      + 'or discovered on this machine. Install it, or set the agent runtime back to hadamard. '
      + 'No SDK fallback is attempted on purpose.',
    );
  }
  const authSource = request.authSource === 'apiKey' ? 'apiKey' : 'native';
  const client = await createHadamardBridgeSdk({
    directCli: true,
    directCliProvider: runtime as RuntimeProviderId,
    authSource,
    ...(authSource === 'apiKey'
      ? {
          ...(request.apiKey ? { apiKey: request.apiKey } : {}),
          ...(request.baseURL ? { baseURL: request.baseURL } : {}),
        }
      : {}),
    ...(request.credentialProvider ? { credentialProvider: request.credentialProvider } : {}),
    ...(request.trustProjectResources === true ? { trustProjectResources: true } : {}),
    ...(request.bridgeConfigName ? { profileName: request.bridgeConfigName } : {}),
    workDir: request.cwd,
    homeDir: request.homeDir,
  });
  try {
    const result = await client.run(request.prompt, {
      ...(request.systemPrompt?.trim() ? { systemPrompt: request.systemPrompt } : {}),
      permissionMode: bridgePermissionMode(request.permissionMode),
      ...(request.model?.trim() ? { model: request.model.trim() } : {}),
      ...(request.effort ? { effort: request.effort } : {}),
      ...(request.signal ? { signal: request.signal } : {}),
    });
    if (result.isError) {
      throw new Error(
        `External runtime "${runtime}" failed for agent "${request.agentName}": `
        + (result.stderr?.trim() || result.text || 'unknown error'),
      );
    }
    return {
      text: result.text,
      sessionId: result.sessionId || undefined,
      durationMs: result.durationMs,
      numTurns: result.numTurns,
    };
  } finally {
    await client.close().catch(() => undefined);
  }
}
