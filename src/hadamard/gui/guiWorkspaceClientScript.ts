export const GUI_WORKSPACE_CLIENT_SCRIPT = String.raw`
let workspaceDialogMode = 'open';

function workspaceParentOf(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const normalized = raw.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]:$/.test(normalized)) return normalized + (raw.includes('\\') ? '\\' : '/');
  const index = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  if (index < 0) return '';
  if (index === 0) return normalized.slice(0, 1);
  return normalized.slice(0, index);
}

function joinWorkspacePath(parent, name) {
  const raw = String(parent || '').trim();
  const value = String(name || '').trim();
  if (!raw) return value;
  const separator = raw.includes('\\') ? '\\' : '/';
  return raw.replace(/[\\/]+$/, '') + separator + value;
}

function setWorkspaceStatus(message, tone) {
  const status = el('workspaceStatus');
  if (!status) return;
  status.textContent = message || '';
  status.dataset.tone = tone || '';
}

function updateWorkspaceTargetPreview() {
  const preview = el('workspaceTargetPreview');
  if (!preview) return;
  const parent = el('workspaceParentInput')?.value.trim() || '';
  const name = el('workspaceNameInput')?.value.trim() || '';
  preview.textContent = parent && name ? joinWorkspacePath(parent, name) : (parent ? joinWorkspacePath(parent, '…') : '—');
  preview.classList.toggle('is-placeholder', !parent || !name);
}

function renderWorkspaceChoices() {
  const root = el('workspaceChoices');
  if (!root) return;
  root.textContent = '';
  const projects = state.snapshot?.projects || [];
  for (const project of projects) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'workspace-choice' + (project.active ? ' active' : '');
    const icon = document.createElement('span');
    icon.className = 'workspace-choice-icon';
    icon.innerHTML = guiIcon('folder');
    const label = document.createElement('span');
    label.className = 'workspace-choice-copy';
    const title = document.createElement('strong');
    title.textContent = project.name || project.path;
    const detail = document.createElement('small');
    detail.textContent = project.path + ((project.workPaths || []).length > 1
      ? ' · ' + (project.workPaths || []).length + ' work paths'
      : '');
    label.append(title, detail);
    const count = document.createElement('span');
    count.className = 'workspace-count';
    count.textContent = project.active ? 'Current' : ((project.sessionCount || 0) + ' chats');
    button.append(icon, label, count);
    button.addEventListener('click', async () => {
      if (project.active) {
        el('workspacePathInput').value = project.path;
        return;
      }
      setWorkspaceStatus('Switching workspace…');
      const ok = await switchProject(project.activeWorkPath || project.path);
      if (ok) closeWorkspaceDialog();
      else setWorkspaceStatus(state.lastProjectOpenError || 'Could not open this workspace.', 'error');
    });
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (project.active) return;
      const cx = event.clientX;
      const cy = event.clientY;
      showContextMenu(cx, cy, [
        {
          label: 'Forget workspace',
          danger: true,
          onClick: () => dangerConfirmMenu(cx, cy, 'Confirm forget workspace', () => forgetWorkspace(project.path)),
        },
      ]);
    });
    root.appendChild(button);
  }
  if (projects.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'workspace-choices-empty';
    empty.textContent = 'No saved workspaces yet. Switch to New workspace to create one.';
    root.appendChild(empty);
  }
}

function setWorkspaceDialogMode(mode) {
  workspaceDialogMode = mode === 'create' ? 'create' : 'open';
  const creating = workspaceDialogMode === 'create';
  const createTab = el('workspaceModeCreate');
  const openTab = el('workspaceModeOpen');
  createTab?.classList.toggle('active', creating);
  openTab?.classList.toggle('active', !creating);
  createTab?.setAttribute('aria-selected', creating ? 'true' : 'false');
  openTab?.setAttribute('aria-selected', creating ? 'false' : 'true');
  el('workspaceCreatePanel')?.classList.toggle('hidden', !creating);
  el('workspaceOpenPanel')?.classList.toggle('hidden', creating);
  const submit = el('openWorkspaceBtn');
  if (submit) submit.textContent = creating ? 'Create workspace' : 'Open workspace';
  const title = el('workspaceDialogTitle');
  if (title) title.textContent = creating ? 'New workspace' : 'Open workspace';
  const subtitle = el('workspaceDialogSubtitle');
  if (subtitle) {
    subtitle.textContent = creating
      ? 'Create a new folder and start working in it.'
      : 'Open a recent workspace or choose a folder.';
  }
  if (!creating) {
    const pathInput = el('workspacePathInput');
    if (pathInput && !pathInput.value.trim()) pathInput.value = state.snapshot?.workDir || state.snapshot?.workspace?.cwd || '';
  }
  setWorkspaceStatus('');
  if (creating) updateWorkspaceTargetPreview();
  else renderWorkspaceChoices();
}

function openWorkspaceDialog(mode = 'open') {
  const creating = mode === 'create';
  if (creating) {
    const parentInput = el('workspaceParentInput');
    if (parentInput && !parentInput.value.trim()) {
      let saved = '';
      try { saved = localStorage.getItem('hadamard.gui.workspaceParent') || ''; } catch { /* storage unavailable */ }
      parentInput.value = saved || workspaceParentOf(state.snapshot?.workDir || state.snapshot?.workspace?.cwd || '');
    }
  } else {
    const pathInput = el('workspacePathInput');
    if (pathInput) pathInput.value = state.snapshot?.workDir || state.snapshot?.workspace?.cwd || '';
  }
  setWorkspaceDialogMode(mode);
  el('workspaceModal').classList.remove('hidden');
  if (creating) {
    const parentInput = el('workspaceParentInput');
    const target = parentInput && parentInput.value.trim() ? el('workspaceNameInput') : parentInput;
    target?.focus();
    if (target === el('workspaceNameInput')) target?.select();
  } else {
    const pathInput = el('workspacePathInput');
    pathInput?.focus();
    pathInput?.select();
  }
}

function addWorkspace() {
  openWorkspaceDialog('create');
}

function closeWorkspaceDialog() {
  el('workspaceModal')?.classList.add('hidden');
}

async function browseWorkspaceFolder() {
  const picked = await pickFolderViaApi();
  if (!picked) return;
  el('workspacePathInput').value = picked;
  setWorkspaceStatus('');
}

async function browseWorkspaceParentFolder() {
  const picked = await pickFolderViaApi();
  if (!picked) return;
  el('workspaceParentInput').value = picked;
  try { localStorage.setItem('hadamard.gui.workspaceParent', picked); } catch { /* storage unavailable */ }
  setWorkspaceStatus('');
  updateWorkspaceTargetPreview();
  el('workspaceNameInput')?.focus();
}

async function submitWorkspace(event) {
  event.preventDefault();
  const submit = el('openWorkspaceBtn');
  if (workspaceDialogMode === 'create') {
    const parent = el('workspaceParentInput')?.value.trim() || '';
    const name = el('workspaceNameInput')?.value.trim() || '';
    if (!parent) {
      setWorkspaceStatus('Choose a parent folder.', 'error');
      el('workspaceParentInput')?.focus();
      return;
    }
    if (!name) {
      setWorkspaceStatus('Enter a workspace name.', 'error');
      el('workspaceNameInput')?.focus();
      return;
    }
    if (submit) submit.disabled = true;
    setWorkspaceStatus('Creating workspace…');
    try {
      const res = await api('/api/workspace/create', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ parent, name }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        setWorkspaceStatus(payload.error || 'Could not create this workspace.', 'error');
        return;
      }
      try { localStorage.setItem('hadamard.gui.workspaceParent', parent); } catch { /* storage unavailable */ }
      const ok = await switchProject(String(payload.path || joinWorkspacePath(parent, name)));
      if (ok) {
        closeWorkspaceDialog();
        el('workspaceNameInput').value = '';
      } else {
        setWorkspaceStatus(state.lastProjectOpenError || 'Workspace was created but could not be opened.', 'error');
      }
    } catch (error) {
      setWorkspaceStatus(error?.message || String(error), 'error');
    } finally {
      if (submit) submit.disabled = false;
    }
    return;
  }
  const projectPath = el('workspacePathInput')?.value.trim() || '';
  if (!projectPath) {
    setWorkspaceStatus('Enter a workspace path.', 'error');
    return;
  }
  if (submit) submit.disabled = true;
  setWorkspaceStatus('Opening workspace…');
  try {
    const ok = await switchProject(projectPath);
    if (ok) closeWorkspaceDialog();
    else setWorkspaceStatus(state.lastProjectOpenError || 'Could not open this workspace.', 'error');
  } finally {
    if (submit) submit.disabled = false;
  }
}
`;
