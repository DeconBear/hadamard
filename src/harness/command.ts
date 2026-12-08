import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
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
  options.signal?.throwIfAborted();
  const shell = resolveShell();
  const timeoutMs = Math.max(1, Math.min(options.timeoutMs ?? DEFAULT_TIMEOUT_MS, MAX_TIMEOUT_MS));
  const started = Date.now();
  const artifactPath = options.artifactsDir && options.runId
    ? path.join(options.artifactsDir, options.runId, (options.callId ?? 'command') + '.log')
    : undefined;
  if (artifactPath) await mkdir(path.dirname(artifactPath), { recursive: true });
  options.signal?.throwIfAborted();
  const artifact = artifactPath ? createWriteStream(artifactPath, { encoding: 'utf8' }) : undefined;
  let artifactError: Error | undefined;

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
    const seenStreams = new Set<string>();

    const writeArtifact = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
      if (!artifact || artifactError || artifact.destroyed) return;
      if (!seenStreams.has(stream)) {
        seenStreams.add(stream);
        artifact.write(stream === 'stdout' ? 'STDOUT\n' : 'STDERR\n');
      }
      if (!artifact.write(chunk)) {
        child.stdout?.pause();
        child.stderr?.pause();
        artifact.once('drain', () => {
          child.stdout?.resume();
          child.stderr?.resume();
        });
      }
    };
    const append = (chunk: Buffer, stream: 'stdout' | 'stderr'): void => {
      writeArtifact(chunk, stream);
      const used = stream === 'stdout' ? stdoutBytes : stderrBytes;
      const available = Math.max(0, MAX_OUTPUT_BYTES - used);
      const part = chunk.subarray(0, available);
      if (stream === 'stdout') { stdout += part.toString('utf8'); stdoutBytes += part.byteLength; }
      else { stderr += part.toString('utf8'); stderrBytes += part.byteLength; }
      if (part.byteLength < chunk.byteLength) truncated = true;
    };
    const closeArtifact = async (): Promise<void> => {
      if (!artifact || artifact.destroyed) return;
      artifact.end();
      await once(artifact, 'finish');
    };

    child.stdout?.on('data', (chunk: Buffer) => append(chunk, 'stdout'));
    child.stderr?.on('data', (chunk: Buffer) => append(chunk, 'stderr'));
    const timer = setTimeout(() => { timedOut = true; void killTree(child); }, timeoutMs);
    const onAbort = (): void => { void killTree(child); };
    options.signal?.addEventListener('abort', onAbort, { once: true });
    artifact?.once('error', error => {
      artifactError = error;
      void killTree(child);
    });
    const finish = async (code: number | null, error?: Error): Promise<void> => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      try {
        await closeArtifact();
      } catch (caught) {
        artifactError = caught instanceof Error ? caught : new Error(String(caught));
      }
      if (error || artifactError) { reject(error ?? artifactError); return; }
      const result: HarnessCommandResult = {
        command: options.command,
        exitCode: timedOut ? null : code,
        stdout: stdout.trimEnd(),
        stderr: stderr.trimEnd(),
        durationMs: Date.now() - started,
        timedOut,
        truncated,
        ...(artifactPath ? { artifactPath } : {}),
      };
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

async function killTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') {
    await new Promise<void>(resolve => {
      execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => resolve());
    });
    return;
  }
  try { process.kill(-pid, 'SIGTERM'); } catch { return; }
  await new Promise(resolve => setTimeout(resolve, 1_000));
  if (child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
}
