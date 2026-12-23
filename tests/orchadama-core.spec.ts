import { describe, expect, it } from 'vitest';

import {
  applyOrchadamaCanvasOps,
  createOrchadamaNode,
  emptyOrchadamaLayout,
  evaluateExpression,
  ExpressionEvaluationError,
  ExpressionParseError,
  OrchadamaParseError,
  OrchadamaValidationError,
  parseExpression,
  parseOrchadama,
  projectOrchadamaCanvas,
  serializeExpression,
  serializeOrchadama,
  simulateOrchadama,
  validateOrchadama,
} from '../src/orchadama/core/index.js';

function expectValidationError(source: string, code: string): void {
  try {
    parseOrchadama(source);
    throw new Error('expected validation failure');
  } catch (error) {
    expect(error).toBeInstanceOf(OrchadamaValidationError);
    expect((error as OrchadamaValidationError).diagnostics.map(item => item.code)).toContain(code);
  }
}

const simple = `orchadama 1
entry start
node start input
node research agent label="Researcher" prompt={"text":"Research","temperature":0}
node done output
edge e1 start -> research
edge e2 research -> done
`;

describe('orchadama DSL', () => {
  it('round trips canonical source without changing semantic AST', () => {
    const parsed = parseOrchadama(simple);
    const canonical = serializeOrchadama(parsed);
    expect(canonical).toContain('orchadama 1\nentry start');
    expect(canonical).toContain('prompt={"temperature":0,"text":"Research"}');
    expect(parseOrchadama(canonical)).toEqual(parsed);
  });

  it('reports source positions for malformed property JSON', () => {
    try {
      parseOrchadama('orchadama 1\nentry start\nnode start input value={]\n');
      throw new Error('expected parse failure');
    } catch (error) {
      expect(error).toBeInstanceOf(OrchadamaParseError);
      expect((error as OrchadamaParseError).diagnostics[0]).toMatchObject({ line: 3 });
      expect((error as OrchadamaParseError).diagnostics[0]?.code).toMatch(/PROPERTY_/u);
    }
  });

  it('rejects duplicate nodes, missing endpoints and unreachable nodes', () => {
    expect(() => parseOrchadama('orchadama 1\nentry a\nnode a input\nnode a output\n')).toThrow(OrchadamaValidationError);
    expectValidationError('orchadama 1\nentry a\nnode a input\nedge e a -> missing\n', 'EDGE_TO_MISSING');
    expectValidationError('orchadama 1\nentry a\nnode a input\nnode b output\n', 'NODE_UNREACHABLE');
  });

  it('validates output arity and loop limits', () => {
    expect(() => parseOrchadama('orchadama 1\nentry a\nnode a output\nnode b output\nedge e1 a -> b\n')).toThrow(OrchadamaValidationError);
    expectValidationError('orchadama 1\nentry a\nnode a loop maxIterations=0\n', 'LOOP_LIMIT_INVALID');
  });

  it('returns diagnostics from the non-throwing validation seam', () => {
    const parsed = parseOrchadama(simple);
    const result = validateOrchadama({ ...parsed, entry: 'unknown' });
    expect(result.valid).toBe(false);
    expect(result.diagnostics.some(item => item.code === 'ENTRY_MISSING')).toBe(true);
  });
});

describe('orchadama restricted expressions', () => {
  it('parses, prints and evaluates deterministic arithmetic and boolean logic', () => {
    const expression = parseExpression('input.count * 2 + 1 >= 5 && input.enabled');
    expect(serializeExpression(expression)).toContain('&&');
    expect(evaluateExpression(expression, { input: { count: 2, enabled: true } })).toBe(true);
    expect(evaluateExpression('nodes.previous.score >= 0.5', { input: {}, nodes: { previous: { score: 0.7 } } })).toBe(true);
  });

  it.each([
    'process.env',
    'globalThis',
    'input.value.constructor',
    'input.value.toString()',
    'input["value"]',
    'input.value = 1',
  ])('rejects escape or mutation syntax: %s', source => {
    expect(() => parseExpression(source)).toThrow(ExpressionParseError);
  });

  it('rejects missing fields and non-finite arithmetic at evaluation time', () => {
    expect(() => evaluateExpression('input.missing', { input: {} })).toThrow(ExpressionEvaluationError);
    expect(() => evaluateExpression('1 / 0', { input: {} })).toThrow(/non-finite/iu);
  });
});

describe('orchadama deterministic Test Run', () => {
  it('runs sequence nodes with explicit mocks and stable trace indices', () => {
    const result = simulateOrchadama(parseOrchadama(simple), {
      input: { topic: 'DSL' },
      mocks: { research: { output: { answer: 'ok' } }, done: { output: { complete: true } } },
    });
    expect(result.status).toBe('success');
    expect(result.steps).toBe(3);
    expect(result.outputs.research).toEqual({ answer: 'ok' });
    expect(result.outputs.done).toEqual({ complete: true });
    expect(result.trace.map(event => event.index)).toEqual(result.trace.map((_, index) => index));
    expect(result.trace.at(-1)).toMatchObject({ type: 'run.finished', status: 'success' });
  });

  it('selects exactly one conditional decision branch', () => {
    const document = parseOrchadama(`orchadama 1
entry start
node start input
node pick decision
node deep agent
node shallow agent
edge e1 start -> pick
edge e2 pick -> deep when input.deep == true
edge e3 pick -> shallow when input.deep == false
`);
    const result = simulateOrchadama(document, { input: { deep: true }, mocks: { deep: { output: 'deep' }, shallow: { output: 'shallow' } } });
    expect(result.status).toBe('success');
    expect(result.outputs.deep).toBe('deep');
    expect(result.outputs.shallow).toBeUndefined();
    expect(result.trace.filter(event => event.type === 'edge.selected').map(event => event.edgeId)).toEqual(['e1', 'e2']);
  });

  it('forks parallel edges in declaration order and repeats byte-identical results', () => {
    const document = parseOrchadama(`orchadama 1
entry start
node start input
node fork parallel
node a agent
node b tool
edge e1 start -> fork
edge e2 fork -> a
edge e3 fork -> b
`);
    const options = { input: {}, mocks: { a: { output: 'A' }, b: { output: 'B' } } } as const;
    const first = simulateOrchadama(document, options);
    const second = simulateOrchadama(document, options);
    expect(first).toEqual(second);
    expect(first.trace.find(event => event.type === 'parallel.forked')).toMatchObject({ edgeIds: ['e2', 'e3'] });
    expect(first.outputs).toMatchObject({ a: 'A', b: 'B' });
  });

  it('runs bounded loop iterations using only restricted node outputs', () => {
    const document = parseOrchadama(`orchadama 1
entry start
node start input
node repeat loop maxIterations=3
node done output
edge e1 start -> repeat
edge e2 repeat -> repeat when nodes.repeat.iteration < 3
edge e3 repeat -> done when nodes.repeat.iteration >= 3
`);
    const result = simulateOrchadama(document, { input: {} });
    expect(result.status).toBe('success');
    expect(result.trace.filter(event => event.type === 'loop.iteration').map(event => event.iteration)).toEqual([1, 2, 3]);
    expect(result.outputs.repeat).toEqual({ iteration: 3, limit: 3 });
  });

  it('surfaces mock failures without executing later nodes', () => {
    const result = simulateOrchadama(parseOrchadama(simple), { input: {}, mocks: { research: { error: 'mock exploded' } } });
    expect(result.status).toBe('error');
    expect(result.error).toMatchObject({ code: 'MOCK_ERROR', nodeId: 'research' });
    expect(result.outputs.done).toBeUndefined();
    expect(result.trace.some(event => event.type === 'node.failed' && event.nodeId === 'research')).toBe(true);
  });

  it('enforces activation and loop limits instead of hanging', () => {
    const document = parseOrchadama('orchadama 1\nentry start\nnode start input\nnode repeat loop\nedge e1 start -> repeat\nedge e2 repeat -> repeat\n');
    const result = simulateOrchadama(document, { input: {}, maxSteps: 5 });
    expect(result.status).toBe('error');
    expect(result.error?.code).toBe('STEP_LIMIT_EXCEEDED');
    expect(result.steps).toBe(5);
  });
});

describe('orchadama canvas transactions', () => {
  it('updates semantic AST and layout independently with stable IDs', () => {
    const document = parseOrchadama('orchadama 1\nentry start\nnode start input\n');
    const withNode = applyOrchadamaCanvasOps({ document, layout: emptyOrchadamaLayout() }, [
      { type: 'add-node', node: createOrchadamaNode('work', 'agent', { label: 'Work' }) },
      { type: 'connect', edge: { id: 'e1', from: 'start', to: 'work' } },
      { type: 'move-node', nodeId: 'work', x: 240, y: 180 },
      { type: 'set-label', nodeId: 'work', label: 'Research' },
    ]);
    expect(withNode.document.nodes.find(node => node.id === 'work')?.properties.label).toBe('Research');
    expect(withNode.layout.nodes.work?.position).toEqual({ x: 240, y: 180 });
    expect(projectOrchadamaCanvas(withNode.document, withNode.layout).nodes.find(node => node.id === 'work')?.position)
      .toEqual({ x: 240, y: 180 });
    expect(document.nodes).toHaveLength(1);
  });

  it('rejects invalid graph edits and protects the entry node', () => {
    const document = parseOrchadama(simple);
    expect(() => applyOrchadamaCanvasOps({ document, layout: emptyOrchadamaLayout() }, [{ type: 'remove-node', nodeId: 'start' }])).toThrow(/entry/iu);
    expect(() => applyOrchadamaCanvasOps({ document, layout: emptyOrchadamaLayout() }, [{ type: 'connect', edge: { id: 'bad', from: 'done', to: 'start' } }])).toThrow(OrchadamaValidationError);
  });
});
