import { readFile } from 'node:fs/promises';

import type { AgentToolDefinition, ToolExecutionContext } from '../../../types.js';
import type { RuntimeTool } from '../../../runtime-v2/tools.js';
import { createHadamardFileTools } from '../../tools/hadamardFileTools.js';
import type { HarnessFileJournal } from '../fileJournal.js';
import { assertWorkspaceFilePath, assertWorkspaceSearchPath } from './workspacePath.js';

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep']);

export interface LegacyFileToolOptions {
  workspace: string;
  journal?: HarnessFileJournal;
}

export function createLegacyFileRuntimeTools(options: LegacyFileToolOptions): RuntimeTool[] {
  const definitions = createHadamardFileTools({ cwd: options.workspace });
  return definitions.map(definition => toRuntimeTool(definition, options));
}

function toRuntimeTool(definition: AgentToolDefinition, options: LegacyFileToolOptions): RuntimeTool {
  const readOnly = READ_TOOLS.has(definition.name);
  return {
    descriptor: {
      name: definition.name,
      description: definition.description,
      input: {
        parse(value: unknown) { return definition.inputSchema.parse(value); },
        jsonSchema: definition.inputJsonSchema,
      },
      behavior: { effect: readOnly ? ('read' as const) : ('side-effect' as const) },
    },
    async execute(context, input) {
      const record = input && typeof input === 'object' ? input as Record<string, unknown> : {};
      if (definition.name === 'Read' || definition.name === 'Write' || definition.name === 'Edit') {
        await assertWorkspaceFilePath(options.workspace, record.file_path, definition.name);
      } else if (definition.name === 'Glob' || definition.name === 'Grep') {
        await assertWorkspaceSearchPath(options.workspace, record.path, definition.name);
      }
      const legacyContext = {
        signal: context.signal,
        runId: context.runId,
        toolUseId: context.callId,
        ...(typeof context.metadata?.harnessSessionId === 'string' ? { sessionId: context.metadata.harnessSessionId } : {}),
        cwd: options.workspace,
        metadata: (context.metadata ?? {}) as Record<string, unknown>,
        prompt: '',
        iteration: 0,
        ...(options.journal
          ? {
              fileChangeJournal: {
                record: (change: { sessionId: string; turnId: string; filePath: string; before: Buffer | null; after: Buffer | null }) =>
                  options.journal!.recordToolChange(context.runId, change),
              },
            }
          : {}),
      } as unknown as ToolExecutionContext;
      return await definition.execute(input as never, legacyContext);
    },
  };
}

export async function readFileIfExists(filePath: string): Promise<Buffer | null> {
  try { return await readFile(filePath); } catch { return null; }
}
