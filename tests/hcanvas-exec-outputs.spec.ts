import { describe, expect, it, vi } from 'vitest';
import { EXEC_OUTPUT_LIMITS, renderStoredOutputsHtml, type HcStoredOutput } from '../src/hcanvas/execOutputs.js';
import { eventsToStoredOutputs } from '../src/hcanvas/client/execCell.js';
import { persistKernelOutputAssets, type KernelOutputRequest } from '../src/hcanvas/client/kernelOutputAssets.js';

function videoOutput(overrides: Partial<Extract<HcStoredOutput, { kind: 'video' }>> = {}): Extract<HcStoredOutput, { kind: 'video' }> {
  return {
    id: 'out_video',
    kind: 'video',
    mime: 'video/mp4',
    url: 'data:video/mp4;base64,AAAAIGZ0eXBpc29t',
    ...overrides,
  };
}

describe('Hcanvas video outputs', () => {
  it('renders a native video element with controls and the source MIME', () => {
    const html = renderStoredOutputsHtml([videoOutput({ width: 160, height: 90 })]);
    expect(html).toContain('<video');
    expect(html).toContain('controls');
    expect(html).toContain('playsinline');
    expect(html).toContain('class="exec-out-video"');
    expect(html).toContain('width="160"');
    expect(html).toContain('height="90"');
    expect(html).toContain('type="video/mp4"');
    expect(html).toContain('data:video/mp4;base64,AAAAIGZ0eXBpc29t');
  });

  it('converts a video MIME bundle to a stored video output', () => {
    const outputs = eventsToStoredOutputs([{ kind: 'display', data: { 'video/mp4': 'AAAAIGZ0eXBpc29t' } }]);
    expect(outputs).toHaveLength(1);
    expect(outputs[0]).toMatchObject({ kind: 'video', mime: 'video/mp4', url: 'data:video/mp4;base64,AAAAIGZ0eXBpc29t' });
  });

  it('drops videos above the client MIME cap and keeps the limit explicit', () => {
    const oversized = 'A'.repeat(EXEC_OUTPUT_LIMITS.video + 1);
    expect(eventsToStoredOutputs([{ kind: 'display', data: { 'video/mp4': oversized } }])).toHaveLength(0);
  });

  it('persists a video data URL as a workspace asset', async () => {
    const request = vi.fn(async (_pathname: string, _init?: RequestInit) => ({ asset: { id: 'asset_video', url: '/api/assets/raw/token/asset_video', mime: 'video/mp4', size: 12 } }));
    const persisted = await persistKernelOutputAssets([videoOutput()], { sessionId: 'session_one', executionId: 'exec_one' }, { request: request as unknown as KernelOutputRequest });
    expect(request).toHaveBeenCalledTimes(1);
    const init = request.mock.calls[0]?.[1];
    expect(init).toMatchObject({ method: 'POST' });
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ mime: 'video/mp4', name: 'kernel-output.mp4', base64: 'AAAAIGZ0eXBpc29t' });
    expect(persisted[0]).toMatchObject({ kind: 'video', mime: 'video/mp4', url: '/api/assets/raw/token/asset_video', assetId: 'asset_video', size: 12 });
  });

  it('keeps data URLs when the asset sink is unavailable', async () => {
    const request = vi.fn(async () => { throw new Error('offline'); });
    const persisted = await persistKernelOutputAssets([videoOutput()], { sessionId: 'session_one', executionId: 'exec_one' }, { request: request as unknown as KernelOutputRequest });
    expect(persisted[0]).toMatchObject({ kind: 'video', url: 'data:video/mp4;base64,AAAAIGZ0eXBpc29t' });
  });
});
