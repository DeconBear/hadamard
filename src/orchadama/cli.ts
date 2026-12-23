import { startOrchadamaServer } from './server.js';
import { ORCHADAMA_VERSION } from './version.js';

function option(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

export async function runOrchadamaCli(args = process.argv.slice(2)): Promise<void> {
  const command = args[0] ?? 'serve';
  if (command === 'version' || command === '--version' || command === '-v') {
    process.stdout.write(ORCHADAMA_VERSION + '\n');
    return;
  }
  if (command !== 'serve') {
    throw new Error(`Unknown orchadama command: ${command}. Expected serve or version.`);
  }
  const portText = option(args, '--port');
  const port = portText === undefined ? 4188 : Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid --port value.');
  const server = await startOrchadamaServer({
    port,
    ...(option(args, '--data-root') ? { dataRoot: option(args, '--data-root') } : {}),
  });
  process.stdout.write(`orchadama ${ORCHADAMA_VERSION} listening on ${server.url}\n`);
  const close = async () => {
    await server.close();
    process.exit(0);
  };
  process.once('SIGINT', () => { void close(); });
  process.once('SIGTERM', () => { void close(); });
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1].replace(/\\/gu, '/')}`).href) {
  runOrchadamaCli().catch(error => {
    process.stderr.write('orchadama: ' + (error instanceof Error ? error.message : String(error)) + '\n');
    process.exitCode = 1;
  });
}
