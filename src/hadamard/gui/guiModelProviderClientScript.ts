/** Settings → Models provider cards. Runs in the existing GUI script scope. */
export const GUI_MODEL_PROVIDER_CLIENT_SCRIPT = String.raw`
const modelProviderState = { items: [], available: [], loading: false, accounts: {}, editorId: null, preferred: null };

function preferredModelKey(ref) {
  return ref && ref.config && ref.model ? ref.config + '::' + ref.model : '';
}

function renderPreferredModelControl() {
  const select = el('settingsPreferredModel');
  if (!select) return;
  const hint = el('settingsPreferredModelHint');
  const status = el('settingsPreferredModelStatus');
  const connected = modelProviderState.items.filter(item =>
    item.hasApiKey && modelProviderModels(item).length > 0);
  const options = [];
  for (const item of connected) {
    const configName = item.configName || ('provider:' + item.id);
    for (const model of modelProviderModels(item)) {
      options.push({
        value: configName + '::' + model.name,
        config: configName,
        model: model.name,
        label: (item.label || item.id) + ' · ' + model.name,
      });
    }
  }
  select.textContent = '';
  if (!options.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'No configured models';
    select.appendChild(empty);
    select.disabled = true;
    if (hint) hint.textContent = 'Add a provider and models to choose a preferred model.';
    return;
  }
  select.disabled = false;
  const preferredKey = preferredModelKey(modelProviderState.preferred);
  if (!preferredKey) {
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Choose a preferred model';
    select.appendChild(placeholder);
  }
  for (const option of options) {
    const node = document.createElement('option');
    node.value = option.value;
    node.textContent = option.label;
    node.dataset.config = option.config;
    node.dataset.model = option.model;
    select.appendChild(node);
  }
  const selected = options.find(option => option.value === preferredKey);
  select.value = selected ? preferredKey : '';
  if (hint) {
    hint.textContent = selected
      ? 'Current preferred model: ' + selected.label
      : 'Used for new chats and as the agent\'s default model choice.';
  }
  select.onchange = async () => {
    const value = select.value;
    if (!value) return;
    const chosen = options.find(option => option.value === value);
    if (!chosen) return;
    select.disabled = true;
    if (status) { status.textContent = 'Saving preferred model…'; status.dataset.tone = ''; }
    try {
      const payload = await modelProviderRequest('/api/model-providers/preferred', {
        config: chosen.config,
        model: chosen.model,
      });
      modelProviderState.preferred = payload.preferredModel || { config: chosen.config, model: chosen.model };
      if (payload.state) {
        state.snapshot = payload.state;
        applyLoadedState();
      }
      renderPreferredModelControl();
      if (status) { status.textContent = 'Preferred model saved: ' + chosen.label; status.dataset.tone = 'ok'; }
    } catch (error) {
      select.disabled = false;
      if (status) {
        status.textContent = error instanceof Error ? error.message : String(error);
        status.dataset.tone = 'error';
      }
    }
  };
}

function modelProviderSvg(name) {
  const paths = {
    chevron: '<path d="m6 9 6 6 6-6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5"/><path d="M3 21v-5h5"/>',
    external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    spark: '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8Z"/>',
  };
  return '<svg class="ui-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + (paths[name] || '') + '</svg>';
}

function modelProviderAll() {
  return [...modelProviderState.items, ...modelProviderState.available];
}

function modelProviderById(id) {
  return modelProviderAll().find(item => item.id === id);
}

function modelProviderModels(item) {
  const source = Array.isArray(item?.models) && item.models.length
    ? item.models
    : (item?.recommendedModels || []);
  return source.map(model => typeof model === 'string' ? { name: model } : model)
    .filter(model => typeof model?.name === 'string' && model.name);
}

function renderModelProviderStatusNode(node, text, tone = '') {
  if (!node) return;
  node.textContent = '';
  const lines = String(text || '').split('\n').map(line => line.trim()).filter(Boolean);
  node.dataset.tone = tone;
  node.classList.toggle('hidden', lines.length === 0);
  for (const line of lines) {
    const row = document.createElement('div');
    row.className = 'model-provider-status-line';
    if (/^(CNY|USD|EUR|GBP|JPY|¥|\\$)/i.test(line) || /^Available balance:/i.test(line)) row.classList.add('balance');
    else if (/^Hadamard\\s/.test(line)) row.classList.add('usage');
    else if (/^Live model catalog|^Built-in model fallback/i.test(line)) row.classList.add('source');
    row.textContent = line;
    node.appendChild(row);
  }
}

function modelProviderSetStatus(id, text, tone = '') {
  for (const node of document.querySelectorAll('[data-provider-status="' + id + '"]')) {
    renderModelProviderStatusNode(node, text, tone);
  }
  const modal = el('modelProviderAddModal');
  if (modal && !modal.classList.contains('hidden') && modelProviderState.editorId === id) {
    const status = el('modelProviderAddStatus');
    status.textContent = text;
    status.dataset.tone = tone;
  }
}

async function modelProviderRequest(path, body) {
  const response = await api(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || ('Request failed (' + response.status + ')'));
  return payload;
}

function modelProviderAccountText(account) {
  if (!account) return '';
  const lines = [];
  if (account.status === 'available') {
    const balances = account.balances || account.balanceInfos || account.balance_infos || [];
    if (Array.isArray(balances) && balances.length) {
      lines.push(balances.map(balance => [
        balance.currency || '',
        balance.total_balance ?? balance.available_balance ?? balance.total ?? '',
      ].filter(Boolean).join(' ')).join(' · '));
    } else if (account.available_balance !== undefined) {
      lines.push('Available balance: ' + account.available_balance);
    } else {
      lines.push('Account data refreshed.');
    }
  } else if (account.status === 'unsupported') {
    lines.push(account.message || 'This provider has no supported account query API.');
  } else if (account.error) {
    lines.push(account.error);
  }
  const usageSummaries = account.localUsage?.summaries || [];
  for (const entry of usageSummaries) {
    const usage = entry.summary;
    if (!usage?.requests) continue;
    lines.push('Hadamard ' + entry.model + ': ' + usage.requests + ' requests · '
      + (usage.totalTokens || 0).toLocaleString() + ' tokens'
      + (typeof usage.costUsd === 'number' ? ' · $' + usage.costUsd.toFixed(4) : ''));
  }
  return lines.join('\n');
}

function modelProviderCreateElement(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderModelProviders() {
  const root = el('modelProviderPresets');
  if (!root) return;
  renderPreferredModelControl();
  root.textContent = '';
  root.className = 'model-provider-groups';
  if (modelProviderState.loading && !modelProviderState.items.length) {
    root.appendChild(modelProviderCreateElement('p', 'muted model-provider-loading', 'Loading providers…'));
    return;
  }
  const connectedItems = modelProviderState.items.filter(item =>
    item.hasApiKey && modelProviderModels(item).length > 0);
  if (connectedItems.length === 0) {
    const empty = modelProviderCreateElement('section', 'model-provider-empty');
    const icon = modelProviderCreateElement('span', 'model-provider-empty-icon');
    icon.innerHTML = modelProviderSvg('spark');
    const title = modelProviderCreateElement('h2', '', 'No providers connected');
    const description = modelProviderCreateElement(
      'p',
      '',
      'Add a provider and verify its API key to make its models available in this workspace.',
    );
    empty.append(icon, title, description);
    root.appendChild(empty);
  }
  for (const item of connectedItems) {
    const models = modelProviderModels(item);
    const group = document.createElement('section');
    group.className = 'model-provider-group';
    group.dataset.providerId = item.id;

    const head = modelProviderCreateElement('header', 'model-provider-group-head');
    const toggle = modelProviderCreateElement('button', 'model-provider-group-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'true');
    toggle.title = item.baseURL;

    const avatar = modelProviderCreateElement('span', 'model-provider-avatar', String(item.label || item.id || '?').slice(0, 1).toUpperCase());
    avatar.dataset.provider = item.id;
    avatar.setAttribute('aria-hidden', 'true');
    const heading = modelProviderCreateElement('span', 'model-provider-heading');
    const title = modelProviderCreateElement('span', 'model-provider-title', item.label);
    const subtitle = modelProviderCreateElement(
      'span',
      'model-provider-subtitle',
      'Connected · ' + models.length + ' ' + (models.length === 1 ? 'model' : 'models'),
    );
    const chevron = modelProviderCreateElement('span', 'model-provider-chevron');
    chevron.innerHTML = modelProviderSvg('chevron');
    chevron.setAttribute('aria-hidden', 'true');
    heading.append(title, subtitle);
    toggle.append(avatar, heading, chevron);
    toggle.addEventListener('click', () => {
      const collapsed = group.classList.toggle('collapsed');
      toggle.setAttribute('aria-expanded', String(!collapsed));
    });

    const badge = modelProviderCreateElement('span', 'model-provider-badge', 'Connected');
    const edit = modelProviderCreateElement('button', 'icon-btn model-provider-edit');
    edit.type = 'button';
    edit.title = 'Edit ' + item.label;
    edit.setAttribute('aria-label', 'Edit ' + item.label);
    edit.innerHTML = modelProviderSvg('edit');
    edit.addEventListener('click', () => openModelProviderEditor(item.id));
    head.append(toggle, badge, edit);

    const body = modelProviderCreateElement('div', 'model-provider-models');
    for (const model of models) {
      const row = modelProviderCreateElement('div', 'model-provider-model-row' + (model.name === item.model ? ' is-default' : ''));
      row.dataset.model = model.name;
      const defaultLabel = modelProviderCreateElement('label', 'model-provider-default');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'model-provider-default-' + item.id;
      radio.value = model.name;
      radio.checked = model.name === item.model;
      radio.dataset.providerDefault = item.id;
      const copy = modelProviderCreateElement('span', 'model-provider-model-copy');
      copy.append(
        modelProviderCreateElement('strong', 'model-provider-model-name', model.name),
        modelProviderCreateElement('small', 'model-provider-model-role', 'Default model'),
      );
      defaultLabel.append(radio, copy);
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        body.querySelectorAll('.model-provider-model-row').forEach((candidate) => {
          const input = candidate.querySelector('input[type="radio"]');
          candidate.classList.toggle('is-default', Boolean(input && input.checked));
        });
      });

      const refresh = modelProviderCreateElement('button', 'icon-btn model-provider-row-action');
      refresh.type = 'button';
      refresh.title = 'Refresh models for ' + item.label;
      refresh.setAttribute('aria-label', 'Refresh models for ' + item.label);
      refresh.innerHTML = modelProviderSvg('refresh');
      refresh.addEventListener('click', () => {
        if (!item.hasApiKey) openModelProviderEditor(item.id);
        else saveModelProvider(item.id, true, false).catch(showModelProviderError);
      });
      const enabledLabel = modelProviderCreateElement('label', 'switch-field model-provider-enabled');
      enabledLabel.title = 'Enable ' + model.name;
      const enabled = document.createElement('input');
      enabled.type = 'checkbox';
      enabled.checked = true;
      enabled.value = model.name;
      enabled.dataset.providerModelEnabled = item.id;
      enabled.setAttribute('aria-label', 'Enable ' + model.name);
      enabledLabel.appendChild(enabled);
      row.append(defaultLabel, refresh, enabledLabel);
      body.appendChild(row);
    }

    const actions = modelProviderCreateElement('div', 'model-provider-actions');
    const connect = modelProviderCreateElement('button', 'primary model-provider-save', 'Save and use');
    connect.type = 'button';
    connect.addEventListener('click', () => {
      if (!item.hasApiKey) openModelProviderEditor(item.id);
      else saveModelProvider(item.id, false, true).catch(showModelProviderError);
    });
    const account = modelProviderCreateElement('button', 'secondary-btn', 'Account / usage');
    account.type = 'button';
    account.disabled = !item.hasApiKey;
    account.addEventListener('click', () => { refreshModelProviderAccount(item.id).catch(showModelProviderError); });
    actions.append(connect, account);
    if (item.consoleUrl) {
      const consoleLink = modelProviderCreateElement('a', 'model-provider-console secondary-btn', 'Console');
      consoleLink.href = item.consoleUrl;
      consoleLink.target = '_blank';
      consoleLink.rel = 'noreferrer';
      const external = modelProviderCreateElement('span', 'model-provider-console-icon');
      external.innerHTML = modelProviderSvg('external');
      consoleLink.appendChild(external);
      actions.appendChild(consoleLink);
    }

    const status = modelProviderCreateElement('div', 'model-provider-status hidden');
    status.dataset.providerStatus = item.id;
    const accountText = modelProviderAccountText(modelProviderState.accounts[item.id]);
    const initialStatus = [
      item.modelSource === 'fallback' ? 'Built-in model fallback' : '',
      accountText,
    ].filter(Boolean).join('\n');
    renderModelProviderStatusNode(status, initialStatus, '');
    body.append(actions, status);
    group.append(head, body);
    root.appendChild(group);
  }
  if (modelProviderState.available.length > 0) {
    const add = modelProviderCreateElement('button', 'secondary-btn model-provider-add', '+ Add provider');
    add.type = 'button';
    add.id = 'modelProviderAdd';
    add.addEventListener('click', () => openModelProviderEditor(null));
    root.appendChild(add);
  } else if (connectedItems.length > 0) {
    root.appendChild(modelProviderCreateElement('p', 'muted model-provider-all-connected', 'All supported providers are connected.'));
  }
}

function openModelProviderEditor(id) {
  const modal = el('modelProviderAddModal');
  if (!modal) return;
  const pool = id
    ? modelProviderState.items.filter(item => item.id === id)
    : modelProviderState.available.slice();
  if (!pool.length) return;
  const item = pool[0];
  modelProviderState.editorId = item.id;
  el('modelProviderAddTitle').textContent = id ? 'Edit provider' : 'Add provider';
  const select = el('modelProviderAddId');
  select.textContent = '';
  for (const provider of pool) {
    const option = document.createElement('option');
    option.value = provider.id;
    option.textContent = provider.label;
    select.appendChild(option);
  }
  select.value = item.id;
  select.disabled = Boolean(id);
  const key = el('modelProviderAddKey');
  key.value = '';
  key.dataset.providerKey = item.id;
  key.placeholder = item.hasApiKey ? 'Leave blank to keep the saved key' : 'Paste API key';
  const status = el('modelProviderAddStatus');
  status.textContent = '';
  status.dataset.tone = '';
  modal.classList.remove('hidden');
  key.focus();
}

function closeModelProviderEditor() {
  const modal = el('modelProviderAddModal');
  if (modal) modal.classList.add('hidden');
  const key = el('modelProviderAddKey');
  if (key) key.value = '';
}

async function loadModelProviders() {
  if (modelProviderState.loading) return;
  modelProviderState.loading = true;
  renderModelProviders();
  try {
    const response = await api('/api/model-providers');
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || 'Could not load providers.');
    modelProviderState.items = payload.providers || payload.items || [];
    modelProviderState.available = payload.available || [];
    modelProviderState.preferred = payload.preferredModel || null;
    modelProviderState.loading = false;
    renderModelProviders();
    for (const item of modelProviderState.items) {
      if (item.hasApiKey) void refreshModelProviderAccount(item.id).catch(() => undefined);
    }
  } catch (error) {
    modelProviderState.loading = false;
    const root = el('modelProviderPresets');
    if (root) root.textContent = error instanceof Error ? error.message : String(error);
  }
}

async function saveModelProvider(id, discover, activate) {
  const item = modelProviderById(id);
  if (!item) return;
  const keyInput = document.querySelector('[data-provider-key="' + id + '"]');
  const apiKey = keyInput ? keyInput.value.trim() : '';
  if (!item.hasApiKey && !apiKey) {
    const error = new Error('Enter an API key for ' + item.label + '.');
    modelProviderSetStatus(id, error.message, 'error');
    throw error;
  }
  modelProviderSetStatus(id, discover ? 'Fetching available models…' : 'Saving model…');
  try {
    let discovered;
    if (discover) {
      discovered = await modelProviderRequest('/api/model-providers/models', { id, apiKey });
      item.models = discovered.models;
      item.modelSource = discovered.source;
      if (discovered.source === 'fallback') {
        const error = new Error(item.label + ' did not return a live model catalog; the connection was not saved.');
        modelProviderSetStatus(id, error.message, 'error');
        throw error;
      }
      if (discovered.warning) modelProviderSetStatus(id, discovered.warning);
    }
    const allModels = modelProviderModels(item);
    const enabledNames = discover
      ? allModels.map(model => model.name)
      : [...document.querySelectorAll('[data-provider-model-enabled="' + id + '"]:checked')]
        .map(input => input.value);
    const models = allModels.filter(model => enabledNames.includes(model.name));
    const defaultInput = document.querySelector('[data-provider-default="' + id + '"]:checked');
    const candidate = defaultInput?.value || item.model || models[0]?.name;
    const selected = models.some(model => model.name === candidate) ? candidate : models[0]?.name;
    if (!selected) throw new Error('Select at least one enabled model for ' + item.label + '.');
    const config = await modelProviderRequest('/api/bridge/config', {
      name: item.configName,
      provider: item.protocol,
      runtime: 'hadamard',
      execution: 'api',
      authSource: 'apiKey',
      apiKey,
      baseURL: item.baseURL,
      model: selected,
      models,
    });
    if (activate) {
      await modelProviderRequest('/api/settings', { bridge: { enabled: true, defaultConfig: item.configName } });
      const active = await modelProviderRequest('/api/bridge/activate', { name: item.configName, setDefault: true });
      state.snapshot = active;
      applyLoadedState();
    } else {
      state.snapshot = config;
      applyLoadedState();
    }
    item.hasApiKey = true;
    item.model = selected;
    closeModelProviderEditor();
    modelProviderSetStatus(id, discovered?.source === 'fallback'
      ? 'Connected with the built-in model list.'
      : 'Connected. ' + models.length + ' models available.', 'ok');
    await loadModelProviders();
    const current = modelProviderById(id);
    if (current && discovered) current.modelSource = discovered.source;
    await refreshModelProviderAccount(id).catch(error => {
      modelProviderSetStatus(id, 'Connected; account refresh failed: '
        + (error instanceof Error ? error.message : String(error)), 'error');
    });
  } catch (error) {
    modelProviderSetStatus(id, error instanceof Error ? error.message : String(error), 'error');
    throw error;
  }
}

async function refreshModelProviderAccount(id) {
  const account = await modelProviderRequest('/api/model-providers/account', { id });
  modelProviderState.accounts[id] = account;
  const item = modelProviderById(id);
  if (item) {
    const source = item.modelSource === 'fallback' ? 'Built-in model fallback\\n'
      : item.modelSource === 'remote' ? 'Live model catalog\\n' : '';
    modelProviderSetStatus(id, source + modelProviderAccountText(account), account.status === 'available' ? 'ok' : '');
  }
}

el('modelProviderAddForm')?.addEventListener('submit', event => {
  event.preventDefault();
  void saveModelProvider(modelProviderState.editorId, true, true).catch(showModelProviderError);
});
el('modelProviderAddCancel')?.addEventListener('click', closeModelProviderEditor);
el('modelProviderAddClose')?.addEventListener('click', closeModelProviderEditor);
el('modelProviderAddKeyToggle')?.addEventListener('click', () => {
  const input = el('modelProviderAddKey');
  input.type = input.type === 'password' ? 'text' : 'password';
});
el('modelProviderAddId')?.addEventListener('change', event => {
  const item = modelProviderById(event.target.value);
  if (!item) return;
  modelProviderState.editorId = item.id;
  const key = el('modelProviderAddKey');
  key.dataset.providerKey = item.id;
  key.placeholder = item.hasApiKey ? 'Leave blank to keep the saved key' : 'Paste API key';
});

function showModelProviderError(error) {
  console.error(error);
}
`;
