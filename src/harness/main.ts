import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { startHarnessServer, type HarnessServerHandle } from './server.js';
import { isHarnessPermissionMode } from './contracts.js';
import { createFakeHarnessProvider } from './fakeProvider.js';

interface Args {
  workdir: string;
  workdirExplicit: boolean;
  host: string;
  port: number;
  open: boolean;
  dataDir?: string;
  permissionMode?: string;
  fakeProvider: boolean;
  help: boolean;
}

function parseArgs(argv: readonly string[]): Args {
  const args: Args = { workdir: process.cwd(), workdirExplicit: false, host: '127.0.0.1', port: 0, open: false, fakeProvider: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = (): string => argv[++index] ?? '';
    if (arg === '--workdir' || arg === '-w') { args.workdir = path.resolve(next()); args.workdirExplicit = true; }
    else if (arg === '--host') args.host = next();
    else if (arg === '--port' || arg === '-p') args.port = Number(next()) || 0;
    else if (arg === '--data-dir') args.dataDir = path.resolve(next());
    else if (arg === '--permission-mode') args.permissionMode = next();
    else if (arg === '--fake-provider') args.fakeProvider = true;
    else if (arg === '--open') args.open = true;
    else if (arg === '--web' || arg === '--server') continue;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else if (arg && !arg.startsWith('-') && !args.workdirExplicit) {
      args.workdir = path.resolve(arg);
      args.workdirExplicit = true;
    } else throw new Error('Unknown argument: ' + String(arg));
  }
  return args;
}

function printHelp(): void {
  process.stdout.write([
    'Hadamard Harness',
    '',
    'Usage: hadamard-harness [--web] [options]',
    '',
    'Options:',
    '  -w, --workdir <dir>          Workspace directory (default: current directory)',
    '  -p, --port <port>            Local HTTP port (default: random)',
    '      --fake-provider          Use deterministic fake model (E2E only)',
    '      --host <host>            Bind host (default: 127.0.0.1)',
    '      --data-dir <dir>         Root for Harness workspace data and recent workspaces',
    '      --permission-mode <mode> default | acceptEdits | bypassPermissions',
    '      --open                   Open the UI in the default browser',
    '  -h, --help                   Show this help',
    '',
    'Without --web this command prints the local URL and token as JSON; the desktop launcher uses it automatically.',
  ].join('\n') + '\n');
}

function openBrowser(url: string): void {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  }
}

export async function main(argv: readonly string[] = process.argv.slice(2)): Promise<void> {
  const args = parseArgs(argv);
  if (args.help) { printHelp(); return; }
  const permissionMode = args.permissionMode && isHarnessPermissionMode(args.permissionMode) ? args.permissionMode : undefined;
  let server: HarnessServerHandle | null = null;
  try {
    server = await startHarnessServer({
      workspace: args.workdir,
      host: args.host,
      port: args.port,
      ...(args.dataDir ? { dataDir: args.dataDir } : {}),
      ...(permissionMode ? { permissionMode } : {}),
      preferRecentWorkspace: !args.workdirExplicit,
      ...(args.fakeProvider || process.env.HADAMARD_HARNESS_FAKE_PROVIDER === '1'
        ? { provider: createFakeHarnessProvider(), providerModel: 'fake-model', providerModels: ['fake-model', 'fake-model-alt'] }
        : {}),
    });
    const urlWithToken = server.url + '?token=' + encodeURIComponent(server.token);
    process.stdout.write(JSON.stringify({
      ok: true,
      url: server.url,
      token: server.token,
      uiUrl: urlWithToken,
      workspace: server.workspace,
      model: server.model,
      provider: server.provider,
    }) + '\n');
    if (args.open) openBrowser(urlWithToken);
  } catch (error) {
    server?.close().catch(() => undefined);
    process.stderr.write('hadamard-harness: ' + (error instanceof Error ? error.message : String(error)) + '\n');
    process.exitCode = 1;
    return;
  }
  const close = async (): Promise<void> => {
    const current = server;
    server = null;
    if (current) await current.close().catch(() => undefined);
  };
  process.once('SIGINT', () => { void close().finally(() => process.exit(130)); });
  process.once('SIGTERM', () => { void close().finally(() => process.exit(143)); });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  void main();
}
