import { createHash, randomUUID } from 'node:crypto';
import type { ToolSchema } from '../../runtime-v2/tools.js';
import type { HcStore } from '../store.js';
import type { HcanvasAuditStore } from '../audit/store.js';
import type { HcanvasContentService } from '../contentService.js';
import type { HcanvasAgentStorage } from './storage.js';
import type { HcFileService } from '../fileWorkspace.js';

export interface HcAgentToolDeps { store: HcStore; audit: HcanvasAuditStore; content: HcanvasContentService; storage: HcanvasAgentStorage; files: HcFileService }
export type HcAgentInput = Record<string, unknown>;
export interface HcAgentCallContext { runId: string; callId: string }

export function agentToolSchema<T extends HcAgentInput>(jsonSchema: Record<string, unknown>, required: readonly string[] = []): ToolSchema<T> {
  return {
    jsonSchema,
    parse(value: unknown): T {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Tool input must be an object');
      const input = value as Record<string, unknown>;
      for (const key of required) if (input[key] === undefined || input[key] === null || input[key] === '') throw new TypeError('Missing required tool input: ' + key);
      return input as T;
    },
  };
}
export async function auditedAgentTool<T>(deps: HcAgentToolDeps, context: HcAgentCallContext, input: { action: string; docId?: string; taskId: string; baseRevision?: number; safeArgs?: Record<string, unknown> }, execute: () => Promise<T>): Promise<T> {
  const operation = deps.audit.start({
    operationId: 'op_' + context.callId.replace(/[^A-Za-z0-9]/g, ''),
    requestId: 'req_' + context.runId.replace(/[^A-Za-z0-9_]/g, ''),
    source: 'agent', actor: 'hcanvas-agent', action: input.action, taskId: input.taskId, runId: context.runId,
    ...(input.docId ? { target: { docId: input.docId } } : {}),
    ...(input.baseRevision !== undefined ? { baseRevision: input.baseRevision } : {}),
    ...(input.safeArgs ? { safeArgs: input.safeArgs } : {}),
  });
  try {
    const result = await execute();
    const revision = (result as { dryRun?: boolean } | null)?.dryRun === true ? undefined : (result as { doc?: { revision?: number }; revision?: number } | null)?.doc?.revision ?? (result as { revision?: number } | null)?.revision;
    deps.audit.settle(operation.operationId, 'succeeded', { ...(typeof revision === 'number' ? { resultRevision: revision } : {}) });
    return result;
  } catch (error) {
    deps.audit.settle(operation.operationId, 'failed', { errorCode: (error as { code?: string }).code || 'agent_tool_failed', errorMessage: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
export function fingerprintAgentTool(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
export async function boundedAgentResult<T>(deps: HcAgentToolDeps, runId: string, value: T): Promise<unknown> {
  const serialized = JSON.stringify(value);
  if (serialized.length <= 24000) return value;
  const artifactId = 'artifact_' + randomUUID().replace(/-/g, '').slice(0, 20);
  await deps.storage.saveArtifact({ id: artifactId, runId, mediaType: 'application/json', name: 'Hcanvas tool result', content: value });
  return {
    artifactId,
    bytes: serialized.length,
    truncated: true,
    preview: serialized.slice(0, 12000),
    hint: 'The full result is stored in the Agent artifact API; this preview is explicitly bounded.',
  };
}
