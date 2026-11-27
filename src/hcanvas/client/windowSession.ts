export function getWindowSessionId(storage: Pick<Storage, 'getItem' | 'setItem'>, workspace: string, createId: () => string): string {
  const key = 'hcanvas:window-session:' + workspace;
  try {
    const existing = storage.getItem(key);
    if (existing) return existing;
    const created = createId();
    storage.setItem(key, created);
    return created;
  } catch {
    return createId();
  }
}
