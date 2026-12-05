import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const MAX_OUTPUT_BYTES = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TIMEOUT_MS = 600_000;

export interface HarnessCommandOptions {
  workspace: string;
  command: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  artifactsDir?: string;
  runId?: string;
  callId?: string;
}

export interface HarnessCommandResult {
  command: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  truncated: boolean;
  artifactPath?: string;
}

export async function runHarnessCommand(options: HarnessCommandOptions): Promise<HarnessCommandResult> {
  const shell = resolveShell();
  const timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS);
  const started = Date.now();
  return await new Promise<HarnessCommandResult>((resolve, reject) => {
    const child = spawn(shell.executable, [...shell.args, options.command], {
      cwd: options.workspace,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let settled = false;
    const append = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
      const used = stream === 'stdout' ? stdoutBytes : stderrBytes;
      const available = Math.max(0, MAX_OUTPUT_BYTES - used);
      const part = chunk.subarray(0, available);
      if (stream === 'stdout') { stdout += part.toString('utf8'); stdoutBytes += part.byteLength; }
      else { stderr += part.toString('utf8'); stderrBytes += part.byteLength; }
      if (part.byteLength < chunk.byteLength) truncated = true;
    };
    child.stdout?.on('data', (chunk: Buffer) => append(chunk, 'stdout'));
    child.stderr?.on('data', (chunk: Buffer) => append(chunk, 'stderr'));
    const timer = setTimeout(() => { timedOut = true; void killTree(child.pid); }, timeoutMs);
    const onAbort = (): void => { void killTree(child.pid); };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    const finish = async (code: number | null, error?: Error): Promise<void> => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      if (error) { reject(error); return; }
      const result: HarnessCommandResult = {
        command: options.command,
        exitCode: timedOut ? null : code,
        stdout: stdout.trimEnd(),
        stderr: stderr.trimEnd(),
        durationMs: Date.now() - started,
        timedOut,
        truncated,
      };
      if (truncated && options.artifactsDir && options.runId) {
        const artifactPath = path.join(options.artifactsDir, options.runId, (options.callId ?? 'command') + '.log');
        try {
          await mkdir(path.dirname(artifactPath), { recursive: true });
          await writeFile(artifactPath, 'STDOUT\n' + stdout + '\nSTDERR\n' + stderr, 'utf8');
          result.artifactPath = artifactPath;
        } catch { /* artifact is best-effort */ }
      }
      resolve(result);
    };
    child.once('error', error => { void finish(null, error); });
    child.once('close', code => { void finish(code); });
  });
}

export function resolveShell(): { executable: string; args: string[] } {
  if (process.platform !== 'win32') return { executable: process.env.SHELL || '/bin/bash', args: ['-lc'] };
  const candidates = [
    process.env.HADAMARD_BASH_PATH,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe') : undefined,
    process.env['ProgramFiles(x86)'] ? path.join(process.env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe') : undefined,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe') : undefined,
  ].filter((candidate): candidate is string => Boolean(candidate));
  const executable = candidates.find(candidate => existsSync(candidate));
  if (!executable) throw new Error('Bash requires Git for Windows. Install Git Bash or set HADAMARD_BASH_PATH.');
  return { executable, args: ['-lc'] };
}

function killTree(pid: number | undefined): Promise<void> {
  if (!pid) return Promise.resolve();
  if (process.platform === 'win32') {
    return new Promise(resolve => {
      execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    });
  }
  try { process.kill(-pid, 'SIGTERM'); } catch { /* already gone */ }
  return Promise.resolve();
}
