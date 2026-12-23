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
    hint.textContent = "Used for new chats and as the agent's default model choice.";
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

const MODEL_PROVIDER_LOGO_SVGS = {
  deepseek: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z" fill="#4D6BFE"></path></svg>',
  kimi: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M21.846 0a1.923 1.923 0 110 3.846H20.15a.226.226 0 01-.227-.226V1.923C19.923.861 20.784 0 21.846 0z" fill="#1783FF"></path><path d="M11.065 11.199l7.257-7.2c.137-.136.06-.41-.116-.41H14.3a.164.164 0 00-.117.051l-7.82 7.756c-.122.12-.302.013-.302-.179V3.82c0-.127-.083-.23-.185-.23H3.186c-.103 0-.186.103-.186.23V19.77c0 .128.083.23.186.23h2.69c.103 0 .186-.102.186-.23v-3.25c0-.069.025-.135.069-.178l2.424-2.406a.158.158 0 01.205-.023l6.484 4.772a7.677 7.677 0 003.453 1.283c.108.012.2-.095.2-.23v-3.06c0-.117-.07-.212-.164-.227a5.028 5.028 0 01-2.027-.807l-5.613-4.064c-.117-.078-.132-.279-.028-.381z" fill="#111318"></path></svg>',
  minimax: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="hadamard-minimax-grad" x1="0%" x2="100.182%" y1="50.057%" y2="50.057%"><stop offset="0%" stop-color="#E2167E"></stop><stop offset="100%" stop-color="#FE603C"></stop></linearGradient></defs><path d="M16.278 2c1.156 0 2.093.927 2.093 2.07v12.501a.74.74 0 00.744.709.74.74 0 00.743-.709V9.099a2.06 2.06 0 012.071-2.049A2.06 2.06 0 0124 9.1v6.561a.649.649 0 01-.652.645.649.649 0 01-.653-.645V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v7.472a2.037 2.037 0 01-2.048 2.026 2.037 2.037 0 01-2.048-2.026v-12.5a.785.785 0 00-.788-.753.785.785 0 00-.789.752l-.001 15.904A2.037 2.037 0 0113.441 22a2.037 2.037 0 01-2.048-2.026V18.04c0-.356.292-.645.652-.645.36 0 .652.289.652.645v1.934c0 .263.142.506.372.638.23.131.514.131.744 0a.734.734 0 00.372-.638V4.07c0-1.143.937-2.07 2.093-2.07zm-5.674 0c1.156 0 2.093.927 2.093 2.07v11.523a.648.648 0 01-.652.645.648.648 0 01-.652-.645V4.07a.785.785 0 00-.789-.78.785.785 0 00-.789.78v14.013a2.06 2.06 0 01-2.07 2.048 2.06 2.06 0 01-2.071-2.048V9.1a.762.762 0 00-.766-.758.762.762 0 00-.766.758v3.8a2.06 2.06 0 01-2.071 2.049A2.06 2.06 0 010 12.9v-1.378c0-.357.292-.646.652-.646.36 0 .653.29.653.646V12.9c0 .418.343.757.766.757s.766-.339.766-.757V9.099a2.06 2.06 0 012.07-2.048 2.06 2.06 0 012.071 2.048v8.984c0 .419.343.758.767.758.423 0 .766-.339.766-.758V4.07c0-1.143.937-2.07 2.093-2.07z" fill="url(#hadamard-minimax-grad)" fill-rule="nonzero"></path></svg>',
  zhipu: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M11.991 23.503a.24.24 0 00-.244.248.24.24 0 00.244.249.24.24 0 00.245-.249.24.24 0 00-.22-.247l-.025-.001zM9.671 5.365a1.697 1.697 0 011.099 2.132l-.071.172-.016.04-.018.054c-.07.16-.104.32-.104.498-.035.71.47 1.279 1.186 1.314h.366c1.309.053 2.338 1.173 2.286 2.523-.052 1.332-1.152 2.38-2.478 2.327h-.174c-.715.018-1.274.64-1.239 1.368 0 .124.018.23.053.337.209.373.54.658.96.8.75.23 1.517-.125 1.9-.782l.018-.035c.402-.64 1.17-.96 1.92-.711.854.284 1.378 1.226 1.099 2.167a1.661 1.661 0 01-2.077 1.102 1.711 1.711 0 01-.907-.711l-.017-.035c-.2-.323-.463-.58-.851-.711l-.056-.018a1.646 1.646 0 00-1.954.746 1.66 1.66 0 01-1.065.764 1.677 1.677 0 01-1.989-1.279c-.209-.906.332-1.83 1.257-2.043a1.51 1.51 0 01.296-.035h.018c.68-.071 1.151-.622 1.116-1.333a1.307 1.307 0 00-.227-.693 2.515 2.515 0 01-.366-1.403 2.39 2.39 0 01.366-1.208c.14-.195.21-.444.227-.693.018-.71-.506-1.261-1.186-1.332l-.07-.018a1.43 1.43 0 01-.299-.07l-.05-.019a1.7 1.7 0 01-1.047-2.114 1.68 1.68 0 012.094-1.101zm-5.575 10.11c.26-.264.639-.367.994-.27.355.096.633.379.728.74.095.362-.007.748-.267 1.013-.402.41-1.053.41-1.455 0a1.062 1.062 0 010-1.482zm14.845-.294c.359-.09.738.024.992.297.254.274.344.665.237 1.025-.107.36-.396.634-.756.718-.551.128-1.1-.22-1.23-.781a1.05 1.05 0 01.757-1.26zm-.064-4.39c.314.32.49.753.49 1.206 0 .452-.176.886-.49 1.206-.315.32-.74.5-1.185.5-.444 0-.87-.18-1.184-.5a1.727 1.727 0 010-2.412 1.654 1.654 0 012.369 0zm-11.243.163c.364.484.447 1.128.218 1.691a1.665 1.665 0 01-2.188.923c-.855-.36-1.26-1.358-.907-2.228a1.68 1.68 0 011.33-1.038c.593-.08 1.183.169 1.547.652zm11.545-4.221c.368 0 .708.2.892.524.184.324.184.724 0 1.048a1.026 1.026 0 01-.892.524c-.568 0-1.03-.47-1.03-1.048 0-.579.462-1.048 1.03-1.048zm-14.358 0c.368 0 .707.2.891.524.184.324.184.724 0 1.048a1.026 1.026 0 01-.891.524c-.569 0-1.03-.47-1.03-1.048 0-.579.461-1.048 1.03-1.048zm10.031-1.475c.925 0 1.675.764 1.675 1.706s-.75 1.705-1.675 1.705-1.674-.763-1.674-1.705c0-.942.75-1.706 1.674-1.706zm-2.626-.684c.362-.082.653-.356.761-.718a1.062 1.062 0 00-.238-1.028 1.017 1.017 0 00-.996-.294c-.547.14-.881.7-.752 1.257.13.558.675.907 1.225.783zm0 16.876c.359-.087.644-.36.75-.72a1.062 1.062 0 00-.237-1.019 1.018 1.018 0 00-.985-.301 1.037 1.037 0 00-.762.717c-.108.361-.017.754.239 1.028.245.263.606.377.953.305l.043-.01zM17.19 3.5a.631.631 0 00.628-.64c0-.355-.279-.64-.628-.64a.631.631 0 00-.628.64c0 .355.28.64.628.64zm-10.38 0a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64a.631.631 0 00-.628.64c0 .355.279.64.628.64zm-5.182 7.852a.631.631 0 00-.628.64c0 .354.28.639.628.639a.63.63 0 00.627-.606l.001-.034a.62.62 0 00-.628-.64zm5.182 9.13a.631.631 0 00-.628.64c0 .355.279.64.628.64a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64zm10.38.018a.631.631 0 00-.628.64c0 .355.28.64.628.64a.631.631 0 00.628-.64c0-.355-.279-.64-.628-.64zm5.182-9.148a.631.631 0 00-.628.64c0 .354.279.639.628.639a.631.631 0 00.628-.64c0-.355-.28-.64-.628-.64zm-.384-4.992a.24.24 0 00.244-.249.24.24 0 00-.244-.249.24.24 0 00-.244.249c0 .142.122.249.244.249zM11.991.497a.24.24 0 00.245-.248A.24.24 0 0011.99 0a.24.24 0 00-.244.249c0 .133.108.236.223.247l.021.001zM2.011 6.36a.24.24 0 00.245-.249.24.24 0 00-.244-.249.24.24 0 00-.244.249.24.24 0 00.244.249zm0 11.263a.24.24 0 00-.243.248.24.24 0 00.244.249.24.24 0 00.244-.249.252.252 0 00-.244-.248zm19.995-.018a.24.24 0 00-.245.248.24.24 0 00.245.25.24.24 0 00.244-.25.252.252 0 00-.244-.248z" fill="#3859FF" fill-rule="nonzero"></path></svg>',
};
const MODEL_PROVIDER_LOGO_ALIASES = { 'kimi-code': 'kimi', zcode: 'zhipu' };
function modelProviderLogoSvg(id) {
  const key = MODEL_PROVIDER_LOGO_ALIASES[id] || id;
  return Object.prototype.hasOwnProperty.call(MODEL_PROVIDER_LOGO_SVGS, key) ? MODEL_PROVIDER_LOGO_SVGS[key] : '';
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

    const providerLogoSvg = modelProviderLogoSvg(item.id);
    const avatar = modelProviderCreateElement('span', 'model-provider-avatar' + (providerLogoSvg ? ' has-logo' : ''));
    if (providerLogoSvg) avatar.innerHTML = providerLogoSvg;
    else avatar.textContent = String(item.label || item.id || '?').slice(0, 1).toUpperCase();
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
    const preferredForItem = modelProviderState.preferred
      && modelProviderState.preferred.config === item.configName
      ? modelProviderState.preferred.model
      : '';
    for (const model of models) {
      const isPreferred = Boolean(preferredForItem && model.name === preferredForItem);
      const row = modelProviderCreateElement('div', 'model-provider-model-row' + (isPreferred ? ' is-default is-preferred' : ''));
      row.dataset.model = model.name;
      const copy = modelProviderCreateElement('span', 'model-provider-model-copy');
      copy.append(
        modelProviderCreateElement('strong', 'model-provider-model-name', model.name),
        modelProviderCreateElement('small', 'model-provider-model-role', isPreferred ? 'Preferred model' : 'Configured model'),
      );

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
      row.append(copy, refresh, enabledLabel);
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
    const preferredForItem = modelProviderState.preferred
      && modelProviderState.preferred.config === item.configName
      ? modelProviderState.preferred.model
      : '';
    const candidate = preferredForItem || item.model || models[0]?.name;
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
