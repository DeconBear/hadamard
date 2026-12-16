import type { HcOp } from '../types.js';

export interface CanvasViewState {
  activeBlockId: string | null;
  selectedBlockIds: string[];
  editing: { pageId: string; blockId?: string } | null;
  selectedHtmlId: string | null;
  zoom: number;
  panX: number;
  panY: number;
  fittedPageId: string | null;
  undoStack: HcOp[][];
  redoStack: HcOp[][];
  lastActiveAt: number;
}

export interface CanvasViewStateHost {
  activeBlockId: string | null;
  selectedBlockIds: string[];
  editing: { pageId: string; blockId?: string } | null;
  selectedHtmlId: string | null;
  iframeDoc: Document | null;
  iframeElement: HTMLIFrameElement | null;
  zoom: number;
  panX: number;
  panY: number;
  fittedPageId: string | null;
  pendingInsert: unknown;
  pendingShape: unknown;
}

export function captureCanvasViewState(state: CanvasViewStateHost, undoStack: HcOp[][], redoStack: HcOp[][], lastActiveAt: number): CanvasViewState {
  return {
    activeBlockId: state.activeBlockId,
    selectedBlockIds: [...state.selectedBlockIds],
    editing: state.editing ? { ...state.editing } : null,
    selectedHtmlId: state.selectedHtmlId,
    zoom: state.zoom,
    panX: state.panX,
    panY: state.panY,
    fittedPageId: state.fittedPageId,
    undoStack: undoStack.slice(),
    redoStack: redoStack.slice(),
    lastActiveAt,
  };
}

export function applyCanvasViewState(state: CanvasViewStateHost, entry: CanvasViewState, pageId: string): { undoStack: HcOp[][]; redoStack: HcOp[][] } {
  state.activeBlockId = entry.activeBlockId;
  state.selectedBlockIds = [...entry.selectedBlockIds];
  state.editing = entry.editing ? { ...entry.editing } : null;
  state.selectedHtmlId = entry.selectedHtmlId;
  state.iframeDoc = null;
  state.iframeElement = null;
  state.zoom = entry.zoom;
  state.panX = entry.panX;
  state.panY = entry.panY;
  state.fittedPageId = entry.fittedPageId || pageId;
  state.pendingInsert = null;
  state.pendingShape = null;
  return { undoStack: entry.undoStack.slice(), redoStack: entry.redoStack.slice() };
}

export function resetCanvasViewState(state: CanvasViewStateHost): void {
  state.activeBlockId = null;
  state.selectedBlockIds = [];
  state.pendingInsert = null;
  state.pendingShape = null;
  state.editing = null;
  state.selectedHtmlId = null;
  state.iframeDoc = null;
  state.iframeElement = null;
  state.fittedPageId = null;
}
