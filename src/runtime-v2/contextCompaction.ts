import type { InputItem, ModelRef, Usage } from '../core/index.js';
import type { ModelCallContext, ModelRequest, ModelResponse } from '../providers-v2/types.js';

export interface RuntimeCompactionRequest {
  readonly runId: string;
  readonly model: ModelRef;
  readonly input: readonly InputItem[];
  readonly signal: AbortSignal;
  generate(request: ModelRequest, context: ModelCallContext): Promise<ModelResponse>;
}

export interface RuntimeCompactionResult {
  readonly changed: boolean;
  readonly input: readonly InputItem[];
  readonly usage?: Usage;
  readonly beforeTokens: number;
  readonly afterTokens: number;
  readonly summarySource?: 'model' | 'fallback';
}

export interface RuntimeContextCompactor {
  compact(request: RuntimeCompactionRequest): Promise<RuntimeCompactionResult>;
}
