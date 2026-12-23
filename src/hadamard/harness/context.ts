import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const MAX_AGENTS_BYTES = 64 * 1024;

export interface HarnessAgentsFile {
  path: string;
  content: string;
  truncated: boolean;
}

export interface HarnessAgentsContext {
  files: HarnessAgentsFile[];
  text: string;
}

/** Harness context injection is deliberately limited to applicable AGENTS.md files. */
export async function loadHarnessAgentsContext(workspace: string): Promise<HarnessAgentsContext> {
  const root = path.resolve(workspace);
  const candidates = [path.join(root, 'AGENTS.md')];
  const files: HarnessAgentsFile[] = [];
  for (const filePath of candidates) {
    try {
      const info = await stat(filePath);
      if (!info.isFile()) continue;
      const raw = await readFile(filePath);
      const truncated = raw.byteLength > MAX_AGENTS_BYTES;
      const content = truncated ? raw.subarray(0, MAX_AGENTS_BYTES).toString('utf8') + '\n… [truncated]' : raw.toString('utf8');
      files.push({ path: filePath, content, truncated });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  const text = files.length
    ? files.map(file => '# AGENTS.md · ' + file.path + '\n\n' + file.content.trim()).join('\n\n')
    : '';
  return { files, text };
}

export function buildHarnessInstructions(input: { workspace: string; agentsText: string }): string {
  return [
    'You are Hadamard Harness, a focused coding agent working in one local workspace.',
    'Complete the user\'s task by inspecting the repository, making the smallest correct changes, and running real verification when useful.',
    '',
    'Rules:',
    '- You have exactly these tools: Read, Glob, Grep, Edit, Write, Bash. Use Read before Edit/Write.',
    '- Prefer absolute paths inside the workspace. Never modify files outside the workspace.',
    '- Inspect the relevant code before editing. Keep changes focused; do not refactor unrelated code.',
    '- Use Bash for builds/tests/git and other terminal work. Avoid interactive commands and long-running servers.',
    '- Explain briefly what you are doing and why. Do not claim a task is complete without evidence.',
    '- If a tool requires approval, wait for the user decision instead of attempting a workaround.',
    '',
    'Workspace: ' + path.resolve(input.workspace),
    ...(input.agentsText ? ['', 'Project instructions from AGENTS.md (authoritative):', '', input.agentsText] : []),
  ].join('\n');
}
