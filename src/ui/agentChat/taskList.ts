import type { AgentTaskSummary } from './types.js';
import { AGENT_TASK_STATUS_LABEL } from './types.js';

export interface AgentTaskListOptions {
  host: HTMLElement;
  onSelect(id: string | null): void;
  emptyText?: string;
}

function relativeTime(value: string | undefined): string {
  if (!value) return '';
  const then = Date.parse(value);
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.round((Date.now() - then) / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return seconds + 's ago';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes + 'm ago';
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours + 'h ago';
  return Math.round(hours / 24) + 'd ago';
}

export class AgentTaskList {
  private readonly host: HTMLElement;
  private readonly options: AgentTaskListOptions;
  private signature = '';

  constructor(options: AgentTaskListOptions) {
    this.options = options;
    this.host = options.host;
    this.host.classList.add('ac-task-list');
  }

  setTasks(tasks: readonly AgentTaskSummary[], activeId: string | null): void {
    const signature = tasks.map(task => task.id + '|' + task.status + '|' + task.updatedAt + '|' + task.title).join('\n') + '#active:' + (activeId || '');
    if (signature === this.signature) return;
    this.signature = signature;
    this.host.replaceChildren();
    if (tasks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ac-task-empty';
      empty.textContent = this.options.emptyText || 'No tasks yet.';
      this.host.appendChild(empty);
      return;
    }
    for (const task of tasks) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'ac-task-row' + (task.id === activeId ? ' active' : '');
      row.dataset.taskId = task.id;
      if (task.id === activeId) row.setAttribute('aria-current', 'true');
      const title = document.createElement('span');
      title.className = 'ac-task-title';
      title.textContent = (task.title || task.goal || 'Untitled task').trim() || 'Untitled task';
      const meta = document.createElement('span');
      meta.className = 'ac-task-meta';
      const status = document.createElement('span');
      status.className = 'ac-task-status status-' + task.status;
      status.textContent = AGENT_TASK_STATUS_LABEL[task.status] || task.status;
      const time = document.createElement('span');
      time.className = 'ac-task-time';
      time.textContent = relativeTime(task.updatedAt);
      meta.append(status, time);
      row.append(title, meta);
      row.addEventListener('click', () => this.options.onSelect(task.id));
      this.host.appendChild(row);
    }
  }

  clear(): void {
    this.signature = '';
    this.host.replaceChildren();
  }
}
