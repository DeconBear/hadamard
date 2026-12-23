import { z } from 'zod';

import type {
  AgentToolDefinition,
  ModelApi,
  ToolExecutionContext,
} from '../../types.js';
import {
  formatConfiguredModelCatalog,
  matchConfiguredModelChoice,
  readConfiguredModelCatalog,
  type ConfiguredModelChoice,
} from '../config/configuredModelCatalog.js';
import { tool } from './tools.js';

export interface SelectedModelClient {
  readonly config: string;
  readonly model: string;
  readonly label: string;
  readonly provider?: 'anthropic' | 'openai';
  readonly baseURL?: string;
  readonly modelApi: ModelApi;
  readonly maxTokens?: number;
}

export interface ModelSelectionToolOptions {
  homeDir: () => string;
  configPath?: () => string | undefined;
  resolveModelClient: (choice: ConfiguredModelChoice) => Promise<SelectedModelClient>;
  onSelect: (selection: SelectedModelClient, context: ToolExecutionContext) => void;
}

/**
 * Lets the root conversation agent switch its working model to any model
 * configured under Settings -> Models (bridge API configs). The switch keeps
 * the provider/baseURL/key of the selected bridge configuration and applies
 * from the next model request in the same turn.
 */
export function createModelSelectionTool(
  options: ModelSelectionToolOptions,
): AgentToolDefinition {
  return tool(
    {
      name: 'SelectModel',
      description:
        'Choose which configured model works on the current conversation. Use it when the task clearly fits another configured model better than the current one; the change applies from the next request in this turn.',
      isReadOnly: () => true,
      isConcurrencySafe: () => false,
      inputSchema: z.object({
        model: z.string().min(1).describe('The configured model name to switch to.'),
        config: z.string().min(1).optional().describe('Optional provider configuration name when a model name exists in more than one configuration.'),
        reason: z.string().min(1).optional().describe('Short reason for choosing this model.'),
      }),
      outputSchema: z.object({
        config: z.string(),
        model: z.string(),
        label: z.string(),
        message: z.string(),
      }),
      serialize: output => output.message,
      prompt: async () => {
        const catalog = await readConfiguredModelCatalog({
          homeDir: options.homeDir(),
          configPath: options.configPath?.(),
        });
        return [
          'Use SelectModel to pick the best configured model for the task.',
          'Call it only when another model is clearly a better fit; otherwise keep working with the current model.',
          formatConfiguredModelCatalog(catalog),
        ].join('\n');
      },
    },
    async (input, context) => {
      const depth = typeof context.metadata?.__hadamardAgentDepth === 'number'
        ? context.metadata.__hadamardAgentDepth
        : 0;
      const agentDefinition = context.metadata?.__hadamardAgentDefinition;
      if (depth > 0 || typeof agentDefinition === 'string') {
        throw new Error('SelectModel can only be called by the main conversation agent.');
      }
      const catalog = await readConfiguredModelCatalog({
        homeDir: options.homeDir(),
        configPath: options.configPath?.(),
      });
      const match = matchConfiguredModelChoice(catalog, input);
      if (!match.ok) {
        const candidates = match.candidates.length
          ? ` Available models: ${match.candidates.map(choice => `${choice.config} · ${choice.model}`).join(', ')}.`
          : '';
        throw new Error(`${match.error}${candidates}`);
      }
      const selected = await options.resolveModelClient(match.choice);
      options.onSelect(selected, context);
      const message = `Switched model to ${selected.label}. The next request in this turn will use ${selected.model}${input.reason ? ` (reason: ${input.reason})` : ''}.`;
      return {
        config: selected.config,
        model: selected.model,
        label: selected.label,
        message,
      };
    },
  );
}
