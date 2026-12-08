import { describe, expect, it } from 'vitest';

import { openSourceEditorFor } from '../src/hcanvas/client/sourceEditor.js';
import type { HcBlock, HcDocument, HcOp, HcPage } from '../src/hcanvas/types.js';

describe('Hcanvas source editor concurrency', () => {
  it('passes the original page token when saving a canvas block', async () => {
    const page: HcPage = { id: 'page_code', name: 'Code', mode: 'canvas', width: 1280, height: 720, background: '#fff', blocks: [] };
    const block: HcBlock = { id: 'block_code', type: 'code', code: 'before', x: 0, y: 0, w: 100, h: 100, z: 0 };
    let save: ((next: string) => Promise<boolean>) | undefined;
    const calls: Array<{ ops: HcOp[]; options?: { basePageTokens?: Record<string, string> } }> = [];
    openSourceEditorFor({
      page,
      block,
      pageToken: 'original-page-token',
      openCodeModal(options) { save = options.save; },
      async applyOps(ops, options) {
        calls.push({ ops, options });
        return { id: 'doc_saved' } as HcDocument;
      },
    });
    await expect(save!('after')).resolves.toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.options?.basePageTokens).toEqual({ page_code: 'original-page-token' });
    expect(calls[0]?.ops[0]).toMatchObject({ op: 'set_block_code', code: 'after' });
  });
});
