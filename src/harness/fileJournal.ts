import path from 'node:path';

import { FileCheckpointService } from '../checkpoint/fileCheckpointService.js';
import type { CheckpointPreview, CheckpointRestoreMode, CheckpointRestoreResult } from '../checkpoint/types.js';
import type { HarnessCheckpointSummary } from './contracts.js';

interface ActiveTurn {
  sessionId: string;
  turnId: string;
}

/** File-level checkpoints for Harness runs, backed by the shared FileCheckpointService. */
export class HarnessFileJournal {
  readonly service: FileCheckpointService;
  private readonly activeTurns = new Map<string, ActiveTurn>();

  constructor(options: { workspace: string; storageRoot: string }) {
    this.service = new FileCheckpointService({
      workspaceRoot: options.workspace,
      storageRoot: options.storageRoot,
    });
  }

  async beginRun(input: { sessionId: string; runId: string; label: string }): Promise<void> {
    await this.service.beginTurn({ sessionId: input.sessionId, turnId: input.runId, label: input.label });
    this.activeTurns.set(input.runId, { sessionId: input.sessionId, turnId: input.runId });
  }

  async resumeRun(input: { sessionId: string; runId: string; label: string; suffix: number }): Promise<void> {
    const turnId = input.runId + ':resume:' + input.suffix;
    await this.service.beginTurn({ sessionId: input.sessionId, turnId, label: input.label });
    this.activeTurns.set(input.runId, { sessionId: input.sessionId, turnId });
  }

  async recordChange(runId: string, filePath: string, before: Buffer | null, after: Buffer | null): Promise<void> {
    const active = this.activeTurns.get(runId);
    if (!active) return;
    await this.recordRaw({ sessionId: active.sessionId, turnId: active.turnId, filePath, before, after });
  }

  async recordToolChange(runId: string, change: { sessionId: string; turnId: string; filePath: string; before: Buffer | null; after: Buffer | null }): Promise<void> {
    const active = this.activeTurns.get(runId);
    if (!active) throw new Error('No active file checkpoint is available for this tool change.');
    await this.recordRaw({ ...change, sessionId: active.sessionId, turnId: active.turnId });
  }

  /** Raw contract consumed by legacy file tools through ToolExecutionContext. */
  async recordRaw(change: { sessionId: string; turnId: string; filePath: string; before: Buffer | null; after: Buffer | null }): Promise<void> {
    await this.service.recordChange({ ...change, filePath: path.resolve(change.filePath) });
  }

  async sealRun(runId: string, status: 'completed' | 'failed' | 'aborted'): Promise<void> {
    const active = this.activeTurns.get(runId);
    if (!active) return;
    this.activeTurns.delete(runId);
    await this.service.sealTurn(active.sessionId, active.turnId, status);
  }

  async list(sessionId: string): Promise<HarnessCheckpointSummary[]> {
    const checkpoints = await this.service.list(sessionId);
    return checkpoints
      .map(checkpoint => ({
        id: checkpoint.id,
        turnId: checkpoint.turnId,
        label: checkpoint.label,
        status: checkpoint.status,
        fileCount: checkpoint.entries.length,
        createdAt: checkpoint.createdAt,
        updatedAt: checkpoint.updatedAt,
      }))
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }

  preview(sessionId: string, checkpointId: string): Promise<CheckpointPreview> {
    return this.service.preview(sessionId, checkpointId);
  }

  restore(input: {
    sessionId: string;
    checkpointId: string;
    mode: CheckpointRestoreMode;
    confirm: true;
    force?: boolean;
  }): Promise<CheckpointRestoreResult> {
    return this.service.restore(input);
  }
}
