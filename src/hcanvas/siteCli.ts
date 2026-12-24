import path from 'node:path';

import {
  listHcSiteDaemons,
  readHcSiteDaemonLogs,
  restartHcSiteDaemon,
  runHcSiteDaemonWorker,
  startHcSiteDaemon,
  stopHcSiteDaemon,
  type HcSiteDaemonSelector,
} from './siteDaemon.js';
import { startHcSiteServer } from './siteServer.js';

export interface HcSiteCliArgs {
  positionals: string[];
  flags: Record<string, string | true>;
}

export interface HcSiteCliDeps {
  openBrowser(url: string): void;
  print(value: unknown, pretty?: boolean): void;
}

function flagString(args: HcSiteCliArgs, name: string): string | undefined {
  const value = args.flags[name];
  return typeof value === 'string' ? value : undefined;
}

function flagBool(args: HcSiteCliArgs, name: string): boolean {
  return args.flags[name] === true || args.flags[name] === 'true' || args.flags[name] === '1';
}

function portFlag(args: HcSiteCliArgs, fallback?: number): number | undefined {
  const raw = flagString(args, 'port');
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) throw new Error('Invalid port: ' + raw);
  return value;
}

function selectorFrom(args: HcSiteCliArgs, required = false): HcSiteDaemonSelector {
  const selector: HcSiteDaemonSelector = {
    ...(args.positionals[2] ? { id: args.positionals[2] } : {}),
    ...(flagString(args, 'id') ? { id: flagString(args, 'id') } : {}),
    ...(portFlag(args) !== undefined ? { port: portFlag(args) } : {}),
    ...(flagString(args, 'target') ? { target: path.resolve(flagString(args, 'target')!) } : {}),
  };
  if (required && !selector.id && selector.port === undefined && !selector.target) {
    throw new Error('Specify a site instance id, --port <n>, or --target <path>.');
  }
  return selector;
}

async function serveForeground(args: HcSiteCliArgs, deps: HcSiteCliDeps, pretty: boolean): Promise<void> {
  const target = args.positionals[2];
  if (!target) throw new Error('site serve requires a static site directory or .html file');
  const server = await startHcSiteServer(path.resolve(target), {
    port: portFlag(args, 4320),
    host: flagString(args, 'host') || '127.0.0.1',
  });
  deps.print({ ok: true, mode: 'static-readonly', background: false, url: server.url, urls: server.urls, path: server.path, singleFile: server.singleFile, execution: false, pid: process.pid }, pretty);
  if (flagBool(args, 'open') && !flagBool(args, 'no-open')) deps.openBrowser(server.url);
  const shutdown = async (): Promise<void> => {
    await server.close().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => { void shutdown(); });
  process.on('SIGTERM', () => { void shutdown(); });
  await new Promise<void>(() => undefined);
}

async function startBackground(args: HcSiteCliArgs, deps: HcSiteCliDeps, pretty: boolean): Promise<void> {
  const target = args.positionals[2];
  if (!target) throw new Error('site start requires a static site directory or .html file');
  const result = await startHcSiteDaemon({
    target: path.resolve(target),
    port: portFlag(args, 4320),
    host: flagString(args, 'host') || '127.0.0.1',
  });
  deps.print({ ok: true, mode: 'static-readonly-background', background: true, ...result, execution: false }, pretty);
  if (flagBool(args, 'open') && !flagBool(args, 'no-open')) deps.openBrowser(result.site.url);
}

/** CLI surface for foreground and managed background static sites. Runs without an Hcanvas daemon connection. */
export async function runHcanvasSiteCommand(args: HcSiteCliArgs, deps: HcSiteCliDeps): Promise<void> {
  const sub = args.positionals[1];
  const pretty = flagBool(args, 'pretty');
  if (sub === 'serve') { await serveForeground(args, deps, pretty); return; }
  if (sub === 'start') { await startBackground(args, deps, pretty); return; }
  if (sub === 'worker') {
    const id = flagString(args, 'id') || args.positionals[2];
    if (!id) throw new Error('The site worker requires an instance id.');
    await runHcSiteDaemonWorker(id);
    return;
  }
  if (sub === 'status' || sub === 'list') {
    const selector = selectorFrom(args);
    const sites = await listHcSiteDaemons(selector);
    deps.print({ ok: true, background: true, count: sites.length, sites, ...(args.positionals[2] || args.flags.id || args.flags.port || args.flags.target ? { site: sites[0] || null } : {}) }, pretty);
    return;
  }
  if (sub === 'stop') {
    const site = await stopHcSiteDaemon(selectorFrom(args, true), { force: flagBool(args, 'force') });
    deps.print({ ok: true, background: true, site }, pretty);
    return;
  }
  if (sub === 'restart') {
    const result = await restartHcSiteDaemon(selectorFrom(args, true), {
      force: flagBool(args, 'force'),
      host: flagString(args, 'host'),
      port: portFlag(args),
    });
    deps.print({ ok: true, mode: 'static-readonly-background', background: true, ...result, execution: false }, pretty);
    if (flagBool(args, 'open') && !flagBool(args, 'no-open')) deps.openBrowser(result.site.url);
    return;
  }
  if (sub === 'logs') {
    const lines = Number(flagString(args, 'lines') || 80);
    if (!Number.isInteger(lines) || lines < 1 || lines > 5000) throw new Error('Invalid --lines value; expected 1..5000.');
    const result = await readHcSiteDaemonLogs(selectorFrom(args, true), lines);
    deps.print({ ok: true, ...result }, pretty);
    return;
  }
  throw new Error('Unknown site command: ' + (sub || '(missing)') + ' (expected start, serve, status, stop, restart or logs)');
}
