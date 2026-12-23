import { describe, expect, it } from 'vitest';
import { renderAgentTimelineEvent } from '../src/hadamard/ui/agentChat/timeline.js';

describe('shared Agent timeline', () => {
  it('renders Hcanvas and Harness event names through one adapter', () => {
    expect(renderAgentTimelineEvent({ type: 'run.event', payload: { type: 'text.delta', data: { delta: 'hello <world>' } } })).toContain('hello &lt;world&gt;');
    expect(renderAgentTimelineEvent({ type: 'run.event', payload: { type: 'model.text.delta', data: { delta: 'shared' } } })).toContain('shared');
    expect(renderAgentTimelineEvent({ type: 'run.event', payload: { type: 'tool.completed', data: { name: 'document_read' } } })).toContain('document_read');
    expect(renderAgentTimelineEvent({ type: 'run.resumed', payload: {} })).toContain('Run resumed');
  });
});
