import { describe, expect, it } from 'vitest';

import { formatRunFeedback, formatRunFeedbackCounts } from '../src/hadamard/ui/runFeedback.js';

describe('shared run feedback', () => {
  it('formats model phases, elapsed time, tools, and queued inputs', () => {
    expect(formatRunFeedback({ phase: 'waiting', elapsedMs: 4_900 })).toBe('Waiting for model · 4s');
    expect(formatRunFeedback({
      phase: 'tool',
      toolName: 'Bash',
      elapsedMs: 12_000,
      toolCallCount: 2,
      queuedCount: 1,
    })).toBe('Calling Bash · 12s · 2 tools · 1 queued');
    expect(formatRunFeedback({ phase: 'streaming' })).toBe('Streaming');
    expect(formatRunFeedback({ phase: 'thinking' })).toBe('Thinking');
  });

  it('keeps retry and immediate steering visible without negative counts', () => {
    expect(formatRunFeedback({
      phase: 'retry',
      retry: 2,
      maxRetries: 4,
      steeringCount: 1,
    })).toBe('Connection interrupted · retrying 2/4 · 1 steering');
    expect(formatRunFeedbackCounts({ toolCallCount: -1, queuedCount: 0 })).toBe('');
  });
});
