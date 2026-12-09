import { describe, expect, it } from 'vitest';
import { isHcAgentPermissionMode, isHcAgentScope, isHcAgentTerminalStatus, type HcAgentEvent } from '../src/hcanvas/agent/contracts.js';

const target = {
  version: 1 as const,
  document: { id: 'doc_test', title: 'Test' },
  page: { id: 'page_test', title: 'Page' },
  source: { kind: 'page' as const, docId: 'doc_test', pageId: 'page_test' },
  revision: 3,
  windowSessionId: 'session_test',
};

describe('Hcanvas Agent API v1 contracts', () => {
  it('validates the four explicit scopes and permission modes', () => {
    expect(isHcAgentScope({ kind: 'workspace', workspace: '/tmp/workspace' })).toBe(true);
    expect(isHcAgentScope({ kind: 'document', docId: 'doc_test', baseRevision: 3 })).toBe(true);
    expect(isHcAgentScope({ kind: 'page', target })).toBe(true);
    expect(isHcAgentScope({ kind: 'selection', target, selection: { selectionId: 'sel_test' } })).toBe(true);
    expect(isHcAgentScope({ kind: 'document', docId: 'doc_test', baseRevision: -1 })).toBe(false);
    expect(isHcAgentScope({ kind: 'workspace', workspace: '' })).toBe(false);
    expect(isHcAgentScope({ kind: 'everything' })).toBe(false);
    expect(isHcAgentPermissionMode('askBeforeWrite')).toBe(true);
    expect(isHcAgentPermissionMode('bypassPermissions')).toBe(false);
  });

  it('keeps versioned event and reconciliation semantics', () => {
    const event: HcAgentEvent = {
      schemaVersion: 1,
      sessionId: 'asession_test',
      taskId: 'atask_test',
      runId: 'arun_test',
      attempt: 1,
      seq: 4,
      eventSeq: 4,
      type: 'run.waiting_reconciliation',
      payload: { toolName: 'document_apply' },
      at: new Date(0).toISOString(),
    };
    expect(event.schemaVersion).toBe(1);
    expect(event.type).toBe('run.waiting_reconciliation');
    expect(isHcAgentTerminalStatus('waiting_reconciliation')).toBe(false);
    expect(isHcAgentTerminalStatus('completed')).toBe(true);
  });
});
