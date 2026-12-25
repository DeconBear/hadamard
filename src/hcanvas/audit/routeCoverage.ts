import { HCANVAS_CLI_COMMAND_COVERAGE } from './cliCoverage.js';

export interface HcCliRouteCoverage {
  command: string;
  routes: readonly string[];
}

export const HCANVAS_CLI_ROUTE_COVERAGE: readonly HcCliRouteCoverage[] = [
  { command: 'status', routes: ['/api/state'] },
  { command: 'context', routes: ['/api/context'] },
  { command: 'agent', routes: ['/api/agent/windows', '/api/agent/requests', '/api/agent/tasks'] },
  { command: 'open', routes: ['/api/agent/requests'] },
  { command: 'settings', routes: ['/api/settings'] },
  { command: 'assets', routes: ['/api/assets'] },
  { command: 'jobs', routes: ['/api/jobs'] },
  { command: 'resolve', routes: ['/api/resolve'] },
  { command: 'docs', routes: ['/api/docs'] },
  { command: 'read', routes: ['/api/docs/:docId', '/api/docs/:docId/read'] },
  { command: 'lint', routes: ['/api/docs/:docId/read'] },
  { command: 'compose', routes: ['/api/docs', '/api/docs/:docId/apply'] },
  { command: 'apply', routes: ['/api/docs/:docId/apply'] },
  { command: 'propose', routes: ['/api/docs/:docId/proposals'] },
  { command: 'proposal', routes: ['/api/docs/:docId/proposals'] },
  { command: 'annotations', routes: ['/api/docs/:docId/annotations'] },
  { command: 'import-scene', routes: ['/api/docs/:docId/apply'] },
  { command: 'export-scene', routes: ['/api/docs/:docId', '/api/docs/:docId/apply'] },
  { command: 'export', routes: ['/api/export'] },
  { command: 'masters', routes: ['/api/masters'] },
  { command: 'sessions', routes: ['/api/sessions'] },
  { command: 'audit', routes: ['/api/audit/operations'] },
  { command: 'git', routes: ['/api/git/state', '/api/git/log', '/api/git/compare', '/api/git/diff', '/api/git/init', '/api/git/identity', '/api/git/stage', '/api/git/unstage', '/api/git/discard', '/api/git/commit', '/api/git/branch/create', '/api/git/branch/switch', '/api/git/branch/rename', '/api/git/branch/delete', '/api/git/merge', '/api/git/revert', '/api/git/continue', '/api/git/abort', '/api/git/fetch', '/api/git/pull', '/api/git/push', '/api/git/ignore', '/api/git/restore'] },
] as const;

export function routesForHcanvasCliCommand(command: string): readonly string[] {
  return HCANVAS_CLI_ROUTE_COVERAGE.find(entry => entry.command === command)?.routes || [];
}

export function assertHcanvasCliRouteCoverage(): void {
  for (const entry of HCANVAS_CLI_COMMAND_COVERAGE) {
    const routes = routesForHcanvasCliCommand(entry.command);
    if (entry.transport === 'service' && routes.length === 0) throw new Error('Missing route audit coverage for CLI command: ' + entry.command);
    if (entry.transport === 'local' && routes.length !== 0) throw new Error('Local CLI command unexpectedly declares service routes: ' + entry.command);
  }
}
