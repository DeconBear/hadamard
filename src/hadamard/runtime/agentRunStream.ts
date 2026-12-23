import type { AgentEvent, AgentRunResult } from '../../types.js';
import {
  AsyncQueue,
  AsyncQueueCancelledError,
  DEFAULT_AGENT_RUN_STREAM_BUFFER_CAPACITY,
  type AsyncQueueOverflowStrategy,
} from '../../runtime-v2/asyncQueue.js';

export { AsyncQueue };

type QueueResult<T> = IteratorResult<T>;

function assertCapacity(capacity: number): void {
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    throw new RangeError('AsyncQueue capacity must be a positive safe integer.');
  }
}

function asAbortError(reason?: unknown): Error {
  if (reason instanceof Error && reason.name === 'AbortError') return reason;
  return new AsyncQueueCancelledError(reason);
}

export interface AgentRunStreamController {
  emit: (event: AgentEvent) => void;
  emitAsync: (event: AgentEvent) => Promise<void>;
  fail: (error: unknown) => void;
  close: () => void;
  readonly signal: AbortSignal;
}

export interface AgentRunStreamOptions {
  /** Total event slots, including one slot reserved for completion/error. */
  maxBufferedEvents?: number;
  /** Default: `throw`. Explicit drop policies may discard non-terminal events. */
  overflowStrategy?: AsyncQueueOverflowStrategy;
  /** Coalesce adjacent buffered text/thinking/tool-input deltas. Default: true. */
  coalesceDeltas?: boolean;
  /** Cancels the stream and its executor controller when aborted. */
  signal?: AbortSignal;
}

function isTerminalAgentEvent(event: AgentEvent): boolean {
  return event.type === 'response.completed' || event.type === 'error';
}

function coalesceAgentDelta(previous: AgentEvent, incoming: AgentEvent): AgentEvent | undefined {
  if (previous.type !== incoming.type) {
    return undefined;
  }
  if (
    previous.type === 'response.text.delta'
    && incoming.type === 'response.text.delta'
    && previous.runId === incoming.runId
    && previous.iteration === incoming.iteration
  ) {
    return { ...incoming, delta: previous.delta + incoming.delta };
  }
  if (
    previous.type === 'response.thinking.delta'
    && incoming.type === 'response.thinking.delta'
    && previous.runId === incoming.runId
    && previous.iteration === incoming.iteration
    && previous.index === incoming.index
  ) {
    return {
      ...incoming,
      delta: previous.delta + incoming.delta,
      signature: incoming.signature ?? previous.signature,
    };
  }
  if (
    previous.type === 'response.tool_input.delta'
    && incoming.type === 'response.tool_input.delta'
    && previous.runId === incoming.runId
    && previous.iteration === incoming.iteration
    && previous.index === incoming.index
    && previous.toolUseId === incoming.toolUseId
    && previous.toolName === incoming.toolName
  ) {
    return { ...incoming, delta: previous.delta + incoming.delta };
  }
  return undefined;
}

export class AgentRunStream implements AsyncIterable<AgentEvent> {
  private readonly queue: AsyncQueue<AgentEvent>;
  private readonly abortController = new AbortController();
  private readonly externalSignal?: AbortSignal;
  private readonly onExternalAbort?: () => void;
  readonly result: Promise<AgentRunResult>;

  constructor(
    executor: (controller: AgentRunStreamController) => Promise<AgentRunResult>,
    options: AgentRunStreamOptions = {},
  ) {
    const capacity = options.maxBufferedEvents ?? DEFAULT_AGENT_RUN_STREAM_BUFFER_CAPACITY;
    assertCapacity(capacity);
    if (capacity < 2) {
      throw new RangeError('AgentRunStream maxBufferedEvents must be at least 2.');
    }

    const queue = new AsyncQueue<AgentEvent>({
      capacity,
      overflowStrategy: options.overflowStrategy,
      coalesce: options.coalesceDeltas === false ? undefined : coalesceAgentDelta,
      isPriority: isTerminalAgentEvent,
      priorityReserve: 1,
    });
    this.queue = queue;
    this.externalSignal = options.signal;
    if (this.externalSignal?.aborted) {
      this.cancelWithReason(this.externalSignal.reason);
    } else if (this.externalSignal) {
      this.onExternalAbort = () => this.cancelWithReason(this.externalSignal?.reason);
      this.externalSignal.addEventListener('abort', this.onExternalAbort, { once: true });
    }

    this.result = (async () => {
      try {
        return await executor({
          emit: event => {
            queue.push(event);
          },
          emitAsync: event => queue.pushAsync(event, { signal: this.abortController.signal }),
          fail: error => queue.fail(error),
          close: () => queue.close(),
          signal: this.abortController.signal,
        });
      } catch (error) {
        queue.fail(error);
        throw error;
      } finally {
        queue.close();
        this.detachExternalSignal();
      }
    })();

    // Preserve result rejection for callers while preventing an abandoned
    // stream from becoming a process-level unhandled rejection.
    void this.result.catch(() => undefined);
  }

  get bufferedEventCount(): number {
    return this.queue.bufferedSize;
  }

  get pendingConsumerCount(): number {
    return this.queue.pendingConsumerCount;
  }

  get pendingProducerCount(): number {
    return this.queue.pendingProducerCount;
  }

  get isCancelled(): boolean {
    return this.abortController.signal.aborted;
  }

  cancel(reason?: string): void {
    this.cancelWithReason(reason);
  }

  [Symbol.asyncIterator](): AsyncIterator<AgentEvent> {
    const iterator = this.queue[Symbol.asyncIterator]();
    let returned = false;
    return {
      next: () => iterator.next(),
      return: async (): Promise<QueueResult<AgentEvent>> => {
        if (!returned) {
          returned = true;
          await iterator.return?.();
          this.cancel('AgentRunStream consumer stopped before completion.');
        }
        return { value: undefined as never, done: true };
      },
      throw: async (error?: unknown): Promise<QueueResult<AgentEvent>> => {
        if (!returned) {
          returned = true;
          await iterator.return?.();
          this.cancelWithReason(error);
        }
        throw error;
      },
    };
  }

  private cancelWithReason(reason?: unknown): void {
    if (this.abortController.signal.aborted) {
      return;
    }
    const error = asAbortError(reason);
    this.abortController.abort(error);
    this.queue.cancel(error);
    this.detachExternalSignal();
  }

  private detachExternalSignal(): void {
    if (this.externalSignal && this.onExternalAbort) {
      this.externalSignal.removeEventListener('abort', this.onExternalAbort);
    }
  }
}
