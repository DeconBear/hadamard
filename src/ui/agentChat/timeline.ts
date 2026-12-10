export interface AgentTimelineEvent {
  type: string;
  payload?: unknown;
}
export interface AgentToolCard {
  element: HTMLElement;
  state: HTMLElement;
  body: HTMLElement;
}
export function escapeAgentHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
export function renderAgentTimelineEvent(event: AgentTimelineEvent): string {
  if (event.type === 'run.event') {
    const payload = event.payload as { type?: string; data?: { type?: string; name?: string; delta?: string; error?: { message?: string } } };
    const data = payload.data || {};
    const type = payload.type === 'model.text.delta' ? 'text.delta' : payload.type;
    if (type === 'text.delta' && data.delta) return '<article class="agent-message assistant"><p>' + escapeAgentHtml(data.delta) + '</p></article>';
    if (type === 'tool.started') return '<article class="agent-tool"><code>' + escapeAgentHtml(data.name || 'tool') + '</code><span>Running</span></article>';
    if (type === 'tool.completed') return '<article class="agent-tool success"><code>' + escapeAgentHtml(data.name || 'tool') + '</code><span>Completed</span></article>';
    if (type === 'tool.failed' || type === 'run.failed') return '<article class="agent-error">' + escapeAgentHtml(data.error?.message || 'Tool failed') + '</article>';
    return '';
  }
  if (event.type === 'run.resumed') return '<div class="agent-status-line">Run resumed</div>';
  if (event.type === 'recovery.detected') return '<div class="agent-status-line">Recovered runtime state</div>';
  if (event.type === 'approval.resolved') return '<div class="agent-status-line">Approval resolved</div>';
  return '';
}
export function createAgentToolCard(name: string): AgentToolCard {
  const element = document.createElement('article');
  element.className = 'agent-tool';
  const code = document.createElement('code');
  code.textContent = name;
  const state = document.createElement('span');
  state.textContent = 'Running';
  const body = document.createElement('div');
  body.className = 'agent-tool-body';
  element.append(code, state, body);
  return { element, state, body };
}
