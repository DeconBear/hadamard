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

function promptHiddenPassword(message: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const input = process.stdin;
    const output = process.stdout;
    let value = '';
    let settled = false;
    const wasRaw = Boolean(input.isRaw);
    const cleanup = (): void => {
      input.off('data', onData);
      if (input.isTTY && input.setRawMode) input.setRawMode(wasRaw);
      input.pause();
      output.write('\n');
    };
    const finish = (error?: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error); else resolve(value);
    };
    const onData = (chunk: Buffer | string): void => {
      const text = String(chunk);
      for (const ch of text) {
        if (ch === '\u0003') { finish(new Error('Password entry cancelled.')); return; }
        if (ch === '\r' || ch === '\n') { finish(); return; }
        if (ch === '\u007f' || ch === '\b') { value = [...value].slice(0, -1).join(''); continue; }
        if (ch >= ' ' && ch !== '\u007f') value += ch;
      }
    };
    output.write(message);
    if (input.isTTY && input.setRawMode) input.setRawMode(true);
    input.on('data', onData);
    input.resume();
  });
}

async function resolveAuthPassword(confirm: boolean): Promise<string> {
  const fromEnv = process.env.HCANVAS_SITE_PASSWORD;
  if (fromEnv !== undefined) {
    if (fromEnv.length < 8) throw new Error('HCANVAS_SITE_PASSWORD must contain at least 8 characters.');
    return fromEnv;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error('Password authentication requires an interactive terminal or HCANVAS_SITE_PASSWORD. Do not pass passwords in command-line arguments.');
  }
  const password = await promptHiddenPassword('Site password: ');
  if (password.length < 8) throw new Error('Site password must contain at least 8 characters.');
  if (confirm) {
    const repeated = await promptHiddenPassword('Confirm password: ');
    if (password !== repeated) throw new Error('Passwords do not match.');
  }
  return password;
}

async function serveForeground(args: HcSiteCliArgs, deps: HcSiteCliDeps, pretty: boolean): Promise<void> {
  const target = args.positionals[2];
  if (!target) throw new Error('site serve requires a static site directory or .html file');
  const auth = flagBool(args, 'auth');
  const password = auth ? await resolveAuthPassword(true) : undefined;
  const server = await startHcSiteServer(path.resolve(target), {
    port: portFlag(args, 4320),
    host: flagString(args, 'host') || '127.0.0.1',
    ...(auth ? { auth: { password: password!, secureCookie: flagBool(args, 'secure-cookie') } } : {}),
  });
  deps.print({ ok: true, mode: 'static-readonly', background: false, url: server.url, urls: server.urls, path: server.path, singleFile: server.singleFile, auth: server.authEnabled, execution: false, pid: process.pid }, pretty);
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
  const auth = flagBool(args, 'auth');
  const password = auth ? await resolveAuthPassword(true) : undefined;
  const result = await startHcSiteDaemon({
    target: path.resolve(target),
    port: portFlag(args, 4320),
    host: flagString(args, 'host') || '127.0.0.1',
    auth,
    password,
    secureCookie: flagBool(args, 'secure-cookie'),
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
    const selector = selectorFrom(args, true);
    const matches = await listHcSiteDaemons(selector);
    const current = matches.length === 1 ? matches[0] : null;
    if (flagBool(args, 'auth') && current && !current.auth) throw new Error('This instance is not password protected. Stop it, then use site start --auth to enable authentication.');
    const password = current?.auth ? await resolveAuthPassword(false) : undefined;
    const result = await restartHcSiteDaemon(selector, {
      force: flagBool(args, 'force'),
      host: flagString(args, 'host'),
      port: portFlag(args),
      password,
      secureCookie: args.flags['secure-cookie'] !== undefined ? flagBool(args, 'secure-cookie') : undefined,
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
