// Thin fetch wrappers around the /api/git contract shared by the panel, dialogs and diff tabs.
import type {
  HcGitActionResponse, HcGitCompareResponse, HcGitDiffResponse, HcGitLogResponse, HcGitState,
} from '../git/types.js';

export type GitRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

export interface GitCompareQueryInput { commit?: string; base?: string; head?: string }

export interface GitDiffQueryInput {
  mode: 'commit' | 'range' | 'worktree';
  path: string;
  commit?: string;
  base?: string;
  head?: string;
  full?: boolean;
}

export function gitCompareQuery(input: GitCompareQueryInput): string {
  const parts: string[] = [];
  if (input.commit) parts.push('commit=' + encodeURIComponent(input.commit));
  if (input.base) parts.push('base=' + encodeURIComponent(input.base));
  if (input.head) parts.push('head=' + encodeURIComponent(input.head));
  return parts.join('&');
}

export function gitDiffQuery(input: GitDiffQueryInput): string {
  const parts: string[] = ['mode=' + encodeURIComponent(input.mode), 'path=' + encodeURIComponent(input.path)];
  if (input.mode === 'commit' && input.commit) parts.push('commit=' + encodeURIComponent(input.commit));
  if (input.base) parts.push('base=' + encodeURIComponent(input.base));
  if (input.head) parts.push('head=' + encodeURIComponent(input.head));
  if (input.full) parts.push('full=1');
  return parts.join('&');
}

export interface GitApi {
  state(): Promise<HcGitState>;
  log(scope: 'all' | 'current', limit?: number, skip?: number): Promise<HcGitLogResponse>;
  compare(input: GitCompareQueryInput): Promise<HcGitCompareResponse>;
  diff(input: GitDiffQueryInput): Promise<HcGitDiffResponse>;
  post<T = HcGitActionResponse>(endpoint: string, body?: Record<string, unknown>): Promise<T>;
}

export function createGitApi(request: GitRequest): GitApi {
  const get = <T>(path: string): Promise<T> => request<T>(path);
  const compare = (input: GitCompareQueryInput): Promise<HcGitCompareResponse> => {
    const query = gitCompareQuery(input);
    return get<HcGitCompareResponse>('/api/git/compare' + (query ? '?' + query : ''));
  };
  return {
    state: () => get<HcGitState>('/api/git/state'),
    log: (scope, limit = 200, skip = 0) => get<HcGitLogResponse>('/api/git/log?scope=' + encodeURIComponent(scope) + '&limit=' + limit + '&skip=' + skip),
    compare,
    diff: input => get<HcGitDiffResponse>('/api/git/diff?' + gitDiffQuery(input)),
    post: <T = HcGitActionResponse>(endpoint: string, body: Record<string, unknown> = {}): Promise<T> =>
      request<T>('/api/git/' + endpoint, { method: 'POST', body: JSON.stringify(body) }),
  };
}

export interface GitWriteOptions { success?: string }
export type GitWrite = (endpoint: string, body?: Record<string, unknown>, options?: GitWriteOptions) => Promise<HcGitActionResponse | null>;
