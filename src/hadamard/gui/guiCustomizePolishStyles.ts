/**
 * MCode/Codex-inspired Customize (Skills, Tools, MCP) polish.
 * Kept separate from the embedded renderer to stay within its reviewed line budget.
 */
export const CUSTOMIZE_POLISH_STYLES = `
#regionPlugins .customize-header { min-height: 96px; padding: 22px 32px 18px; align-items: flex-end; gap: 24px; border-bottom: 1px solid var(--border); background: var(--bg-surface); }
#regionPlugins .customize-header .region-titles { display: grid; gap: 3px; }
.customize-kicker { font-size: 10px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; color: var(--text-muted); }
#regionPlugins .customize-header h1 { margin: 0; font-size: 24px; line-height: 1.2; font-weight: 650; letter-spacing: -.02em; color: var(--text-1); }
#regionPlugins .customize-header p { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--text-2); }
.customize-actions { display: flex; align-items: center; gap: 9px; }
.customize-tabs { display: inline-flex; padding: 3px; gap: 2px; border-radius: 11px; background: var(--bg-app); border: 1px solid var(--border); }
.customize-tab { min-height: 32px; padding: 0 13px; border: 0; border-radius: 8px; background: transparent; color: var(--text-2); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; transition: background .12s ease, color .12s ease, box-shadow .12s ease; }
.customize-tab:hover { color: var(--text-1); }
.customize-tab.active { background: var(--bg-surface); color: var(--text-1); box-shadow: 0 1px 4px rgba(15,23,42,.12), 0 0 0 1px rgba(15,23,42,.04); }
.customize-refresh { width: 34px; height: 34px; flex: 0 0 34px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-2); }
.customize-refresh:hover { background: var(--surface-hover); border-color: var(--border-hover); color: var(--text-1); }
.customize-refresh .ui-icon { width: 15px; height: 15px; }
#regionPlugins .region-body { padding: 24px 32px 52px; max-width: 1160px; width: 100%; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; align-content: stretch; box-sizing: border-box; }

/* Web search backend configuration (Customize > Tools) */
.web-search-card { display: grid; gap: 12px; padding: 16px 18px; border: 1px solid var(--border); border-radius: 14px; background: var(--bg-surface); box-shadow: 0 1px 3px rgba(16,24,40,.04); }
.web-search-head h3 { margin: 0; font-size: 14px; font-weight: 650; color: var(--text-1); }
.web-search-head p { margin: 4px 0 0; color: var(--text-2); font-size: 12px; line-height: 1.5; max-width: 72ch; }
.web-search-provider { display: grid; grid-template-columns: minmax(180px, .8fr) minmax(0, 1.4fr) auto; align-items: center; gap: 12px; padding: 12px 13px; border: 1px solid var(--border); border-radius: 11px; background: var(--bg-app); }
.web-search-provider-copy { min-width: 0; display: grid; gap: 3px; }
.web-search-provider-copy strong { font-size: 12.5px; font-weight: 650; color: var(--text-1); }
.web-search-provider-copy small { color: var(--text-2); font-size: 11px; line-height: 1.4; }
.web-search-provider-state { justify-self: start; margin-top: 2px; padding: 2px 7px; border-radius: 999px; background: var(--bg-surface); border: 1px solid var(--border); color: var(--text-2); font-size: 10.5px; font-weight: 550; }
.web-search-provider-state.enabled { background: #ecfdf3; border-color: #bbe9d1; color: #0b7a44; }
.web-search-provider-controls { min-width: 0; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
.web-search-toggle { display: inline-flex; align-items: center; gap: 6px; color: var(--text-2); font-size: 12px; white-space: nowrap; }
.web-search-key-input { flex: 1 1 170px; min-width: 140px; min-height: 34px; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-surface); color: var(--text-1); padding: 0 10px; font: inherit; font-size: 12px; outline: none; }
.web-search-key-input:focus { border-color: color-mix(in srgb, var(--brand) 58%, var(--border)); box-shadow: var(--shadow-focus); }
.web-search-provider-controls .secondary-btn { min-height: 34px; padding: 0 11px; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 12px; font-weight: 550; white-space: nowrap; cursor: pointer; }
.web-search-provider-controls .secondary-btn:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.web-search-provider-controls .secondary-btn:disabled { opacity: .5; cursor: default; }
.web-search-status { min-height: 16px; margin: 0; grid-column: 1 / -1; font-size: 11.5px; color: var(--text-2); }
.web-search-status[data-tone="error"] { color: #b42318; }

/* Skills / Tools / MCP capability center */
.capability-summary { display: grid; gap: 4px; margin: 0; }
.capability-heading-row { display: flex; align-items: center; gap: 8px; }
.capability-heading-row h2 { margin: 0; font-size: 18px; line-height: 1.25; font-weight: 650; letter-spacing: -.015em; color: var(--text-1); }
.capability-count-pill { display: inline-flex; align-items: center; min-height: 20px; padding: 1px 8px; border-radius: 999px; background: var(--bg-app); color: var(--text-2); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.capability-subtitle { margin: 0; font-size: 12px; line-height: 1.5; color: var(--text-2); }
.capability-search-wrap { position: relative; display: flex; align-items: center; margin: 0; }
.capability-search-icon { position: absolute; left: 12px; width: 15px; height: 15px; color: var(--text-muted); display: grid; place-items: center; pointer-events: none; }
.capability-search-icon .ui-icon { width: 15px; height: 15px; }
.capability-search { width: 100%; height: 38px; margin: 0; padding: 0 12px 0 36px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 12.5px; outline: none; }
.capability-search:focus { border-color: color-mix(in srgb, var(--brand) 58%, var(--border)); box-shadow: var(--shadow-focus); }
.capability-layout { height: calc(100vh - 310px); min-height: 440px; display: grid; grid-template-columns: minmax(250px, 310px) minmax(0, 1fr); gap: 16px; align-items: stretch; }
.capability-list { min-height: 0; overflow: auto; border: 1px solid var(--border); border-radius: 14px; background: var(--bg-surface); padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.capability-row { width: 100%; min-height: 54px; display: flex; flex-direction: row; align-items: center; justify-content: flex-start; gap: 10px; border: 0; border-radius: 10px; padding: 8px 10px; text-align: left; background: transparent; color: var(--text-1); cursor: pointer; transition: background .12s ease; }
.capability-row:hover { background: var(--surface-hover); }
.capability-row.active { background: var(--brand-soft); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--brand) 18%, transparent); }
.capability-row-icon { width: 32px; height: 32px; flex: 0 0 32px; border-radius: 9px; display: grid; place-items: center; background: var(--bg-app); color: var(--text-2); }
.capability-row.active .capability-row-icon { background: var(--bg-surface); color: var(--brand); }
.capability-row-icon .ui-icon { width: 15px; height: 15px; }
.capability-row-copy { min-width: 0; flex: 1; display: grid; gap: 1px; }
.capability-row-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; color: var(--text-1); }
.capability-row-copy small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10.5px; color: var(--text-muted); text-transform: capitalize; }
.capability-detail { min-width: 0; min-height: 0; overflow: auto; border: 1px solid var(--border); border-radius: 14px; background: var(--bg-surface); padding: 24px 26px; display: flex; flex-direction: column; }
.capability-detail-head { border-bottom: 1px solid var(--border); margin-bottom: 14px; padding-bottom: 14px; }
.capability-detail-head h2 { margin: 5px 0 0; font-size: 20px; line-height: 1.25; font-weight: 650; letter-spacing: -.02em; color: var(--text-1); }
.capability-type { color: var(--text-muted); font-size: 10px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; }
.capability-description { margin: 0; color: var(--text-2); font-size: 13px; line-height: 1.6; max-width: 72ch; }
.capability-metadata { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin: 18px 0 0; }
.capability-meta-item { min-width: 0; display: grid; gap: 4px; padding: 11px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-app); }
.capability-meta-item dt { margin: 0; color: var(--text-muted); font-size: 9.5px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; }
.capability-meta-item dd { margin: 0; color: var(--text-1); font-size: 12.5px; font-weight: 550; overflow-wrap: anywhere; }
.capability-note { margin-top: 16px; padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-app); display: grid; gap: 5px; max-width: 72ch; }
.capability-note-label { color: var(--text-muted); font-size: 9.5px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; }
.capability-note p { margin: 0; color: var(--text-2); font-size: 12.5px; line-height: 1.55; }
.capability-actions { display: flex; gap: 8px; align-items: center; margin-top: auto; padding-top: 22px; }
.capability-actions button { min-height: 34px; padding: 0 14px; border: 1px solid var(--border); border-radius: 9px; background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 12.5px; font-weight: 550; cursor: pointer; }
.capability-actions button:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.capability-actions button.primary { border-color: #171a21; background: #171a21; color: #fff; }
.capability-actions button.primary:hover { border-color: #2b3038; background: #2b3038; color: #fff; }
.capability-detail-empty { margin: auto; display: grid; justify-items: center; gap: 6px; max-width: 300px; padding: 24px; text-align: center; }
.capability-detail-empty strong { color: var(--text-1); font-size: 13.5px; font-weight: 600; }
.capability-detail-empty p { margin: 0; color: var(--text-2); font-size: 12px; line-height: 1.5; }
.capability-add { margin: 0; border: 1px solid var(--border); border-radius: 12px; background: var(--bg-surface); padding: 0; overflow: hidden; }
.capability-add > summary { list-style: none; display: flex; align-items: center; gap: 8px; padding: 11px 14px; color: var(--text-1); font-size: 12.5px; font-weight: 600; cursor: pointer; }
.capability-add > summary::-webkit-details-marker { display: none; }
.capability-add > summary:hover { background: var(--surface-hover); }
.capability-add-form { border-top: 1px solid var(--border); padding: 14px; gap: 10px; }
.capability-field { color: var(--text-2); font-size: 11.5px; font-weight: 550; gap: 5px; }
.capability-field input,
.capability-field select { min-height: 36px; border: 1px solid var(--border); border-radius: 9px; padding: 0 10px; background: var(--bg-surface); color: var(--text-1); font-size: 12.5px; }
.capability-add-form > button { min-height: 34px; padding: 0 13px; border-radius: 9px; font-size: 12.5px; font-weight: 550; }
.capability-add-form > button.primary { border-color: #171a21; background: #171a21; color: #fff; }
.region-empty { margin: 20px auto; color: var(--text-2); font-size: 13px; }

@media (max-width: 900px) {
  #regionPlugins .customize-header { padding: 18px 18px 14px; flex-wrap: wrap; align-items: flex-start; }
  #regionPlugins .region-body { padding: 18px 18px 40px; }
  .customize-actions { width: 100%; justify-content: space-between; }
  .capability-layout { height: auto; min-height: 0; grid-template-columns: 1fr; }
  .capability-list { max-height: 260px; }
  .capability-detail { min-height: 300px; }
  .capability-metadata { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  #regionPlugins .customize-header h1 { font-size: 21px; }
  .customize-tabs { overflow-x: auto; max-width: calc(100vw - 76px); }
}
`;
