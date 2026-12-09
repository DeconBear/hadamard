const SECRET_KEY = /(?:^|_)(?:api_?key|authorization|cookie|token|secret|password|credential)(?:$|_)/iu;
const CONTENT_KEY = /^(?:prompt|code|body|content|html|markdown|source|svg|script|messages|input)$/iu;
const BEARER = /\bBearer\s+[A-Za-z0-9._~+/=-]+/giu;
const URL_CREDENTIAL = /\b(https?:\/\/)[^\s/@:]+:[^\s/@]+@/giu;
const TOKEN_QUERY = /([?&](?:token|api[_-]?key|key|access_token)=)[^\s&]+/giu;
const KEY_ASSIGNMENT = /\b((?:api[_-]?key|access[_-]?token|auth[_-]?token|token|password|secret)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/giu;

export function redactAuditText(value: unknown, maxLength = 500): string {
  const text = String(value ?? '');
  const redacted = text
    .replace(URL_CREDENTIAL, '$1[REDACTED]@')
    .replace(BEARER, 'Bearer [REDACTED]')
    .replace(TOKEN_QUERY, '$1[REDACTED]')
    .replace(KEY_ASSIGNMENT, '$1[REDACTED]');
  return redacted.length > maxLength ? redacted.slice(0, Math.max(0, maxLength - 1)) + '…' : redacted;
}

export type HcSafeArgKind = 'string' | 'number' | 'boolean' | 'string[]' | 'opSummary';
export type HcSafeArgSchema = Readonly<Record<string, HcSafeArgKind>>;

function safeString(value: unknown, maxLength = 300): string | undefined {
  return typeof value === 'string' ? redactAuditText(value, maxLength) : undefined;
}

function summarizeOps(value: unknown): Array<{ op: string; pageId?: string }> | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.slice(0, 100).flatMap(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const record = item as Record<string, unknown>;
    return typeof record.op !== 'string' ? [] : [{
      op: record.op.slice(0, 80),
      ...(typeof record.pageId === 'string' ? { pageId: record.pageId.slice(0, 160) } : {}),
    }];
  });
}

export function pickSafeAuditArgs(input: unknown, schema: HcSafeArgSchema): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const record = input as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, kind] of Object.entries(schema)) {
    if (SECRET_KEY.test(key) || CONTENT_KEY.test(key)) continue;
    const value = record[key];
    let safe: unknown;
    if (kind === 'string') safe = safeString(value);
    else if (kind === 'number') safe = typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    else if (kind === 'boolean') safe = typeof value === 'boolean' ? value : undefined;
    else if (kind === 'string[]') safe = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, 50).map(item => redactAuditText(item, 160)) : undefined;
    else safe = summarizeOps(value);
    if (safe !== undefined) result[key] = safe;
  }
  return result;
}

export function normalizeAuditActor(value: unknown, fallback = 'local'): string {
  const actor = typeof value === 'string' ? value.trim() : '';
  return redactAuditText(actor || fallback, 100);
}

export function normalizeAuditAction(value: unknown): string {
  const action = typeof value === 'string' ? value.trim() : '';
  if (!/^[a-z][a-z0-9_.:-]{0,119}$/u.test(action)) throw new TypeError('Invalid audit action');
  return action;
}
