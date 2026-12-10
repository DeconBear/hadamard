import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseAgentTarget, type HcAgentTarget } from './targetTypes.js';

interface HcAgentCliArgs { positionals: string[]; flags: Record<string, string | true> }
interface HcAgentCliConnection { url: string; token: string }
type Request = <T>(conn: HcAgentCliConnection, pathname: string, init?: RequestInit) => Promise<T>;
type Print = (value: unknown, pretty?: boolean) => void;

function flagString(args: HcAgentCliArgs, name: string): string | undefined {
  const value = args.flags[name];
  return typeof value === 'string' ? value : undefined;
}
function flagBool(args: HcAgentCliArgs, name: string): boolean {
  return args.flags[name] === true || args.flags[name] === 'true' || args.flags[name] === '1';
}
async function readTextInput(file: string, label: string): Promise<string> {
  if (file === '-') {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString('utf8');
  }
  try { return await readFile(path.resolve(file), 'utf8'); }
  catch { throw new Error('Could not read ' + label + ' file: ' + file); }
}
async function agentTargetOptions(args: HcAgentCliArgs): Promise<{ target?: HcAgentTarget; session?: string; selectionId?: string; activate: boolean }> {
  const rawTarget = flagString(args, 'target');
  let target: HcAgentTarget | undefined;
  if (rawTarget) {
    const raw = rawTarget.startsWith('@') ? await readTextInput(rawTarget.slice(1), 'Agent target') : rawTarget.trimStart().startsWith('{') ? rawTarget : await readTextInput(rawTarget, 'Agent target');
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { throw new Error('Agent target must be valid JSON. Use Copy target or pass a target JSON file.'); }
    target = parseAgentTarget(parsed);
  }
  const explicitSession = flagString(args, 'session') || process.env.HCANVAS_SESSION;
  if (explicitSession && target?.windowSessionId && explicitSession !== target.windowSessionId) throw new Error('--session and target.windowSessionId must match');
  const explicitSelection = flagString(args, 'selection');
  if (explicitSelection && target?.selection && explicitSelection !== target.selection.id) throw new Error('--selection and target.selection.id must match');
  const activate = flagBool(args, 'activate');
  if (activate && !target) throw new Error('--activate requires --target');
  return { ...(target ? { target } : {}), ...(explicitSession || target?.windowSessionId ? { session: explicitSession || target?.windowSessionId } : {}), ...(explicitSelection || target?.selection ? { selectionId: explicitSelection || target?.selection?.id } : {}), activate };
}

export async function runHcanvasAgentCommand(conn: HcAgentCliConnection, args: HcAgentCliArgs, pretty: boolean, request: Request, print: Print): Promise<void> {
  const action = args.positionals[1];
  if (action === 'windows') { print(await request(conn, '/api/agent/windows'), pretty); return; }
  if (action === 'tasks') {
    const sub = args.positionals[2] || 'list';
    if (sub !== 'list') throw new Error('Unknown agent tasks command: ' + sub + ' (expected list)');
    const limit = flagString(args, 'limit') || '100';
    print(await request(conn, '/api/agent/tasks?limit=' + encodeURIComponent(limit)), pretty);
    return;
  }
  if (action === 'task') {
    const sub = args.positionals[2];
    const taskId = args.positionals[3];
    if (!taskId) throw new Error('agent task requires a task ID after the action');
    if (sub === 'show') {
      const params = new URLSearchParams();
      const afterSeq = flagString(args, 'after-seq');
      const limit = flagString(args, 'limit');
      if (afterSeq) params.set('afterSeq', afterSeq);
      if (limit) params.set('limit', limit);
      const snapshot = await request(conn, '/api/agent/tasks/' + encodeURIComponent(taskId));
      if (flagBool(args, 'events') || afterSeq) {
        const events = await request(conn, '/api/agent/tasks/' + encodeURIComponent(taskId) + '/events?' + params.toString());
        print({ snapshot, events }, pretty);
      } else print(snapshot, pretty);
      return;
    }
    if (sub === 'cancel') { print(await request(conn, '/api/agent/tasks/' + encodeURIComponent(taskId) + '/cancel', { method: 'POST', body: '{}' }), pretty); return; }
    throw new Error('Unknown agent task command: ' + sub + ' (expected show or cancel)');
  }
  const options = await agentTargetOptions(args);
  const rawTimeout = flagString(args, 'timeout');
  const timeoutMs = rawTimeout === undefined ? 20000 : Number(rawTimeout);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error('--timeout must be a positive number of milliseconds');
  if (action === 'tree') {
    const tree: Record<string, unknown> = {};
    for (const key of ['role', 'name', 'cellId', 'pageId', 'blockId', 'cursor']) {
      const value = flagString(args, key);
      if (value !== undefined) tree[key] = value;
    }
    if (options.target && tree.pageId && tree.pageId !== options.target.page.id) throw new Error('--page and target.page.id must match');
    if (options.target?.cell && tree.cellId && tree.cellId !== options.target.cell.id) throw new Error('--cellId and target.cell.id must match');
    if (options.target?.block && tree.blockId && tree.blockId !== options.target.block.id) throw new Error('--blockId and target.block.id must match');
    const rawLimit = flagString(args, 'limit');
    if (rawLimit !== undefined) {
      const limit = Number(rawLimit);
      if (!Number.isFinite(limit) || limit <= 0) throw new Error('--limit must be a positive number');
      tree.limit = limit;
    }
    const visible = flagString(args, 'visible');
    if (visible !== undefined) tree.visible = visible === 'true' || visible === '1';
    print(await request(conn, '/api/agent/requests', { method: 'POST', body: JSON.stringify({ kind: 'tree', ...(options.session ? { session: options.session } : {}), timeoutMs, tree, ...(options.activate ? { activate: true } : {}), ...(options.target ? { target: options.target } : {}) }) }), pretty);
    return;
  }
  if (action === 'run') {
    const file = flagString(args, 'file');
    if (!file) throw new Error('agent run requires --file <script.js|->');
    const code = await readTextInput(file, 'Agent code');
    print(await request(conn, '/api/agent/requests', { method: 'POST', body: JSON.stringify({ kind: 'run', ...(options.session ? { session: options.session } : {}), ...(options.selectionId ? { selectionId: options.selectionId } : {}), timeoutMs, code, ...(options.activate ? { activate: true } : {}), ...(options.target ? { target: options.target } : {}) }) }), pretty);
    return;
  }
  throw new Error('Unknown agent command: ' + (action || '(missing)') + ' (expected tree, run, or windows)');
}
