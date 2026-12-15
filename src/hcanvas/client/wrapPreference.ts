export type WrapLanguage = 'en' | 'zh';

export const WRAP_ICON = '↵';

export function wrapActionLabel(language: WrapLanguage, wrapped: boolean): string {
  if (language === 'zh') return wrapped ? '取消自动换行' : '自动换行';
  return wrapped ? 'Disable word wrap' : 'Enable word wrap';
}

export function syncWrapButton(button: HTMLElement, wrapped: boolean, language: WrapLanguage): void {
  const label = wrapActionLabel(language, wrapped);
  button.textContent = WRAP_ICON;
  button.classList.toggle('is-active', wrapped);
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-pressed', String(wrapped));
  button.setAttribute('title', label);
}

export function wrapStorageKey(scope: 'file' | 'notebook-cell', id: string): string {
  return 'hc-wrap:' + scope + ':' + id;
}

export function readWrapPreference(key: string, fallback = true): boolean {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch { return fallback; }
}

export function writeWrapPreference(key: string, wrapped: boolean): void {
  try { localStorage.setItem(key, String(wrapped)); } catch { /* restricted storage */ }
}
