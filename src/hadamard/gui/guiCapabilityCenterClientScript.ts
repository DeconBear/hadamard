export const GUI_CAPABILITY_CENTER_CLIENT_SCRIPT = String.raw`
function capabilityNode(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function syncCapabilityTabs() {
  for (const [id, view] of [
    ['pluginsViewSkillsBtn', 'skills'], ['pluginsViewToolsBtn', 'tools'], ['pluginsViewMcpBtn', 'mcp'],
  ]) {
    const button = el(id);
    if (!button) continue;
    const active = state.pluginsView === view;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  }
}
function capabilityMetadata(view, item) {
  if (view === 'skills') {
    const rawVersion = String(item.version || '').trim().replace(/^["']|["']$/g, '');
    const version = rawVersion ? (rawVersion.startsWith('v') ? rawVersion : 'v' + rawVersion) : 'Not declared';
    return [
      ['Source', item.source || 'registered'],
      ['Context', item.context || 'default'],
      ['Version', version],
    ];
  }
  if (view === 'tools') return [
    ['Category', item.category || 'general'], ['Provider', item.provider || 'Hadamard'],
    ['Effect', item.readOnly ? 'read-only' : 'may write or execute'],
    ...(item.server ? [['Server', item.server]] : []),
  ];
  return [
    ['Transport', item.url ? 'HTTP' : 'stdio'],
    ['Configuration', 'saved locally'],
    ['Exposed tools', String((state.snapshot?.tools || []).filter(tool => tool.provider === 'mcp' && (!tool.server || tool.server === item.name)).length)],
  ];
}
function capabilityTitle(view, item) {
  return view === 'skills' ? item.displayName || item.name : item.name;
}
function capabilityDescription(view, item) {
  if (view === 'skills') {
    const raw = String(item.description || '').trim();
    const cleaned = raw.replace(/^[>|]\s*/, '').replace(/\s+/g, ' ').trim();
    if (cleaned && !/^[>|]+$/.test(cleaned)) return cleaned;
    return item.whenToUse || 'No description provided for this skill.';
  }
  if (view === 'tools') return item.description || 'Registered Agent tool';
  return 'MCP server configuration. Connection details and arguments are not echoed in this view.';
}
function capabilitySearchText(view, item) {
  return [
    capabilityTitle(view, item),
    capabilityDescription(view, item),
    item.whenToUse || '',
    item.argumentHint || '',
    ...capabilityMetadata(view, item).flat(),
  ].join(' ').toLowerCase();
}
function renderCapabilityDetail(view, item, host) {
  host.textContent = '';
  if (!item) {
    const empty = capabilityNode('div', 'capability-detail-empty');
    empty.append(
      capabilityNode('strong', '', 'Select a capability'),
      capabilityNode('p', '', 'Choose an item on the left to inspect its source, version and permissions.'),
    );
    host.appendChild(empty);
    return;
  }
  const head = capabilityNode('div', 'capability-detail-head');
  head.append(capabilityNode('span', 'capability-type', view), capabilityNode('h2', '', capabilityTitle(view, item)));
  host.appendChild(head);
  const description = capabilityDescription(view, item);
  host.appendChild(capabilityNode('p', 'capability-description', description));
  const metadata = capabilityNode('dl', 'capability-metadata');
  for (const [label, value] of capabilityMetadata(view, item)) {
    const metaItem = capabilityNode('div', 'capability-meta-item');
    metaItem.append(capabilityNode('dt', '', label), capabilityNode('dd', '', value));
    metadata.appendChild(metaItem);
  }
  host.appendChild(metadata);
  if (view === 'skills') {
    const whenToUse = String(item.whenToUse || '').trim();
    if (whenToUse && whenToUse !== description) {
      const note = capabilityNode('section', 'capability-note');
      note.append(capabilityNode('span', 'capability-note-label', 'When to use'), capabilityNode('p', '', whenToUse));
      host.appendChild(note);
    }
    if (item.argumentHint) {
      const hint = capabilityNode('section', 'capability-note');
      hint.append(capabilityNode('span', 'capability-note-label', 'Arguments'), capabilityNode('p', '', item.argumentHint));
      host.appendChild(hint);
    }
  }
  const actions = capabilityNode('div', 'capability-actions');
  if (view === 'skills') {
    const use = capabilityNode('button', 'primary', 'Use in conversation');
    use.type = 'button';
    use.addEventListener('click', async () => {
      await switchRegion('project');
      setComposerChip({ kind: 'skill', name: item.name });
      input.focus();
    });
    actions.appendChild(use);
  }
  if (view === 'mcp') {
    const remove = capabilityNode('button', 'secondary-btn', 'Remove server');
    remove.type = 'button';
    remove.addEventListener('click', async () => {
      if (!window.confirm('Remove MCP server ' + item.name + '?')) return;
      remove.disabled = true;
      try {
        const response = await api('/api/mcp/remove', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: item.name }),
        });
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'Could not remove MCP server.');
        state.snapshot = payload;
        state.capabilitySelectedId = null;
        renderCapabilityCollection('mcp');
      } catch (error) { addMessage('error', error.message || String(error)); remove.disabled = false; }
    });
    actions.appendChild(remove);
  }
  host.appendChild(actions);
}
function capabilityField(form, labelText, name, type) {
  const label = capabilityNode('label', 'capability-field', labelText);
  const input = type === 'select' ? capabilityNode('select') : capabilityNode('input');
  input.name = name;
  if (type && type !== 'select') input.type = type;
  label.appendChild(input);
  form.appendChild(label);
  return input;
}
function renderMcpAddForm(host) {
  const details = capabilityNode('details', 'capability-add');
  details.appendChild(capabilityNode('summary', '', '+ Add MCP server'));
  const form = capabilityNode('form', 'capability-add-form');
  const name = capabilityField(form, 'Name', 'name', 'text');
  const transport = capabilityField(form, 'Transport', 'transport', 'select');
  for (const value of ['stdio', 'http']) {
    const option = capabilityNode('option', '', value);
    option.value = value;
    transport.appendChild(option);
  }
  const command = capabilityField(form, 'Command (stdio)', 'command', 'text');
  const url = capabilityField(form, 'URL (HTTP)', 'url', 'url');
  const args = capabilityField(form, 'Arguments (comma-separated)', 'args', 'text');
  const status = capabilityNode('p', 'muted');
  const submit = capabilityNode('button', 'primary', 'Add server');
  submit.type = 'submit';
  form.append(status, submit);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!name.value.trim()) { status.textContent = 'Name is required.'; return; }
    const body = {
      name: name.value.trim(),
      args: args.value.split(',').map(value => value.trim()).filter(Boolean),
    };
    if (transport.value === 'http') body.url = url.value.trim();
    else body.command = command.value.trim();
    submit.disabled = true;
    status.textContent = 'Adding…';
    try {
      const response = await api('/api/mcp/add', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Could not add MCP server.');
      state.snapshot = payload;
      state.capabilitySelectedId = body.name;
      renderCapabilityCollection('mcp');
    } catch (error) { status.textContent = error.message || String(error); submit.disabled = false; }
  });
  details.appendChild(form);
  host.appendChild(details);
}
function webSearchCredentialLabel(source) {
  if (source === 'settings') return 'key saved in Customize';
  if (source === 'environment') return 'key from environment variable';
  if (source === 'configFile') return 'key from local config file';
  return 'no API key configured';
}

async function saveWebSearchProvider(provider, payload) {
  const response = await api('/api/customize/search', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider, ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not save web search settings.');
  if (state.snapshot && data.webSearch) {
    state.snapshot.settings = state.snapshot.settings || {};
    state.snapshot.settings.webSearch = data.webSearch;
  }
  renderCapabilityCollection('tools');
}

function renderWebSearchCard(host) {
  const config = state.snapshot?.settings?.webSearch || {};
  const card = capabilityNode('section', 'web-search-card');
  const head = capabilityNode('div', 'web-search-head');
  const headCopy = capabilityNode('div', 'web-search-head-copy');
  headCopy.append(
    capabilityNode('h3', '', 'Web search backends'),
    capabilityNode('p', '', 'WebSearch tries provider-native search first (DeepSeek Search, Anthropic/MiniMax web_search, OpenAI Responses), then enabled Tavily / Exa fallbacks, then DuckDuckGo.'),
  );
  head.appendChild(headCopy);
  card.appendChild(head);
  const providers = [
    ['tavily', 'Tavily Search', 'Fast AI-oriented search API; create a key at tavily.com.', 'tvly-…'],
    ['exa', 'Exa Search', 'Neural search API (paid cloud service); create a key at dashboard.exa.ai.', 'exa-…'],
  ];
  for (const [id, label, hint, placeholder] of providers) {
    const stateFor = config[id] || {};
    const row = capabilityNode('div', 'web-search-provider');
    row.dataset.provider = id;
    const copy = capabilityNode('div', 'web-search-provider-copy');
    copy.append(
      capabilityNode('strong', '', label),
      capabilityNode('small', '', hint),
      capabilityNode('span', 'web-search-provider-state' + (stateFor.enabled ? ' enabled' : ''), (stateFor.enabled ? 'Enabled · ' : 'Disabled · ') + webSearchCredentialLabel(stateFor.credentialSource)),
    );
    const controls = capabilityNode('div', 'web-search-provider-controls');
    const toggleLabel = capabilityNode('label', 'web-search-toggle');
    const toggle = capabilityNode('input');
    toggle.type = 'checkbox';
    toggle.checked = stateFor.enabled === true;
    toggle.setAttribute('aria-label', 'Enable ' + label);
    toggleLabel.append(toggle, capabilityNode('span', '', 'Enabled'));
    const keyInput = capabilityNode('input', 'web-search-key-input');
    keyInput.type = 'password';
    keyInput.autocomplete = 'new-password';
    keyInput.placeholder = stateFor.apiKeyConfigured ? 'Enter a new key to replace' : placeholder;
    keyInput.setAttribute('aria-label', label + ' API key');
    const save = capabilityNode('button', 'secondary-btn', 'Save');
    save.type = 'button';
    const clear = capabilityNode('button', 'secondary-btn', 'Clear key');
    clear.type = 'button';
    clear.disabled = !stateFor.apiKeyConfigured || stateFor.credentialSource !== 'settings';
    const status = capabilityNode('span', 'web-search-status');
    const run = async (payload, okMessage) => {
      toggle.disabled = true; save.disabled = true; clear.disabled = true;
      status.textContent = 'Saving…';
      status.dataset.tone = '';
      try {
        await saveWebSearchProvider(id, payload);
        if (okMessage) addMessage('notice', okMessage);
      } catch (error) {
        status.textContent = error?.message || String(error);
        status.dataset.tone = 'error';
        toggle.disabled = false; save.disabled = false; clear.disabled = false;
      }
    };
    toggle.addEventListener('change', () => {
      run({ enabled: toggle.checked }, label + (toggle.checked ? ' enabled' : ' disabled'));
    });
    save.addEventListener('click', () => {
      const apiKey = keyInput.value.trim();
      run({ enabled: toggle.checked, ...(apiKey ? { apiKey } : {}) }, label + ' settings saved');
    });
    clear.addEventListener('click', () => {
      run({ enabled: toggle.checked, clearSecret: true }, label + ' API key cleared');
    });
    controls.append(toggleLabel, keyInput, save, clear);
    row.append(copy, controls, status);
    card.appendChild(row);
  }
  host.appendChild(card);
}

function renderCapabilityCollection(view) {
  const body = el('regionPluginsBody');
  if (!body) return;
  body.textContent = '';
  const source = view === 'skills' ? state.snapshot?.skills || []
    : view === 'tools' ? state.snapshot?.tools || []
      : state.snapshot?.mcpServers || [];
  const items = source.slice().sort((left, right) => capabilityTitle(view, left).localeCompare(capabilityTitle(view, right)));
  const titleText = view === 'mcp' ? 'MCP servers' : view === 'skills' ? 'Skills' : 'Tools';
  const subtitleText = view === 'mcp'
    ? 'Connect Model Context Protocol servers and control which tools they expose.'
    : view === 'skills'
      ? 'Reusable instructions and workflows available to your agent.'
      : 'Tools currently registered for this session.';
  const head = capabilityNode('div', 'capability-summary capability-page-head');
  const heading = capabilityNode('div', 'capability-heading-row');
  heading.append(capabilityNode('h2', '', titleText), capabilityNode('span', 'capability-count-pill', String(items.length)));
  head.append(heading, capabilityNode('p', 'capability-subtitle', subtitleText));
  body.appendChild(head);
  if (view === 'tools') renderWebSearchCard(body);
  if (view === 'mcp') renderMcpAddForm(body);
  const searchWrap = capabilityNode('label', 'capability-search-wrap');
  const searchIcon = capabilityNode('span', 'capability-search-icon');
  searchIcon.innerHTML = guiIcon('search');
  const search = capabilityNode('input', 'capability-search');
  search.type = 'search';
  search.placeholder = 'Search ' + view;
  search.setAttribute('aria-label', 'Search ' + view);
  searchWrap.append(searchIcon, search);
  body.appendChild(searchWrap);
  const layout = capabilityNode('div', 'capability-layout');
  const list = capabilityNode('div', 'capability-list');
  const detail = capabilityNode('section', 'capability-detail');
  layout.append(list, detail);
  body.appendChild(layout);
  let selected = items.find(item => item.name === state.capabilitySelectedId) || items[0] || null;
  function renderList() {
    const query = search.value.trim().toLowerCase();
    const visible = items.filter(item => !query || capabilitySearchText(view, item).includes(query));
    if (!visible.some(item => item.name === selected?.name)) selected = visible[0] || null;
    list.textContent = '';
    for (const item of visible) {
      const row = capabilityNode('button', 'capability-row' + (item.name === selected?.name ? ' active' : ''));
      row.type = 'button';
      const rowIcon = capabilityNode('span', 'capability-row-icon');
      rowIcon.innerHTML = guiIcon(view === 'skills' ? 'tools' : view === 'tools' ? 'gear' : 'plug');
      const rowCopy = capabilityNode('span', 'capability-row-copy');
      rowCopy.append(
        capabilityNode('strong', '', capabilityTitle(view, item)),
        capabilityNode('small', '', capabilityMetadata(view, item)[0]?.[1] || ''),
      );
      row.append(rowIcon, rowCopy);
      row.addEventListener('click', () => {
        selected = item;
        state.capabilitySelectedId = item.name;
        renderList();
        renderCapabilityDetail(view, item, detail);
      });
      list.appendChild(row);
    }
    if (!visible.length) list.appendChild(capabilityNode('p', 'region-empty', query ? 'No matching capabilities.' : view === 'mcp' ? 'No MCP servers configured yet.' : 'No ' + view + ' available yet.'));
    renderCapabilityDetail(view, selected, detail);
  }
  search.addEventListener('input', renderList);
  renderList();
}
`;

export function getCapabilityCenterStyles(): string {
  return `
.region-actions .pill-btn.active { background: var(--accent-soft); color: var(--text-1); box-shadow: inset 0 0 0 1px var(--border-active); }
.capability-summary { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; }
.capability-summary strong { font-size: 16px; }
.capability-search { width: 100%; border: 1px solid var(--border); border-radius: 7px; background: var(--bg-surface); color: var(--text-1); padding: 8px 10px; margin-bottom: 12px; }
.capability-layout { min-height: 420px; display: grid; grid-template-columns: minmax(220px, 300px) minmax(0, 1fr); gap: 12px; }
.capability-list { overflow: auto; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-surface); padding: 5px; }
.capability-row { width: 100%; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; border: 0; border-radius: 6px; padding: 10px; text-align: left; background: transparent; color: var(--text-1); }
.capability-row:hover, .capability-row.active { background: var(--accent-soft); }
.capability-row small { color: var(--text-2); }
.capability-detail { min-width: 0; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-surface); padding: 20px; }
.capability-detail-head { border-bottom: 1px solid var(--border); margin-bottom: 14px; padding-bottom: 12px; }
.capability-detail-head h2 { margin: 4px 0 0; }
.capability-type { color: var(--text-2); font-size: 10px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.capability-description { color: var(--text-2); line-height: 1.6; }
.capability-metadata { display: grid; grid-template-columns: minmax(100px, 160px) 1fr; gap: 9px 14px; margin: 18px 0; }
.capability-metadata dt { color: var(--text-2); }
.capability-metadata dd { margin: 0; overflow-wrap: anywhere; }
.capability-actions { display: flex; gap: 8px; margin-top: 18px; }
.capability-add { margin-bottom: 10px; border: 1px solid var(--border); border-radius: 8px; padding: 9px 12px; }
.capability-add-form { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding-top: 12px; }
.capability-field { display: flex; flex-direction: column; gap: 4px; color: var(--text-2); font-size: 11px; }
.capability-field input, .capability-field select { border: 1px solid var(--border); border-radius: 5px; padding: 7px; background: var(--bg-surface); color: var(--text-1); }
.capability-actions button, .capability-add-form > button { border: 1px solid var(--border); border-radius: 7px; padding: 7px 11px; background: var(--bg-surface); color: var(--text-1); }
.capability-actions button.primary, .capability-add-form > button.primary { border-color: var(--btn-primary-bg); background: var(--btn-primary-bg); color: var(--btn-primary-fg); }
.capability-add-form > button { justify-self: end; }
.auto-row { grid-template-columns: minmax(160px,1.4fr) 110px minmax(150px,1.2fr) 120px 120px 96px 168px; }
.auto-actions button { flex: 0 0 auto; }
@media (max-width: 800px) { .capability-layout { grid-template-columns: 1fr; } .capability-add-form { grid-template-columns: 1fr; } .capability-list { max-height: 240px; } }
`;
}
