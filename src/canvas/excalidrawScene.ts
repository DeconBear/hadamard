/**
 * Neutral Excalidraw scene wire model shared by Hcanvas and Hadamard canvas tooling.
 * It deliberately has no dependency on either product's document model.
 */
export interface ExcalidrawElement {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: string;
  strokeWidth?: number;
  strokeStyle?: string;
  roughness?: number;
  opacity?: number;
  seed?: number;
  version?: number;
  versionNonce?: number;
  isDeleted?: boolean;
  groupIds?: string[];
  boundElements?: unknown;
  text?: string;
  fontSize?: number;
  fontFamily?: number;
  textAlign?: string;
  verticalAlign?: string;
  lineHeight?: number;
  points?: [number, number][];
  customData?: Record<string, unknown>;
  startBinding?: { elementId?: string } | null;
  endBinding?: { elementId?: string } | null;
  [key: string]: unknown;
}

export interface ExcalidrawScene {
  elements: ExcalidrawElement[];
  appState?: { viewBackgroundColor?: string; [key: string]: unknown };
  files?: Record<string, unknown>;
}

const MAX_SCENE_BYTES = 4 * 1024 * 1024;

export function isExcalidrawScene(value: unknown): value is ExcalidrawScene {
  return Boolean(value) && typeof value === 'object' && Array.isArray((value as ExcalidrawScene).elements);
}

export function parseExcalidrawScene(value: unknown): ExcalidrawScene {
  if (!isExcalidrawScene(value)) throw new Error('Scene must be an object with an elements array.');
  if (Buffer.byteLength(JSON.stringify(value), 'utf8') > MAX_SCENE_BYTES) throw new Error('Scene exceeds 4 MiB.');
  const elements = value.elements.filter((element): element is ExcalidrawElement =>
    Boolean(element) && typeof element === 'object' && typeof (element as ExcalidrawElement).id === 'string' && typeof (element as ExcalidrawElement).type === 'string',
  ).slice(0, 4000);
  return {
    elements,
    ...(value.appState && typeof value.appState === 'object' ? { appState: value.appState } : {}),
    ...(value.files && typeof value.files === 'object' ? { files: value.files } : {}),
  };
}

export function sceneHasContent(scene: ExcalidrawScene | undefined | null): boolean {
  return Boolean(scene && scene.elements && scene.elements.some(element => !element.isDeleted));
}
