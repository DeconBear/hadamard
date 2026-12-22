export type RunFeedbackPhase =
  | 'preparing'
  | 'waiting'
  | 'streaming'
  | 'thinking'
  | 'tool'
  | 'retry';

export interface RunFeedbackCounts {
  toolCallCount?: number;
  queuedCount?: number;
  steeringCount?: number;
}

export interface RunFeedbackState extends RunFeedbackCounts {
  phase: RunFeedbackPhase;
  toolName?: string;
  /** Optional request/tool detail appended after the phase. */
  detail?: string;
  elapsedMs?: number;
  retry?: number;
  maxRetries?: number;
}

export function feedbackCount(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.floor(value))
    : 0;
}

export function formatRunFeedbackCounts(input: RunFeedbackCounts): string {
  const parts: string[] = [];
  const tools = feedbackCount(input.toolCallCount);
  const queued = feedbackCount(input.queuedCount);
  const steering = feedbackCount(input.steeringCount);
  if (tools > 0) parts.push(tools + (tools === 1 ? ' tool' : ' tools'));
  if (queued > 0) parts.push(queued + ' queued');
  if (steering > 0) parts.push(steering + ' steering');
  return parts.join(' · ');
}

export function formatRunFeedback(input: RunFeedbackState): string {
  let activity: string;
  switch (input.phase) {
    case 'preparing': activity = 'Preparing'; break;
    case 'waiting': activity = 'Waiting for model'; break;
    case 'streaming': activity = 'Streaming'; break;
    case 'thinking': activity = 'Thinking'; break;
    case 'tool': activity = 'Calling ' + (input.toolName?.trim() || 'tool'); break;
    case 'retry': {
      const retry = feedbackCount(input.retry);
      const maximum = feedbackCount(input.maxRetries);
      activity = 'Connection interrupted · retrying'
        + (retry > 0 && maximum > 0 ? ' ' + retry + '/' + maximum : '');
      break;
    }
  }
  const parts = [activity];
  if (input.detail?.trim()) parts.push(input.detail.trim());
  if (input.elapsedMs !== undefined) {
    parts.push(Math.floor(feedbackCount(input.elapsedMs) / 1000) + 's');
  }
  const counts = formatRunFeedbackCounts(input);
  if (counts) parts.push(counts);
  return parts.join(' · ');
}
