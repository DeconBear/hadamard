import { describe, expect, it } from 'vitest';
import { readWrapPreference, syncWrapButton, wrapActionLabel, wrapStorageKey, writeWrapPreference } from '../src/hcanvas/client/wrapPreference.js';

describe('Hcanvas word-wrap preferences', () => {
  it('returns action labels without adding visible explanatory text', () => {
    expect(wrapActionLabel('zh', true)).toBe('取消自动换行');
    expect(wrapActionLabel('zh', false)).toBe('自动换行');
    expect(wrapActionLabel('en', true)).toBe('Disable word wrap');
    expect(wrapActionLabel('en', false)).toBe('Enable word wrap');
  });

  it('uses separate stable keys for files and Notebook cells', () => {
    expect(wrapStorageKey('file', 'root:power_bom.csv')).toBe('hc-wrap:file:root:power_bom.csv');
    expect(wrapStorageKey('notebook-cell', 'nbcell_1')).toBe('hc-wrap:notebook-cell:nbcell_1');
  });

  it('falls back safely when browser storage is unavailable', () => {
    expect(readWrapPreference('missing', true)).toBe(true);
    expect(readWrapPreference('missing', false)).toBe(false);
    expect(() => writeWrapPreference('missing', true)).not.toThrow();
  });
});
