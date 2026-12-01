export function syncNotebookRunButton(button: HTMLButtonElement | null, active: boolean, playIcon: string, stopIcon: string): void {
  if (!button) return;
  button.dataset.running = String(active);
  button.innerHTML = (active ? stopIcon : playIcon) + '<span>' + (active ? 'Stop all' : 'Run all') + '</span>';
  button.title = active ? 'Stop all executions' : 'Run all (Ctrl/Cmd+Shift+Enter)';
  button.setAttribute('aria-label', active ? 'Stop all executions' : 'Run all');
  button.removeAttribute('disabled');
}
