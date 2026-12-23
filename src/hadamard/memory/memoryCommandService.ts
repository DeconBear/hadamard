import { resolveHadamardCompactBudget } from '../runtime/hadamardCompact.js';
import type { HadamardCompactConfig, HadamardCompactState } from '../../types.js';
import type { HadamardMemoryCommandResult } from './memoryCommandTypes.js';
export type { HadamardMemoryCommandResult } from './memoryCommandTypes.js';

/** Compact status command retained under the historical /memory surface. */
export class HadamardMemoryCommandService {
  constructor(private readonly bindings: {
    compactConfig: HadamardCompactConfig;
    getState: () => Promise<HadamardCompactState>;
  }) {}

  async execute(input: string): Promise<HadamardMemoryCommandResult> {
    const action = input.trim() || 'status';
    if (action !== 'status') throw new Error('Usage: /memory [status]');
    const state = await this.bindings.getState();
    const budget = resolveHadamardCompactBudget(this.bindings.compactConfig);
    const current = state.estimatedConversationTokens ?? 0;
    return {
      title: 'Memory',
      message: 'Compact: ' + state.paths.projectPath,
      text: [
        'Compact raw window: ' + budget.rawContextWindowTokens + ' tokens',
        'Compact effective window: ' + budget.effectiveContextWindowTokens + ' tokens',
        'Automatic compact limit: ' + budget.autoCompactTokenLimit + ' tokens (' + budget.source + ')',
        'Current estimated usage: ' + current + ' tokens',
        'Automatic compact: ' + (state.enabled.autoCompact ? 'on' : 'off'),
        this.bindings.compactConfig.contextWindowWarning,
        ...(this.bindings.compactConfig.deprecationWarnings ?? []),
      ].filter((line): line is string => typeof line === 'string').join('\n'),
    };
  }
}
