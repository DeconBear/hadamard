import { describe, expect, it } from 'vitest';
import { hcanvasAccessUrls, hcanvasUiRequiresToken, isLoopbackHostname } from '../src/hcanvas/server.js';

describe('Hcanvas remote access helpers', () => {
  it('recognizes loopback hosts', () => {
    expect(isLoopbackHostname('127.0.0.1')).toBe(true);
    expect(isLoopbackHostname('localhost')).toBe(true);
    expect(isLoopbackHostname('[::1]')).toBe(true);
    expect(isLoopbackHostname('192.168.1.20')).toBe(false);
    expect(isLoopbackHostname('hcanvas.example')).toBe(false);
  });

  it('requires the UI token outside loopback or with an external Host header', () => {
    expect(hcanvasUiRequiresToken('127.0.0.1', '127.0.0.1:4319')).toBe(false);
    expect(hcanvasUiRequiresToken('localhost', 'localhost:4319')).toBe(false);
    expect(hcanvasUiRequiresToken('127.0.0.1', 'hcanvas.example:4319')).toBe(true);
    expect(hcanvasUiRequiresToken('0.0.0.0', '127.0.0.1:4319')).toBe(true);
    expect(hcanvasUiRequiresToken('0.0.0.0', undefined)).toBe(true);
  });

  it('returns a loopback url first for wildcard binds, never 0.0.0.0', () => {
    const urls = hcanvasAccessUrls('0.0.0.0', 4319);
    expect(urls[0]).toBe('http://127.0.0.1:4319/');
    expect(urls.every(url => !url.includes('0.0.0.0'))).toBe(true);
    expect(hcanvasAccessUrls('127.0.0.1', 4319)).toEqual(['http://127.0.0.1:4319/']);
  });
});
