import { randomUUID } from 'node:crypto';

import { isReadOnlyBashCommand } from '../../runtime/bashClassification.js';
import { ToolRegistry, type RuntimeTool, type ToolPolicy, type ToolPolicyDecision } from '../../../runtime-v2/tools.js';
import type { HarnessPermissionMode } from '../contracts.js';
import type { HarnessFileJournal } from '../fileJournal.js';
import { createHarnessBashTool } from './bash.js';
import { createLegacyFileRuntimeTools } from './legacy.js';

export interface HarnessToolOptions {
  workspace: string;
  artifactsDir: string;
  journal?: HarnessFileJournal;
}

export function createHarnessToolRegistry(options: HarnessToolOptions): ToolRegistry {
  const tools: RuntimeTool<any, any, any>[] = [
    ...createLegacyFileRuntimeTools({ workspace: options.workspace, journal: options.journal }),
    createHarnessBashTool({ workspace: options.workspace, artifactsDir: options.artifactsDir }),
  ];
  return new ToolRegistry(tools);
}

export function createHarnessToolPolicy(): ToolPolicy {
  return {
    authorize({ tool, input, context }): ToolPolicyDecision {
      if (context.approval?.outcome === 'approve') return { type: 'allow' };
      if (tool.name === 'Read' || tool.name === 'Glob' || tool.name === 'Grep') return { type: 'allow' };
      const mode = (context.metadata?.harnessPermissionMode ?? 'default') as HarnessPermissionMode;
      if (mode === 'bypassPermissions') return { type: 'allow' };
      if (tool.name === 'Bash') {
        const command = (input as { command?: unknown } | null)?.command;
        if (typeof command === 'string' && isReadOnlyBashCommand(command)) return { type: 'allow' };
      }
      if (mode === 'acceptEdits' && (tool.name === 'Edit' || tool.name === 'Write')) return { type: 'allow' };
      return {
        type: 'interrupt',
        interruptionId: 'approval_' + randomUUID(),
        reason: 'Approve ' + tool.name + ' to continue.',
        metadata: { toolName: tool.name, toolInput: input },
      };
    },
  };
}
