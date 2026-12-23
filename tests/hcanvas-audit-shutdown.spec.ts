import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { describe, expect, it, vi } from 'vitest';

import { beginHcanvasHttpAudit } from '../src/hcanvas/audit/http.js';
import type { HcanvasAuditStore } from '../src/hcanvas/audit/store.js';

function responseWith(settle: (() => void)) {
  const req = { headers: {}, method: 'GET' } as IncomingMessage;
  const res = new EventEmitter() as ServerResponse;
  res.setHeader = vi.fn();
  res.statusCode = 200;
  Object.defineProperty(res, 'writableEnded', { value: false });
  const store = {
    start: () => ({ operationId: 'op_shutdown' }),
    settle,
  } as unknown as HcanvasAuditStore;
  beginHcanvasHttpAudit({ req, res, store, workspace: '/workspace', url: new URL('http://127.0.0.1/api/state') });
  return res;
}

describe('Hcanvas HTTP audit shutdown race', () => {
  it('ignores only the expected SQLite-closed response callback', () => {
    const res = responseWith(() => {
      throw Object.assign(new Error('database is not open'), { code: 'ERR_INVALID_STATE' });
    });
    expect(() => res.emit('close')).not.toThrow();
  });

  it('does not hide unrelated audit settlement failures', () => {
    const res = responseWith(() => { throw new Error('disk failure'); });
    expect(() => res.emit('close')).toThrow('disk failure');
  });
});
