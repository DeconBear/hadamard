export const GUI_DEVICES_CLIENT_SCRIPT = String.raw`
const deviceUi = { mode: 'lan', snapshot: null, pairing: null, relay: null, error: '' };

async function deviceRequest(path, body) {
  const response = await api(path, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const payload = await response.json().catch(function () { return {}; });
  if (!response.ok) throw new Error(payload.error || ('Request failed (' + response.status + ')'));
  return payload;
}

function deviceNotice(text) {
  const node = el('devicesNotice');
  if (node) node.textContent = text || '';
}

async function loadDevicesSettings() {
  deviceUi.error = '';
  try {
    if (deviceUi.mode === 'relay') deviceUi.relay = await deviceRequest('/api/devices/relay');
    else deviceUi.snapshot = await deviceRequest('/api/devices');
  } catch (error) {
    deviceUi.error = error instanceof Error ? error.message : String(error);
  }
  renderDevicesSettings();
}

async function deviceAction(action) {
  const msg = error => (error instanceof Error ? error.message : String(error));
  try {
    if (action === 'pair') {
      const result = await deviceRequest('/api/devices/lan', {});
      deviceUi.snapshot = result;
      deviceUi.pairing = result.pairing;
      deviceNotice('');
      await loadDevicesSettings();
    } else if (action === 'stop') {
      await deviceRequest('/api/devices/stop', {});
      deviceUi.pairing = null;
      await loadDevicesSettings();
    } else if (action === 'remove') {
      return;
    } else if (action === 'copy-pair') {
      await navigator.clipboard.writeText(deviceUi.pairing?.uri || '');
      deviceNotice('Pairing link copied.');
    } else if (action === 'copy-prompt') {
      await navigator.clipboard.writeText(deviceUi.relay?.setupPrompt || '');
      deviceNotice('Setup prompt copied. Paste it to your agent.');
    } else if (action === 'save-relay') {
      const url = el('deviceRelayUrl')?.value.trim() || '';
      const key = el('deviceRelayKey')?.value.trim() || '';
      deviceNotice('Checking relay server…');
      deviceUi.relay = await deviceRequest('/api/devices/relay', { url, key });
      deviceNotice('Relay server verified.');
      renderDevicesSettings();
    }
  } catch (error) {
    deviceNotice(msg(error));
    renderDevicesSettings();
  }
}

function renderLanDevices() {
  const snapshot = deviceUi.snapshot || {};
  if (snapshot.available === false) return '<p class="muted">' + escHtml(snapshot.reason || 'Device Link is unavailable.') + '</p>';
  const listening = snapshot.diagnostics?.state === 'listening';
  const pairing = deviceUi.pairing;
  const pairHtml = pairing
    ? '<div class="device-pair"><img src="' + escHtml(pairing.qrDataUrl || '') + '" alt="Device Link pairing QR code">'
      + '<div class="device-pair-copy"><span class="muted">Confirmation code</span>'
      + '<strong class="device-code">' + escHtml(pairing.offer?.confirmationCode || '') + '</strong>'
      + '<p class="muted">Scan the QR code with your phone, then confirm this code on both devices.</p>'
      + '<button type="button" class="secondary-btn" data-device-action="copy-pair">Copy pairing link</button></div></div>'
    : '';
  const devices = (snapshot.devices || []).filter(device => !device.revokedAt);
  const pairedHtml = devices.length
    ? '<section class="settings-group device-card"><h2>Paired phones</h2>'
      + devices.map(device =>
        '<div class="device-row"><span>' + escHtml(device.name || device.deviceId) + '</span>'
        + '<button type="button" class="secondary-btn" data-device-action="remove" data-device-id="' + escHtml(device.deviceId) + '" data-device-name="' + escHtml(device.name || device.deviceId) + '">Remove</button></div>'
      ).join('')
      + '</section>'
    : '';
  return '<section class="settings-group device-card"><h2>Same Wi-Fi (LAN)</h2>'
    + '<p class="muted">' + (listening ? 'Scan the QR code with your phone, or copy the pairing link.' : 'Start pairing to let a phone on the same network connect.') + '</p>'
    + '<div class="settings-action-row"><button type="button" class="primary" data-device-action="pair">' + (pairing ? 'New pairing code' : 'Start LAN pairing') + '</button>'
    + (listening ? '<button type="button" class="secondary-btn" data-device-action="stop">Stop</button>' : '') + '</div>'
    + pairHtml + '</section>' + pairedHtml;
}

function renderRelayDevices() {
  const relay = deviceUi.relay || {};
  return '<section class="settings-group device-card"><h2>Relay</h2>'
    + '<p class="muted">Connect through your own relay server when the phone is not on the same network.</p>'
    + '<p class="muted">' + (relay.configured ? 'Configured · ' + escHtml(relay.url || '') + (relay.verifiedAt ? ' · verified' : '') : 'Not configured') + '</p>'
    + '<div class="settings-action-row"><button type="button" class="secondary-btn" data-device-action="copy-prompt">Copy setup prompt</button></div>'
    + '<details class="device-relay-manual"' + (relay.configured ? '' : ' open') + '><summary>Manual configuration</summary>'
    + '<p class="muted">Run hadamard-relay with a 32+ byte secret (or put it behind a TLS reverse proxy), then enter its WebSocket address and the same key.</p>'
    + '<label class="inline-field">Relay server address<input id="deviceRelayUrl" type="text" placeholder="wss://relay.example.com/v1/relay" value="' + escHtml(relay.url || '') + '"></label>'
    + '<label class="inline-field">Relay key<input id="deviceRelayKey" type="password" placeholder="' + (relay.keyConfigured ? 'Leave blank to keep the saved key' : 'At least 32 characters') + '"></label>'
    + '<button type="button" class="primary" data-device-action="save-relay">Save and verify</button></details></section>';
}

function renderDevicesSettings() {
  const root = el('devicesPanelBody');
  if (!root) return;
  document.querySelectorAll('[data-device-mode]').forEach(function (button) {
    const active = button.dataset.deviceMode === deviceUi.mode;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  root.innerHTML = (deviceUi.error ? '<p class="settings-error">' + escHtml(deviceUi.error) + '</p>' : '')
    + (deviceUi.mode === 'relay' ? renderRelayDevices() : renderLanDevices());
  root.querySelectorAll('[data-device-action]').forEach(function (button) {
    button.addEventListener('click', async function () {
      const action = button.dataset.deviceAction;
      if (action === 'remove') {
        if (!window.confirm('Remove ' + (button.dataset.deviceName || '') + '?')) return;
        try { await deviceRequest('/api/devices/revoke', { deviceId: button.dataset.deviceId }); }
        catch (error) { deviceNotice(error instanceof Error ? error.message : String(error)); }
        await loadDevicesSettings();
        return;
      }
      if (action === 'save-relay') deviceNotice('Checking relay server…');
      await deviceAction(action);
    });
  });
}

document.querySelectorAll('[data-device-mode]').forEach(function (button) {
  button.addEventListener('click', function () {
    deviceUi.mode = button.dataset.deviceMode === 'relay' ? 'relay' : 'lan';
    deviceUi.pairing = null;
    deviceNotice('');
    void loadDevicesSettings();
  });
});
`;
