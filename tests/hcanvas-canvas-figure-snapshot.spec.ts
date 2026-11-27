import { describe, expect, it } from 'vitest';
import { canvasFigureSnapshot } from '../src/hcanvas/client/canvasFigureSnapshot.js';
import type { HcPage } from '../src/hcanvas/types.js';

describe('Canvas Figure SVG snapshot', () => {
  it('renders only selected shapes, arrows and text into a bounded static SVG', () => {
    const page: HcPage = {
      id: 'page_one', name: 'Principle', mode: 'infinite', width: 2000, height: 1200, background: '#faf8f1',
      blocks: [
        { id: 'shape_one', type: 'shape', shape: 'rect', text: 'Input', x: 100, y: 100, w: 200, h: 100, z: 1, style: { fill: '#6651b8', color: '#ffffff' } },
        { id: 'arrow_one', type: 'arrow', x: 300, y: 150, w: 150, h: 0, z: 2, points: [{ x: 0, y: 0 }, { x: 150, y: 0 }] },
        { id: 'text_one', type: 'text', text: 'Principle & proof', x: 460, y: 110, w: 240, h: 80, z: 3 },
        { id: 'not_selected', type: 'text', text: 'Must not appear', x: 900, y: 900, w: 200, h: 100, z: 4 },
      ],
    };
    const snapshot = canvasFigureSnapshot(page, ['shape_one', 'arrow_one', 'text_one']);
    expect(snapshot.svg).toContain('Principle &amp; proof');
    expect(snapshot.svg).toContain('Input');
    expect(snapshot.svg).toContain('polygon');
    expect(snapshot.svg).not.toContain('Must not appear');
    expect(snapshot.svg).not.toContain('<script');
    expect(snapshot.width).toBe(648);
    expect(snapshot.height).toBe(148);
  });

  it('rejects an empty selection', () => {
    const page: HcPage = { id: 'page_empty', name: 'Empty', mode: 'infinite', width: 1000, height: 1000, background: '#fff', blocks: [] };
    expect(() => canvasFigureSnapshot(page, [])).toThrow('Select at least one');
  });
});
