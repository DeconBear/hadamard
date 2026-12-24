import type { HcSvgPreset } from '../svgPresets.js';
import { translatePhrase } from './i18n.js';
import { bindSvgPresetGallery, ensureSvgPresetsLoaded, svgPresetGalleryMarkup } from './svgPresetUi.js';

type RequestFn = <T = Record<string, unknown>>(pathname: string, init?: RequestInit) => Promise<T>;

export interface SvgComponentPickerDeps {
  request: RequestFn;
  insert(preset: HcSvgPreset): Promise<boolean>;
  onExport(preset: HcSvgPreset, scope: 'builtin' | 'project' | 'user'): void | Promise<void>;
  onChanged?(): void;
  toast(message: string, kind?: 'info' | 'success' | 'error'): void;
  confirm(message: string): boolean | Promise<boolean>;
}

export interface SvgComponentPicker {
  open(): void;
  close(): void;
  toggle(): void;
}

/**
 * SVG component library anchored to the vertical tool rail. The gallery is a
 * transient popover rather than a second sidebar, so the rail button is the
 * single direct entry point for inserting built-in and saved SVG components.
 */
export function createSvgComponentPicker(deps: SvgComponentPickerDeps): SvgComponentPicker {
  let flyout: HTMLDivElement | null = null;
  const anchor = (): HTMLElement | null => document.querySelector<HTMLElement>('#toolRail [data-block="svg"]');

  const setExpanded = (expanded: boolean): void => {
    const button = anchor();
    if (!button) return;
    button.setAttribute('aria-expanded', String(expanded));
    button.classList.toggle('active', expanded);
  };

  const position = (): void => {
    if (!flyout) return;
    const button = anchor();
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(430, window.innerWidth - 24);
    flyout.style.width = width + 'px';
    flyout.style.left = Math.max(10, Math.min(rect.right + 10, window.innerWidth - width - 10)) + 'px';
    const height = flyout.offsetHeight || 320;
    flyout.style.top = Math.max(10, Math.min(rect.top - 6, window.innerHeight - height - 10)) + 'px';
  };

  const close = (): void => {
    flyout?.remove();
    flyout = null;
    setExpanded(false);
  };

  const render = (): void => {
    if (!flyout) return;
    flyout.innerHTML = '<div class="svg-preset-flyout-head"><strong>' + translatePhrase('SVG components') + '</strong>' +
      '<button type="button" class="icon-btn" id="svgPresetFlyoutClose" aria-label="' + translatePhrase('Close') + '">×</button></div>' +
      svgPresetGalleryMarkup();
    flyout.querySelector<HTMLButtonElement>('#svgPresetFlyoutClose')?.addEventListener('click', close);
    bindSvgPresetGallery(flyout, {
      request: deps.request,
      toast: deps.toast,
      confirm: deps.confirm,
      onChanged: () => { render(); deps.onChanged?.(); },
      onExport: deps.onExport,
      onInsert: preset => {
        void deps.insert(preset).then(inserted => { if (inserted) close(); });
      },
    });
    position();
  };

  const open = (): void => {
    if (flyout) { position(); return; }
    document.querySelectorAll<HTMLDetailsElement>('#toolRail details.tool-group[open]').forEach(group => { group.open = false; });
    flyout = document.createElement('div');
    flyout.className = 'svg-preset-flyout';
    flyout.setAttribute('role', 'dialog');
    flyout.setAttribute('aria-label', translatePhrase('SVG components'));
    document.body.appendChild(flyout);
    setExpanded(true);
    render();
    void ensureSvgPresetsLoaded(deps.request).then(() => { if (flyout) render(); });
  };

  const toggle = (): void => { if (flyout) close(); else open(); };

  document.addEventListener('pointerdown', event => {
    if (!flyout) return;
    const target = event.target as Element | null;
    if (!target) return;
    if (flyout.contains(target) || target.closest('#toolRail [data-block="svg"]')) return;
    close();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !flyout) return;
    if (document.querySelector('#modalRoot')?.childElementCount) return;
    event.preventDefault();
    event.stopPropagation();
    close();
    anchor()?.focus({ preventScroll: true });
  }, true);
  window.addEventListener('resize', position, { passive: true });

  return { open, close, toggle };
}
