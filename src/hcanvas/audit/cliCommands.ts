import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { HcanvasCliJournal } from './cliJournal.js';
import { isHcAuditSource, isHcAuditStatus, type HcAuditSource, type HcAuditStatus } from './contracts.js';

export interface HcAuditCliArgs {
  positionals: string[];
  flags: Record<string, string | true>;
}
export interface HcAuditCliConnection { url: string; token: string }
export type HcAuditCliRequest = <T>(conn: HcAuditCliConnection, pathname: string, init?: RequestInit) => Promise<T>;
export type HcAuditCliPrint = (value: unknown, pretty?: boolean) => void;

function flagString(args: HcAuditCliArgs, name: string): string | undefined {
  const value = args.flags[name];
  return typeof value === 'string' ? value : undefined;
}
function flagBool(args: HcAuditCliArgs, name: string): boolean {
  return args.flags[name] === true || args.flags[name] === 'true' || args.flags[name] === '1';
}
function auditParams(args: HcAuditCliArgs): URLSearchParams {
  const params = new URLSearchParams();
  const source = flagString(args, 'source');
  const status = flagString(args, 'status');
  if (source && !isHcAuditSource(source)) throw new Error('Invalid audit source: ' + source);
  if (status && !isHcAuditStatus(status)) throw new Error('Invalid audit status: ' + status);
  for (const [flag, parameter] of [['action', 'action'], ['doc', 'docId'], ['task', 'taskId'], ['after', 'after'], ['limit', 'limit']] as const) {
    const value = flagString(args, flag);
    if (value) params.set(parameter, value);
  }
  if (source) params.set('source', source as HcAuditSource);
  if (status) params.set('status', status as HcAuditStatus);
  return params;
}

export async function runHcanvasAuditLocal(args: HcAuditCliArgs, pretty: boolean, print: HcAuditCliPrint): Promise<void> {
  const status = flagString(args, 'status');
  if (status && !isHcAuditStatus(status)) throw new Error('Invalid audit status: ' + status);
  const limit = Number(flagString(args, 'limit') || 50);
  const entries = await new HcanvasCliJournal().list({ ...(status ? { status: status as HcAuditStatus } : {}), limit });
  print({ ok: true, entries }, pretty);
}

export async function runHcanvasAuditCommand(conn: HcAuditCliConnection, args: HcAuditCliArgs, pretty: boolean, request: HcAuditCliRequest, print: HcAuditCliPrint): Promise<void> {
  const sub = args.positionals[1] || 'list';
  if (sub === 'show') {
    const operationId = args.positionals[2];
    if (!operationId) throw new Error('audit show requires an operation ID');
    print(await request(conn, '/api/audit/operations/' + encodeURIComponent(operationId)), pretty);
    return;
  }
  const params = auditParams(args);
  if (sub === 'export') {
    const out = flagString(args, 'out');
    if (!out) throw new Error('audit export requires --out <file.jsonl>');
    const result = await request<{ operations: unknown[] }>(conn, '/api/audit/export?' + params.toString());
    const records: unknown[] = [...result.operations];
    if (flagBool(args, 'include-local')) records.push(...await new HcanvasCliJournal().list({ limit: 1000 }));
    await writeFile(path.resolve(out), records.map(record => JSON.stringify(record)).join('\n') + '\n', 'utf8');
    print({ ok: true, out: path.resolve(out), count: records.length }, pretty);
    return;
  }
  if (sub !== 'list') throw new Error('Unknown audit command: ' + sub);
  print(await request(conn, '/api/audit/operations?' + params.toString()), pretty);
}
