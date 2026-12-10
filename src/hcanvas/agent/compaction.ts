import { UsageAccumulator, type InputItem } from '../../core/index.js';
import type { RuntimeCompactionResult, RuntimeContextCompactor } from '../../runtime-v2/agentRuntime.js';

function tokens(input: readonly InputItem[]): number { return input.reduce((sum, item) => sum + Math.ceil(JSON.stringify(item).length / 4) + 4, 0); }
function chunks(value: string, size = 40000): string[] {
  const result: string[] = [];
  for (let index = 0; index < value.length; index += size) result.push(value.slice(index, index + size));
  return result.length ? result : [''];
}
export function createHcanvasContextCompactor(options: { thresholdTokens: number }): RuntimeContextCompactor {
  const threshold = Math.max(256, Math.floor(options.thresholdTokens));
  return {
    async compact(request): Promise<RuntimeCompactionResult> {
      const beforeTokens = tokens(request.input);
      if (beforeTokens <= threshold) return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      const system = request.input.filter(item => item.type === 'text' && item.role === 'system');
      const conversation = request.input.filter(item => !(item.type === 'text' && item.role === 'system'));
      if (conversation.length <= 8) return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      const recent = conversation.slice(-8);
      const recentSet = new Set(recent);
      const older = conversation.slice(0, -8).filter(item => !recentSet.has(item));
      if (!older.length) return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      const outline = older.map((item, index) => `${index + 1}. ${JSON.stringify(item)}`).join('\n');
      const usage = new UsageAccumulator();
      let summary = 'No earlier summary.';
      let summarySource: 'model' | 'fallback' = 'model';
      for (const chunk of chunks(outline)) {
        try {
          if (summarySource === 'fallback') throw new Error('fallback');
          const response = await request.generate({ model: request.model, input: [
            { type: 'text', role: 'system', text: 'Update the cumulative Hcanvas task summary. Preserve user goals, document/page/cell IDs, revisions, edits, approvals, errors and unresolved work. Do not call tools or invent outcomes.' },
            { type: 'text', role: 'user', text: 'CURRENT SUMMARY\n' + summary + '\n\nNEXT TRANSCRIPT\n' + chunk },
          ], maxOutputTokens: 4096 }, { runId: request.runId + ':compact', signal: request.signal });
          usage.add(response.usage);
          const text = response.output.filter(item => item.type === 'text' && item.role === 'assistant').map(item => item.type === 'text' ? item.text : '').join('').trim();
          if (!text) throw new Error('empty');
          summary = text;
        } catch {
          summarySource = 'fallback';
          summary = (summary + '\n\n' + chunk).slice(-16000);
        }
      }
      const input: InputItem[] = [...system, { type: 'text', role: 'user', text: '[Full conversation compacted; original Hcanvas session history remains unchanged.]\n' + summary }, ...recent];
      const afterTokens = tokens(input);
      if (afterTokens >= beforeTokens) return { changed: false, input: request.input, beforeTokens, afterTokens: beforeTokens };
      return { changed: true, input, ...(usage.snapshot().requests ? { usage: usage.snapshot() } : {}), beforeTokens, afterTokens, summarySource };
    },
  };
}
