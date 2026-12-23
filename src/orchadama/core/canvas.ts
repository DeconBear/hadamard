import { assertValidOrchadama } from './dsl.js';
import { cloneJson } from './json.js';
import { ORCHADAMA_LAYOUT_VERSION, type JsonValue, type OrchadamaDocument, type OrchadamaEdge, type OrchadamaLayoutMetadata, type OrchadamaNode, type OrchadamaNodeKind } from './types.js';

export type OrchadamaCanvasOp =
  | { readonly type: 'add-node'; readonly node: OrchadamaNode }
  | { readonly type: 'remove-node'; readonly nodeId: string }
  | { readonly type: 'set-label'; readonly nodeId: string; readonly label: string }
  | { readonly type: 'connect'; readonly edge: OrchadamaEdge }
  | { readonly type: 'move-node'; readonly nodeId: string; readonly x: number; readonly y: number };
export interface OrchadamaCanvasState { readonly document: OrchadamaDocument; readonly layout: OrchadamaLayoutMetadata }

export function emptyOrchadamaLayout(): OrchadamaLayoutMetadata { return { version: ORCHADAMA_LAYOUT_VERSION, nodes: {}, edges: {} }; }
export function projectOrchadamaCanvas(document: OrchadamaDocument, layout: OrchadamaLayoutMetadata = emptyOrchadamaLayout()) {
  return {
    nodes: document.nodes.map((node, index) => ({
      ...node,
      position: layout.nodes[node.id]?.position ?? { x: 60 + (index % 4) * 220, y: 60 + Math.floor(index / 4) * 160 },
    })),
    edges: document.edges.map(edge => ({ ...edge, points: layout.edges?.[edge.id]?.points ?? [] })),
  };
}
export function applyOrchadamaCanvasOps(state: OrchadamaCanvasState, ops: readonly OrchadamaCanvasOp[]): OrchadamaCanvasState {
  let document: OrchadamaDocument = { ...state.document, nodes: [...state.document.nodes], edges: [...state.document.edges] };
  let layout: OrchadamaLayoutMetadata = { ...state.layout, nodes: { ...state.layout.nodes }, edges: { ...(state.layout.edges ?? {}) } };
  for (const op of ops) {
    if (op.type === 'move-node') {
      if (!document.nodes.some(node => node.id === op.nodeId) || !Number.isFinite(op.x) || !Number.isFinite(op.y)) throw new Error('Cannot move an unknown node or use a non-finite position.');
      layout = { ...layout, nodes: { ...layout.nodes, [op.nodeId]: { ...layout.nodes[op.nodeId], position: { x: op.x, y: op.y } } } };
      continue;
    }
    if (op.type === 'add-node') {
      document = { ...document, nodes: [...document.nodes, { ...op.node, properties: cloneJson(op.node.properties) }] };
    } else if (op.type === 'remove-node') {
      if (document.entry === op.nodeId) throw new Error('The entry node cannot be removed.');
      document = { ...document, nodes: document.nodes.filter(node => node.id !== op.nodeId), edges: document.edges.filter(edge => edge.from !== op.nodeId && edge.to !== op.nodeId) };
    } else if (op.type === 'set-label') {
      document = { ...document, nodes: document.nodes.map(node => node.id === op.nodeId ? { ...node, properties: { ...node.properties, label: op.label } } : node) };
    } else {
      document = { ...document, edges: [...document.edges, { ...op.edge }] };
    }
  }
  assertValidOrchadama(document);
  return { document, layout };
}

export function createOrchadamaNode(id: string, kind: OrchadamaNodeKind, properties: Record<string, JsonValue> = {}): OrchadamaNode {
  return { id, kind, properties: cloneJson(properties) };
}
