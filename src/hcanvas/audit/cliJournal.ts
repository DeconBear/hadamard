import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import { hcanvasConfigDir } from '../dataRoot.js';
import { hcanvasCliCoverage } from './cliCoverage.js';
import { HCANVAS_AUDIT_SCHEMA_VERSION, type HcAuditStatus, type HcCliInvocation } from './contracts.js';
import { redactAuditText } from './sanitize.js';

function id(): string { return randomUUID().replace(/-/g, ''); }
function day(): string { return new Date().toISOString().slice(0, 10); }
function safeFlagNames(argv: readonly string[]): string[] {
  return argv.filter(arg => arg.startsWith('--')).map(arg => arg.split('=')[0]!.slice(2)).filter(name => !/^(?:token|api[_-]?key|ops-file|file|target)$/u.test(name)).slice(0, 50);
}

export class HcanvasCliJournal {
  readonly directory: string;
  private warningWritten = false;

  constructor(readonly configHome = hcanvasConfigDir(), private readonly maxBytes = 2_000_000) {
    this.directory = path.join(configHome, 'logs');
  }

  private filePath(): string { return path.join(this.directory, 'cli-' + day() + '.jsonl'); }

  private async append(entry: HcCliInvocation, required: boolean): Promise<void> {
    try {
      await mkdir(this.directory, { recursive: true });
      const file = this.filePath();
      const info = await stat(file).catch(() => null);
      if (info && info.size > this.maxBytes) {
        const rotated = file.replace(/\.jsonl$/u, '.1.jsonl');
        await rename(file, rotated).catch(() => undefined);
      }
      await appendFile(file, JSON.stringify(entry) + '\n', 'utf8');
    } catch (error) {
      if (required) throw new Error('CLI audit intent could not be written; no local changes were made: ' + redactAuditText(error instanceof Error ? error.message : error));
      if (!this.warningWritten) {
        this.warningWritten = true;
        process.stderr.write('{"ok":true,"warning":"CLI diagnostic log unavailable"}\n');
      }
    }
  }

  async start(argv: readonly string[], workspace?: string): Promise<HcCliInvocation> {
    const command = argv.find(arg => !arg.startsWith('-')) || 'help';
    const coverage = hcanvasCliCoverage(command);
    const requestId = 'req_' + id();
    const entry: HcCliInvocation = {
      schemaVersion: HCANVAS_AUDIT_SCHEMA_VERSION,
      invocationId: 'cli_' + id(),
      requestId,
      command,
      action: coverage?.actions[0] || 'cli.invoke',
      phase: 'started',
      status: 'running',
      ...(workspace ? { workspace } : {}),
      safeArgs: { flags: safeFlagNames(argv) },
      at: new Date().toISOString(),
    };
    await this.append(entry, coverage?.transport === 'local' && coverage.mutates);
    return entry;
  }

  async settle(started: HcCliInvocation, status: Exclude<HcAuditStatus, 'running'>, error?: unknown): Promise<void> {
    const at = new Date().toISOString();
    const entry: HcCliInvocation = {
      ...started,
      phase: 'settled',
      status,
      at,
      durationMs: Math.max(0, Date.parse(at) - Date.parse(started.at)),
      ...(error ? { errorCode: 'cli_failed', errorMessage: redactAuditText(error instanceof Error ? error.message : error) } : {}),
    };
    await this.append(entry, false);
  }

  async list(options: { status?: HcAuditStatus; limit?: number } = {}): Promise<HcCliInvocation[]> {
    const names = (await readdir(this.directory).catch(() => [] as string[])).filter(name => /^cli-\d{4}-\d{2}-\d{2}(?:\.\d+)?\.jsonl$/u.test(name)).sort();
    const entries: HcCliInvocation[] = [];
    for (const name of names) {
      const raw = await readFile(path.join(this.directory, name), 'utf8').catch(() => '');
      for (const line of raw.split(/\r?\n/u)) {
        if (!line.trim()) continue;
        try {
          const entry = JSON.parse(line) as HcCliInvocation;
          if (entry.schemaVersion === HCANVAS_AUDIT_SCHEMA_VERSION && (!options.status || entry.status === options.status)) entries.push(entry);
        } catch { /* keep readable rows */ }
      }
    }
    return entries.slice(-Math.max(1, Math.min(1000, Math.floor(options.limit || 50))));
  }
}
