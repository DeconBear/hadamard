import { describe, expect, it } from 'vitest';
import { HCANVAS_AGENT_LIFECYCLE_FIXTURES } from './fixtures/hcanvas-agent-lifecycle.js';

describe('Hcanvas Agent lifecycle fixtures', () => {
  it('covers completion, failure, conflict, cancellation, approval, crash and unknown versions', () => {
    expect(HCANVAS_AGENT_LIFECYCLE_FIXTURES.map(fixture => fixture.name)).toEqual([
      'read-only success', 'write failure', 'revision conflict', 'cancel', 'approval restart', 'side effect crash', 'future event preserved',
    ]);
    for (const fixture of HCANVAS_AGENT_LIFECYCLE_FIXTURES) {
      expect(fixture.events.length).toBeGreaterThan(0);
      expect(fixture.events.every(event => event.schemaVersion >= 1 && event.type && event.runStatus && event.taskStatus)).toBe(true);
    }
    expect(HCANVAS_AGENT_LIFECYCLE_FIXTURES.at(-1)?.events[0]?.schemaVersion).toBe(2);
  });
});
