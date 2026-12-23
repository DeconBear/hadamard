/**
 * MCode/Codex-inspired workspace creation dialog and sidebar grouping polish.
 * Kept separate from the embedded renderer to preserve its reviewed line budget.
 */
export const WORKSPACE_POLISH_STYLES = `
.sidebar-recents-head { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 0 4px 0 10px; margin-bottom: 4px; }
.sidebar-recents-head .sidebar-recents-heading { margin: 0; }
.sidebar-add-btn { width: 22px; height: 22px; flex: 0 0 22px; border: 0; border-radius: 6px; background: transparent; color: var(--text-muted); display: inline-grid; place-items: center; padding: 0; cursor: pointer; transition: background .12s ease, color .12s ease; }
.sidebar-add-btn:hover { background: var(--surface-hover); color: var(--text-1); }
.sidebar-add-btn .ui-icon { width: 13px; height: 13px; }
.sidebar-empty-workspaces { display: grid; gap: 5px; padding: 11px 10px 12px; margin: 2px 2px 4px; border: 1px dashed var(--border); border-radius: 10px; }
.sidebar-empty-workspaces p { margin: 0; font-size: 12px; font-weight: 600; color: var(--text-1); }
.sidebar-empty-workspaces span { font-size: 11.5px; line-height: 1.45; color: var(--text-2); }
.sidebar-empty-action { justify-self: start; margin-top: 3px; min-height: 27px; padding: 0 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 11.5px; font-weight: 600; cursor: pointer; }
.sidebar-empty-action:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.sr-project-row { min-height: 32px; padding: 5px 7px 5px 8px; border-radius: 8px; gap: 7px; }
.sr-project-row.active { background: var(--surface-selected); }
.sr-project-row .sr-name { font-size: 12.75px; font-weight: 600; }
.sr-project-row .sr-project-action { width: 22px; height: 22px; flex: 0 0 22px; border: 0; border-radius: 6px; background: transparent; color: var(--text-muted); display: inline-grid; place-items: center; padding: 0; opacity: 0; cursor: pointer; transition: opacity .12s ease, background .12s ease, color .12s ease; }
.sr-project-row:hover .sr-project-action,
.sr-project-row.active .sr-project-action { opacity: 1; }
.sr-project-row .sr-project-action:hover { background: rgba(15,23,42,.08); color: var(--text-1); }
.sr-project-row .sr-project-action .ui-icon { width: 12px; height: 12px; }
.sr-project-row.pinned .sr-pin { opacity: 1; color: var(--brand); }
.sr-session-row { margin-left: 18px; padding: 5px 8px 5px 10px; border-radius: 7px; min-height: 28px; max-width: calc(100% - 18px); font-size: 12px; color: var(--text-2); }
.sr-session-row.active { background: color-mix(in srgb, var(--brand) 10%, transparent); color: var(--brand); font-weight: 550; }
.sr-session-row.active .sr-session-time { color: var(--brand-muted); }
.sr-session-empty { margin: 0 8px 3px 26px; font-size: 11px; color: var(--text-muted); }

#workspaceModal { z-index: 40; background: rgba(15,23,42,.34); backdrop-filter: blur(3px); }
#workspaceModal .workspace-dialog { width: min(548px, calc(100vw - 28px)); padding: 0; border-radius: 16px; border: 1px solid rgba(15,23,42,.08); background: var(--bg-surface); box-shadow: 0 24px 70px rgba(15,23,42,.22), 0 2px 8px rgba(15,23,42,.08); overflow: hidden; font-family: inherit; }
.workspace-dialog-head { position: relative; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 22px 24px 15px; }
.workspace-dialog-kicker { display: block; margin-bottom: 5px; font-size: 10px; font-weight: 650; letter-spacing: .09em; text-transform: uppercase; color: var(--text-muted); }
.workspace-dialog-head h2 { margin: 0; font-size: 20px; line-height: 1.2; font-weight: 650; letter-spacing: -.02em; color: var(--text-1); }
.workspace-dialog-head p { margin: 5px 0 0; font-size: 12.5px; line-height: 1.5; color: var(--text-2); }
.workspace-dialog-close { width: 32px; height: 32px; flex: 0 0 32px; margin-top: -2px; border-radius: 9px; color: var(--text-2); }
.workspace-mode-switch { display: flex; gap: 3px; margin: 0 24px; padding: 3px; border-radius: 11px; background: var(--bg-app); border: 1px solid var(--border); }
.workspace-mode-tab { flex: 1; min-height: 34px; border: 0; border-radius: 8px; background: transparent; color: var(--text-2); font: inherit; font-size: 12.5px; font-weight: 600; cursor: pointer; transition: background .12s ease, color .12s ease, box-shadow .12s ease; }
.workspace-mode-tab:hover { color: var(--text-1); }
.workspace-mode-tab.active { background: var(--bg-surface); color: var(--text-1); box-shadow: 0 1px 4px rgba(15,23,42,.12), 0 0 0 1px rgba(15,23,42,.04); }
.workspace-dialog-body { padding: 18px 24px 6px; }
.workspace-panel { display: grid; gap: 14px; }
.workspace-panel.hidden { display: none; }
.workspace-field { display: grid; gap: 6px; margin: 0; font-size: 12px; font-weight: 550; color: var(--text-2); }
.workspace-path-row { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 8px; align-items: stretch; }
.workspace-path-row .secondary-btn { min-height: 40px; padding: 0 14px; border-radius: 10px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 12.5px; font-weight: 550; white-space: nowrap; }
.workspace-path-row .secondary-btn:hover { background: var(--surface-hover); border-color: var(--border-hover); }
#workspaceModal .workspace-path-input,
#workspaceModal .workspace-name-input { width: 100%; min-width: 0; height: 40px; box-sizing: border-box; border: 1px solid var(--border); border-radius: 10px; background: var(--bg-surface); color: var(--text-1); padding: 0 12px; font: inherit; font-size: 12.5px; outline: none; transition: border-color .12s ease, box-shadow .12s ease; }
#workspaceModal input::placeholder { color: var(--text-muted); }
#workspaceModal input:focus { border-color: color-mix(in srgb, var(--brand) 62%, var(--border)); box-shadow: var(--shadow-focus); }
.workspace-target-preview { display: grid; gap: 5px; padding: 11px 12px; border-radius: 10px; background: var(--bg-app); border: 1px solid var(--border); }
.workspace-target-preview-label { font-size: 10px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted); }
.workspace-target-preview code { font-family: ui-monospace, SFMono-Regular, Consolas, monospace; font-size: 11.5px; color: var(--text-1); overflow-wrap: anywhere; }
.workspace-target-preview code.is-placeholder { color: var(--text-muted); }
.workspace-panel-label { font-size: 11px; font-weight: 650; letter-spacing: .07em; text-transform: uppercase; color: var(--text-muted); }
#workspaceModal .workspace-choice-list { display: grid; gap: 6px; max-height: 200px; overflow: auto; margin: 0; padding: 0; }
#workspaceModal .workspace-choice { display: grid; grid-template-columns: 32px minmax(0,1fr) auto; gap: 10px; align-items: center; width: 100%; padding: 9px 10px; border: 1px solid var(--border); border-radius: 11px; background: var(--bg-surface); text-align: left; cursor: pointer; font: inherit; }
#workspaceModal .workspace-choice:hover { background: var(--surface-hover); border-color: var(--border-hover); }
#workspaceModal .workspace-choice.active { background: var(--brand-soft); border-color: color-mix(in srgb, var(--brand) 30%, var(--border)); }
.workspace-choice-icon { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--bg-app); color: var(--text-2); }
.workspace-choice-icon .ui-icon { width: 15px; height: 15px; }
.workspace-choice-copy { min-width: 0; display: grid; gap: 2px; }
.workspace-choice-copy strong { font-size: 12.5px; font-weight: 600; color: var(--text-1); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.workspace-choice-copy small { font-size: 11px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.workspace-count { font-size: 10.5px; font-weight: 600; color: var(--text-2); background: var(--bg-app); border-radius: 999px; padding: 3px 8px; white-space: nowrap; }
.workspace-choice.active .workspace-count { background: rgba(255,255,255,.75); color: var(--brand); }
.workspace-choices-empty { padding: 14px 12px; border: 1px dashed var(--border); border-radius: 11px; font-size: 12px; line-height: 1.5; color: var(--text-2); text-align: center; }
.workspace-status { min-height: 18px; margin: 2px 24px 0; font-size: 12px; line-height: 1.45; color: var(--text-2); }
.workspace-status[data-tone="error"] { color: #b42318; }
.workspace-dialog-actions { gap: 8px; padding: 14px 24px 20px; margin-top: 4px; }
.workspace-dialog-actions button { min-height: 36px; border-radius: 9px; padding: 0 14px; border: 1px solid var(--border); background: var(--bg-surface); color: var(--text-1); font: inherit; font-size: 12.5px; font-weight: 550; cursor: pointer; }
.workspace-dialog-actions button:hover { background: var(--surface-hover); border-color: var(--border-hover); }
.workspace-dialog-actions button.primary { background: #171a21; border-color: #171a21; color: #fff; }
.workspace-dialog-actions button.primary:hover { background: #2b3038; border-color: #2b3038; color: #fff; }
.workspace-dialog-actions button:disabled { opacity: .55; cursor: default; }
@media (max-width: 640px) {
  .workspace-dialog-head { padding: 18px 18px 12px; }
  .workspace-mode-switch { margin: 0 18px; }
  .workspace-dialog-body { padding: 16px 18px 4px; }
  .workspace-status { margin-left: 18px; margin-right: 18px; }
  .workspace-dialog-actions { padding: 12px 18px 18px; }
}
`;
