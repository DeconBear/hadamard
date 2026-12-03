import { normalizeHcanvasAppearance, type HcanvasAppearance } from '../appearance.js';

export function applyHcanvasAppearance(value: unknown): HcanvasAppearance {
  const appearance = normalizeHcanvasAppearance(value);
  document.documentElement.dataset.hcanvasTheme = appearance;
  document.documentElement.style.colorScheme = appearance === 'midnight' ? 'dark' : 'light';
  return appearance;
}
