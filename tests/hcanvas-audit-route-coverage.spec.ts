import { describe, expect, it } from 'vitest';
import { HCANVAS_CLI_COMMAND_COVERAGE } from '../src/hcanvas/audit/cliCoverage.js';
import { assertHcanvasCliRouteCoverage, HCANVAS_CLI_ROUTE_COVERAGE } from '../src/hcanvas/audit/routeCoverage.js';

describe('Hcanvas CLI audit coverage', () => {
  it('maps every service command to explicit routes and keeps local commands local', () => {
    expect(() => assertHcanvasCliRouteCoverage()).not.toThrow();
    const serviceCommands = HCANVAS_CLI_COMMAND_COVERAGE.filter(entry => entry.transport === 'service').map(entry => entry.command).sort();
    expect(HCANVAS_CLI_ROUTE_COVERAGE.map(entry => entry.command).sort()).toEqual(serviceCommands);
    expect(HCANVAS_CLI_ROUTE_COVERAGE.every(entry => entry.routes.every(route => route.startsWith('/api/')))).toBe(true);
  });
});
