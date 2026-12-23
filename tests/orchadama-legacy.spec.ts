import { describe, expect, it } from 'vitest';

import { importLegacyAgentMarkdown, importLegacyOrchadamaContent, importLegacyOrchadamaJson, LegacyImportError, parseOrchadama, serializeOrchadama } from '../src/orchadama/core/index.js';

describe('orchadama legacy import', () => {
  it('imports Agent Markdown as inert declarative nodes without executing frontmatter', () => {
    const result = importLegacyAgentMarkdown(`---
name: reviewer
description: Reviews changes
model: inherit
apiKey: DO_NOT_LEAK
---
Review the requested changes.`, 'reviewer.md');
    expect(result.document.nodes.map(node => node.kind)).toEqual(['input', 'agent', 'output']);
    expect(result.document.nodes[1]?.properties.prompt).toBe('Review the requested changes.');
    expect(result.warnings).toContain('Ignored Agent frontmatter field: apiKey.');
    expect(serializeOrchadama(result.document)).not.toContain('DO_NOT_LEAK');
    expect(parseOrchadama(serializeOrchadama(result.document))).toEqual(result.document);
  });

  it('imports task/agent/return graph topology and layout while redacting runtime fields', () => {
    const result = importLegacyOrchadamaJson(JSON.stringify({
      name: 'legacy', mode: 'graph',
      nodes: [
        { id: 'task', kind: 'task', ui: { x: 10, y: 20 } },
        { id: 'researcher', role: 'Researcher', model: 'inherit', apiKey: 'DO_NOT_LEAK', prompt: 'Research' },
        { id: 'exit', kind: 'return' },
      ],
      edges: [{ from: 'task', to: 'researcher' }, { from: 'researcher', to: 'exit', condition: 'secret-condition' }],
    }));
    expect(result.document.entry).toBe('task');
    expect(result.document.nodes.map(node => node.kind)).toEqual(['input', 'agent', 'output']);
    expect(result.layout.nodes.task?.position).toEqual({ x: 10, y: 20 });
    expect(result.warnings.some(warning => warning.includes('condition'))).toBe(true);
    const source = serializeOrchadama(result.document);
    expect(source).not.toContain('DO_NOT_LEAK');
    expect(source).not.toContain('secret-condition');
    expect(() => parseOrchadama(source)).not.toThrow();
  });

  it('maps multi-outgoing legacy Agents to explicit parallel controls with a warning', () => {
    const result = importLegacyOrchadamaJson(JSON.stringify({
      nodes: [{ id: 'task', kind: 'task' }, { id: 'fan' }, { id: 'a' }, { id: 'b' }],
      edges: [{ from: 'task', to: 'fan' }, { from: 'fan', to: 'a' }, { from: 'fan', to: 'b' }],
    }));
    expect(result.document.nodes.find(node => node.id === 'fan')?.kind).toBe('parallel');
    expect(result.warnings.some(warning => warning.includes('parallel'))).toBe(true);
    expect(() => parseOrchadama(serializeOrchadama(result.document))).not.toThrow();
  });

  it('rejects executable workflow sources without evaluating them', () => {
    expect(() => importLegacyOrchadamaContent('module.exports = { secret: process.env.KEY }', 'workflow.js'))
      .toThrowError(expect.objectContaining({ code: 'UNSUPPORTED_SCRIPT' }));
    expect(() => importLegacyOrchadamaJson(JSON.stringify({ script: 'process.exit(1)' }))).toThrow(LegacyImportError);
  });

  it('does not echo malformed source content in errors', () => {
    expect(() => importLegacyOrchadamaJson('{DO_NOT_LEAK')).toThrow('Legacy import contains invalid JSON.');
    expect(() => importLegacyOrchadamaJson('{DO_NOT_LEAK')).not.toThrow(/DO_NOT_LEAK/u);
  });
});
