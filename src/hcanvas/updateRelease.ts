/** Hcanvas release discovery and update comparison. */
export interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

export interface GithubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  prerelease?: boolean;
  draft?: boolean;
  assets?: GithubReleaseAsset[];
}

export interface HcanvasReleaseInfo {
  version: string;
  tag: string;
  name: string;
  notes: string;
  url: string;
  publishedAt: string;
  prerelease: boolean;
  feedBase: string;
}

export type HcanvasUpdateChannel = 'stable' | 'preview';

export function parseVersion(value: string): number[] | null {
  const match = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:[-+].*)?$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2] || 0), Number(match[3] || 0)];
}

export function compareVersions(a: string, b: string): number {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (let index = 0; index < 3; index += 1) {
    if (left[index]! !== right[index]!) return left[index]! < right[index]! ? -1 : 1;
  }
  return 0;
}

export function releaseInfoFromGithub(release: GithubRelease): HcanvasReleaseInfo | null {
  const tag = typeof release.tag_name === 'string' ? release.tag_name.trim() : '';
  if (!tag.startsWith('hcanvas-v')) return null;
  const version = tag.slice('hcanvas-v'.length);
  if (!parseVersion(version)) return null;
  return {
    version,
    tag,
    name: typeof release.name === 'string' && release.name.trim() ? release.name.trim() : tag,
    notes: typeof release.body === 'string' ? release.body.slice(0, 8000) : '',
    url: typeof release.html_url === 'string' ? release.html_url : 'https://github.com/DeconBear/hadamard/releases/tag/' + encodeURIComponent(tag),
    publishedAt: typeof release.published_at === 'string' ? release.published_at : '',
    prerelease: release.prerelease === true,
    feedBase: 'https://github.com/DeconBear/hadamard/releases/download/' + encodeURIComponent(tag),
  };
}

/** Pick the newest non-draft Hcanvas release newer than current. */
export function selectHcanvasRelease(releases: readonly GithubRelease[], currentVersion: string, channel: HcanvasUpdateChannel): HcanvasReleaseInfo | null {
  let best: HcanvasReleaseInfo | null = null;
  for (const release of releases) {
    if (release.draft === true) continue;
    const info = releaseInfoFromGithub(release);
    if (!info) continue;
    if (channel === 'stable' && info.prerelease) continue;
    if (compareVersions(info.version, currentVersion) <= 0) continue;
    if (!best || compareVersions(info.version, best.version) > 0) best = info;
  }
  return best;
}

export const HCANVAS_UPDATE_PAGE = 'https://www.deconbear.cn/hcanvas/#download';
export const HCANVAS_SITE_LATEST = 'https://www.deconbear.cn/hcanvas/latest.json';

export interface HcanvasSiteDownload {
  id?: string;
  os?: string;
  label?: string;
  file?: string;
  url?: string;
  version?: string;
  size?: number;
  mirror?: boolean;
}

export interface HcanvasSiteLatest {
  tag?: string;
  version?: string;
  name?: string;
  publishedAt?: string;
  htmlUrl?: string;
  downloads?: HcanvasSiteDownload[];
  notes?: string;
  /** Optional site-owned generic update feed (must contain latest.yml). */
  feedBase?: string;
}

function githubFeedBase(tag: string): string {
  return 'https://github.com/DeconBear/hadamard/releases/download/' + encodeURIComponent(tag);
}

function declaredFeedBase(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href.replace(/\/$/u, '') : null;
  } catch {
    return null;
  }
}

function feedBaseFromDownloads(downloads: readonly HcanvasSiteDownload[], tag: string): string {
  const bases = new Set<string>();
  for (const download of downloads) {
    if (typeof download.url !== 'string') continue;
    try {
      const url = new URL(download.url);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') continue;
      bases.add(new URL('.', url).href.replace(/\/$/u, ''));
    } catch {
      // Ignore malformed download links and use the canonical GitHub feed.
    }
  }
  return bases.size === 1 ? [...bases][0]! : githubFeedBase(tag);
}

/** Parse the site-owned latest.json used by https://www.deconbear.cn/hcanvas/#download. */
export function releaseInfoFromSite(payload: unknown): HcanvasReleaseInfo | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const data = payload as HcanvasSiteLatest;
  const version = typeof data.version === 'string' ? data.version.trim().replace(/^v/iu, '') : '';
  const tag = typeof data.tag === 'string' && data.tag.trim() ? data.tag.trim() : 'hcanvas-v' + version;
  if (!tag.startsWith('hcanvas-v') || !parseVersion(version)) return null;
  const downloads = Array.isArray(data.downloads) ? data.downloads.filter(item => item && typeof item === 'object') : [];
  const name = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : 'Hcanvas ' + version;
  return {
    version,
    tag,
    name,
    notes: typeof data.notes === 'string' ? data.notes.slice(0, 8000) : name,
    url: HCANVAS_UPDATE_PAGE,
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : '',
    prerelease: false,
    feedBase: declaredFeedBase(data.feedBase) ?? feedBaseFromDownloads(downloads, tag),
  };
}

async function fetchSiteRelease(fetchImpl: typeof fetch): Promise<HcanvasReleaseInfo> {
  const response = await fetchImpl(HCANVAS_SITE_LATEST + '?t=' + Date.now(), {
    headers: { accept: 'application/json', 'user-agent': 'hcanvas-updater' },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Hcanvas download page request failed: HTTP ' + response.status);
  const release = releaseInfoFromSite(await response.json());
  if (!release) throw new Error('Hcanvas download page returned an invalid version manifest.');
  return release;
}

async function fetchGithubRelease(currentVersion: string, channel: HcanvasUpdateChannel, fetchImpl: typeof fetch): Promise<HcanvasReleaseInfo | null> {
  const response = await fetchImpl('https://api.github.com/repos/DeconBear/hadamard/releases?per_page=30', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'hcanvas-updater' },
  });
  if (!response.ok) throw new Error('GitHub Releases request failed: HTTP ' + response.status);
  const payload = await response.json() as unknown;
  if (!Array.isArray(payload)) throw new Error('GitHub Releases response was not an array');
  return selectHcanvasRelease(payload as GithubRelease[], currentVersion, channel);
}

/**
 * Stable checks read the download page manifest first; GitHub Releases is the
 * fallback when the site is unavailable. Preview builds still use GitHub because
 * latest.json represents the current stable release.
 */
export async function fetchHcanvasRelease(currentVersion: string, channel: HcanvasUpdateChannel, fetchImpl: typeof fetch = fetch): Promise<HcanvasReleaseInfo | null> {
  if (channel === 'stable') {
    try {
      const release = await fetchSiteRelease(fetchImpl);
      const comparison = compareVersions(release.version, currentVersion);
      if (comparison > 0) return release;
      // If the site still advertises the running version, check GitHub as a
      // safety net so a newly published release is not hidden by a stale cache.
      if (comparison === 0) {
        try {
          const github = await fetchGithubRelease(currentVersion, channel, fetchImpl);
          return github && compareVersions(github.version, currentVersion) > 0 ? github : null;
        } catch {
          return null;
        }
      }
      return null;
    } catch {
      // Fall through to GitHub Releases so an unavailable website does not break updates.
    }
  }
  return fetchGithubRelease(currentVersion, channel, fetchImpl);
}
