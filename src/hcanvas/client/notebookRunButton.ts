export function syncNotebookRunButton(button: HTMLButtonElement | null, active: boolean, playIcon: string, stopIcon: string, kernelsAvailable = true): void {
  if (!button) return;
  button.dataset.running = String(active);
  const setup = !active && !kernelsAvailable;
  button.innerHTML = (active ? stopIcon : playIcon) + '<span>' + (active ? 'Stop all' : setup ? 'Set up kernels' : 'Run all') + '</span>';
  button.title = active ? 'Stop all executions' : setup ? 'Install or enable a Notebook kernel' : 'Run all (Ctrl/Cmd+Shift+Enter)';
  button.setAttribute('aria-label', active ? 'Stop all executions' : setup ? 'Set up kernels' : 'Run all');
  button.dataset.kernels = kernelsAvailable ? 'available' : 'missing';
  button.removeAttribute('disabled');
}
