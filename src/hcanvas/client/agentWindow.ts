import type { HcSelectionContext } from '../agent/selectionTypes.js';
import type { HcAgentTarget } from '../agent/targetTypes.js';

export interface HcAgentHandoff {
  taskId?: string;
  selection?: HcSelectionContext;
  target?: HcAgentTarget;
}

interface AgentWindowBounds { left: number; top: number; width: number; height: number }
declare global {
  interface Window {
    hcanvasDesktop?: {
      openAgent(payload?: HcAgentHandoff): Promise<{ bounds: { x: number; y: number; width: number; height: number }; alwaysOnTop: boolean; workspace?: string } | null>;
      setAgentAlwaysOnTop(value: boolean): Promise<{ alwaysOnTop: boolean }>;
      focusDocument?(payload: { workspace: string; docId: string; pageId?: string }): Promise<boolean>;
      onAgentHandoff?(callback: (payload: HcAgentHandoff) => void): () => void;
      consumeAgentHandoff?(): Promise<HcAgentHandoff | null>;
      closeAgent?(): void;
      onFocusDocument?(callback: (payload: { docId: string; pageId?: string }) => void): () => void;
    };
  }
}
const BOUNDS_KEY = 'hcanvas.agent.window.bounds';
const PIN_KEY = 'hcanvas.agent.window.pin';

export function isAgentWindow(): boolean {
  const params = new URLSearchParams(window.location.search);
  return params.get('agentWindow') === '1' || /\/agent\/?$/u.test(window.location.pathname);
}

function readBounds(): AgentWindowBounds | null {
  try { return JSON.parse(localStorage.getItem(BOUNDS_KEY) || 'null') as AgentWindowBounds | null; }
  catch { return null; }
}
function saveBounds(root: HTMLElement): void {
  try {
    localStorage.setItem(BOUNDS_KEY, JSON.stringify({ left: root.offsetLeft, top: root.offsetTop, width: root.offsetWidth, height: root.offsetHeight }));
  } catch { /* storage is optional */ }
}

export function installAgentWindowControls(root: HTMLElement): void {
  const native = isAgentWindow();
  root.classList.add(native ? 'is-native' : 'is-floating');
  const header = root.querySelector<HTMLElement>('.agent-panel-head')!;
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'icon-btn agent-window-pin';
  pin.dataset.agentPin = 'true';
  pin.title = native ? 'Always on top' : 'Pin this window';
  pin.setAttribute('aria-label', pin.title);
  pin.textContent = '⌖';
  header.append(pin);
  const desktop = window.hcanvasDesktop;
  if (native && desktop?.setAgentAlwaysOnTop) {
    pin.setAttribute('aria-pressed', String(localStorage.getItem(PIN_KEY) === 'true'));
    pin.addEventListener('click', async () => {
      const result = await desktop.setAgentAlwaysOnTop(pin.getAttribute('aria-pressed') !== 'true');
      pin.setAttribute('aria-pressed', String(result.alwaysOnTop));
      localStorage.setItem(PIN_KEY, String(result.alwaysOnTop));
    });
  } else {
    pin.setAttribute('aria-pressed', localStorage.getItem(PIN_KEY) || 'false');
    pin.addEventListener('click', () => {
      const pinned = pin.getAttribute('aria-pressed') !== 'true';
      pin.setAttribute('aria-pressed', String(pinned));
      root.style.zIndex = pinned ? '1000' : '75';
      localStorage.setItem(PIN_KEY, String(pinned));
    });
  }
  if (native) return;
  const bounds = readBounds();
  if (bounds) {
    root.style.left = bounds.left + 'px';
    root.style.top = bounds.top + 'px';
    root.style.width = bounds.width + 'px';
    root.style.height = bounds.height + 'px';
  }
  header.addEventListener('pointerdown', event => {
    if ((event.target as Element | null)?.closest('button, input, select, textarea') || event.button !== 0) return;
    event.preventDefault();
    header.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const left = root.offsetLeft;
    const top = root.offsetTop;
    root.style.right = 'auto';
    root.style.bottom = 'auto';
    const move = (pointer: PointerEvent): void => {
      const nextLeft = Math.max(0, Math.min(window.innerWidth - root.offsetWidth, left + pointer.clientX - startX));
      const nextTop = Math.max(0, Math.min(window.innerHeight - root.offsetHeight, top + pointer.clientY - startY));
      root.style.left = nextLeft + 'px';
      root.style.top = nextTop + 'px';
    };
    const end = (): void => {
      header.removeEventListener('pointermove', move);
      header.removeEventListener('pointerup', end);
      header.removeEventListener('pointercancel', end);
      saveBounds(root);
    };
    header.addEventListener('pointermove', move);
    header.addEventListener('pointerup', end);
    header.addEventListener('pointercancel', end);
  });
  root.addEventListener('pointerup', () => saveBounds(root));
}
