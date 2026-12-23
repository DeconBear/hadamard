/**
 * Visual polish for the simplified Hadamard GUI. Kept in a dedicated module so
 * the large embedded renderer stays within its reviewed line budget.
 */
export const SIMPLIFIED_POLISH_STYLES = `
/* --- Simplified chat polish --- */
:root, body[data-theme="light"] {
  --bg-app: #f2f4f7;
  --bg-sidebar: #f7f8fa;
  --bg-surface: #ffffff;
  --bg-surface-2: #eef1f5;
  --border: #e5e8ed;
  --border-hover: #d5dae2;
  --text-1: #151922;
  --text-2: #667085;
  --text-muted: #98a2b3;
  --surface-hover: #f1f4f8;
  --surface-selected: #e9eff6;
  --brand: #4b6b8a;
  --brand-soft: #edf3f9;
  --brand-muted: #8ca3ba;
  --avatar-gradient: linear-gradient(140deg, #4b5563 0%, #7b8794 100%);
  --shadow-focus: 0 0 0 3px rgba(75,107,138,.15);
}
body { background: var(--bg-app); -webkit-font-smoothing: antialiased; }
.app { background: var(--bg-app); }
.sidebar { width: 248px; flex-basis: 248px; padding: 14px 12px 12px; background: var(--bg-sidebar); box-shadow: none; border-right: 1px solid var(--border); }
.brand { padding: 0 6px; margin-bottom: 6px; }
.brand-mark { border-radius: 10px; box-shadow: 0 2px 6px rgba(15,23,42,.12); }
.brand-name { font-size: 14px; font-weight: 700; letter-spacing: -.01em; }
.primary-nav { gap: 3px; margin-bottom: 2px; }
.nav-btn { min-height: 34px; padding: 0 10px; border-radius: 9px; font-size: 13px; color: var(--text-2); gap: 10px; }
.nav-btn:hover { background: color-mix(in srgb, var(--text-1) 5%, transparent); color: var(--text-1); }
.nav-btn.active, .nav-btn[aria-current="page"] { background: var(--brand-soft); color: var(--brand); font-weight: 600; }
.nav-btn.active .nav-icon, .nav-btn[aria-current="page"] .nav-icon { color: var(--brand); }
.sidebar-recents { gap: 14px; margin-top: 6px; padding-right: 2px; }
.sidebar-recents-heading { margin: 0 10px 5px; font-size: 10px; letter-spacing: .08em; color: var(--text-muted); }
.sidebar-recents-list { gap: 2px; }
.sr-project { margin-bottom: 6px; gap: 2px; }
.sr-project-row { min-height: 30px; padding: 5px 9px; border-radius: 8px; gap: 8px; }
.sr-project-row:hover { background: var(--surface-hover); }
.sr-project-row.active { background: var(--surface-selected); color: var(--text-1); }
.sr-project-row .sr-name { font-weight: 600; }
.sr-session-row { min-height: 26px; margin-left: 12px; padding: 4px 9px 4px 12px; border-radius: 7px; font-size: 11.5px; max-width: calc(100% - 12px); }
.sr-session-row:hover { background: var(--surface-hover); color: var(--text-1); }
.sr-session-row.active { background: var(--brand-soft); color: var(--brand); }
.sr-session-row .sr-session-time { font-size: 10px; color: var(--text-muted); }
.sidebar-footer { padding-top: 10px; border-top: 1px solid var(--border); }
.sidebar-footer .nav-btn { color: var(--text-2); }
.chat, .workbench, .workbench-chat, .pane-chat { background: var(--bg-surface); }
.topbar { min-height: 64px; padding: 12px 24px; border-bottom: 1px solid var(--border); background: var(--bg-surface); gap: 16px; }
.topbar .title-block { min-width: 0; display: grid; gap: 2px; overflow: hidden; }
.topbar .breadcrumb { font-size: 11px; color: var(--text-muted); margin-bottom: 2px; flex-wrap: nowrap; overflow: hidden; white-space: nowrap; }
.topbar .breadcrumb .crumb { white-space: nowrap; }
.topbar .title-row { min-width: 0; }
.topbar .title-row h1 { min-width: 0; font-size: 18px; font-weight: 650; letter-spacing: -.015em; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.topbar p#workspace { margin-top: 2px; font-size: 11.5px; color: var(--text-muted); max-width: min(68vw, 900px); }
.top-actions { gap: 6px; display: flex; align-items: center; flex: 0 0 auto; }
.top-actions .pill-btn { min-height: 34px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-1); font-size: 12.5px; font-weight: 550; box-shadow: none; }
.top-actions .pill-btn:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.top-actions #conversationNewBtn { background: var(--text-1); border-color: var(--text-1); color: var(--fg-on-accent); font-weight: 600; }
.top-actions #conversationNewBtn:hover { background: #2a3140; border-color: #2a3140; }
.icon-btn { width: 32px; height: 32px; border-radius: 9px; color: var(--text-2); }
.icon-btn:hover { background: var(--surface-hover); color: var(--text-1); }
.chat-chrome { width: min(calc(100% - 48px), 900px); max-width: none; margin: 0 auto; padding: 8px 0 4px; border-bottom: 0; gap: 6px 12px; }
.chat-chrome .statusbar { min-height: 26px; padding: 2px 0 0; border-bottom: 0; font-size: 11.5px; color: var(--text-muted); }
.chat-chrome .usagebar { font-size: 10.5px; color: var(--text-muted); letter-spacing: -.01em; }
.context-bar { width: min(calc(100% - 48px), 900px); margin: 0 auto; padding: 2px 0 8px; border-bottom: 1px solid var(--border); gap: 6px; font-size: 11.5px; }
.context-bar > span { max-width: 100%; padding: 2px 9px; border-color: var(--border); border-radius: 999px; background: var(--bg-surface-2); color: var(--text-2); }
.context-bar .ctx-bridge { border-color: color-mix(in srgb, var(--brand) 24%, var(--border)); background: var(--brand-soft); color: var(--brand); }
.transcript { padding: 24px clamp(22px, 5vw, 64px) 20px; background: linear-gradient(180deg, #fbfcfd 0, var(--bg-surface) 160px); }
#transcript:empty { display: grid; place-content: center; justify-items: center; align-content: center; gap: 10px; padding: 32px; text-align: center; }
#transcript:empty::before { content: "What would you like to work on?"; font-size: clamp(20px, 2.2vw, 28px); font-weight: 650; letter-spacing: -.02em; color: var(--text-1); }
#transcript:empty::after { content: "Ask Hadamard to explore, explain, or change your workspace."; font-size: 13px; color: var(--text-2); }
.composer-stack { width: min(calc(100% - 48px), 900px); margin: 0 auto 22px; }
.composer-meta { width: calc(100% - 22px); padding: 0 14px 8px; border: 0; border-radius: 0; background: transparent; gap: 2px 10px; color: var(--text-2); }
.composer-meta-chip { font-size: 11.5px; gap: 5px; min-height: 24px; }
button.composer-meta-chip { padding: 3px 8px; margin: 0; border-radius: 999px; transition: background-color .12s ease, color .12s ease; }
button.composer-meta-chip:hover { background: var(--surface-hover); color: var(--text-1); }
.composer-meta-icon { color: var(--text-muted); width: 15px; height: 15px; flex: 0 0 15px; }
.composer-meta-icon .ui-icon { width: 14px; height: 14px; }
#composerMetaRuntime { color: var(--text-1); font-weight: 550; }
#composerMetaRuntime .composer-meta-icon { color: var(--brand); }
#composerMetaBranch { color: var(--text-muted); }
#composerMetaBranch.muted { display: none; }
select#composerAgentMode.composer-meta-chip { appearance: none; -webkit-appearance: none; border: 0; background: transparent; padding: 3px 8px; color: var(--text-2); cursor: default; }
select#composerAgentMode.composer-meta-chip:disabled { opacity: 1; color: var(--text-2); }
.composer { border-radius: 18px; border: 1px solid var(--border); background: var(--bg-surface); padding: 14px 14px 10px; box-shadow: 0 10px 30px rgba(15,23,42,.08), 0 1px 2px rgba(15,23,42,.04); transition: border-color .15s ease, box-shadow .15s ease; }
.composer:focus-within { border-color: color-mix(in srgb, var(--brand) 55%, var(--border)); box-shadow: 0 12px 34px rgba(15,23,42,.10), 0 0 0 3px color-mix(in srgb, var(--brand) 12%, transparent); }
.composer textarea { font-size: 14px; line-height: 1.55; min-height: 62px; padding: 2px 4px; }
.composer textarea::placeholder { color: var(--text-muted); }
.composer-footer { padding-top: 2px; }
.composer .round-btn { width: 32px; height: 32px; border-radius: 9px; color: var(--text-2); }
.composer .round-btn:hover { background: var(--surface-hover); color: var(--text-1); }
.permission-picker-btn { border-radius: 9px; padding: 0 8px; color: var(--text-2); min-height: 32px; }
.permission-picker-btn:hover { background: var(--surface-hover); color: var(--text-1); }
.composer .model-picker-btn { border: 1px solid var(--border); border-radius: 999px; background: var(--bg-surface); min-height: 30px; padding: 4px 10px 4px 12px; font-size: 12px; box-shadow: none; }
.composer .model-picker-btn:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.model-picker-btn-copy { gap: 6px; }
.model-picker-btn-copy strong { font-size: 12px; font-weight: 600; max-width: 190px; }
.model-picker-btn-copy small { font-size: 10.5px; color: var(--text-muted); }
.send-btn { width: 32px; height: 32px; border-radius: 10px; background: var(--text-1); color: var(--fg-on-accent); }
.send-btn:hover { background: #2a3140; }
.composer .send-btn { border-radius: 10px; }
.execution-warning { margin: 0 0 8px; padding: 9px 12px; border-radius: 10px; border-color: #f2d48f; background: #fff9ec; color: #8a5a12; font-size: 11.5px; }
/* Model picker */
.model-picker-flyout { bottom: calc(100% + 10px); width: var(--model-picker-menu-width, min(300px, calc(100vw - 32px))); }
.model-picker-menu, .picker-edit-popover { border-radius: 14px; border-color: var(--border); box-shadow: 0 20px 50px rgba(15,23,42,.16), 0 2px 8px rgba(15,23,42,.06); }
.picker-edit-popover { left: auto; right: calc(100% + 8px); width: var(--model-picker-submenu-width, 280px); }
.picker-search-wrap { padding: 10px 10px 6px; }
.picker-search { height: 34px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-app); padding: 0 10px; font-size: 12.5px; transition: border-color .12s ease, box-shadow .12s ease; }
.picker-search::placeholder { color: var(--text-muted); }
.picker-search:focus { background: var(--bg-surface); border-color: color-mix(in srgb, var(--brand) 60%, var(--border)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 12%, transparent); }
.picker-list { padding: 2px 8px 8px; display: grid; gap: 2px; }
.picker-section-label { padding: 8px 8px 4px; font-size: 10px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted); }
.picker-item { min-height: 40px; padding: 7px 9px; border-radius: 10px; gap: 8px; font-size: 12.5px; }
.picker-item:hover { background: var(--surface-hover); }
.picker-item.selected { background: var(--brand-soft); }
.picker-item.editing { background: var(--surface-hover); }
.picker-item-copy { flex-direction: column; align-items: flex-start; gap: 1px; }
.picker-item-label { font-weight: 600; font-size: 12.5px; }
.picker-item-meta { font-size: 10.5px; color: var(--text-muted); }
.picker-row-trailing { color: var(--text-muted); }
.picker-chevron { font-size: 15px; }
.picker-detail-item { min-height: 36px; padding: 7px 9px; border-radius: 9px; font-size: 12.5px; }
.picker-edit-popover { padding: 8px; }
.picker-detail-heading { padding: 4px 4px 8px; }
.picker-detail-close { width: 26px; height: 26px; border-radius: 8px; }
.picker-placeholder { padding: 18px 12px; font-size: 12px; color: var(--text-2); text-align: center; }
/* Aux panel */
.aux-panel { background: var(--bg-surface); border-left: 1px solid var(--border); }
.aux-chrome { min-height: 42px; padding: 8px 10px; }
.aux-launcher { justify-content: flex-start; max-width: none; padding: 10px 12px; gap: 3px; }
.aux-launcher::before { content: "Workspace tools"; display: block; padding: 4px 10px 8px; font-size: 10px; font-weight: 650; letter-spacing: .08em; text-transform: uppercase; color: var(--text-muted); }
.aux-action { padding: 9px 10px; border-radius: 10px; gap: 10px; font-size: 13px; }
.aux-action:hover { background: var(--surface-hover); }
.aux-action-icon { width: 26px; height: 26px; border-radius: 8px; background: var(--bg-app); display: inline-grid; place-items: center; color: var(--text-2); }
.aux-action-icon .ui-icon { width: 15px; height: 15px; }
.aux-action-label { font-weight: 500; }
.aux-action-kbd { font-size: 10.5px; color: var(--text-muted); }
/* Retained regions */
.region-header { border-bottom: 1px solid var(--border); min-height: 58px; padding: 12px 24px; }
.region-header h1 { font-size: 18px; font-weight: 650; letter-spacing: -.01em; }
.region-header p { color: var(--text-2); font-size: 12px; }
.pill-btn { min-height: 34px; border-radius: 9px; border: 1px solid var(--border); background: var(--bg-surface); padding: 0 12px; font-size: 12.5px; box-shadow: none; }
.pill-btn:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.pill-btn.primary { background: var(--text-1); border-color: var(--text-1); color: var(--fg-on-accent); font-weight: 600; }
.pill-btn.primary:hover { background: #2a3140; border-color: #2a3140; color: var(--fg-on-accent); }
/* Settings / Models */
.settings-view { background: var(--bg-app); font-family: inherit; }
.settings-sidebar { width: 220px; flex-basis: 220px; padding: 14px 10px; background: var(--bg-sidebar); border-right: 1px solid var(--border); }
.settings-main { padding: 34px clamp(22px, 5vw, 64px) 56px; background: var(--bg-app); }
.settings-panel[data-settings-panel="models"] { max-width: 760px; }
.settings-panel[data-settings-panel="models"] > h1 { font-size: 24px; font-weight: 650; letter-spacing: -.02em; margin: 0 0 6px; color: var(--text-1); }
.settings-panel[data-settings-panel="models"] > p { color: var(--text-2); font-size: 12.5px; line-height: 1.55; margin: 0 0 22px; max-width: 620px; }
.model-provider-groups { max-width: 760px; display: grid; gap: 14px; margin-top: 0; font-family: inherit; font-size: 13px; }
.model-provider-group { border-radius: 16px; border: 1px solid var(--border); background: var(--bg-surface); box-shadow: 0 1px 2px rgba(16,24,40,.04), 0 10px 28px rgba(16,24,40,.04); overflow: hidden; font-size: 13px; }
.model-provider-group-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px; border-bottom: 0; background: var(--bg-surface); }
.model-provider-group.collapsed .model-provider-group-head { border-bottom: 0; }
.model-provider-group-toggle { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 0; border: 0; background: transparent; color: var(--text-1); font: inherit; text-align: left; cursor: pointer; }
.model-provider-avatar { width: 38px; height: 38px; flex: 0 0 38px; border-radius: 11px; display: inline-grid; place-items: center; color: #fff; font-size: 15px; font-weight: 700; letter-spacing: -.02em; background: linear-gradient(145deg, #60758d, #93a6ba); box-shadow: inset 0 1px 0 rgba(255,255,255,.22); }
.model-provider-avatar[data-provider="deepseek"] { background: linear-gradient(145deg, #3d5afe, #7d94ff); }
.model-provider-avatar[data-provider="kimi-code"] { background: linear-gradient(145deg, #0ea5a4, #5eead4); }
.model-provider-avatar[data-provider="minimax"] { background: linear-gradient(145deg, #7c3aed, #c084fc); }
.model-provider-avatar[data-provider="zcode"] { background: linear-gradient(145deg, #ea580c, #fdba74); }
.model-provider-avatar[data-provider="kimi"] { background: linear-gradient(145deg, #1d4ed8, #60a5fa); }
.model-provider-heading { min-width: 0; display: grid; gap: 2px; }
.model-provider-title { font-size: 14px; font-weight: 650; color: var(--text-1); line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.model-provider-subtitle { font-size: 11.5px; color: var(--text-2); }
.model-provider-chevron { margin-left: 4px; display: inline-flex; color: var(--text-muted); transition: transform .16s ease; }
.model-provider-chevron .ui-icon { width: 15px; height: 15px; }
.model-provider-group.collapsed .model-provider-chevron { transform: rotate(-90deg); }
.model-provider-badge { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 5px; padding: 2px 9px; border-radius: 999px; border: 1px solid #c7f0e2; background: #ecfdf5; color: #0f766e; font-size: 11px; font-weight: 600; white-space: nowrap; }
.model-provider-badge::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: #10b981; }
.model-provider-group-head .model-provider-edit { flex: 0 0 auto; width: 30px; height: 30px; border-radius: 8px; color: var(--text-muted); }
.model-provider-group-head .model-provider-edit:hover { background: var(--surface-hover); color: var(--text-1); }
.model-provider-group-head .model-provider-edit .ui-icon { width: 15px; height: 15px; }
.model-provider-models { display: grid; padding: 4px 16px 14px; border-top: 1px solid var(--border); }
.model-provider-group.collapsed .model-provider-models { display: none; }
.model-provider-model-row { min-height: 48px; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 10px; padding: 8px 6px; border-radius: 10px; border-top: 0; transition: background-color .12s ease; }
.model-provider-model-row + .model-provider-model-row { border-top: 1px solid color-mix(in srgb, var(--border) 70%, transparent); border-radius: 0; }
.model-provider-model-row:hover { background: #f8fafc; }
.model-provider-default { display: flex; align-items: center; gap: 10px; min-width: 0; font-size: 13px; cursor: pointer; }
.model-provider-default input[type="radio"] { appearance: none; -webkit-appearance: none; flex: 0 0 16px; width: 16px; height: 16px; margin: 0; border-radius: 50%; border: 1.5px solid #cbd5e1; background: #fff; display: inline-grid; place-items: center; cursor: pointer; transition: border-color .12s ease, box-shadow .12s ease; }
.model-provider-default input[type="radio"]::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: var(--brand); transform: scale(0); transition: transform .12s ease; }
.model-provider-default input[type="radio"]:checked { border-color: var(--brand); }
.model-provider-default input[type="radio"]:checked::before { transform: scale(1); }
.model-provider-default input[type="radio"]:focus-visible { outline: none; box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand) 20%, transparent); }
.model-provider-model-copy { min-width: 0; display: grid; gap: 1px; }
.model-provider-model-name { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 550; color: var(--text-1); }
.model-provider-model-role { display: none; font-size: 10.5px; color: var(--text-muted); }
.model-provider-model-row.is-default .model-provider-model-role { display: block; }
.model-provider-model-row .model-provider-row-action { width: 28px; height: 28px; border-radius: 7px; color: var(--text-muted); opacity: .55; }
.model-provider-model-row:hover .model-provider-row-action { opacity: 1; }
.model-provider-model-row .model-provider-row-action:hover { background: var(--surface-hover); color: var(--text-1); }
.model-provider-model-row .model-provider-row-action .ui-icon { width: 14px; height: 14px; }
.model-provider-enabled { flex: 0 0 auto; }
.model-provider-enabled input[type="checkbox"] { width: 34px; height: 19px; background: #d5d9e0; }
.model-provider-enabled input[type="checkbox"]::after { width: 15px; height: 15px; top: 2px; left: 2px; }
.model-provider-enabled input[type="checkbox"]:checked { background: #4f6b88; }
.model-provider-enabled input[type="checkbox"]:checked::after { transform: translateX(15px); }
.model-provider-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; padding: 12px 6px 0; border-top: 1px solid var(--border); }
.settings-view .model-provider-actions .primary, .settings-view .model-provider-actions .secondary-btn { min-height: 34px; border-radius: 9px; padding: 0 13px; font-size: 12px; font-weight: 550; line-height: 1; display: inline-flex; align-items: center; justify-content: center; gap: 5px; text-decoration: none; box-shadow: none; }
.settings-view .model-provider-actions .primary { background: #171a21; border: 1px solid #171a21; color: #fff; }
.settings-view .model-provider-actions .primary:hover { background: #2a303c; border-color: #2a303c; color: #fff; }
.settings-view .model-provider-actions .secondary-btn { background: var(--bg-surface); border: 1px solid var(--border); color: var(--text-1); }
.settings-view .model-provider-actions .secondary-btn:hover:not(:disabled) { background: var(--surface-hover); border-color: var(--border-hover); color: var(--text-1); }
.settings-view .model-provider-actions .secondary-btn:disabled { opacity: .5; cursor: default; }
.model-provider-console-icon { display: inline-flex; }
.model-provider-console-icon .ui-icon { width: 12px; height: 12px; opacity: .7; }
.model-provider-status { display: grid; gap: 6px; margin-top: 2px; padding: 10px 6px 2px; color: var(--text-2); font-size: 12px; font-weight: 400; line-height: 1.5; overflow-wrap: anywhere; border-top: 0; }
.model-provider-status.hidden { display: none; }
.model-provider-status-line { min-width: 0; overflow-wrap: anywhere; }
.model-provider-status-line.balance { font-size: 13px; font-weight: 650; color: var(--text-1); font-variant-numeric: tabular-nums; }
.model-provider-status-line.usage { padding: 7px 10px; border-radius: 8px; background: #f7f8fa; color: var(--text-2); font-size: 11.5px; font-variant-numeric: tabular-nums; }
.model-provider-status-line.source { font-size: 11px; color: var(--text-muted); }
.model-provider-status[data-tone="error"] .model-provider-status-line { color: var(--err); }
.model-provider-status[data-tone="error"] .model-provider-status-line.usage { background: #fef2f2; }
.model-provider-empty { display: grid; justify-items: center; gap: 8px; max-width: 760px; padding: 46px 24px; border: 1px dashed #cfd6df; border-radius: 16px; text-align: center; background: var(--bg-surface); box-shadow: 0 1px 2px rgba(16,24,40,.03); }
.model-provider-empty-icon { width: 44px; height: 44px; border-radius: 12px; display: inline-grid; place-items: center; background: var(--brand-soft); color: var(--brand); font-size: 20px; }
.model-provider-empty-icon .ui-icon { width: 22px; height: 22px; }
.model-provider-empty h2 { margin: 4px 0 0; font-size: 16px; font-weight: 650; color: var(--text-1); }
.model-provider-empty p { margin: 0; max-width: 380px; color: var(--text-2); font-size: 12.5px; line-height: 1.55; }
.settings-view .model-provider-add { justify-self: start; min-height: 36px; margin-top: 2px; border-radius: 10px; border: 1px dashed #c6ced8; background: var(--bg-surface); color: var(--text-1); padding: 0 14px; font-size: 12.5px; font-weight: 600; box-shadow: none; }
.settings-view .model-provider-add:hover { background: var(--surface-hover); border-color: #aeb8c4; }
.model-provider-all-connected { margin: 2px 2px 0; font-size: 12px; }
.model-provider-add-dialog { width: min(460px, calc(100vw - 32px)); border-radius: 16px; padding: 22px; font-family: inherit; }
.model-provider-add-dialog h2 { margin: 0 0 4px; font-size: 18px; font-weight: 650; letter-spacing: -.01em; }
.model-provider-add-hint { margin: 0 0 14px; font-size: 12px; color: var(--text-2); }
.model-provider-add-dialog .dialog-field { margin: 12px 0 0; color: var(--text-2); font-size: 12px; font-weight: 550; gap: 6px; }
.model-provider-add-dialog .dialog-field select, .model-provider-add-dialog .dialog-field input { min-height: 38px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-1); padding: 0 10px; font: inherit; font-size: 13px; font-weight: 400; }
.model-provider-add-dialog .dialog-field select:focus, .model-provider-add-dialog .dialog-field input:focus { outline: none; border-color: color-mix(in srgb, var(--brand) 58%, var(--border)); box-shadow: var(--shadow-focus); }
.model-provider-secret { display: flex; align-items: center; gap: 6px; }
.model-provider-secret input { flex: 1 1 auto; min-width: 0; }
.model-provider-secret .icon-btn { width: 36px; height: 36px; flex: 0 0 36px; border-radius: 9px; color: var(--text-2); }
.model-provider-secret .icon-btn:hover { background: var(--surface-hover); color: var(--text-1); }
.model-provider-secret .icon-btn .ui-icon { width: 16px; height: 16px; }
.model-provider-add-dialog #modelProviderAddStatus { margin: 10px 0 0; min-height: 16px; font-size: 12px; }
.model-provider-add-dialog #modelProviderAddStatus[data-tone="error"] { color: var(--err); }
.model-provider-add-dialog #modelProviderAddStatus[data-tone="ok"] { color: #0f766e; }
.model-provider-add-dialog .dialog-actions { margin-top: 18px; gap: 8px; }
.settings-view .model-provider-add-dialog .dialog-actions button { min-height: 36px; border-radius: 9px; padding: 0 14px; font-size: 12.5px; font-weight: 550; }
.settings-view .model-provider-add-dialog .dialog-actions .primary { background: #171a21; border-color: #171a21; color: #fff; }
.settings-view .model-provider-add-dialog .dialog-actions .primary:hover { background: #2a303c; border-color: #2a303c; color: #fff; }
.model-provider-dialog-close { top: 14px; right: 14px; }
/* --- Codex/MCode-inspired chat surface --- */
.topbar { min-height: 58px; padding: 10px 22px; gap: 12px; border-bottom: 1px solid #ececef; background: rgba(255,255,255,.96); }
.topbar .breadcrumb { font-size: 10.5px; color: #98a2b3; margin-bottom: 1px; }
.topbar .title-row h1 { font-size: 15.5px; font-weight: 650; letter-spacing: -.01em; }
.topbar p#workspace { font-size: 11px; color: #98a2b3; margin-top: 1px; }
.top-actions { gap: 4px; }
.top-actions .pill-btn { min-height: 32px; padding: 0 11px; border-radius: 9px; border-color: #e4e6ea; background: #fff; font-size: 12px; font-weight: 500; color: #374151; }
.top-actions .pill-btn:hover { background: #f5f6f8; border-color: #dadde2; }
.top-actions #conversationNewBtn { background: #1f2329; border-color: #1f2329; color: #fff; font-weight: 550; }
.top-actions #conversationNewBtn:hover { background: #343b46; border-color: #343b46; color: #fff; }
.icon-btn { width: 31px; height: 31px; border-radius: 8px; color: #667085; }
.icon-btn:hover { background: #f2f4f6; color: #1f2329; }
.sidebar { width: 240px; flex-basis: 240px; padding: 12px 10px 10px; background: #f7f7f8; border-right: 1px solid #ececef; }
.brand { padding: 2px 8px; margin-bottom: 8px; }
.brand-mark { border-radius: 9px; box-shadow: none; }
.brand-name { font-size: 14px; font-weight: 650; }
.primary-nav { gap: 2px; }
.nav-btn { min-height: 34px; padding: 0 10px; border-radius: 9px; font-size: 13px; font-weight: 500; color: #525866; }
.nav-btn:hover { background: #eff0f2; color: #1f2329; }
.nav-btn.active, .nav-btn[aria-current="page"] { background: #e9eaed; color: #1f2329; font-weight: 600; }
.nav-btn.active .nav-icon, .nav-btn[aria-current="page"] .nav-icon { color: #1f2329; }
.sidebar-recents { gap: 12px; margin-top: 4px; }
.sidebar-recents-heading { margin: 0 10px 6px; font-size: 10px; letter-spacing: .08em; color: #98a2b3; }
.sr-project-row { min-height: 30px; padding: 5px 8px; border-radius: 8px; }
.sr-project-row:hover { background: #eff0f2; }
.sr-project-row.active { background: #e9eaed; color: #1f2329; }
.sr-session-row { min-height: 26px; margin-left: 12px; padding: 4px 8px 4px 12px; border-radius: 7px; font-size: 11.5px; max-width: calc(100% - 12px); color: #667085; }
.sr-session-row:hover { background: #eff0f2; color: #1f2329; }
.sr-session-row.active { background: #e9eaed; color: #1f2329; font-weight: 500; }
.sidebar-footer { padding-top: 8px; border-top: 1px solid #ececef; }
.chat, .workbench, .workbench-chat, .pane-chat { background: #fff; }
.chat-chrome { width: min(calc(100% - 48px), 860px); max-width: none; margin: 0 auto; padding: 8px 0 2px; border-bottom: 0; gap: 6px 12px; }
.chat-chrome .statusbar { min-height: 22px; padding: 2px 0 0; border-bottom: 0; font-size: 11.5px; font-weight: 500; color: #98a2b3; }
.usagebar { display: inline-flex; align-items: center; gap: 8px; margin-left: auto; font-family: inherit; font-size: 11px; font-weight: 450; color: #98a2b3; white-space: nowrap; }
.usage-meter { display: inline-flex; align-items: center; gap: 6px; }
.usage-label { color: #7b8494; font-weight: 500; }
.usage-track { display: inline-block; width: 72px; height: 5px; border-radius: 999px; background: #e9ecf0; overflow: hidden; }
.usage-fill { display: block; height: 100%; border-radius: 999px; background: #7c91a8; transition: width .2s ease; }
.usagebar.warn .usage-fill { background: #d97706; }
.usagebar.critical .usage-fill { background: #dc2626; }
.usage-value, .usage-tokens, .usage-cost, .usage-budget { font-variant-numeric: tabular-nums; }
.usage-value { color: #7b8494; }
.usage-tokens { color: #98a2b3; }
.usage-budget { color: #d97706; }
.context-bar { width: min(calc(100% - 48px), 860px); margin: 0 auto; padding: 2px 0 6px; border-bottom: 0; gap: 6px; font-size: 11px; }
.context-bar > span { max-width: 100%; padding: 2px 8px; border: 1px solid #e9ebef; border-radius: 999px; background: #f7f8fa; color: #7b8494; }
.context-bar .ctx-bridge { border-color: color-mix(in srgb, var(--brand) 22%, #e9ebef); background: var(--brand-soft); color: var(--brand); }
.transcript { padding: 26px clamp(18px, 4vw, 48px) 26px; background: #fff; }
#transcript:empty::before { font-size: clamp(21px, 2.2vw, 27px); font-weight: 650; letter-spacing: -.025em; color: #1b2028; }
#transcript:empty::after { font-size: 13px; color: #8a93a2; }
.message-row { max-width: 820px; margin: 0 auto 18px; }
.message-row.row-user { display: flex; justify-content: flex-end; margin-bottom: 22px; }
.message-row.row-user .msg-wrap { max-width: 78%; margin-left: auto; }
.message-row .message { font-size: 14px; line-height: 1.68; color: #1f2329; }
.message-row .message.user { padding: 10px 14px; background: #f4f5f7; border: 1px solid rgba(15,23,42,.04); border-radius: 18px; box-shadow: none; color: #1f2329; overflow-wrap: anywhere; }
.message-row.row-user .msg-copy-bar { top: 6px; right: 6px; }
.message-row .message.assistant { padding: 0; background: transparent; border: 0; border-radius: 0; color: #1f2329; letter-spacing: -.002em; overflow-wrap: anywhere; }
.message-row.row-assistant { margin-bottom: 22px; }
.tool-card + .message-row.row-assistant, .thinking-card + .message-row.row-assistant, .tool-group + .message-row.row-assistant { margin-top: 14px; }
.message-row .message.error { color: #b42318; white-space: pre-wrap; font-size: 13px; line-height: 1.6; }
.message-row .message.notice { color: #7b8494; white-space: pre-wrap; font-size: 13px; }
.message-row .md-prose .md-h { letter-spacing: -.015em; color: #171b22; }
.message-row .md-prose h1.md-h { font-size: 1.28em; font-weight: 650; margin: 1.1em 0 .48em; line-height: 1.35; }
.message-row .md-prose h2.md-h { font-size: 1.15em; font-weight: 650; margin: 1em 0 .42em; line-height: 1.38; }
.message-row .md-prose h3.md-h, .message-row .md-prose h4.md-h, .message-row .md-prose h5.md-h, .message-row .md-prose h6.md-h { font-size: 1em; font-weight: 650; margin: .9em 0 .35em; line-height: 1.4; }
.message-row .md-prose p.md-p { margin: 0 0 .8em; }
.message-row .md-prose p.md-p:last-child { margin-bottom: 0; }
.message-row .md-prose ul.md-ul, .message-row .md-prose ol.md-ol { margin: .45em 0 .85em; padding-left: 1.4em; }
.message-row .md-prose ul.md-ul li, .message-row .md-prose ol.md-ol li { margin: .28em 0; padding-left: .1em; }
.message-row .md-prose ul.md-ul li::marker, .message-row .md-prose ol.md-ol li::marker { color: #98a2b3; }
.message-row .md-prose blockquote.md-quote { margin: .85em 0; padding: 2px 0 2px 12px; border-left: 2px solid #d9dee6; color: #5f6672; }
.message-row .md-prose hr.md-hr { border: 0; border-top: 1px solid #eaecf0; margin: 1.2em 0; }
.message-row .md-prose strong { font-weight: 650; color: #171b22; }
.message-row .md-prose .inline-code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .87em; background: #f2f4f7; color: #24292f; border: 1px solid #e6e9ee; padding: .1em .38em; border-radius: 6px; }
.message-row .md-prose a { color: #2563eb; text-decoration: none; }
.message-row .md-prose a:hover { text-decoration: underline; }
.message-row .md-prose .md-table { border-collapse: separate; border-spacing: 0; margin: .85em 0; font-size: 13px; display: block; overflow-x: auto; width: 100%; border: 1px solid #e4e7ec; border-radius: 10px; }
.message-row .md-prose .md-table th, .message-row .md-prose .md-table td { padding: 8px 11px; border: 0; border-bottom: 1px solid #eef0f3; text-align: left; vertical-align: top; }
.message-row .md-prose .md-table th { background: #f7f8fa; font-weight: 600; color: #374151; }
.message-row .md-prose .md-table tr:last-child td { border-bottom: 0; }
.message-row .md-prose .md-table tr:nth-child(even) td { background: transparent; }
.message-row .md-prose .code-block { margin: .85em 0; padding: 14px 16px; background: #f8f9fb; color: #24292f; border-radius: 12px; border: 1px solid #e4e7ec; box-shadow: none; }
.message-row .md-prose .code-block code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12.5px; line-height: 1.6; color: #24292f; }
.code-block .copy-btn { top: 8px; right: 8px; min-height: 25px; padding: 0 8px; border: 1px solid #e2e5ea; border-radius: 7px; background: #fff; color: #5f6672; font-size: 11px; }
.code-block .copy-btn:hover { background: #f3f4f6; filter: none; }
.code-block .code-lang { top: 10px; left: 14px; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 10.5px; color: #8a93a2; letter-spacing: .04em; }
.message-row .message.user .code-block { background: #f8f9fb; color: #24292f; border-color: #e4e7ec; }
.message-row .message.user .code-block code { color: #24292f; }
.message-row .message.user .code-block .copy-btn { border-color: #e2e5ea; background: #fff; color: #5f6672; }
.message-row .message.user .code-block .code-lang { color: #8a93a2; }
.transcript > .tool-card, .transcript > .thinking-card, .transcript > .tool-group, .system-event { max-width: 820px; margin-left: auto; margin-right: auto; }
.tool-card, .thinking-card, .tool-group { margin-top: 0; margin-bottom: 2px; border: 0; border-radius: 10px; background: transparent; overflow: visible; animation: none; }
.tool-card header, .thinking-card header, .tool-group > summary { min-height: 30px; display: flex; align-items: center; gap: 8px; padding: 5px 8px; margin: 0 -8px; border: 0; border-radius: 8px; background: transparent; color: #6b7280; font: inherit; font-size: 13px; font-weight: 500; line-height: 1.4; cursor: pointer; user-select: none; }
.tool-card header:hover, .thinking-card header:hover, .tool-group > summary:hover { background: #f7f8fa; color: #374151; }
.tool-card .tool-labels { display: flex; align-items: baseline; gap: 6px; min-width: 0; flex: 1 1 auto; }
.tool-card strong { display: inline; font-size: 13px; font-weight: 500; color: #6b7280; letter-spacing: 0; white-space: nowrap; }
.tool-card small { display: inline; color: #98a2b3; margin: 0; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tool-card .tool-icon { width: 15px; height: 15px; flex: 0 0 15px; opacity: .72; color: #6b7280; }
.tool-card .tool-icon .ui-icon { width: 14px; height: 14px; }
.tool-card .tool-spinner { width: 13px; height: 13px; border-width: 1.5px; border-color: #e5e7eb; border-top-color: #7c91a8; }
.tool-card.success .tool-spinner, .tool-card.error .tool-spinner { display: none; }
.tool-card.error strong { color: #b42318; }
.tool-card.error .tool-icon { color: #dc2626; }
.tool-card .tool-toggle, .thinking-card .thinking-toggle { margin-left: auto; width: 22px; height: 22px; flex: 0 0 22px; display: inline-grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: #98a2b3; opacity: 0; padding: 0; transition: opacity .12s ease; }
.tool-card header:hover .tool-toggle, .thinking-card header:hover .thinking-toggle, .tool-card.error .tool-toggle { opacity: .9; }
.tool-card .tool-toggle svg, .thinking-card .thinking-toggle svg { width: 14px; height: 14px; transition: transform .15s ease; }
.tool-card.collapsed .tool-toggle svg, .thinking-card.collapsed .thinking-toggle svg { transform: rotate(-90deg); }
.tool-card .tool-copy { opacity: 0; width: 22px; height: 22px; flex: 0 0 22px; display: inline-grid; place-items: center; border: 0; border-radius: 6px; background: transparent; color: #98a2b3; padding: 0; }
.tool-card header:hover .tool-copy { opacity: .85; }
.tool-card .tool-copy:hover { background: #eef0f3; color: #374151; }
.tool-card .tool-copy .ui-icon { width: 13px; height: 13px; }
.tool-card .tool-body { margin: 2px 0 10px 23px; border: 1px solid #e7e9ee; border-radius: 10px; background: #f8f9fb; overflow: hidden; }
.tool-card pre { margin: 0; padding: 10px 12px; max-height: 200px; overflow: auto; white-space: pre-wrap; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 12px; line-height: 1.55; color: #475467; background: transparent; }
.tool-card .tool-body .tool-path-chip { padding: 9px 12px 0; font-size: 11.5px; color: #667085; }
.tool-card .tool-body .tool-diff { margin: 8px 10px; border-radius: 8px; border-color: #e2e5ea; }
.tool-card .tool-body .tool-bash-body { margin: 0; border: 0; border-radius: 0; background: #111827; color: #d1d5db; max-height: 300px; }
.tool-card .tool-body .tool-bash-cmd { color: #93c5fd; }
.tool-card .tool-body .tool-todo-list, .tool-card .tool-body .tool-result-list { margin: 8px 10px; }
.tool-card.collapsed .tool-body { display: none; }
.thinking-card .thinking-icon { width: 15px; height: 15px; flex: 0 0 15px; display: inline-flex; align-items: center; justify-content: center; color: #6b7280; opacity: .82; }
.thinking-card .thinking-icon .ui-icon { width: 14px; height: 14px; }
.thinking-card .thinking-label { font-size: 13px; font-weight: 500; color: #6b7280; }
.thinking-card .thinking-meta { font-size: 11.5px; color: #98a2b3; margin-left: 1px; }
.thinking-card.streaming .thinking-label { color: #374151; }
.thinking-card .thinking-body { margin: 2px 0 10px 23px; padding: 10px 12px; border: 1px solid #e7e9ee; border-radius: 10px; background: #f8f9fb; color: #667085; font-size: 12.5px; line-height: 1.6; white-space: pre-wrap; max-height: 240px; overflow: auto; }
.thinking-card.collapsed .thinking-body { display: none; }
.tool-group > summary { list-style: none; }
.tool-group > summary::-webkit-details-marker { display: none; }
.tool-group > summary::before { content: "›"; font-size: 15px; line-height: 1; color: #98a2b3; transition: transform .15s ease; }
.tool-group[open] > summary::before { transform: rotate(90deg); }
.tool-group[open] > summary { color: #374151; }
.tool-group .tool-group-body { margin: 0 0 4px 15px; padding: 2px 0 4px 12px; border-left: 1px solid #eceef2; }
.tool-group .tool-group-body .tool-card header { margin: 0 -8px; }
.system-event { display: flex; align-items: center; gap: 10px; margin: 14px auto; color: #98a2b3; font-size: 11.5px; }
.system-event::before, .system-event::after { background: #eceef2; }
.transcript-shell .transcript { padding-bottom: 26px; }
.transcript-jump { left: 50%; right: auto; bottom: 12px; transform: translateX(-50%); min-height: 34px; padding: 0 13px; border: 1px solid #e4e7ec; background: #fff; color: #374151; font-size: 12px; box-shadow: 0 6px 20px rgba(16,24,40,.10); }
.transcript-jump:hover { background: #f7f8fa; }
.msg-copy-bar button { border: 1px solid #e2e5ea; background: #fff; color: #5f6672; border-radius: 6px; min-height: 24px; padding: 0 8px; font-size: 11px; box-shadow: 0 1px 2px rgba(16,24,40,.05); }
.msg-copy-bar button:hover { color: #1f2329; background: #f7f8fa; }
.composer-stack { width: min(calc(100% - 48px), 860px); margin: 0 auto 20px; }
.composer-meta { width: 100%; padding: 0 8px 10px; border: 0; border-radius: 0; background: transparent; gap: 3px 12px; color: #7b8494; }
.composer-meta-chip { min-height: 24px; gap: 5px; font-size: 11.5px; }
button.composer-meta-chip { padding: 3px 7px; margin: 0; border-radius: 7px; }
button.composer-meta-chip:hover { background: #f4f5f7; color: #1f2329; }
.composer-meta-icon { width: 15px; height: 15px; flex: 0 0 15px; color: #98a2b3; }
.composer-meta-icon .ui-icon { width: 14px; height: 14px; }
#composerMetaRuntime { color: #475467; font-weight: 550; }
#composerMetaRuntime .composer-meta-icon { color: var(--brand); }
#composerMetaBranch { color: #98a2b3; }
.composer { width: 100%; margin: 0; border: 1px solid #e3e6eb; border-radius: 22px; background: #fff; padding: 14px 14px 10px; box-shadow: 0 8px 28px rgba(16,24,40,.06), 0 1px 2px rgba(16,24,40,.04); display: grid; gap: 8px; transition: border-color .15s ease, box-shadow .15s ease; }
.composer:focus-within { border-color: #c8d2df; box-shadow: 0 10px 30px rgba(16,24,40,.08), 0 0 0 3px rgba(79,107,136,.10); }
.composer textarea { font-size: 14px; line-height: 1.6; min-height: 64px; padding: 2px 4px; color: #1f2329; }
.composer textarea::placeholder { color: #98a2b3; }
.composer-footer { padding-top: 4px; gap: 8px; }
.composer-left, .composer-right { gap: 4px; }
.composer .round-btn { width: 32px; height: 32px; border-radius: 9px; color: #667085; }
.composer .round-btn:hover { background: #f4f5f7; color: #1f2329; }
.permission-picker-btn { min-height: 30px; padding: 0 8px; border-radius: 8px; color: #667085; font-size: 12px; }
.permission-picker-btn:hover { background: #f4f5f7; color: #1f2329; }
.composer .model-picker-btn { border: 1px solid transparent; border-radius: 9px; background: transparent; min-height: 30px; padding: 4px 8px; box-shadow: none; }
.composer .model-picker-btn:hover { background: #f4f5f7; border-color: transparent; }
.model-picker-btn-copy { gap: 6px; }
.model-picker-btn-copy strong { font-size: 12px; font-weight: 600; max-width: 200px; color: #1f2329; }
.model-picker-btn-copy small { font-size: 10.5px; color: #98a2b3; }
.composer .model-picker-btn .model-picker-caret { color: #98a2b3; }
.send-btn { width: 32px; height: 32px; border-radius: 10px; background: #1f2329; color: #fff; }
.send-btn:hover { background: #343b46; }
.send-btn:disabled { background: #e5e7eb; color: #9ca3af; }
.pill-btn:focus-visible, .icon-btn:focus-visible, .nav-btn:focus-visible, .composer-meta-chip:focus-visible, .model-picker-btn:focus-visible, .composer .round-btn:focus-visible, .send-btn:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(79,107,136,.16); }
/* Scrollbar */
.sidebar *, .transcript, .picker-list, .picker-edit-popover { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--text-muted) 45%, transparent) transparent; }
@media screen and (max-width: 860px) {
  .sidebar { width: 56px; flex-basis: 56px; padding: 12px 8px; }
  .sidebar .brand { margin-bottom: 4px; }
  .topbar { flex-wrap: wrap; align-items: flex-start; padding: 10px 14px 8px; min-height: 0; gap: 8px 10px; }
  .topbar .title-block { width: 100%; flex: 1 1 100%; }
  .topbar .breadcrumb { font-size: 10.5px; }
  .topbar h1 { font-size: 16px; }
  .topbar p#workspace { max-width: 100%; font-size: 11px; }
  .top-actions { width: 100%; flex: 0 0 auto; flex-wrap: nowrap; gap: 6px; overflow-x: auto; padding-bottom: 2px; scrollbar-width: none; }
  .top-actions::-webkit-scrollbar { display: none; }
  .top-actions .pill-btn { flex: 0 0 auto; min-height: 32px; padding: 0 10px; font-size: 12px; white-space: nowrap; }
  .top-actions .icon-btn { flex: 0 0 32px; }
  .chat-chrome { width: calc(100% - 28px); padding: 6px 0 2px; }
  .chat-chrome .statusbar { flex-wrap: wrap; padding: 2px 0 0; }
  .context-bar { width: calc(100% - 28px); padding: 2px 0 6px; }
  .transcript { padding: 18px 14px 14px; }
  .composer-stack { width: calc(100% - 74px); margin: 0 auto 12px 12px; }
  .composer { padding: 12px 12px 9px; border-radius: 16px; }
  .composer textarea { min-height: 52px; }
  .composer-meta { padding: 0 6px 8px; width: 100%; gap: 2px 8px; }
  .composer-meta-chip { font-size: 11px; }
  .composer-footer { gap: 6px; }
  .composer-left { gap: 4px; }
  .permission-picker-label { max-width: 92px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .composer .model-picker-btn { max-width: min(180px, 38vw); }
  .model-picker-btn-copy strong { max-width: min(150px, 26vw); }
  .manager-fab { right: 12px; bottom: 16px; width: 44px; height: 44px; }
  .manager-fab .ui-icon { width: 19px; height: 19px; }
}
`;
