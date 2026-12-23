import type { RuntimeTool } from '../../../runtime-v2/tools.js';
import { runHarnessCommand, type HarnessCommandResult } from '../command.js';

export interface HarnessBashInput {
  command: string;
  timeout?: number;
  description?: string;
}

export type HarnessBashOutput = HarnessCommandResult;

export function createHarnessBashTool(options: { workspace: string; artifactsDir: string }): RuntimeTool<unknown, HarnessBashInput, HarnessBashOutput> {
  return {
    descriptor: {
      name: 'Bash',
      description: [
        'Run a shell command in the workspace and return its output.',
        'Use it for builds, tests, git and other terminal work. Prefer non-interactive commands.',
        'Commands are killed when the run is stopped. Output is truncated at 256 KB.',
      ].join('\n'),
      input: {
        parse(value: unknown): HarnessBashInput {
          if (!value || typeof value !== 'object') throw new TypeError('Bash input must be an object.');
          const input = value as Record<string, unknown>;
          if (typeof input.command !== 'string' || !input.command.trim()) throw new TypeError('Bash command must be a non-empty string.');
          if (input.command.length > 200_000) throw new TypeError('Bash command is too long.');
          const timeout = input.timeout === undefined ? undefined : Number(input.timeout);
          if (timeout !== undefined && (!Number.isFinite(timeout) || timeout <= 0)) throw new TypeError('Bash timeout must be a positive number.');
          return {
            command: input.command,
            ...(timeout === undefined ? {} : { timeout: Math.min(Math.floor(timeout), 600_000) }),
            ...(typeof input.description === 'string' ? { description: input.description.slice(0, 500) } : {}),
          };
        },
        jsonSchema: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'The shell command to execute.' },
            timeout: { type: 'number', description: 'Timeout in milliseconds (max 600000).' },
            description: { type: 'string', description: 'Short description of what the command does.' },
          },
          required: ['command'],
          additionalProperties: false,
        },
      },
      behavior: { effect: 'side-effect', timeoutMs: 605_000 },
    },
    async execute(context, input) {
      return await runHarnessCommand({
        workspace: options.workspace,
        command: input.command,
        ...(input.timeout === undefined ? {} : { timeoutMs: input.timeout }),
        signal: context.signal,
        artifactsDir: options.artifactsDir,
        runId: context.runId,
        callId: context.callId,
      });
    },
  };
}
