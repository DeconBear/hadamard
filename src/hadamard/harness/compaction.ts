import { UsageAccumulator, type InputItem } from '../../core/index.js';
import type { RuntimeContextCompactor, RuntimeCompactionResult } from '../../runtime-v2/agentRuntime.js';

const SUMMARY_CHUNK_CHARS = 40_000;
const RECENT_ITEM_COUNT = 8;

export function estimateHarnessInputTokens(input: readonly InputItem[]): number {
  return input.reduce((total, item) => total + Math.ceil(JSON.stringify(item).length / 4) + 4, 0);
}

export function createHarnessContextCompactor(options: { thresholdTokens: number }): RuntimeContextCompactor {
  const thresholdTokens = Math.max(256, Math.floor(options.thresholdTokens));
  return {
    async compact(request): Promise<RuntimeCompactionResult> {
      const beforeTokens = estimateHarnessInputTokens(request.input);
      if (beforeTokens <= thresholdTokens) {
        return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      }
      const system = request.input.filter(item => item.type === 'text' && item.role === 'system');
      const conversation = request.input.filter(item => !(item.type === 'text' && item.role === 'system'));
      if (conversation.length <= RECENT_ITEM_COUNT) {
        return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      }
      const recent = conversation.slice(-RECENT_ITEM_COUNT);
      const callIds = new Set(recent.flatMap(item => item.type === 'tool_call' ? [item.id] : []));
      for (let index = recent.length - 1; index >= 0; index -= 1) {
        const item = recent[index]!;
        if (item.type !== 'tool_result' || callIds.has(item.callId)) continue;
        const matching = conversation.slice(0, -RECENT_ITEM_COUNT).find(candidate => candidate.type === 'tool_call' && candidate.id === item.callId);
        if (matching) recent.unshift(matching);
        else recent.splice(index, 1);
      }
      const recentSet = new Set(recent);
      const older = conversation.slice(0, -RECENT_ITEM_COUNT).filter(item => !recentSet.has(item));
      if (older.length === 0) {
        return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      }

      const outline = outlineItems(older);
      const chunks = splitLines(outline, SUMMARY_CHUNK_CHARS);
      const usage = new UsageAccumulator();
      let summary = 'No earlier summary.';
      let summarySource: 'model' | 'fallback' = 'model';
      for (const chunk of chunks) {
        if (summarySource === 'model') {
          try {
            const response = await request.generate({
              model: request.model,
              input: [
                {
                  type: 'text',
                  role: 'system',
                  text: 'Update the cumulative coding-task summary with the next complete transcript segment. Preserve user goals, file paths, edits, commands, verification results, errors, approvals and unresolved work. Do not call tools or invent outcomes.',
                },
                {
                  type: 'text',
                  role: 'user',
                  text: 'CURRENT SUMMARY\n' + summary + '\n\nNEXT TRANSCRIPT SEGMENT\n' + chunk,
                },
              ],
              maxOutputTokens: 4_096,
            }, { runId: request.runId + ':compact', signal: request.signal });
            usage.add(response.usage);
            const text = response.output
              .filter(item => item.type === 'text' && item.role === 'assistant')
              .map(item => item.type === 'text' ? item.text : '')
              .join('')
              .trim();
            if (!text) throw new Error('The compactor returned an empty summary.');
            summary = text;
          } catch {
            summarySource = 'fallback';
          }
        }
        if (summarySource === 'fallback') {
          summary = fallbackSummary(summary, chunk);
        }
      }

      const input: InputItem[] = [
        ...system,
        {
          type: 'text',
          role: 'user',
          text: '[Full conversation compacted. Continue from this cumulative summary; original session history remains unchanged.]\n' + summary,
        },
        ...recent,
      ];
      const afterTokens = estimateHarnessInputTokens(input);
      if (afterTokens >= beforeTokens) {
        return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      }
      return {
        changed: true,
        input,
        ...(usage.snapshot().requests > 0 ? { usage: usage.snapshot() } : {}),
        beforeTokens,
        afterTokens,
        summarySource,
      };
    },
  };
}

function outlineItems(items: readonly InputItem[]): string {
  const width = Math.max(40, Math.min(240, Math.floor(120_000 / Math.max(1, items.length))));
  return items.map((item, index) => {
    const serialized = JSON.stringify(item);
    const preview = serialized.length > width ? serialized.slice(0, width) + '…' : serialized;
    return `${index + 1}. ${preview}`;
  }).join('\n');
}

function splitLines(value: string, maxChars: number): string[] {
  const lines = value.split('\n');
  const chunks: string[] = [];
  let current = '';
  for (const line of lines) {
    if (current && current.length + line.length + 1 > maxChars) {
      chunks.push(current);
      current = '';
    }
    current += (current ? '\n' : '') + line;
  }
  if (current) chunks.push(current);
  return chunks;
}

function fallbackSummary(previous: string, chunk: string): string {
  const prior = previous === 'No earlier summary.' ? '' : previous + '\n\n';
  const remaining = Math.max(1_000, 12_000 - prior.length);
  const next = chunk.length > remaining ? chunk.slice(0, remaining) + '\n…[segment truncated for bounded fallback]' : chunk;
  return prior + next;
}
