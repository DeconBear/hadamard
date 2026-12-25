import { describe, expect, it } from 'vitest';
import { HCANVAS_CLI_COMMAND_COVERAGE, hcanvasCliCoverage } from '../src/hcanvas/audit/cliCoverage.js';
import { normalizeAuditAction, pickSafeAuditArgs, redactAuditText } from '../src/hcanvas/audit/sanitize.js';

describe('Hcanvas Audit v1 contracts', () => {
  it('covers every current CLI command exactly once and resolves aliases', () => {
    const expected = ['status', 'context', 'agent', 'open', 'settings', 'assets', 'jobs', 'resolve', 'docs', 'read', 'lint', 'compose', 'apply', 'propose', 'proposal', 'annotations', 'import-scene', 'export-scene', 'export', 'masters', 'sessions', 'audit', 'git', 'serve', 'desktop', 'extension', 'doctor', 'workspace', 'projects', 'guide', 'schema', 'template'];
    expect(HCANVAS_CLI_COMMAND_COVERAGE.map(entry => entry.command).sort()).toEqual(expected.sort());
    expect(new Set(HCANVAS_CLI_COMMAND_COVERAGE.map(entry => entry.command)).size).toBe(expected.length);
    expect(hcanvasCliCoverage('plugin')?.command).toBe('extension');
    expect(hcanvasCliCoverage('asset')?.command).toBe('assets');
    expect(HCANVAS_CLI_COMMAND_COVERAGE.every(entry => entry.actions.every(action => normalizeAuditAction(action) === action))).toBe(true);
  });

  it('uses an allowlist and never persists prompt, code, ops bodies or secrets', () => {
    const secret = 'sk-test-super-secret';
    const args = pickSafeAuditArgs({
      format: 'outline',
      limit: 20,
      dryRun: true,
      ops: [{ op: 'html_patch', pageId: 'page_test', patches: [{ text: 'private document body' }] }],
      prompt: 'private prompt',
      code: 'console.log("private")',
      apiKey: secret,
      nested: { token: secret },
    }, { format: 'string', limit: 'number', dryRun: 'boolean', ops: 'opSummary', prompt: 'string', code: 'string', apiKey: 'string' });
    expect(args).toEqual({ format: 'outline', limit: 20, dryRun: true, ops: [{ op: 'html_patch', pageId: 'page_test' }] });
    expect(JSON.stringify(args)).not.toContain(secret);
    expect(JSON.stringify(args)).not.toContain('private');
  });

  it('redacts common credentials from bounded error messages', () => {
    const message = redactAuditText(`Bearer abc.def.ghi https://user:pass@example.test/?token=secret-value api_key="another-secret"`);
    expect(message).not.toContain('abc.def.ghi');
    expect(message).not.toContain('user:pass');
    expect(message).not.toContain('secret-value');
    expect(message).not.toContain('another-secret');
    expect(redactAuditText('x'.repeat(1000), 100)).toHaveLength(100);
  });
});
