import { z } from 'zod';

import { tool } from './tools.js';
import type {
  AgentToolDefinition,
  HadamardSkillDefinition,
} from '../../types.js';

interface ActionDispatcherInput {
  action: string;
  args?: Record<string, unknown>;
}

interface ActionDispatcherOptions {
  name: string;
  description: string;
  sourcePrefix: string;
  sourceTools: AgentToolDefinition[];
}

/**
 * Keep atomic action implementations as the execution/validation source of
 * truth while exposing one compact schema to the model.
 */
export function createActionDispatcher(
  options: ActionDispatcherOptions,
): AgentToolDefinition<ActionDispatcherInput, unknown> {
  const actions = new Map<string, AgentToolDefinition>();
  for (const sourceTool of options.sourceTools) {
    const action = sourceTool.name.startsWith(options.sourcePrefix)
      ? sourceTool.name.slice(options.sourcePrefix.length)
      : sourceTool.name;
    if (!action || actions.has(action)) {
      throw new Error(`Action dispatcher has a duplicate or empty action: ${action}`);
    }
    actions.set(action, sourceTool);
  }

  const resolve = (input?: ActionDispatcherInput) => {
    if (!input?.action) return undefined;
    const sourceTool = actions.get(input.action);
    if (!sourceTool) return undefined;
    const parsed = sourceTool.inputSchema.safeParse(input.args ?? {});
    return parsed.success ? { sourceTool, input: parsed.data } : undefined;
  };

  return tool(
    {
      name: options.name,
      description: options.description,
      inputSchema: z.strictObject({
        action: z.string().min(1),
        args: z.record(z.string(), z.unknown()).optional(),
      }),
      isReadOnly: input => {
        const resolved = resolve(input);
        return resolved?.sourceTool.isReadOnly?.(resolved.input) === true;
      },
      isDestructive: input => {
        const resolved = resolve(input);
        if (!resolved) return true;
        if (resolved.sourceTool.isDestructive) {
          return resolved.sourceTool.isDestructive(resolved.input);
        }
        return resolved.sourceTool.isReadOnly?.(resolved.input) !== true;
      },
      requiresUserInteraction: () =>
        options.sourceTools.some(sourceTool => sourceTool.requiresUserInteraction?.() === true),
      interruptBehavior: options.sourceTools.some(toolDefinition =>
        toolDefinition.interruptBehavior === 'cancel')
        ? 'cancel'
        : 'block',
    },
    async ({ action, args }, context, onProgress) => {
      const sourceTool = actions.get(action);
      if (!sourceTool) {
        throw new TypeError(
          `Unknown ${options.name} action "${action}". Load the matching Skill for supported actions.`,
        );
      }
      const parsed = await sourceTool.inputSchema.safeParseAsync(args ?? {});
      if (!parsed.success) {
        const detail = parsed.error.issues
          .map(issue => `${issue.path.join('.') || 'args'}: ${issue.message}`)
          .join('; ');
        throw new TypeError(`Invalid args for ${options.name} action "${action}": ${detail}`);
      }
      const output = await sourceTool.execute(
        parsed.data,
        context,
        onProgress,
      );
      if (sourceTool.outputSchema) {
        await sourceTool.outputSchema.parseAsync(output);
      }
      return output;
    },
  );
}

export function createActionSkill(options: {
  name: string;
  description: string;
  whenToUse: string;
  dispatcherName: string;
  sourcePrefix: string;
  sourceTools: AgentToolDefinition[];
  guidance?: string[];
}): HadamardSkillDefinition {
  const actions = options.sourceTools.map(sourceTool => {
    const action = sourceTool.name.startsWith(options.sourcePrefix)
      ? sourceTool.name.slice(options.sourcePrefix.length)
      : sourceTool.name;
    return [
      `### ${action}`,
      sourceTool.description,
      `Arguments JSON Schema: ${JSON.stringify(sourceTool.inputJsonSchema)}`,
    ].join('\n');
  });
  return {
    name: options.name,
    description: options.description,
    whenToUse: options.whenToUse,
    prompt: [
      `Use the \`${options.dispatcherName}\` tool for this capability.`,
      'Call it as \`{"action":"<action>","args":{...}}\`.',
      'Use only the actions and arguments documented below; validation happens at execution time.',
      ...(options.guidance ?? []),
      '',
      '## Actions',
      '',
      ...actions.flatMap(action => [action, '']),
    ].join('\n').trim(),
    source: 'custom',
    loadedFrom: 'custom',
  };
}
