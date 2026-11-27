import { describe, expect, it, vi } from 'vitest';
import { getWindowSessionId } from '../src/hcanvas/client/windowSession.js';

describe('Window session identity', () => {
  it('persists a stable per-window id across reloads', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => { values.set(key, value); } };
    const createId = vi.fn(() => 'session_window');
    expect(getWindowSessionId(storage, '/workspace', createId)).toBe('session_window');
    expect(getWindowSessionId(storage, '/workspace', createId)).toBe('session_window');
    expect(createId).toHaveBeenCalledTimes(1);
  });

  it('keeps workspaces isolated and survives storage denial', () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) || null, setItem: (key: string, value: string) => { values.set(key, value); } };
    getWindowSessionId(storage, 'one', () => 'one-id');
    expect(getWindowSessionId(storage, 'two', () => 'two-id')).toBe('two-id');
    const denied = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined };
    expect(getWindowSessionId(denied, 'one', () => 'fallback')).toBe('fallback');
  });
});
