import { ExpressionEvaluationError, ExpressionParseError } from './diagnostics.js';
import { assertValidOrchadama } from './dsl.js';
import { evaluateExpression } from './expression.js';
import { cloneJson } from './json.js';
import type { JsonValue, NodeMock, NodeMockProvider, OrchadamaDocument, OrchadamaNode, RunError, RunTraceEvent, RunTraceEventPayload, SimulationOptions, SimulationResult } from './types.js';

function outputRecord(): Record<string, JsonValue> { return {}; }
function setOutput(outputs: Record<string, JsonValue>, nodeId: string, value: JsonValue): void {
  Object.defineProperty(outputs, nodeId, { value: cloneJson(value), enumerable: true, configurable: true, writable: true });
}
function mockFor(provider: NodeMockProvider | undefined, visit: number): NodeMock | undefined {
  if (provider === undefined) return undefined;
  if (Array.isArray(provider)) {
    if (!provider.length) throw new Error('A node mock sequence cannot be empty.');
    return provider[Math.min(visit - 1, provider.length - 1)] as NodeMock;
  }
  return provider as NodeMock;
}
function integer(value: number | undefined, fallback: number, maximum: number): number {
  const selected = value ?? fallback;
  if (!Number.isInteger(selected) || selected < 1 || selected > maximum) throw new Error(`Simulation limit must be an integer from 1 to ${maximum}.`);
  return selected;
}

/** Deterministic token scheduler. It never reads a clock, random source, provider, network or filesystem. */
export function simulateOrchadama(document: OrchadamaDocument, options: SimulationOptions): SimulationResult {
  assertValidOrchadama(document);
  const maxSteps = integer(options.maxSteps, 1000, 100_000);
  const defaultLoopLimit = integer(options.maxLoopIterations, 100, 10_000);
  const trace: RunTraceEvent[] = [];
  const outputs = outputRecord();
  const visits = new Map<string, number>();
  const queue: string[] = [document.entry];
  let steps = 0;
  let failed: RunError | undefined;
  const emit = (event: RunTraceEventPayload): void => {
    trace.push({ ...event, index: trace.length, step: steps } as RunTraceEvent);
  };
  emit({ type: 'run.started' });
  const finish = (status: 'success' | 'error', error?: RunError): SimulationResult => {
    emit({ type: 'run.finished', status, outputs: cloneJson(outputs), ...(error ? { error } : {}) });
    return { status, steps, trace, outputs: cloneJson(outputs), ...(error ? { error } : {}) };
  };
  const fail = (nodeId: string | undefined, code: string, message: string): SimulationResult => {
    const error: RunError = { code, message, ...(nodeId ? { nodeId } : {}) };
    if (nodeId) emit({ type: 'node.failed', nodeId, error });
    failed = error;
    queue.length = 0;
    return finish('error', error);
  };

  while (queue.length) {
    if (steps >= maxSteps) return fail(undefined, 'STEP_LIMIT_EXCEEDED', `Simulation exceeded ${maxSteps} node activations.`);
    const nodeId = queue.shift() as string;
    const node = document.nodes.find(candidate => candidate.id === nodeId) as OrchadamaNode;
    const visit = (visits.get(nodeId) ?? 0) + 1;
    visits.set(nodeId, visit);
    steps += 1;
    emit({ type: 'node.started', nodeId, kind: node.kind, visit });
    let mock: NodeMock | undefined;
    try { mock = mockFor(options.mocks?.[nodeId], visit); }
    catch (error) { return fail(nodeId, 'MOCK_INVALID', error instanceof Error ? error.message : String(error)); }
    if (mock && 'error' in mock && typeof mock.error === 'string') return fail(nodeId, 'MOCK_ERROR', mock.error);
    let output: JsonValue = mock && 'output' in mock ? cloneJson(mock.output) : node.kind === 'input' ? cloneJson(options.input) : null;
    if (node.kind === 'loop') {
      const configured = node.properties.maxIterations;
      const limit = typeof configured === 'number' ? configured : defaultLoopLimit;
      if (visit > limit) return fail(nodeId, 'LOOP_LIMIT_EXCEEDED', `Loop ${nodeId} exceeded ${limit} iterations.`);
      output = { iteration: visit, limit };
      emit({ type: 'loop.iteration', nodeId, iteration: visit, limit });
    }
    setOutput(outputs, nodeId, output);
    emit({ type: 'node.completed', nodeId, output: cloneJson(output) });
    const outgoing = document.edges.filter(edge => edge.from === nodeId);
    const selected: typeof outgoing = [];
    try {
      for (const edge of outgoing) {
        const allowed = edge.condition === undefined || evaluateExpression(edge.condition, { input: options.input, nodes: outputs }) === true;
        if (!allowed) continue;
        selected.push(edge);
        if (node.kind !== 'parallel') break;
      }
    } catch (error) {
      if (error instanceof ExpressionEvaluationError || error instanceof ExpressionParseError) {
        const code = error instanceof ExpressionEvaluationError ? error.code : error.diagnostic.code;
        return fail(nodeId, code, error.message);
      }
      throw error;
    }
    if (node.kind === 'decision' && !selected.length) return fail(nodeId, 'NO_BRANCH_SELECTED', `Decision ${nodeId} has no true outgoing branch.`);
    if (node.kind === 'parallel') emit({ type: 'parallel.forked', nodeId, edgeIds: selected.map(edge => edge.id) });
    for (const edge of selected) {
      emit({ type: 'edge.selected', edgeId: edge.id, from: edge.from, to: edge.to, ...(edge.condition ? { condition: edge.condition } : {}), parallel: node.kind === 'parallel' });
      queue.push(edge.to);
    }
  }
  return finish('success', failed);
}

export const createMockTestRun = simulateOrchadama;
