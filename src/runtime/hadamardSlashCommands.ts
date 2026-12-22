import type {
  HadamardAgentDefinitionSummary,
  HadamardCleanContextOverview,
  HadamardCleanContextOverviewOptions,
  HadamardCleanSlashCommandMetadata,
  HadamardCleanSlashCommandName,
  HadamardCleanToolLookupOptions,
  HadamardCleanToolMetadata,
  HadamardMemoryState,
  HadamardRunSlashCommandOptions,
  HadamardRunSlashCommandResult,
  HadamardSessionCompactResult,
  HadamardSkillDefinitionSummary,
  AgentSessionCompactOptions,
} from '../types.js';
import type { HadamardMemoryCommandResult } from '../memory/memoryCommandService.js';

const CLEAN_SLASH_COMMANDS: HadamardCleanSlashCommandMetadata[] = [
  {
    name: 'context',
    helper: 'context.overview',
    description: 'Summarize the current clean SDK context surface in a command-style response.',
  },
  {
    name: 'compact',
    helper: 'context.compact',
    description: 'Compact a stored clean SDK session without bridge mode.',
  },
  {
    name: 'memory',
    helper: 'context.memoryState',
    description: 'Inspect project and session memory state through clean SDK helpers.',
  },

  {
    name: 'tools',
    helper: 'context.tools',
    description: 'List clean SDK tools, including local, MCP, task, and computer-use tools.',
  },
  {
    name: 'skills',
    helper: 'context.skills',
    description: 'List the currently available clean SDK skills.',
  },
  {
    name: 'agents',
    helper: 'context.agents',
    description: 'List the currently registered clean SDK agents.',
  },
];

interface HadamardContextBindings {
  getOverview: (options?: HadamardCleanContextOverviewOptions) => Promise<HadamardCleanContextOverview>;
  compactSession: (
    sessionId: string,
    options?: AgentSessionCompactOptions,
  ) => Promise<HadamardSessionCompactResult>;
  getMemoryState: (
    sessionId?: string,
    options?: HadamardRunSlashCommandOptions['memory'],
  ) => Promise<HadamardMemoryState>;

  runMemoryCommand?: (sessionId: string | undefined, args: string) => Promise<HadamardMemoryCommandResult>;
  getToolMetadata: (options?: HadamardCleanToolLookupOptions) => Promise<HadamardCleanToolMetadata[]>;
  getSkillMetadata: () => HadamardSkillDefinitionSummary[];
  getAgentMetadata: () => HadamardAgentDefinitionSummary[];
}

export class HadamardContextApi {
  constructor(private readonly bindings: HadamardContextBindings) {}

  overview(options: HadamardCleanContextOverviewOptions = {}): Promise<HadamardCleanContextOverview> {
    return this.bindings.getOverview(options);
  }

  async describe(options: HadamardCleanContextOverviewOptions = {}): Promise<string> {
    return formatHadamardContextOverview(await this.overview(options));
  }

  compact(
    sessionId: string,
    options: AgentSessionCompactOptions = {},
  ): Promise<HadamardSessionCompactResult> {
    return this.bindings.compactSession(sessionId, options);
  }

  memoryState(
    sessionId?: string,
    options: HadamardRunSlashCommandOptions['memory'] = {},
  ): Promise<HadamardMemoryState> {
    return this.bindings.getMemoryState(sessionId, options);
  }

  memoryCommand(sessionId: string | undefined, args: string): Promise<HadamardMemoryCommandResult> {
    if (!this.bindings.runMemoryCommand) {
      throw new Error('Memory commands are unavailable in this runtime.');
    }
    return this.bindings.runMemoryCommand(sessionId, args);
  }

  tools(options?: HadamardCleanToolLookupOptions): Promise<HadamardCleanToolMetadata[]> {
    return this.bindings.getToolMetadata(options);
  }

  skills(): HadamardSkillDefinitionSummary[] {
    return this.bindings.getSkillMetadata();
  }

  agents(): HadamardAgentDefinitionSummary[] {
    return this.bindings.getAgentMetadata();
  }
}

export class HadamardSlashCommandHandle {
  constructor(
    private readonly api: HadamardSlashCommandsApi,
    readonly name: HadamardCleanSlashCommandName,
  ) {}

  run(options: HadamardRunSlashCommandOptions = {}): Promise<HadamardRunSlashCommandResult> {
    return this.api.run(this.name, options);
  }
}

export class HadamardSlashCommandsApi {
  constructor(private readonly context: HadamardContextApi) {}

  list(): HadamardCleanSlashCommandMetadata[] {
    return [...CLEAN_SLASH_COMMANDS];
  }

  listMetadata(): HadamardCleanSlashCommandMetadata[] {
    return this.list();
  }

  getMetadata(
    name: string,
  ): HadamardCleanSlashCommandMetadata | undefined {
    const normalized = normalizeCommandName(name);
    return CLEAN_SLASH_COMMANDS.find(command => command.name === normalized);
  }

  use(name: HadamardCleanSlashCommandName): HadamardSlashCommandHandle {
    return new HadamardSlashCommandHandle(this, name);
  }

  async run(
    name: HadamardCleanSlashCommandName | string,
    options: HadamardRunSlashCommandOptions = {},
  ): Promise<HadamardRunSlashCommandResult> {
    const normalized = normalizeCommandName(name);
    switch (normalized) {
      case 'context': {
        const data = await this.context.overview(options.overview ?? {});
        return {
          name: normalized,
          data,
          text: formatHadamardContextOverview(data),
        };
      }
      case 'compact': {
        if (!options.sessionId) {
          throw new Error('The clean /compact replacement requires a sessionId.');
        }
        const data = await this.context.compact(options.sessionId, {
          ...options.compact,
          summaryInstructions: options.args || options.compact?.summaryInstructions,
        });
        return {
          name: normalized,
          data,
          text: formatHadamardCompactResult(data),
        };
      }
      case 'memory': {
        if (options.sessionId) {
          const data = await this.context.memoryCommand(options.sessionId, options.args ?? 'status');
          return {
            name: normalized,
            data,
            text: [data.message, data.text].filter(Boolean).join('\n\n'),
          };
        }
        const data = await this.context.memoryState(options.sessionId, options.memory);
        return {
          name: normalized,
          data,
          text: formatHadamardMemoryState(data),
        };
      }

      case 'tools': {
        const data = await this.context.tools(options.toolLookup);
        return {
          name: normalized,
          data,
          text: formatHadamardTools(data),
        };
      }
      case 'skills': {
        const data = this.context.skills();
        return {
          name: normalized,
          data,
          text: formatHadamardSkills(data),
        };
      }
      case 'agents': {
        const data = this.context.agents();
        return {
          name: normalized,
          data,
          text: formatHadamardAgents(data),
        };
      }
      default:
        throw new Error(`Unsupported clean slash command replacement: ${name}`);
    }
  }
}

export function formatHadamardContextOverview(
  overview: HadamardCleanContextOverview,
): string {
  const lines = [
    '# Clean Context Overview',
    '',
    `Session: ${overview.sessionId ?? 'none'}`,
    `Tools: ${overview.tools.length}`,
    `Skills: ${overview.skills.length}`,
    `Agents: ${overview.agents.length}`,
  ];

  if (overview.memoryState) {
    lines.push(
      `Compact: automatic=${overview.memoryState.enabled.autoCompact ? 'on' : 'off'}`,
    );
  }

  if (overview.compactState) {
    lines.push(
      `Compact: compactCount=${overview.compactState.compactCount}, microcompactCount=${overview.compactState.microcompactCount}, pendingPostCompaction=${overview.compactState.pendingPostCompaction ? 'yes' : 'no'}`,
    );
  }

  return lines.join('\n');
}

export function formatHadamardCompactResult(result: HadamardSessionCompactResult): string {
  return [
    '# Compact Result',
    '',
    `Compacted: ${result.compacted ? 'yes' : 'no'}`,
    `Trigger: ${result.trigger}`,
    `Reason: ${result.reason}`,
    `Before: ${result.tokenEstimateBefore}`,
    result.tokenEstimateAfter != null ? `After: ${result.tokenEstimateAfter}` : undefined,
    result.summaryMessage ? `Summary: ${result.summaryMessage}` : undefined,
    result.budget ? `Raw/effective window: ${result.budget.rawContextWindowTokens}/${result.budget.effectiveContextWindowTokens}` : undefined,
    result.budget ? `Automatic compact limit: ${result.budget.autoCompactTokenLimit} (${result.budget.source})` : undefined,
  ]
    .filter((value): value is string => typeof value === 'string')
    .join('\n');
}

export function formatHadamardMemoryState(state: HadamardMemoryState): string {
  return [
    '# Memory State',
    '',
    `Project path: ${state.paths.projectPath}`,
    `Auto compact: ${state.enabled.autoCompact ? 'on' : 'off'}`,
  ]
    .filter((value): value is string => typeof value === 'string')
    .join('\n');
}



export function formatHadamardTools(tools: readonly HadamardCleanToolMetadata[]): string {
  return [
    '# Tools',
    '',
    ...tools.map(tool => {
      const flags = [
        tool.category,
        tool.provider,
        tool.server ? `server=${tool.server}` : undefined,
        tool.readOnly ? 'read-only' : undefined,
        tool.mutating ? 'mutating' : undefined,
      ]
        .filter((value): value is string => typeof value === 'string')
        .join(', ');
      return `- ${tool.name}: ${tool.description} (${flags})`;
    }),
  ].join('\n');
}

export function formatHadamardSkills(skills: readonly HadamardSkillDefinitionSummary[]): string {
  return [
    '# Skills',
    '',
    ...skills.map(skill => `- ${skill.name}: ${skill.description}`),
  ].join('\n');
}

export function formatHadamardAgents(agents: readonly HadamardAgentDefinitionSummary[]): string {
  return [
    '# Agents',
    '',
    ...agents.map(agent => `- ${agent.name}: ${agent.description}`),
  ].join('\n');
}

function normalizeCommandName(name: string): HadamardCleanSlashCommandName {
  return name.trim().replace(/^\/+/u, '') as HadamardCleanSlashCommandName;
}
