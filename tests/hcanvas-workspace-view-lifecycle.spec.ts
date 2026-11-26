import { describe, expect, it, vi } from 'vitest';
import { WorkspaceViewLifecycle } from '../src/hcanvas/client/workspaceViewLifecycle.js';

describe('WorkspaceViewLifecycle', () => {
  it('flushes the tracked view and disposes it once', async () => {
    const lifecycle = new WorkspaceViewLifecycle();
    const flush = vi.fn(async () => undefined);
    const dispose = vi.fn();
    lifecycle.track('notebook', { flush, dispose });
    await lifecycle.flush('notebook');
    lifecycle.dispose('notebook');
    lifecycle.dispose('notebook');
    await Promise.resolve();
    expect(flush).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(1);
    await lifecycle.flush('notebook');
    expect(flush).toHaveBeenCalledTimes(2);
  });

  it('isolates flush and disposal failures', async () => {
    const lifecycle = new WorkspaceViewLifecycle();
    const dispose = vi.fn();
    lifecycle.track('broken', { flush: () => Promise.reject(new Error('save failed')), dispose });
    lifecycle.dispose('broken');
    await Promise.resolve();
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(() => lifecycle.dispose('missing')).not.toThrow();
    await expect(lifecycle.flush('missing')).resolves.toBeUndefined();
  });
});
