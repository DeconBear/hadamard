import type { JsonObject, JsonValue } from './types.js';

export function isJsonObject(value: unknown): value is JsonObject { return typeof value === 'object' && value !== null && !Array.isArray(value); }
export function isJsonValue(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isJsonValue);
  if (!isJsonObject(value)) return false;
  return Object.values(value).every(isJsonValue);
}
export function cloneJson<T extends JsonValue>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => cloneJson(item)) as unknown as T;
  const result: Record<string, JsonValue> = {};
  for (const [key, item] of Object.entries(value)) Object.defineProperty(result, key, { value: cloneJson(item), enumerable: true, configurable: true, writable: true });
  return result as T;
}
export function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item)).join(',')}]`;
  const object = value as JsonObject;
  const entries = Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(object[key] as JsonValue)}`);
  return `{${entries.join(',')}}`;
}
