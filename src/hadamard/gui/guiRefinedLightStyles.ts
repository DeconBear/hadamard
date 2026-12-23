/**
 * Refined light visual system for the simplified Hadamard GUI.
 * Appended as the final stylesheet layer so it can refine tokens and
 * components introduced by the base renderer and earlier polish modules.
 */
export const REFINED_LIGHT_STYLES = `
/* --- Refined light: tokens --- */
:root, body[data-theme="light"] {
  --bg-app: #f5f5f7;
  --bg-sidebar: #f9f9fb;
  --bg-surface: #ffffff;
  --bg-surface-2: #f1f2f5;
  --border: #e7e8ec;
  --border-hover: #d7dae1;
  --text-1: #14161a;
  --text-2: #616570;
  --text-muted: #989ba6;
  --surface-hover: #f2f3f6;
  --surface-selected: #eef2f7;
  --brand: #47698c;
  --brand-soft: #edf3f9;
  --brand-muted: #8aa3bc;
  --ring: #7e9bb8;
  --border-active: #7e9bb8;
  --border-active-soft: #ccd8e5;
  --shadow-card: 0 1px 2px rgba(16,24,40,.04), 0 1px 3px rgba(16,24,40,.03);
  --shadow-card-hover: 0 8px 24px rgba(16,24,40,.09), 0 1px 3px rgba(16,24,40,.05);
  --shadow-focus: 0 0 0 3px rgba(71,105,140,.16);
  --avatar-gradient: linear-gradient(140deg, #3f536a 0%, #7490ab 100%);
}
body {
  font-family: Inter, "Segoe UI Variable Text", "Segoe UI", ui-sans-serif, system-ui, -apple-system, sans-serif;
  font-size: 13px;
  letter-spacing: -.006em;
  color: var(--text-1);
  background: var(--bg-app);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
.app { background: var(--bg-app); }
.sidebar * , .transcript, .overview-scroll, .settings-sidebar, .settings-main, .picker-list {
  scrollbar-width: thin;
  scrollbar-color: rgba(20,22,26,.16) transparent;
}

/* --- Refined light: workspace shell (desktop) --- */
@media (min-width: 861px) {
  .sidebar {
    width: 252px;
    flex: 0 0 252px;
    padding: 16px 12px 12px;
    gap: 12px;
    background: var(--bg-sidebar);
    border-right: 1px solid var(--border);
    box-shadow: none;
  }
  .brand { height: 36px; padding: 0 6px; margin-bottom: 4px; gap: 10px; }
  .brand-mark {
    width: 30px; height: 30px; flex: 0 0 30px; border-radius: 10px;
    box-shadow: 0 2px 6px rgba(15,23,42,.16), inset 0 1px 0 rgba(255,255,255,.18);
  }
  .brand-name { font-size: 14.5px; font-weight: 680; letter-spacing: -.02em; color: #111318; }
  .sidebar .sidebar-collapse-btn { width: 28px; height: 28px; border-radius: 8px; color: var(--text-muted); }
  .sidebar .sidebar-collapse-btn:hover { background: rgba(16,24,40,.05); color: var(--text-1); }
  .primary-nav { gap: 3px; }
  .nav-btn { min-height: 36px; padding: 0 10px; border-radius: 10px; gap: 10px; font-size: 13px; font-weight: 500; color: #4c505c; }
  .nav-btn .nav-icon { color: #8a8f9c; width: 17px; flex-basis: 17px; }
  .nav-btn:hover { background: #eceef2; color: var(--text-1); }
  .nav-btn:hover .nav-icon { color: #5d6270; }
  .nav-btn.active, .nav-btn[aria-current="page"] { background: #ffffff; color: #14161a; font-weight: 600; box-shadow: 0 1px 2px rgba(16,24,40,.07), 0 0 0 1px rgba(16,24,40,.05); }
  .nav-btn.active .nav-icon, .nav-btn[aria-current="page"] .nav-icon { color: var(--brand); }
  .sidebar-recents { gap: 16px; margin-top: 6px; padding: 2px 0 4px; }
  .sidebar-recents-heading { margin: 0 10px 6px; font-size: 10.5px; font-weight: 650; letter-spacing: .09em; color: #9a9da8; }
  .sidebar-add-btn { width: 24px; height: 24px; border-radius: 7px; color: var(--text-muted); display: inline-grid; place-items: center; border: 0; background: transparent; cursor: pointer; }
  .sidebar-add-btn:hover { background: #eceef2; color: var(--text-1); }
  .sidebar-add-btn .ui-icon { width: 14px; height: 14px; }
  .sr-project { margin-bottom: 8px; gap: 2px; }
  .sr-project-row { min-height: 32px; padding: 5px 9px; border-radius: 9px; gap: 8px; font-size: 12.5px; color: #3d414c; }
  .sr-project-row .sr-folder { color: #9a9da8; width: 15px; flex-basis: 15px; }
  .sr-project-row .sr-name { font-weight: 600; font-size: 12.5px; color: #23262e; }
  .sr-project-row:hover { background: #eef0f4; }
  .sr-project-row.active { background: #ffffff; box-shadow: 0 1px 2px rgba(16,24,40,.07), 0 0 0 1px rgba(16,24,40,.05); color: var(--text-1); }
  .sr-project-row .sr-pin { width: 22px; height: 22px; border-radius: 6px; }
  .sr-session-row { min-height: 27px; margin-left: 15px; padding: 4px 8px 4px 11px; border-radius: 8px; font-size: 12px; color: #6b6f7b; max-width: calc(100% - 15px); }
  .sr-session-row:hover { background: #eef0f4; color: var(--text-1); }
  .sr-session-row.active { background: var(--brand-soft); color: var(--brand); font-weight: 550; }
  .sr-session-row .sr-session-time { font-size: 10.5px; color: #a2a5b0; font-variant-numeric: tabular-nums; }
  .sr-session-toggle { display: block; width: auto; padding: 5px 10px 6px 26px; border-radius: 7px; font-size: 11.5px; color: #8e929e; }
  .sr-session-toggle:hover { color: var(--brand); background: transparent; }
  .sidebar-footer { padding-top: 10px; border-top: 1px solid #ececf0; }
  .sidebar-footer .nav-btn { color: #5d6170; }

  .chat, .workbench, .workbench-chat, .pane-chat { background: var(--bg-surface); }
  .topbar { min-height: 66px; padding: 13px 24px; gap: 16px; border-bottom: 1px solid var(--border); background: #ffffff; }
  .topbar .breadcrumb { font-size: 11px; font-weight: 500; color: #9a9da8; margin-bottom: 3px; letter-spacing: 0; }
  .topbar .title-row h1 { font-size: 16.5px; font-weight: 680; letter-spacing: -.02em; color: #111318; line-height: 1.3; }
  .topbar p#workspace { margin-top: 3px; font-size: 11.5px; color: #8f939f; letter-spacing: 0; max-width: min(64vw, 860px); }
  #conversationMenu { width: 26px; height: 26px; min-height: 26px; border-radius: 7px; color: #9a9da8; }
  .top-actions { gap: 6px; }
  .top-actions .pill-btn { min-height: 32px; height: 32px; padding: 0 12px; border-radius: 9px; border: 1px solid var(--border); background: #ffffff; font-size: 12px; font-weight: 550; color: #333741; box-shadow: 0 1px 2px rgba(16,24,40,.03); }
  .top-actions .pill-btn:hover { background: #f6f7f9; border-color: var(--border-hover); color: #14161a; }
  .top-actions #conversationNewBtn { background: #14161a; border-color: #14161a; color: #ffffff; font-weight: 600; box-shadow: 0 2px 6px rgba(20,22,26,.18); }
  .top-actions #conversationNewBtn:hover { background: #262a33; border-color: #262a33; color: #ffffff; }
  .top-actions .icon-btn { width: 32px; height: 32px; min-height: 32px; border-radius: 9px; color: #7a7f8d; }
  .top-actions .icon-btn:hover { background: #f2f3f6; color: #14161a; }
  .top-actions .icon-btn[aria-pressed="true"] { background: var(--brand-soft); color: var(--brand); }

  .chat-chrome { width: min(calc(100% - 56px), 860px); padding: 12px 0 4px; gap: 6px 12px; border-bottom: 0; }
  .chat-chrome .statusbar { min-height: 24px; padding: 0; border-bottom: 0; font-size: 11.5px; font-weight: 550; color: #8a8e9b; letter-spacing: 0; }
  .chat-chrome .usagebar { font-size: 11px; color: #8a8e9b; gap: 8px; }
  .context-bar { width: min(calc(100% - 56px), 860px); margin: 0 auto; padding: 0 0 10px; border-bottom: 0; gap: 6px; font-size: 11px; }
  .context-bar > span { padding: 2px 9px; border: 1px solid #e9eaee; border-radius: 999px; background: #f7f8fa; color: #7c8090; font-weight: 500; }
  .context-bar .ctx-bridge { border-color: #dbe6f1; background: var(--brand-soft); color: var(--brand); }
  .transcript { padding: 26px clamp(20px, 4vw, 48px) 26px; background: #ffffff; }
  #transcript:empty { gap: 12px; padding: 40px; background: radial-gradient(48% 42% at 50% 40%, rgba(71,105,140,.055), transparent 75%); }
  #transcript:empty::before { font-size: clamp(24px, 2.4vw, 32px); font-weight: 680; letter-spacing: -.035em; color: #171a21; }
  #transcript:empty::after { font-size: 13.5px; color: #8b8f9c; letter-spacing: -.005em; }

  .composer-stack { width: min(calc(100% - 56px), 860px); margin: 0 auto 22px; }
  .composer-meta { width: 100%; padding: 0 10px 10px; gap: 2px 8px; border: 0; border-radius: 0; background: transparent; color: #7b8090; }
  .composer-meta-chip { min-height: 24px; gap: 5px; font-size: 11.5px; font-weight: 500; }
  button.composer-meta-chip { padding: 3px 8px; margin: 0; border-radius: 8px; }
  button.composer-meta-chip:hover { background: #f3f4f7; color: #23262e; }
  .composer-meta-icon { color: #9a9da8; }
  select#composerAgentMode.composer-meta-chip { padding: 3px 8px; color: #7b8090; }
  .composer {
    border: 1px solid #e4e5ea; border-radius: 20px; background: #ffffff;
    padding: 14px 16px 12px; gap: 10px;
    box-shadow: 0 10px 30px rgba(16,24,40,.065), 0 1px 2px rgba(16,24,40,.04);
    transition: border-color .15s ease, box-shadow .15s ease;
  }
  .composer:focus-within { border-color: #c4d1df; box-shadow: 0 12px 34px rgba(16,24,40,.085), 0 0 0 3px rgba(71,105,140,.09); }
  .composer textarea { font-size: 14px; line-height: 1.6; min-height: 60px; padding: 2px; color: #171a21; }
  .composer textarea::placeholder { color: #9c9fab; }
  .composer-footer { padding-top: 0; }
  .composer .round-btn { width: 32px; height: 32px; border-radius: 10px; color: #7b8090; }
  .composer .round-btn:hover { background: #f3f4f7; color: #14161a; }
  .permission-picker-btn { min-height: 32px; padding: 0 9px; border-radius: 9px; color: #676c79; font-size: 12px; font-weight: 500; }
  .permission-picker-btn:hover { background: #f3f4f7; color: #14161a; }
  .composer .model-picker-btn { border: 0; border-radius: 9px; background: transparent; min-height: 32px; padding: 4px 9px; }
  .composer .model-picker-btn:hover { background: #f3f4f7; }
  .model-picker-btn-copy strong { font-size: 12px; font-weight: 650; color: #1c1f26; max-width: 210px; }
  .model-picker-btn-copy small { color: #989ba6; }
  .send-btn { width: 34px; height: 34px; border-radius: 11px; background: #14161a; color: #ffffff; box-shadow: 0 2px 6px rgba(20,22,26,.22); }
  .send-btn:hover { background: #262a33; }
  .send-btn:disabled { background: #e8e9ed; color: #a5a8b3; box-shadow: none; }
}

/* --- Refined light: auxiliary panel & launcher --- */
.aux-splitter { flex: 0 0 1px; width: 1px; background: var(--border); }
.aux-splitter::after { inset: 0 -3px; }
.aux-splitter:hover, .aux-splitter.dragging { background: var(--brand); opacity: .85; }
.aux-panel { flex: 0 0 var(--aux-panel-width, 360px); width: var(--aux-panel-width, 360px); border-left: 1px solid var(--border); background: #f7f7f9; }
.aux-chrome { min-height: 32px; padding: 6px 10px 0; background: transparent; }
body.aux-panel-open .manager-fab { opacity: 0; pointer-events: none; transform: scale(.88); }
.manager-fab { transition: opacity .16s ease, transform .16s ease, box-shadow .18s ease, color .18s ease; }
.aux-chrome .icon-btn { width: 28px; height: 28px; border-radius: 8px; color: #8c909c; }
.aux-chrome .icon-btn:hover { background: #ececef; color: #14161a; }
.aux-launcher { justify-content: flex-start; max-width: 332px; margin: 0 auto; width: 100%; padding: 14px 16px; gap: 8px; }
.aux-launcher::before { content: "Workspace tools"; display: block; padding: 4px 4px 6px; font-size: 10.5px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; color: #9a9da8; }
.aux-action { display: flex; align-items: center; gap: 11px; width: 100%; padding: 10px 12px; border: 1px solid #ececf0; border-radius: 13px; background: #ffffff; color: #23262e; font-size: 13px; font-weight: 550; text-align: left; cursor: pointer; box-shadow: 0 1px 2px rgba(16,24,40,.035); transition: border-color .14s ease, box-shadow .14s ease, transform .14s ease; }
.aux-action:hover { background: #ffffff; border-color: #dcdfe6; box-shadow: 0 6px 16px rgba(16,24,40,.07); transform: translateY(-1px); }
.aux-action.active { background: #ffffff; border-color: var(--border-active-soft); color: var(--brand); }
.aux-action-icon { width: 28px; height: 28px; flex: 0 0 28px; border-radius: 9px; background: #f3f4f7; color: #5d6270; display: inline-grid; place-items: center; }
.aux-action-icon .ui-icon { width: 15px; height: 15px; }
.aux-action-label { flex: 1; min-width: 0; font-weight: 550; }
.aux-action-kbd { flex: 0 0 auto; padding: 1px 6px; border: 1px solid #e9eaee; border-radius: 6px; background: #f7f7f9; color: #9a9da8; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 10px; font-weight: 500; }
.aux-view-header, .overview-header { padding: 14px 16px 4px; border-bottom: 0; background: transparent; }
.aux-view-title { font-size: 14.5px; font-weight: 680; letter-spacing: -.015em; color: #14161a; }
.aux-view-body { padding: 12px 14px; }

/* --- Refined light: agent overview --- */
.overview-header { padding: 12px 16px 2px; }
.overview-refresh { min-height: 28px; padding: 0 10px; border: 1px solid transparent; border-radius: 8px; background: transparent; color: #7b8090; font-size: 11.5px; font-weight: 550; }
.overview-refresh:hover { background: #ffffff; border-color: #e3e4e9; color: #14161a; box-shadow: 0 1px 2px rgba(16,24,40,.04); }
.overview-scroll { padding: 10px 14px 68px; gap: 10px; }
.overview-section { border: 1px solid #e8e9ee; border-radius: 14px; background: #ffffff; padding: 12px 12px 11px; gap: 9px; box-shadow: 0 1px 2px rgba(16,24,40,.04), 0 4px 14px rgba(16,24,40,.03); }
.overview-section-head { align-items: center; gap: 8px; }
.overview-section-head h3 { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 650; letter-spacing: -.005em; color: #333741; }
.overview-section-head h3::before { content: ""; width: 7px; height: 7px; flex: 0 0 7px; border-radius: 50%; background: #4f7396; box-shadow: 0 0 0 3px rgba(79,115,150,.13); }
.overview-scroll > .overview-section:nth-child(2) .overview-section-head h3::before { background: #2f9e76; box-shadow: 0 0 0 3px rgba(47,158,118,.13); }
.overview-scroll > .overview-section:nth-child(3) .overview-section-head h3::before { background: #c98a2b; box-shadow: 0 0 0 3px rgba(201,138,43,.14); }
.overview-scroll > .overview-section:nth-child(4) .overview-section-head h3::before { background: #7a6ad1; box-shadow: 0 0 0 3px rgba(122,106,209,.13); }
.overview-subtle { font-size: 10px; font-weight: 550; color: #9a9da8; letter-spacing: .01em; }
.overview-scroll > .overview-section:nth-child(3) .overview-section-head .overview-subtle { max-width: 52%; padding: 2px 8px; border-radius: 999px; background: #f4f5f7; color: #5d6270; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.overview-model-line { display: flex; align-items: center; gap: 10px; padding: 1px 0 3px; }
.overview-model-mark { width: 36px; height: 36px; flex: 0 0 36px; border-radius: 11px; display: inline-grid; place-items: center; background: linear-gradient(145deg, #3f536a, #7b95b0); color: #ffffff; font-size: 15px; font-weight: 700; letter-spacing: -.02em; box-shadow: inset 0 1px 0 rgba(255,255,255,.2), 0 2px 6px rgba(63,83,106,.22); }
.overview-model-copy { flex: 1 1 auto; min-width: 0; display: grid; gap: 1px; }
.overview-model-name { font-size: 15px; font-weight: 680; letter-spacing: -.015em; color: #14161a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.overview-model-caption { font-size: 10.5px; font-weight: 500; color: #9a9da8; }
.overview-mode-pill { max-width: 122px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.overview-pill { padding: 2px 8px; border: 1px solid #e6e7ec; border-radius: 999px; background: #f7f8fa; color: #6b6f7c; font-size: 10px; font-weight: 600; line-height: 1.5; text-transform: none; letter-spacing: .01em; }
.overview-list { gap: 6px; }
.overview-row { border: 0; border-radius: 11px; background: #f7f7f9; padding: 8px 10px; }
.overview-switch-row { align-items: center; gap: 9px; }
.overview-switch-row::before { content: ""; width: 6px; height: 6px; flex: 0 0 6px; border-radius: 50%; background: var(--brand); opacity: .75; box-shadow: 0 0 0 3px rgba(71,105,140,.1); }
.overview-switch-row .overview-row-main { gap: 1px; }
.overview-switch-row strong { font-size: 11.5px; font-weight: 600; color: #2b2f39; }
.overview-switch-row small { font-size: 10.5px; color: #8f939f; }
.overview-metrics { gap: 8px; }
.overview-metric { border: 0; border-radius: 12px; background: #f7f7f9; padding: 7px 10px 8px; gap: 1px; }
.overview-metric-label { font-size: 9.5px; font-weight: 650; letter-spacing: .07em; color: #9a9da8; }
.overview-metric-value { font-size: 15px; font-weight: 680; letter-spacing: -.02em; color: #171a21; line-height: 1.25; font-variant-numeric: tabular-nums; }
.overview-metric-hint { font-size: 10px; color: #8f939f; }
.overview-metric:nth-child(5) { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; column-gap: 10px; }
.overview-metric:nth-child(5) .overview-metric-label { grid-column: 1; grid-row: 1; }
.overview-metric:nth-child(5) .overview-metric-value { grid-column: 2; grid-row: 1; }
.overview-balances { gap: 6px; margin-top: 2px; }
.overview-balance-row { align-items: center; justify-content: space-between; padding: 8px 10px; border-radius: 11px; background: #f7f7f9; font-size: 11px; color: #858997; }
.overview-balance-row span { font-size: 11px; font-weight: 550; color: #6b6f7c; }
.overview-balance-row strong { font-size: 13px; font-weight: 680; color: #171a21; letter-spacing: -.01em; font-variant-numeric: tabular-nums; }
.overview-empty { margin: 0; padding: 10px 12px; border-radius: 10px; background: #f8f8fa; color: #8c909c; font-size: 11px; line-height: 1.5; text-align: center; }
.overview-empty.overview-empty-inline { padding: 0 1px; border-radius: 0; background: transparent; color: #9a9da8; font-size: 10.5px; text-align: left; }
.overview-error { margin: 0; padding: 12px; border-radius: 12px; background: #fdf1f0; color: #b42318; font-size: 11.5px; line-height: 1.5; }
.overview-kv { gap: 0; padding: 2px 10px; border-radius: 11px; background: #f7f7f9; }
.overview-kv > div { padding: 7px 0; align-items: baseline; gap: 10px; border-top: 1px solid #ededf0; }
.overview-kv > div:first-child { border-top: 0; }
.overview-kv span { flex: 0 0 52px; font-size: 9.5px; font-weight: 650; text-transform: uppercase; letter-spacing: .07em; color: #9a9da8; }
.overview-kv code { font-size: 10.5px; line-height: 1.45; color: #4b4f5b; word-break: break-all; }
.overview-subhead { display: flex; align-items: center; justify-content: space-between; margin-top: 2px; font-size: 11px; color: #6b6f7c; }
.overview-subhead strong { font-size: 11px; font-weight: 600; color: #4b4f5b; }
.overview-file-list { gap: 1px; padding: 2px 8px; border-radius: 11px; background: #f7f7f9; }
.overview-file-row { align-items: center; justify-content: flex-start; gap: 8px; padding: 6px 2px; border: 0; border-top: 1px solid #ededf0; border-radius: 0; background: transparent; }
.overview-file-row:first-child { border-top: 0; }
.overview-file-status { flex: 0 0 auto; min-width: 20px; padding: 1px 5px; border-radius: 5px; background: #eceef2; color: #5d6270; font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 9.5px; font-weight: 600; text-align: center; }
.overview-file-status.is-modified { background: #e9eff6; color: #3f658c; }
.overview-file-status.is-added { background: #e6f6ee; color: #1d8a5a; }
.overview-file-status.is-deleted { background: #fdecec; color: #c0392b; }
.overview-file-status.is-untracked { background: #fdf3e2; color: #a56a0a; }
.overview-file-status.is-renamed { background: #f0ecfb; color: #6a57c4; }
.overview-file-name { min-width: 0; font-size: 11px; color: #3f4350; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.overview-task-row { align-items: center; gap: 8px; }
.overview-task-row strong { font-size: 11.5px; font-weight: 600; color: #2b2f39; }
.overview-task-row small { font-size: 10.5px; color: #8f939f; line-height: 1.4; }
.overview-pill.overview-status { background: #f0f1f4; border-color: transparent; color: #6b6f7c; }
.overview-pill.overview-status-running, .overview-pill.overview-status-queued { background: #e9eff6; border-color: transparent; color: #3f658c; }
.overview-pill.overview-status-completed { background: #e6f6ee; border-color: transparent; color: #1d8a5a; }
.overview-pill.overview-status-failed, .overview-pill.overview-status-error { background: #fdecec; border-color: transparent; color: #c0392b; }
.overview-tree { gap: 4px; }
.overview-tree-root { padding: 4px 2px 2px; font-size: 11.5px; }
.overview-tree-root strong { font-weight: 650; color: #2b2f39; }
.overview-tree-node { gap: 8px; padding: 3px 0 3px 2px; align-items: flex-start; }
.overview-tree-dot { color: var(--brand); font-size: 7px; line-height: 1.8; opacity: .8; }
.overview-tree-copy strong { font-size: 11px; font-weight: 600; color: #3b3f49; }
.overview-tree-copy small { font-size: 10px; color: #8f939f; }

/* --- Refined light: settings --- */
.settings-view { background: var(--bg-app); color: #14161a; }
@media (min-width: 861px) {
  .settings-sidebar { width: 236px; flex: 0 0 236px; padding: 16px 12px 14px; display: flex; flex-direction: column; gap: 2px; background: #fafafb; border-right: 1px solid var(--border); }
  .settings-main { padding: 36px clamp(24px, 5vw, 64px) 64px; background: var(--bg-app); }
}
.settings-view .back-btn { min-height: 32px; padding: 0 10px; margin-bottom: 10px; border-radius: 9px; font-size: 12.5px; font-weight: 500; color: #6b6f7c; }
.settings-view .back-btn:hover { background: #eff0f3; color: #14161a; }
.settings-search { gap: 6px; margin-bottom: 14px; font-size: 10px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; color: #9a9da8; }
.settings-search input { min-height: 34px; border: 1px solid #e4e5ea; border-radius: 10px; background: #ffffff; padding: 0 11px; font-size: 12.5px; letter-spacing: 0; text-transform: none; font-weight: 400; color: #14161a; box-shadow: 0 1px 2px rgba(16,24,40,.03); }
.settings-search input::placeholder { color: #a3a6b1; }
.settings-search input:focus { outline: none; border-color: #bccbdb; box-shadow: 0 0 0 3px rgba(71,105,140,.1); }
.settings-sidebar section { margin-bottom: 14px; }
.settings-sidebar section h2 { margin: 4px 10px 6px; font-size: 10px; font-weight: 650; letter-spacing: .09em; color: #9a9da8; }
.settings-tab { min-height: 34px; padding: 0 10px; gap: 9px; border: 0; border-radius: 9px; background: transparent; font-size: 13px; font-weight: 500; color: #4c505c; transition: background .12s ease, color .12s ease, box-shadow .12s ease; }
.settings-tab .settings-icon, .settings-tab .ui-icon { width: 16px; height: 16px; color: #8a8f9c; }
.settings-tab:hover, .settings-view .back-btn:hover { background: #eff0f3; color: #14161a; }
.settings-tab:hover .settings-icon, .settings-tab:hover .ui-icon { color: #5d6270; }
.settings-tab.active { background: #ffffff; color: #14161a; font-weight: 600; box-shadow: 0 1px 2px rgba(16,24,40,.07), 0 0 0 1px rgba(16,24,40,.05); }
.settings-tab.active:hover { background: #ffffff; }
.settings-tab.active .settings-icon, .settings-tab.active .ui-icon { color: var(--brand); }
.settings-panel, .settings-panel[data-settings-panel="models"] { width: min(820px, 100%); max-width: 820px; }
.settings-panel h1, .settings-panel[data-settings-panel="models"] > h1 {
  font-size: 26px; font-weight: 680; letter-spacing: -.025em; line-height: 1.2;
  margin: 0 0 6px; color: #111318;
}
.settings-panel > p.muted, .settings-panel[data-settings-panel="models"] > p {
  margin: 0 0 22px; max-width: 660px; font-size: 13px; line-height: 1.6; color: #646873;
}
.settings-panel.active ~ .settings-panel.active { margin-top: 26px; padding-top: 6px; border-top: 1px solid #e8e9ee; }
.settings-panel.active ~ .settings-panel.active > h1 { margin: 16px 0 4px; font-size: 18px; font-weight: 680; letter-spacing: -.015em; color: #14161a; }
.settings-panel.active ~ .settings-panel.active > p.muted { margin-bottom: 16px; }
.settings-group {
  margin: 0 0 14px; padding: 20px 22px;
  border: 1px solid #e8e9ee; border-radius: 15px; background: #ffffff;
  box-shadow: 0 1px 2px rgba(16,24,40,.035), 0 4px 14px rgba(16,24,40,.025);
}
.settings-group:last-of-type { padding-bottom: 20px; border-bottom: 1px solid #e8e9ee; }
.settings-group h2 { font-size: 14px; font-weight: 660; letter-spacing: -.01em; margin: 0 0 6px; color: #14161a; }
.settings-group p, .settings-group > .muted { margin: 0 0 12px; font-size: 12.5px; line-height: 1.6; color: #717582; }
.settings-group p:last-child { margin-bottom: 0; }
.settings-group-head { align-items: flex-start; gap: 14px; margin-bottom: 8px; }
.settings-group-head h2 { margin-bottom: 4px; }
.settings-group-head p.muted { margin-bottom: 0; }
.settings-view code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: .9em; background: #f2f3f6; border: 1px solid #e8e9ee; border-radius: 5px; padding: .05em .35em; color: #444955; }
.settings-help-row { min-height: 0; align-items: center; gap: 18px; padding: 12px 0; border-top: 1px solid #f0f0f3; font-size: 12.5px; }
.settings-help-row:first-of-type { border-top: 0; padding-top: 4px; }
.settings-help-row > span { display: grid; gap: 3px; min-width: 0; }
.settings-help-row strong { font-size: 13px; font-weight: 600; color: #1f2229; }
.settings-help-row small { font-size: 11.5px; color: #7b8090; line-height: 1.5; }
.settings-view .secondary-btn, .settings-view button.primary,
.settings-group-head > button, .settings-action-row > button, .settings-help-row > button,
.settings-card button, .settings-view .model-provider-add {
  min-height: 34px; padding: 0 13px; border-radius: 9px; font-size: 12.5px; font-weight: 550;
  line-height: 1; box-shadow: 0 1px 2px rgba(16,24,40,.03);
}
.settings-view .secondary-btn { border: 1px solid #e2e4e9; background: #ffffff; color: #2f333d; }
.settings-view .secondary-btn:hover { background: #f6f7f9; border-color: #d5d8df; color: #14161a; }
.settings-view button.primary, .settings-action-row > button.primary, .settings-card button.primary, .settings-group-head > button.primary {
  border: 1px solid #14161a; background: #14161a; color: #ffffff; font-weight: 600;
}
.settings-view button.primary:hover, .settings-action-row > button.primary:hover, .settings-card button.primary:hover, .settings-group-head > button.primary:hover {
  border-color: #282c35; background: #282c35; color: #ffffff;
}
.settings-view button.primary:disabled { border-color: #e9eaee; background: #e9eaee; color: #a5a8b3; box-shadow: none; }
.settings-group select, .settings-group input[type="text"], .settings-group input[type="time"], .settings-group input:not([type="checkbox"]) {
  min-height: 34px; border: 1px solid #e2e4e9; border-radius: 9px; background: #ffffff; color: #1c1f26; font-size: 12.5px;
}
.settings-group select:focus, .settings-group input:not([type="checkbox"]):focus {
  outline: none; border-color: #b9c8d9; box-shadow: 0 0 0 3px rgba(71,105,140,.1);
}
.model-preferred-select { min-width: min(280px, 46vw); padding: 0 10px; font-weight: 550; }
#settingsPreferredModelStatus { margin: 4px 0 0; font-size: 11.5px; color: #7b8090; }
#settingsPreferredModelStatus:empty { display: none; }
#settingsPreferredModelStatus[data-tone="ok"] { color: #167552; }
#settingsPreferredModelStatus[data-tone="ok"]::before { content: "✓ "; font-weight: 700; }
#settingsPreferredModelStatus[data-tone="error"] { color: #c0392b; }
.settings-row { min-height: 0; padding: 12px 0; border: 0; border-radius: 0 !important; border-top: 1px solid #f0f0f3; background: transparent; }
.settings-group > .settings-row:first-of-type { padding-top: 2px; border-top: 0; }
.settings-row strong { font-size: 13px; }
.settings-row small { font-size: 11.5px; color: #7b8090; }
.switch-field input[type="checkbox"] { width: 38px; height: 22px; background: #dfe1e7; box-shadow: inset 0 1px 2px rgba(16,24,40,.06); }
.switch-field input[type="checkbox"]::after { width: 18px; height: 18px; top: 2px; left: 2px; box-shadow: 0 1px 3px rgba(16,24,40,.2); }
.switch-field input[type="checkbox"]:checked { background: var(--brand); }
.switch-field input[type="checkbox"]:checked::after { transform: translateX(16px); }
.check-row { gap: 9px; font-size: 13px; color: #1f2229 !important; }
.check-row input[type="checkbox"], .settings-row input[type="checkbox"], .te-check input[type="checkbox"] { appearance: none; -webkit-appearance: none; position: relative; width: 18px; height: 18px; flex: 0 0 18px; margin: 0; border: 1.5px solid #cfd3db; border-radius: 5px; background: #ffffff; cursor: pointer; display: inline-grid; place-items: center; transition: background .12s ease, border-color .12s ease; }
.check-row input[type="checkbox"]:hover, .settings-row input[type="checkbox"]:hover { border-color: #aab3c0; }
.check-row input[type="checkbox"]:checked, .settings-row input[type="checkbox"]:checked, .te-check input[type="checkbox"]:checked { border-color: var(--brand); background: var(--brand); }
.check-row input[type="checkbox"]:checked::after, .settings-row input[type="checkbox"]:checked::after, .te-check input[type="checkbox"]:checked::after { content: ""; width: 9px; height: 5px; border-left: 2px solid #ffffff; border-bottom: 2px solid #ffffff; transform: rotate(-45deg) translateY(-1px); }
.check-row input[type="checkbox"]:focus-visible, .settings-row input[type="checkbox"]:focus-visible { outline: none; box-shadow: 0 0 0 3px rgba(71,105,140,.16); }
.settings-card { border: 1px solid #ececf0; border-radius: 12px; padding: 12px 14px; background: #fbfbfc; gap: 6px; }
.settings-card p, .settings-card .muted { margin: 0; font-size: 12px; line-height: 1.55; color: #717582; }
.runtime-card { border-left-width: 1px; border-left-color: #ececf0; position: relative; padding-left: 16px; }
.settings-group > .runtime-discovery-head:first-child { margin-top: 0; padding-top: 0; border-top: 0; }
.settings-card-list .settings-card p { margin: 0; }
.runtime-discovery-head strong { font-size: 14px; font-weight: 660; letter-spacing: -.01em; color: #14161a; }
.runtime-discovery-head small { font-size: 11.5px; color: #7b8090; }
.runtime-card::before { content: ""; position: absolute; left: 0; top: 12px; bottom: 12px; width: 3px; border-radius: 3px; background: #d8dbe2; }
.runtime-card.status-ready::before { background: #2f9e76; }
.runtime-card.status-detected::before { background: #5b7fa3; }
.runtime-card.status-configured::before { background: #d19a3a; }
.runtime-card.status-missing::before { background: #d9dbe2; }
.settings-advanced { margin-top: 18px; padding-top: 0; border-top: 0; }
.settings-advanced > summary { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; padding: 9px 14px; margin-bottom: 0; border: 1px solid #e8e9ee; border-radius: 10px; background: #ffffff; font-size: 12.5px; font-weight: 600; color: #3b3f49; box-shadow: 0 1px 2px rgba(16,24,40,.03); user-select: none; list-style: none; }
.settings-advanced > summary::-webkit-details-marker { display: none; }
.settings-advanced > summary:hover { border-color: #d7dae1; background: #fbfbfc; }
.settings-advanced[open] > summary { margin-bottom: 14px; }
.settings-autosave-status { width: min(820px, 100%); padding-top: 4px; text-align: right; }
.settings-autosave-status .muted { font-size: 11px; color: #9a9da8; }
#settingsStatus:not(:empty) { display: inline-block; padding: 4px 11px; border: 1px solid #e8e9ee; border-radius: 999px; background: #ffffff; color: #6b6f7c; font-size: 11px; box-shadow: 0 1px 2px rgba(16,24,40,.03); }
.shortcut-list .shortcut-group h3 { font-size: 10px; font-weight: 650; letter-spacing: .08em; color: #9a9da8; }
.shortcut-list .shortcut-row { min-height: 36px; font-size: 12.5px; }
.shortcut-binding { min-height: 32px; border: 1px solid #e2e4e9; border-radius: 9px; background: #ffffff; font-size: 11.5px; }
.settings-panel[data-settings-panel="models"] { max-width: 820px; }
.model-provider-groups { max-width: none; gap: 14px; margin-top: 16px; }
.model-provider-group { border: 1px solid #e8e9ee; border-radius: 15px; background: #ffffff; box-shadow: 0 1px 2px rgba(16,24,40,.035), 0 4px 14px rgba(16,24,40,.025); }
.model-provider-group-head { padding: 15px 16px; gap: 12px; }
.model-provider-models { padding: 4px 14px 10px; border-top: 1px solid #f0f0f3; }
.model-provider-model-row { min-height: 46px; padding: 7px 8px; border-radius: 9px; }
.model-provider-model-row + .model-provider-model-row { border-top-color: #f2f2f5; }
.model-provider-model-row:hover { background: #f8f8fa; }
.model-provider-model-name { font-size: 13px; font-weight: 600; }
.model-provider-model-role { font-size: 10.5px; color: #9a9da8; }
.model-provider-badge { border-color: #c8eedc; background: #ecf9f2; color: #167552; }
.model-provider-actions { margin-top: 2px; padding: 12px 2px 0; border-top: 1px solid #f0f0f3; }
.model-provider-status { gap: 8px; margin-top: 2px; padding: 12px 2px 4px; border-top: 1px solid #f0f0f3; }
.model-provider-status-line.balance { font-size: 14px; font-weight: 680; color: #14161a; }
.model-provider-status-line.usage { padding: 8px 10px; border-radius: 9px; background: #f7f7f9; font-size: 11px; color: #7b8090; }
.model-provider-enabled input[type="checkbox"] { width: 38px; height: 22px; background: #dfe1e7; box-shadow: inset 0 1px 2px rgba(16,24,40,.06); }
.model-provider-enabled input[type="checkbox"]::after { width: 18px; height: 18px; top: 2px; left: 2px; box-shadow: 0 1px 3px rgba(16,24,40,.2); }
.model-provider-enabled input[type="checkbox"]:checked { background: var(--brand); }
.model-provider-enabled input[type="checkbox"]:checked::after { transform: translateX(16px); }
.settings-view .model-provider-actions .primary { border-radius: 9px; background: #14161a; border-color: #14161a; font-weight: 600; }
.settings-view .model-provider-actions .primary:hover { background: #282c35; border-color: #282c35; }
/* Provider logos keep their own colors on a neutral tile; the letter fallback keeps the brand gradient. */
.model-provider-avatar.has-logo, .model-provider-avatar.has-logo[data-provider] { background: #ffffff; color: #14161a; box-shadow: inset 0 0 0 1px rgba(16,24,40,.09), 0 1px 3px rgba(16,24,40,.08); }
.model-provider-avatar.has-logo svg { display: block; width: 21px; height: 21px; }
.overview-model-mark.has-logo { background: #ffffff; color: #14161a; box-shadow: inset 0 0 0 1px rgba(16,24,40,.09), 0 1px 3px rgba(16,24,40,.08); }
.overview-model-mark.has-logo svg { display: block; width: 21px; height: 21px; }
`;
