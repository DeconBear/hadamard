// HTTP route helper for the Hcanvas Git v1 API (/api/git/*).
// Auth and audit are handled by server.ts before this helper is called.
import type { IncomingMessage, ServerResponse } from 'node:http';

import { HcGitError } from './errors.js';
import { HcGitService } from './service.js';

export interface HcGitRoutesOptions {
  workspace: string;
  json: (res: ServerResponse, status: number, payload: unknown) => void;
  readBody: (req: IncomingMessage) => Promise<Record<string, unknown>>;
  /** Optional pre-built service (used by tests); otherwise one is created per route helper. */
  service?: HcGitService;
}

export type HcGitRouteHandler = (
  pathname: string,
  req: IncomingMessage,
  url: URL,
  res: ServerResponse,
) => Promise<boolean>;

const GET_ROUTES = new Set(['/api/git/state', '/api/git/log', '/api/git/compare', '/api/git/diff']);
const POST_ROUTES = new Set([
  '/api/git/init',
  '/api/git/delete',
  '/api/git/identity',
  '/api/git/stage',
  '/api/git/unstage',
  '/api/git/discard',
  '/api/git/commit',
  '/api/git/branch/create',
  '/api/git/branch/switch',
  '/api/git/branch/rename',
  '/api/git/branch/delete',
  '/api/git/merge',
  '/api/git/revert',
  '/api/git/continue',
  '/api/git/abort',
  '/api/git/fetch',
  '/api/git/pull',
  '/api/git/push',
  '/api/git/ignore',
  '/api/git/restore',
]);

function queryValue(url: URL, name: string): string | undefined {
  const value = url.searchParams.get(name);
  return value === null ? undefined : value;
}

/**
 * Create the /api/git route handler. Returns true when the request belongs to
 * the Git API (including 404/405 responses), false for every other pathname.
 */
export function createHcGitRoutes(options: HcGitRoutesOptions): HcGitRouteHandler {
  const service = options.service ?? new HcGitService({ workspace: options.workspace });
  const { json, readBody } = options;

  return async (pathname, req, url, res) => {
    if (pathname !== '/api/git' && !pathname.startsWith('/api/git/')) return false;

    // Literal path only (no trailing slash alias, no regex routes).
    const method = (req.method || 'GET').toUpperCase();
    const allowed = GET_ROUTES.has(pathname) ? 'GET' : POST_ROUTES.has(pathname) ? 'POST' : null;
    if (!allowed) {
      json(res, 404, {
        ok: false,
        error: 'Not found: ' + pathname,
        code: 'validation_error',
        hint: 'Check the /api/git endpoint path.',
      });
      return true;
    }
    if (method !== allowed) {
      res.setHeader('allow', allowed);
      json(res, 405, {
        ok: false,
        error: 'Method not allowed: ' + method + ' ' + pathname,
        code: 'validation_error',
        hint: 'Use ' + allowed + ' ' + pathname + '.',
      });
      return true;
    }

    try {
      let payload: unknown;
      if (allowed === 'GET') {
        if (pathname === '/api/git/state') payload = await service.state();
        else if (pathname === '/api/git/log') {
          payload = await service.log({
            scope: queryValue(url, 'scope'),
            limit: queryValue(url, 'limit'),
            skip: queryValue(url, 'skip'),
          });
        } else if (pathname === '/api/git/compare') {
          payload = await service.compare({
            commit: queryValue(url, 'commit'),
            base: queryValue(url, 'base'),
            head: queryValue(url, 'head'),
          });
        } else {
          payload = await service.diff({
            mode: queryValue(url, 'mode'),
            path: queryValue(url, 'path'),
            commit: queryValue(url, 'commit'),
            base: queryValue(url, 'base'),
            head: queryValue(url, 'head'),
            full: queryValue(url, 'full'),
          });
        }
      } else {
        const body = await readBody(req);
        switch (pathname) {
          case '/api/git/init': payload = await service.init(); break;
          case '/api/git/delete': payload = await service.deleteRepository(body); break;
          case '/api/git/identity': payload = await service.identity(body); break;
          case '/api/git/stage': payload = await service.stage(body); break;
          case '/api/git/unstage': payload = await service.unstage(body); break;
          case '/api/git/discard': payload = await service.discard(body); break;
          case '/api/git/commit': payload = await service.commit(body); break;
          case '/api/git/branch/create': payload = await service.branchCreate(body); break;
          case '/api/git/branch/switch': payload = await service.branchSwitch(body); break;
          case '/api/git/branch/rename': payload = await service.branchRename(body); break;
          case '/api/git/branch/delete': payload = await service.branchDelete(body); break;
          case '/api/git/merge': payload = await service.merge(body); break;
          case '/api/git/revert': payload = await service.revert(body); break;
          case '/api/git/continue': payload = await service.continueOperation(); break;
          case '/api/git/abort': payload = await service.abortOperation(); break;
          case '/api/git/fetch': payload = await service.fetch(body); break;
          case '/api/git/pull': payload = await service.pull(body); break;
          case '/api/git/push': payload = await service.push(body); break;
          case '/api/git/ignore': payload = await service.ignore(body); break;
          case '/api/git/restore': payload = await service.restore(body); break;
          default: throw new HcGitError('Unknown Git endpoint: ' + pathname, 404, 'validation_error');
        }
      }
      json(res, 200, payload);
      return true;
    } catch (error) {
      if (error instanceof HcGitError) {
        let state: unknown;
        try { state = await service.state(); } catch { state = undefined; }
        json(res, error.status, {
          ok: false,
          error: error.message,
          code: error.code,
          ...(error.hint ? { hint: error.hint } : {}),
          ...(state !== undefined ? { state } : {}),
        });
        return true;
      }
      throw error;
    }
  };
}
