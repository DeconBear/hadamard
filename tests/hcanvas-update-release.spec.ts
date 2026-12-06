import { describe, expect, it } from 'vitest';

import { compareVersions, fetchHcanvasRelease, HCANVAS_SITE_LATEST, HCANVAS_UPDATE_PAGE, parseVersion, releaseInfoFromGithub, releaseInfoFromSite, selectHcanvasRelease, type GithubRelease } from '../src/hcanvas/updateRelease.js';


const siteLatest = (version = '0.1.21', downloads = [{ url: 'https://github.com/DeconBear/hadamard/releases/download/hcanvas-v0.1.21/Hadamard-Canvas-Setup-0.1.21.exe' }]) => ({
  tag: 'hcanvas-v' + version,
  version,
  name: 'Hcanvas ' + version,
  publishedAt: '2026-12-06T00:00:00Z',
  htmlUrl: 'https://github.com/DeconBear/hadamard/releases/tag/hcanvas-v' + version,
  downloads,
});

const release = (tag: string, options: Partial<GithubRelease> = {}): GithubRelease => ({
  tag_name: tag,
  name: 'Hcanvas ' + tag,
  body: 'notes',
  html_url: 'https://github.com/DeconBear/hadamard/releases/tag/' + tag,
  published_at: '2026-11-24T00:00:00Z',
  prerelease: false,
  draft: false,
  assets: [],
  ...options,
});

describe('Hcanvas release updates', () => {
  it('parses and compares versions', () => {
    expect(parseVersion('v0.1.4')).toEqual([0, 1, 4]);
    expect(parseVersion('0.1')).toEqual([0, 1, 0]);
    expect(compareVersions('0.1.10', '0.1.4')).toBeGreaterThan(0);
    expect(compareVersions('0.1.4', '0.1.4')).toBe(0);
    expect(compareVersions('0.0.9', '0.1.4')).toBeLessThan(0);
  });

  it('ignores non-Hcanvas, draft and older releases', () => {
    const selected = selectHcanvasRelease([
      release('hcanvas-v0.1.3'),
      release('hcanvas-v0.1.4'),
      release('hcanvas-v0.1.5', { draft: true }),
      release('v9.9.9'),
    ], '0.1.3', 'stable');
    expect(selected?.tag).toBe('hcanvas-v0.1.4');
    expect(selected?.feedBase).toContain('/hcanvas-v0.1.4');
  });

  it('excludes prereleases on stable but includes them on preview', () => {
    const releases = [release('hcanvas-v0.1.5', { prerelease: true })];
    expect(selectHcanvasRelease(releases, '0.1.4', 'stable')).toBeNull();
    expect(selectHcanvasRelease(releases, '0.1.4', 'preview')?.version).toBe('0.1.5');
  });

  it('returns null when current is latest', () => {
    expect(selectHcanvasRelease([release('hcanvas-v0.1.4')], '0.1.4', 'stable')).toBeNull();
  });

  it('fetches and filters GitHub releases', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify([
      release('hcanvas-v0.1.4'),
      release('hcanvas-v0.1.5'),
    ]), { status: 200 })) as unknown as typeof fetch;
    const info = await fetchHcanvasRelease('0.1.4', 'stable', fakeFetch);
    expect(info?.version).toBe('0.1.5');
  });


  it('parses the site latest.json manifest', () => {
    const info = releaseInfoFromSite(siteLatest());
    expect(info?.version).toBe('0.1.21');
    expect(info?.url).toBe(HCANVAS_UPDATE_PAGE);
    expect(info?.feedBase).toContain('/releases/download/hcanvas-v0.1.21');
    expect(releaseInfoFromSite({ version: 'not-a-version' })).toBeNull();
    expect(releaseInfoFromSite(null)).toBeNull();
  });

  it('honors an explicit site feed base', () => {
    const info = releaseInfoFromSite({ ...siteLatest(), feedBase: 'https://www.deconbear.cn/hcanvas/updates/' });
    expect(info?.feedBase).toBe('https://www.deconbear.cn/hcanvas/updates');
  });

  it('uses the site mirror download base when available', () => {
    const info = releaseInfoFromSite(siteLatest('0.1.21', [{
      url: 'https://www.deconbear.cn/hcanvas/downloads/0.1.21/Hadamard-Canvas-Setup-0.1.21.exe',
    }]));
    expect(info?.feedBase).toBe('https://www.deconbear.cn/hcanvas/downloads/0.1.21');
  });

  it('reads stable updates from the site manifest before GitHub', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(HCANVAS_SITE_LATEST)) return new Response(JSON.stringify(siteLatest()), { status: 200 });
      throw new Error('GitHub should not be called for a healthy site manifest');
    }) as unknown as typeof fetch;
    const info = await fetchHcanvasRelease('0.1.20', 'stable', fakeFetch);
    expect(info?.version).toBe('0.1.21');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain(HCANVAS_SITE_LATEST);
  });

  it('falls back to GitHub Releases when the site manifest is unavailable', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(HCANVAS_SITE_LATEST)) return new Response('down', { status: 503 });
      return new Response(JSON.stringify([release('hcanvas-v0.1.5')]), { status: 200 });
    }) as unknown as typeof fetch;
    const info = await fetchHcanvasRelease('0.1.4', 'stable', fakeFetch);
    expect(info?.version).toBe('0.1.5');
    expect(calls.some(url => url.startsWith(HCANVAS_SITE_LATEST))).toBe(true);
    expect(calls.some(url => url.startsWith('https://api.github.com/'))).toBe(true);
  });

  it('checks GitHub when the site still advertises the running version', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.startsWith(HCANVAS_SITE_LATEST)) return new Response(JSON.stringify(siteLatest('0.1.20')), { status: 200 });
      return new Response(JSON.stringify([release('hcanvas-v0.1.21')]), { status: 200 });
    }) as unknown as typeof fetch;
    const info = await fetchHcanvasRelease('0.1.20', 'stable', fakeFetch);
    expect(info?.version).toBe('0.1.21');
    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain('api.github.com');
  });

  it('keeps preview channel on GitHub releases', async () => {
    const calls: string[] = [];
    const fakeFetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      return new Response(JSON.stringify([release('hcanvas-v0.1.22', { prerelease: true })]), { status: 200 });
    }) as unknown as typeof fetch;
    const info = await fetchHcanvasRelease('0.1.21', 'preview', fakeFetch);
    expect(info?.version).toBe('0.1.22');
    expect(calls[0]).toContain('api.github.com');
  });

  it('returns null for an empty release body', () => {
    expect(releaseInfoFromGithub({ tag_name: 'other' })).toBeNull();
    expect(releaseInfoFromGithub({ tag_name: 'hcanvas-v0.1.4', body: undefined })?.notes).toBe('');
  });
});
