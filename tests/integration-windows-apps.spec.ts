import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { detectHadamardWindows, detectHcanvasWindows } from '../src/integrations/windowsApps.js';

const previousHadamard = process.env.HADAMARD_APP_PATH;
const previousHcanvas = process.env.HCANVAS_APP_PATH;

beforeAll(() => {
  process.env.HADAMARD_APP_PATH = process.execPath;
  process.env.HCANVAS_APP_PATH = process.execPath;
});

afterAll(() => {
  if (previousHadamard === undefined) delete process.env.HADAMARD_APP_PATH; else process.env.HADAMARD_APP_PATH = previousHadamard;
  if (previousHcanvas === undefined) delete process.env.HCANVAS_APP_PATH; else process.env.HCANVAS_APP_PATH = previousHcanvas;
});

describe('Windows app detection', () => {
  it('honours the explicit install path override for both products', () => {
    expect(detectHadamardWindows()).toMatchObject({ installed: true, path: process.execPath });
    expect(detectHcanvasWindows()).toMatchObject({ installed: true, path: process.execPath });
  });

  it('can disable OS app scanning for deterministic environments', () => {
    const previous = process.env.HADAMARD_DISABLE_APP_DETECTION;
    process.env.HADAMARD_DISABLE_APP_DETECTION = '1';
    try {
      expect(detectHadamardWindows()).toMatchObject({ installed: false, supported: process.platform === 'win32' });
      expect(detectHcanvasWindows()).toMatchObject({ installed: false, supported: process.platform === 'win32' });
    } finally {
      if (previous === undefined) delete process.env.HADAMARD_DISABLE_APP_DETECTION;
      else process.env.HADAMARD_DISABLE_APP_DETECTION = previous;
    }
  });
});
