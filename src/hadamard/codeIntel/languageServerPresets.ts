import { probeLanguageServerCommand } from './languageServerRegistry.js';
import type { LanguageServerDefinition } from './types.js';

/**
 * Well-known language servers, activated automatically when their command is
 * found on PATH. Explicit `languageServers` entries always win over presets.
 */
export const LANGUAGE_SERVER_PRESETS: LanguageServerDefinition[] = [
  {
    id: 'typescript',
    languages: ['typescript', 'javascript', 'typescriptreact', 'javascriptreact'],
    extensions: ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts'],
    command: 'typescript-language-server',
    args: ['--stdio'],
  },
  {
    id: 'python',
    languages: ['python'],
    extensions: ['.py', '.pyi'],
    command: 'pyright-langserver',
    args: ['--stdio'],
  },
  {
    id: 'go',
    languages: ['go'],
    extensions: ['.go'],
    command: 'gopls',
    args: ['serve'],
  },
  {
    id: 'rust',
    languages: ['rust'],
    extensions: ['.rs'],
    command: 'rust-analyzer',
    args: [],
  },
];

export interface ResolveLanguageServerDefinitionsOptions {
  autoDetect: boolean;
  /** PATH probe, injectable for tests. Defaults to the registry PATH lookup. */
  probe?: (command: string) => Promise<boolean>;
}

const PRESET_PROBE_TTL_MS = 5 * 60_000;
const presetProbeCache = new Map<string, { at: number; found: boolean }>();

async function cachedPresetProbe(command: string): Promise<boolean> {
  const cached = presetProbeCache.get(command);
  if (cached && Date.now() - cached.at < PRESET_PROBE_TTL_MS) return cached.found;
  const found = await probeLanguageServerCommand(command);
  presetProbeCache.set(command, { at: Date.now(), found });
  return found;
}

export async function resolveLanguageServerDefinitions(
  configured: LanguageServerDefinition[],
  options: ResolveLanguageServerDefinitionsOptions,
): Promise<LanguageServerDefinition[]> {
  if (!options.autoDetect) return [...configured];
  const configuredProbe = options.probe;
  const probe = configuredProbe ?? cachedPresetProbe;
  const covered = new Set(configured.map(definition => definition.id));
  const pending = LANGUAGE_SERVER_PRESETS.filter(preset => !covered.has(preset.id));
  const matches = await Promise.all(pending.map(async preset => ({ preset, found: await probe(preset.command) })));
  return [
    ...configured,
    ...matches.filter(match => match.found).map(({ preset }) => ({
      ...preset,
      languages: [...preset.languages],
      extensions: [...preset.extensions],
      args: [...(preset.args ?? [])],
    })),
  ];
}
