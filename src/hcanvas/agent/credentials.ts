import { createHash, randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createKeywayEncryptedFileSecretStore, type KeywaySecretStorePort } from '../../keyway/keywayPorts.js';
import { hcanvasConfigDir } from '../dataRoot.js';

export function hcanvasAgentSecretRef(providerId: string, baseUrl: string): string {
  const endpoint = createHash('sha256').update(baseUrl.replace(/\/+$/u, '')).digest('hex').slice(0, 16);
  return 'secret:hcanvas-agent-provider:' + providerId + ':' + endpoint;
}

let cachedStore: { directory: string; promise: Promise<KeywaySecretStorePort> } | null = null;

function validMasterKey(value: Buffer): Buffer {
  if (value.byteLength !== 32) throw new Error('Invalid Hcanvas agent master key length.');
  return value;
}

async function masterKey(directory: string): Promise<Buffer> {
  const file = path.join(directory, 'agent-master.key');
  try {
    return validMasterKey(await readFile(file));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const value = randomBytes(32);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  try {
    await writeFile(file, value, { mode: 0o600, flag: 'wx' });
    if (process.platform !== 'win32') await chmod(file, 0o600);
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    return validMasterKey(await readFile(file));
  }
}

async function store(providerId: string, baseUrl: string): Promise<{ store: KeywaySecretStorePort; ref: string }> {
  const directory = hcanvasConfigDir();
  if (!cachedStore || cachedStore.directory !== directory) {
    cachedStore = {
      directory,
      promise: masterKey(directory).then(key => createKeywayEncryptedFileSecretStore({ filePath: path.join(directory, 'agent-credentials.json'), masterKey: key })),
    };
  }
  return { store: await cachedStore.promise, ref: hcanvasAgentSecretRef(providerId, baseUrl) };
}

export async function saveAgentApiKey(providerId: string, baseUrl: string, value: string): Promise<void> {
  const secret = value.trim();
  if (!secret) throw new Error('API key must not be empty.');
  const target = await store(providerId, baseUrl);
  await target.store.put(target.ref, secret);
}
export async function readAgentApiKey(providerId: string, baseUrl: string): Promise<string | undefined> {
  const target = await store(providerId, baseUrl);
  return target.store.resolve(target.ref);
}
export async function hasAgentApiKey(providerId: string, baseUrl: string): Promise<boolean> {
  const target = await store(providerId, baseUrl);
  return target.store.has(target.ref);
}
export async function clearAgentApiKey(providerId: string, baseUrl: string): Promise<void> {
  const target = await store(providerId, baseUrl);
  await target.store.remove(target.ref);
}
