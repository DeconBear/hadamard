import os from 'node:os';
import path from 'node:path';

/** Resolve orchadama-only state without consulting Hadamard or Hcanvas paths. */
export function resolveOrchadamaDataRoot(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.ORCHADAMA_CONFIG_HOME?.trim() || env.ORCHADAMA_HOME?.trim();
  return path.resolve(configured || path.join(os.homedir(), '.orchadama'));
}

export function orchadamaDocumentPath(dataRoot: string): string {
  return path.join(path.resolve(dataRoot), 'documents', 'main.json');
}
