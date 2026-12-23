export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | readonly JsonValue[];
export interface JsonObject {
  readonly [key: string]: JsonValue;
}

export const ORCHADAMA_DOCUMENT_VERSION = 1 as const;
export const ORCHADAMA_LAYOUT_VERSION = 1 as const;

export type OrchadamaNodeKind =
  | 'input'
  | 'agent'
  | 'tool'
  | 'decision'
  | 'parallel'
  | 'loop'
  | 'output';

export interface OrchadamaNode {
  readonly id: string;
  readonly kind: OrchadamaNodeKind;
  readonly properties: Readonly<Record<string, JsonValue>>;
}

export interface OrchadamaEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  /** Restricted expression source; absent means unconditionally true. */
  readonly condition?: string;
}

/** Versioned, JSON-safe semantic AST. Presentation data is deliberately absent. */
export interface OrchadamaDocument {
  readonly version: typeof ORCHADAMA_DOCUMENT_VERSION;
  readonly entry: string;
  readonly nodes: readonly OrchadamaNode[];
  readonly edges: readonly OrchadamaEdge[];
}

export type OrchadamaAst = OrchadamaDocument;

export interface LayoutPoint {
  readonly x: number;
  readonly y: number;
}

export interface NodeLayoutMetadata {
  readonly position: LayoutPoint;
  readonly size?: {
    readonly width: number;
    readonly height: number;
  };
  readonly collapsed?: boolean;
}

export interface EdgeLayoutMetadata {
  readonly points?: readonly LayoutPoint[];
}

/** Separate JSON-safe presentation metadata, keyed by semantic node/edge IDs. */
export interface OrchadamaLayoutMetadata {
  readonly version: typeof ORCHADAMA_LAYOUT_VERSION;
  readonly nodes: Readonly<Record<string, NodeLayoutMetadata>>;
  readonly edges?: Readonly<Record<string, EdgeLayoutMetadata>>;
}

export interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

export interface Diagnostic {
  readonly severity: 'error';
  readonly code: string;
  readonly message: string;
  readonly path?: string;
  readonly line?: number;
  readonly column?: number;
}

export interface ValidationResult {
  readonly valid: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

export type NodeMock =
  | { readonly output: JsonValue; readonly error?: never }
  | { readonly error: string; readonly output?: never };

export type NodeMockProvider = NodeMock | readonly NodeMock[];

export interface SimulationOptions {
  readonly input: JsonObject;
  readonly mocks?: Readonly<Record<string, NodeMockProvider>>;
  /** Maximum number of node activations, including control nodes. Default: 1000. */
  readonly maxSteps?: number;
  /** Maximum activations of each loop node. Default: 100. */
  readonly maxLoopIterations?: number;
}

export interface RunError {
  readonly code: string;
  readonly message: string;
  readonly nodeId?: string;
}

export type RunStatus = 'success' | 'error';

export type RunTraceEventPayload =
  | { readonly type: 'run.started' }
  | {
      readonly type: 'node.started';
      readonly nodeId: string;
      readonly kind: OrchadamaNodeKind;
      readonly visit: number;
    }
  | {
      readonly type: 'node.completed';
      readonly nodeId: string;
      readonly output: JsonValue;
    }
  | {
      readonly type: 'loop.iteration';
      readonly nodeId: string;
      readonly iteration: number;
      readonly limit: number;
    }
  | {
      readonly type: 'edge.selected';
      readonly edgeId: string;
      readonly from: string;
      readonly to: string;
      readonly condition?: string;
      readonly parallel: boolean;
    }
  | {
      readonly type: 'parallel.forked';
      readonly nodeId: string;
      readonly edgeIds: readonly string[];
    }
  | {
      readonly type: 'node.failed';
      readonly nodeId: string;
      readonly error: RunError;
    }
  | {
      readonly type: 'run.finished';
      readonly status: RunStatus;
      readonly outputs: Readonly<Record<string, JsonValue>>;
      readonly error?: RunError;
    };

export type RunTraceEvent = RunTraceEventPayload & {
  /** Zero-based trace position. */
  readonly index: number;
  /** Number of node activations started when this event was emitted. */
  readonly step: number;
};

export interface SimulationResult {
  readonly status: RunStatus;
  readonly steps: number;
  readonly trace: readonly RunTraceEvent[];
  readonly outputs: Readonly<Record<string, JsonValue>>;
  readonly error?: RunError;
}
