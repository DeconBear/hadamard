# Hcanvas Changelog

## v0.1.34 - 2026-12-26

### Component libraries and AI drafts

- Add project and user component libraries with reusable versions, live previews, parameter trials and insertion using trial values.
- Edit bound component parameters from the Inspector and reset instances to their defaults.
- Generate validated component drafts through Hadamard, then preview, save or insert them explicitly; revised drafts create the next patch version instead of overwriting an existing version.

### Website preview and Agent controls

- Add **Export → Website preview…** to export a whole document and manage its read-only background service from the editor, with loopback/LAN access, automatic ports, optional passwords, Secure Cookie, link copying, snapshot updates and stop controls.
- Reuse the running website process when updating content, including password-protected sites, and support the same flow from the packaged Electron app.
- Add `hcanvas open` for document/page navigation, Settings and desktop launch, plus `hcanvas settings get/set` for supported appearance, language, Notebook and runtime preferences.

### Skills, Git and review polish

- Split Skills guides into project-local and shared global Notebook documents with independent coverage and migration of legacy global entries.
- Add a guarded **Delete repository** action that requires the exact repository root and name, removes only a standard local `.git` directory and preserves project files.
- Collapse accepted and rejected proposal details by default while keeping pending proposals expanded for review.

## v0.1.33 - 2026-12-25

### Components, folders and SVG

- Add a dedicated SVG button to the left vertical tool rail, opening built-in and custom SVG components directly.
- Add a Components management tab with search, selection, duplication, renaming, export and deletion for SVG blocks and frame groups.
- Add offline .hcanvas-pack export/import for atomic SVGs, composite frame groups and multi-selection compositions; preserve parameters, preview, license and structure.
- Add folder-style component classification with nested folders, drag/drop and move-to-folder menus, persistence, undo/redo and folder-aware import/export.
- Export whole component folders as multi-component packs and restore folder hierarchy during import.

### Skills and content

- Edit SKILL.md as rich Markdown or source while preserving YAML frontmatter; save with hash conflict checks and delete skills from the context menu.
- Add read-only static site export, detached site services and optional password-protected HTTP access.
- Separate Jobs target URL from the service URL in the CLI.

### UI and reliability

- Synchronize CodeMirror and Notebook palettes with live appearance themes.
- Fix insert-menu label overlap, stale presence cursors and right-panel tab overflow.
- Preserve empty component folders as omitted JSON fields so Agent document_apply outputs remain valid.

## v0.1.32 - 2026-12-21

### Skills and Git UI polish

- Skills: search by name/description/scope with clear + no-results state, per-group filtered counts, stat chips, wrapping skill names, icon Files buttons and animated expanded details.
- Skill file browser: file-name filter with match counts (ancestors stay visible), path tooltips and a spinner while loading file content.
- Git: shared SVG icons across the state card, Changes groups, bulk buttons, commit composer and inspector; author avatars in history rows; polished commit composer focus/actions.

### Sidebar and window experience

- Collapsing the left sidebar now leaves a mini rail with all seven section icons, count badges and an expand button (click an icon to reopen that section), plus panel icons, a Ctrl+B tooltip hint and a smooth width transition.
- Project windows show a branded boot splash until the first workspace render, instead of flashing an empty workspace; sidebar panel toggles are closer together.
- Reveal in folder now resolves the actual file-browser root (instead of assuming `.hcanvas`), rejects paths outside the root, reports missing files and opens directories directly.
- PDF **Fit width** now restores page-width zoom with visible feedback.

### Documentation

- Slim `AGENTS.md`; detailed benchmark and v0.1.31 module guidance moved into on-demand developer docs.

## v0.1.31 - 2026-12-21

### Git workspace, history and diffs

- Add a seventh **Git** sidebar section and top-bar branch/dirty chip for projects inside a Git worktree; Initialize Git stays manual and creates no commit.
- Add file-level staging, discard, commit/amend, ignore (file/directory/extension → root .gitignore), branch create/switch/rename/safe delete, merge via dialog, conflict Continue/Abort, revert, restore file to a version, and read-only remote hints.
- Add a connected commit graph across local/remote branches and tags, arbitrary ref comparison (including WORKTREE), first-parent commit diffs, unified/side-by-side layout, Hcanvas document semantic diff with Raw JSON toggle, rendered `.hnb.md` previews, image before/after, and large-diff truncation with Load full.
- Add fetch/pull/push through system Git credentials with upstream setup and non-fast-forward rejection; no force push, reset --hard, rebase or cherry-pick. Commit guide links existing repo guidance and recent commits; missing identity prompts and saves repo-local git config.
- Redesign Git history: a continuous graph across rows (fixing disconnected lanes), selectable rows with a commit detail card (message, refs, parents), **View changes**, **Compare to worktree** and **Copy SHA** actions, Arrow/Home/End selection, Enter/double-click to open a diff, a clickable branch pill and grouped compare/sync controls.
- Add `hcanvas git` CLI/API surface and audit actions for Git operations.

### Skills file browser

- Every skill in the Skills panel now has a **View files** entry for its whole directory: SKILL.md by default, nested folders, hidden files, scripts, references and assets, text views, inline image previews and binary metadata, with capped-tree and large-text notices.
- Add `GET /api/skills/files` and `GET /api/skills/file` for listing and reading skill files with traversal and symlink protection.

### Verification tooling

- Add the project-local `verify-hcanvas` skill: isolated seeded launch, read-only doctor, Playwright drive for the Git Changes flow, durable evidence and PID-recorded cleanup.

## v0.1.30 - 2026-12-20

### Agent Skill and Skills guide

- Add the portable Hcanvas Agent Skill and `hcanvas skill install` (global by default; `--project` and `--dest` for other roots), with the skill bundled in the npm package and desktop build.
- Add the **Skills** sidebar panel and dedicated Notebook-format **Skills guide**. They list installed global and project skills with invocation details and usage coverage, and keep maintenance guidance editable in one place.

### Desktop-bundled CLI and skill (Windows)

- The Windows Setup installer and updates now provision bundled `hcanvas`, `hadamard-canvas` and `hcanvas-desktop` shims at the front of the user PATH, and sync the Hcanvas Agent Skill into `~/.agents/skills/hcanvas`.
- The first switch from an npm-installed CLI shows a one-time localized notice. Startup re-runs provisioning idempotently; portable builds stay self-contained; uninstall removes the wrappers and PATH entry while keeping the synced skill.
- Add `hcanvas --version`; the desktop-bundled CLI runs on Electron's built-in Node so it needs no separate Node/npm installation.

### Headless server and remote browser UI

- `hcanvas serve` now reports a loopback `url` for CLI/daemon use, reachable `urls` and tokenized `accessUrls`, and supports `--open`.
- Remote UI access is token-gated when the server is bound beyond loopback or reached through a non-loopback Host header: the access URL sets an HttpOnly cookie and enters the normal UI; missing/wrong tokens see a login page.
- Browser mode now has a plain-HTTP clipboard fallback, Project Hub guidance for switching workspaces with `hcanvas serve --project`, and copies the server path instead of trying to open a server file manager.
- Document headless, SSH-tunnel, LAN and reverse-proxy remote setups in README, Hcanvas docs, Hadamard Canvas docs and the npm README.

## v0.1.29 - 2026-12-18

### Documentation and editor workflows

- Add illustrated Chinese and English guides with real project, Markdown, annotation, Notebook, background-job and file-tab screenshots.
- Add selection notes/todos, scheduled background jobs, enhanced tables, reusable templates and persistent word wrapping across CSV, Markdown and Notebook surfaces.

### Cache reliability and simplification

- Revalidate externally changed files, Notebooks and canvases without waiting for cache expiry; preserve live DOM and camera state when content is unchanged.
- Restore background save-conflict actions, preserve dirty editors/viewers, and commit pending HTML before rapid document switches.
- Consolidate rich dialogs, block creation/commit recovery, viewer remounts, canvas view-state and queued job transitions without changing behavior.

### Verification and privacy

- Record nine assertion-based MP4 acceptance videos covering the full editor, rich blocks, uploads/templates/tables, annotations, wrapping, jobs, cache, project management and real Electron windows; all videos pass decode checks.
- Remove local workspace paths from tutorial screenshots and their capture workflow. Local plans, videos, credentials and user Hcanvas documents remain excluded from Git/npm/desktop artifacts.

## v0.1.28 - 2026-12-14

### Project manager

- Desktop launches without `--project` or `--workspace` now land on the project page instead of an empty/default canvas. Choosing a card continues to open the project in a new window.
- Project cards support permanent deletion after typing the exact project name. The desktop shell closes that project's window/server, recursively deletes the whole project folder (including `.hcanvas`, history and ordinary project files), and removes the registry entry. Failures keep the registry entry and surface an error.
- Deletion refuses filesystem roots, the home directory, the Hcanvas data root, and folders that contain the data root.

### Tabs and history

- Revision previews and diffs now open in regular workspace tabs with a full-width preview, This edit / Vs current comparison, page selector and restore action; the right sidebar keeps the revision list and search.
- File, custom viewer, PDF, Notebook and canvas page tabs keep their live DOM/state while hidden. Switching tabs preserves scroll position, PDF viewer state, editor state and canvas zoom/pan, and does not refetch documents. A clean tab reloads only after it has been inactive for more than three hours; dirty file tabs are never discarded by cache expiry.
- History revision tabs use the same tab cache and restore without stealing focus from the open tab.
- Canvas mouse-wheel zoom now uses a much smaller pointer-anchored step per notch and eases toward the target over consecutive animation frames instead of snapping one large jump. Trackpad/Ctrl-wheel pinch uses the same eased path with a separately tuned step size.

### Rich editor blocks

- Add shared Feishu-style insertion commands to Markdown pages and Notebook: persistent task checkboxes, editable hyperlinks, captioned images, 2–4 editable columns, link buttons, meeting/project/research templates, sub-document links, downloadable file/video blocks, and grouped sync blocks.
- Use sandbox-safe in-document input dialogs instead of browser prompts. Links, images and file blocks can be edited again from their context menu; sub-document links open the target document.
- Sync blocks with the same group ID mirror content in the current document and across open Markdown pages. Rich-block metadata survives Markdown sanitization and autosave, including task checked state and document links.
- Notebook's + menu and the Markdown / slash menu share the same implementation, including recovery when an asynchronous edit rebuilds the target cell or document DOM.

### Selection annotations

- Select text in a Markdown page or Notebook to show an inline annotation composer. Choose Note or Todo, write the annotation directly, and preserve the selected text/page as its target instead of using a detached compose box.
- Annotations remain editable in the sidebar. Todos can be completed and move into a collapsible Completed section; they can also be reopened. Legacy annotations are treated as notes.
- Add `hcanvas annotations add/edit/complete/reopen/delete` with `--kind`, `--selection` and `--hc-id`, plus the `hcanvas_annotations` Hadamard tool. Agent outline output includes annotation type and selection target.

### Media uploads, reusable templates and enhanced tables

- Image, file and the new Video insertion commands accept either a URL or a local file upload (up to 32 MB). Files are stored in the existing Hcanvas asset library, retain their MIME type, and survive Markdown/Notebook save and reload. Uploaded videos render as native controls-enabled video blocks.
- Template blocks now offer Save as template. Named custom templates persist locally, appear in the template picker and can be inserted repeatedly; template toolbars are excluded from saved Markdown.
- The shared Table command now creates an enhanced table with editable headers/cells, add/delete row/column controls, row filtering and per-column sorting. Table structure persists while transient controls and filter state stay out of Markdown.

### Word-wrap controls

- Text, CSV and code file editors now expose an icon-only ↵ toolbar button that switches between wrapped lines and horizontal scrolling. The choice is remembered per file and does not rebuild the editor.
- Markdown fenced code blocks, including blocks inside Notebook Markdown cells, have the same per-block control. Wrapped blocks persist as safe HTML with data-wrap and reopen with the same layout; button chrome is never serialized.
- Notebook code cells provide a visible ↵ action in the cell header and remember the preference per cell using a CodeMirror compartment, preserving the current editor and cursor state.

### Independent project and canvas windows

- The project home no longer shows a Back to canvas button. Project management is a standalone surface instead of a temporary overlay that replaces the current canvas.
- The canvas Project button now opens the project manager in a separate Electron window through hcanvas:open-project-hub, without navigating or closing the current canvas. The browser fallback opens ?hub=1 in a new tab.
- Project cards continue to open/focus their project canvas in a separate window. Window/service ownership handles shared workspaces so closing one surface does not shut down another surface still using the same server.

### Background HTTP automation

- Add persistent scheduled jobs while Hcanvas is running. Jobs restore on service start, execute missed schedules once, prevent overlap, reject redirects, cap response size/time, and stop cleanly with the server. Windows logon autostart is not included.
- Notebook's Jobs dialog creates text/JSON HTTP tasks with optional JSONPath, target document/page, append-on-change or deterministic marker replacement, enable/disable, run-now, delete and recent run history. Add hcanvas jobs list/add/run/enable/disable/delete for CLI and Agent automation.
- Content hashes suppress no-op revisions. External HTML is escaped before Markdown output, private network URLs require an explicit allowPrivate opt-in, and all writes use revision-checked HcStore operations.

### Illustrated guides and cache reliability

- Add Chinese and English illustrated Hcanvas tutorials with real UI screenshots covering projects, rich Markdown, annotations, Notebook, background jobs, files and tab-state behavior. Regenerate screenshots with scripts/media/capture-hcanvas-tutorial.mjs.
- File and custom-viewer activation now revalidates disk versions in the background without discarding unchanged live DOM. Dirty files and Notebooks keep their conflict recovery UI; isDirty is forwarded through extension mounts so expired/deleted custom viewers are not destroyed.
- Canvas snapshots refetch externally changed revisions while restoring camera/selection/history, flush pending HTML edits before every document/tab switch, and release snapshots when the last document tab closes.
- File refresh handles small/oversized transitions and all metadata; conflict Save-copy uses the latest editor content, and explicit reload recreates the editor instead of producing a false dirty autosave.

### Behavior-preserving simplification

- Consolidate ordinary rich-text prompts and local asset upload prompts into one sandbox-safe dialog implementation, preserving keyboard, focus, upload status and error behavior while removing duplicated code.
- Share ordinary block construction and asynchronous rich-block commit/recovery logic between Markdown slash commands and Notebook + insertion, preserving surface-specific caret and target-resolution behavior.
- Unify custom-viewer baseline initialization and clean remounts, route conflict reloads through the canonical file-response reconciler, and remove duplicate metadata/state branches while keeping dirty-view protection intact.
- Consolidate queued job state transitions without changing missing-job handling, rescheduling or run-history persistence.

### Verification

- Hcanvas browser E2E: 131/131.
- Rich-block browser E2E: 26 checks across Markdown pages and Notebook, with screenshots under the local acceptance directory; rich-block unit tests: 3/3.
- Selection-annotation E2E: note/todo creation, inline editing, completed-todo folding, Notebook selection, Agent CLI add/edit/complete/reopen and outline output; annotation unit tests: 5/5.
- Editor continuation E2E: 20 checks covering local image/file/video uploads, asset MIME/reload, custom-template save/reuse, enhanced-table row/column/filter/sort operations, and Notebook upload/table editing.
- Word-wrap E2E: CSV, Markdown and Notebook toggles, icon-only controls, persistence, reload restoration and no-page-error checks; wrap unit tests: 3/3.
- Independent-window desktop E2E: separate project window creation, no Back to canvas button, unchanged original canvas, and canvas usability after closing the project window. Project-hub registry E2E and full Hcanvas E2E: 131/131.
- Background-job scheduler unit tests: 9/9; changing-site E2E covers Notebook creation, CLI listing, no-op deduplication, changed-content revisions, run history, disable, and automatic scheduled Markdown writes.
- Cache regression E2E: 12 checks covering external text/custom-viewer/canvas changes, background conflict recovery, latest save-copy content, oversized transitions, dirty Notebook deletion, camera preservation and rapid HTML-edit switching; existing canvas/tab and full Hcanvas E2E: 131/131.
- Full video acceptance: nine MP4 recordings from assertion-based browser/Electron suites, including 131/131 full-editor coverage, rich blocks, uploads/templates/tables, annotations, wrapping, jobs, caching, project management and desktop windows; every MP4 passed an end-to-end decode check.
- Privacy: tutorial screenshots and their capture workflow replace local workspace paths with generic labels; local planning, videos and user Hcanvas documents remain excluded from Git/npm/desktop artifacts.
- Hcanvas project-hub E2E: home-by-default page, type-to-confirm deletion and desktop IPC handoff.
- Hcanvas tabs/refresh E2E: PDF tab cache hit, three-hour cache expiry, Notebook scroll restoration.
- Hcanvas canvas-tab cache E2E: no document fetch on fresh tab switches, camera restoration, three-hour expiry reload; also verifies wheel zoom easing (55% → 54% → 53% → 52% for one notch).
- Wheel-zoom unit tests: 6/6.
- Project deletion unit tests: 6/6.

## v0.1.27 - 2026-12-12

### Hadamard interoperability

- Agent entry points (top bar, selection, Notebook and Library actions) are hidden by default while both apps are stabilized separately. Set `HCANVAS_AGENT_UI=1` to re-enable them; the integration backend and code remain in place.
- Hcanvas no longer ships a built-in Agent panel, Agent window, Provider settings or `/agent` route. The top-bar **Agent ↗**, selection **Agent ↗**, Notebook Agent action and Library Agent actions now open the standalone Hadamard app.
- Add Windows-first auto-discovery through `%USERPROFILE%\.hadamard\integration\peers`. Hcanvas publishes a token-protected peer manifest and reads Hadamard's manifest; no pairing or confirmation step is required.
- When Hadamard is not installed, Hcanvas shows the download prompt. When it is installed, Hcanvas launches `hadamard://agent` or the detected executable and focuses the existing instance.
- Publish page, selected block/cell and Agent prompt context to the local integration endpoint so Hadamard's `hcanvas_context` tool can pick it up.
- Register `hcanvas_context`, `hcanvas_list`, `hcanvas_read`, `hcanvas_search`, `hcanvas_apply`, `hcanvas_notebook_read` and `hcanvas_notebook_apply` in Hadamard. Writes use revisions/page tokens and Hcanvas audit.
- Add Settings → Hadamard integration with install/running/version status.

### Preserved surfaces

- Keep the CLI Worker Bridge, `hcanvas agent tree/run`, operation audit, revision history and Advanced Code unchanged.
- The managed Agent backend remains available for CLI/API compatibility; it is no longer exposed in the desktop UI.

### Verification

- Hcanvas browser E2E: 129/129 (including the Hadamard install prompt).
- Hcanvas desktop E2E: integration status + Notebook/PDF.
- Hcanvas settings, Library, keyboard, context-copy and Agent bridge E2E pass.
- Hadamard ↔ Hcanvas interop E2E and integration unit tests pass.

## v0.1.26 - 2026-12-12

### Agent chat and review

- Replace the ad-hoc Hcanvas event log with a shared, incremental Agent Chat UI: streamed replies are aggregated, reasoning is collapsible, tool cards update in place, and task lists, run dividers, run history and token/cost usage are visible.
- Add Enter-to-send with Shift+Enter newline, IME-safe composition, auto-growing input, model selection for the active Provider, and Chinese translations for the Agent surface.
- Approval cards now show an operation summary and a visual page/block/Notebook-cell before/after diff. Preview remains a non-mutating Dry Run; review history can open the changed document before Accept.

### Lightweight Agent window

- Serve a dedicated `/agent` entry that boots only the Agent shell instead of the full Canvas editor, file browser, plugins, kernels or document event stream.
- Deliver Canvas selections, Library tasks and task-list handoffs to an already-open Agent window, with a pending queue for newly opened windows.
- Key Agent windows by workspace, close them with their project window, and restore the most recent managed task on reopen.

### Task and Provider correctness

- Resolve the Provider and model before persisting a run, and settle failed launches so a missing Provider can no longer leave permanent `running` tasks or orphan runs.
- Record a per-run `changed` flag from `document_apply` and `notebook_apply`; review now reflects the current run and Notebook writes can no longer skip acceptance.
- Move Agent state into `agent.sqlite` with a one-time import of legacy rows, separating its schema lifecycle from the audit database.
- Enable reasoning replay explicitly for Hcanvas OpenAI-compatible Providers so DeepSeek Flash and similar reasoning models can complete multi-turn tool loops.

### Verification

- Hcanvas browser E2E: 127/127.
- Hcanvas units: 607 tests.
- Full repository Vitest: 502 files, 3,236 passed and 6 skipped.
- Agent panel, Agent window, Electron recovery and Provider settings E2E pass.
- Harness browser E2E: 29 checks; Harness desktop E2E passes.
- DeepSeek Flash real-provider smoke completed a `document_read` tool loop and returned a final answer.

## v0.1.25 - 2026-12-09

### Reliable writes and cloud deletion

- Carry page-content tokens through Canvas block source edits as well as Notebook/Markdown/HTML editors, preventing stale source buffers from overwriting concurrent changes.
- Apply extension-page data updates in one atomic document write, so a multi-op `document.apply` produces one revision and cannot leave partially applied updates.
- Write durable `deleted/<docId>.json` markers before directly unlinking documents. Sync-restored JSON remains hidden and cannot be read, saved or patched, while deletion still avoids the cloud-sync move signature.

### Harness reliability

- Reconcile possibly completed side effects without replaying them, seal recovery checkpoints correctly, and make verification cancellable with correct required/optional acceptance semantics.
- Add full-summary runtime compaction with observable events and usage while keeping original session history append-only. Reload AGENTS.md for each new run and fail closed on corrupt storage.
- Write complete command output to artifacts while bounding model previews, support positional workspaces, and cover browser plus real Electron desktop flows in CI.

### Verification

- Full Vitest suite: 484 test files, 3186 tests passed and 6 skipped, with no failures.
- Targeted Harness/Hcanvas regression tests pass, including side-effect recovery, AGENTS refresh, corrupt storage, source-editor concurrency and sync-restored deletion.
- Harness browser E2E: 29 checks plus real Electron desktop E2E. Hcanvas extension E2E: 60/60, concurrent-page, deletion and empty-workspace E2E pass. Hcanvas package and public API checks pass.

## v0.1.24 - 2026-12-07

### Concurrent editors

- Add page-content tokens to page-replacing writes. Notebook, Markdown and HTML/Markdown source editors now send the token of the page they loaded; a stale buffer is rejected with a 409 conflict even when the document revision has already advanced, so an old in-memory page can no longer overwrite CLI/Agent changes.
- Remount extension pages when the document is reloaded externally, and guard re-entrant reloads triggered by a conflicting editor flush.

### Cloud-synced workspaces

- Delete a document by unlinking `docs/<docId>.json` directly instead of renaming it to a temporary path first. A rename can be seen by cloud-sync clients as a move, leaving the original remote file alive; direct unlink plus stale `.tmp`/`.deleted` cleanup makes the local removal unambiguous.
- Adapt deletion per platform without shelling out to del/rm: Windows clears the read-only bit and retries sharing violations, macOS clears the user-immutable flag and retries, and Linux retries `unlink`. Expand sync-root detection for macOS `Library/CloudStorage`, WPS Drive, pCloud and MEGA.
- Warn in the delete confirmation when the workspace is inside a known sync root, and explain that a sync provider may still restore its own cloud copy; a provider-side delete may require pausing sync, excluding the workspace, or deleting it in the cloud drive.
- Remove stale save/delete temporary files and migrate the short-lived pre-release tombstone directory by deleting its marked documents, then removing the directory.

### Verification

- Hcanvas browser E2E: 127/127. Hcanvas units: 565. Concurrent-editor E2E, direct deletion E2E, package build and the installed-package smoke test pass.

## v0.1.23 - 2026-12-07

### Notebook formatting

- Add **Ctrl/Cmd+B** and **Ctrl/Cmd+I** bold/italic shortcuts for Markdown cells.
- Convert typed or pasted `**bold**` / `*italic*` into rich text when the cell loses focus, and persist it as Markdown.
- Render agent-authored `**bold**` / `*italic*` prose directly and accept fenced Markdown blocks as Markdown cells.
- Match the Notebook plus menu to the slash menu's two-column icon layout, and center display formulas (`$$…$$` / inserted formula blocks).

### Tabs

- Right-click any top tab for **Close tab**, **Close all tabs**, and **Close other tabs**. Dirty file tabs are saved before closing.

### Formulas

- Render formulas with KaTeX HTML alongside MathML and ship the KaTeX stylesheet/fonts with Hcanvas. Matrix and `\left( … \right)` delimiters now stretch correctly instead of appearing as small bare parentheses.
- Include KaTeX CSS in standalone HTML/PDF exports so exported formulas retain their layout offline.

### Notebook blocks

- Add a visible Delete control, right-click **Delete Figure**, and Delete/Backspace support for selected SVG, HTML and Canvas Figures. Figure deletion removes the Markdown source and participates in Notebook undo.
- Add **Delete cell** to the Notebook cell right-click menu alongside the Agent CLI copy actions.
- Prevent canvas pan/draw/erase/marquee pointer capture from swallowing clicks on controls inside File, Notebook, extension and HTML page surfaces.

### Images

- Reuse decoded image elements for Image blocks and Markdown images across page switches, and serve asset bytes as immutable cached content so switching pages does not reload images.

### Agent CLI

- Right-click a Notebook cell to copy a cell-scoped `hcanvas agent tree --target ...` context command, alongside the existing document and page commands.

### Proposals and annotations

- Proposal cards now show human-readable operation summaries and a **Preview** modal with before/after sections. Users can accept/reject from the preview and send feedback that agents read via `hcanvas proposal list` (`hcanvas proposal feedback` also writes it).
- Add a **Notes** panel for whole-document or page-targeted annotations. Open notes are included in `hcanvas context` and available through `hcanvas annotations list/add/resolve/delete` so agents can turn user feedback into edits.

### Kernels

- Force the bundled Python kernel to the Agg matplotlib backend so `plt.show()` returns immediately while figures are captured as outputs instead of waiting for a GUI window.
- Configure CJK font fallbacks for Matplotlib labels, capture figures explicitly shown from existing/new figures, suppress the non-interactive show warning, and report figure-capture failures as stderr output.
- Raise the per-extension sidecar process cap from 2 to 6 and release idle kernel processes after 5 minutes, so several open Notebook pages do not hit the process limit. Outputs and variables remain persisted for the next run.

### Verification

- Full Hcanvas browser gate: 127/127. Hcanvas units: 558. Proposal and annotation E2E, Notebook interactions, Figure deletion, package and TypeScript checks pass.

## v0.1.22 - 2026-12-06

### Deletion and refresh reliability

- Close stale page/document tabs when another window, the CLI or an Agent deletes them; fall back to a remaining page/document instead of leaving a 404 surface.
- Stop kernels owned by deleted pages/files/documents through per-scope cleanup. Normal tab close keeps kernels alive so background Notebook tasks can still replay.
- Detect clean files deleted on disk through `/api/files/stat` and close their tabs; keep dirty editor tabs so unsaved work can be saved as a copy.
- Harden Refresh: flush/remount file and custom viewers, reload the active document, drop externally deleted pages, recover when the active document was deleted, and preserve active file/viewer focus.
- Keep an intentionally empty workspace empty across server restarts (no demo reseed), and serialize document deletion with in-flight writes so an autosave cannot resurrect a deleted document.

### Verification

- Add deletion, refresh and empty-workspace restart E2E suites to the Hcanvas browser gate.
- Cover file stat, kernel scope cleanup and store restart behavior with unit tests.

## v0.1.21 - 2026-12-06

### Updates

- Stable desktop update checks now read the site-owned manifest at `https://www.deconbear.cn/hcanvas/latest.json` first; GitHub Releases is used only when the site is unavailable or returns an invalid manifest.
- If the site manifest still advertises the running version, the updater checks GitHub once as a stale-cache safety net. The **Download page** action opens `https://www.deconbear.cn/hcanvas/#download`. Preview builds continue to use GitHub Releases because the site manifest represents the stable release.
- Automatic downloads use an optional site `feedBase` from the manifest, otherwise the common directory of its download links. The current site links to GitHub installers, so mirror installers plus `latest.yml` and declare `feedBase` to serve automatic updates entirely from the site.

### Verification

- Add unit coverage for site manifest parsing, site feed bases, site-first stable checks, unavailable-site fallback, current-version handling and the preview channel.
- Typecheck, Settings E2E, full build and a live check against the deployed manifest passed.

## v0.1.20 - 2026-12-06

### Notebook media

- Add a **Source** button and in-place source editor for SVG images; SVG no longer opens the generic Image URL / Alt / Width dialog, and saving source replaces the image asset.
- Add drag handles to every Markdown image and every code-output image/video. Widths persist in the Markdown image tag or in the stored output data and survive reloads and exports.
- Render image and video outputs natively in Notebooks and canvas references, including the Python `display_video` helper, poster frames, MIME-aware limits and standalone HTML export assets.

### Notebook editing and commands

- Replace the separate **+** and **/** command lists with one registry: both entry points expose the same blocks, formulas, SVG/HTML/Canvas Figures and installed kernels in the same order and grouping.
- The **+** menu gains Heading 3, divider, link, highlight and formula; the slash menu gains `/canvas`. Kernel commands now share the same labels in both menus.
- Make Canvas drawing capture every block on the temporary drawing page, not only the current selection; add clearer localized Insert/Discard controls, and scroll/highlight the inserted Figure at its original blank line.
- Add inline Notebook title editing, a solid Porcelain Notebook background, collapsible Markdown note blocks, raw-LaTeX copying for selected formulas, and direct formula selection without entering the editor.
- Prewarm kernels when a Notebook or canvas page mounts and shorten the SSE-ready fallback, reducing the first idle execution latency.

### Documents, Agent and desktop UI

- Stream oversized HTML documents outside the 4 MB inline limit, use the native PDF viewer, refresh the active document without switching tabs, and preserve per-tab scroll positions.
- Make Agent handoff CLI-first: copy document/page CLI commands from the Inspector, context menu or multi-selected sidebar rows instead of Target JSON or raw IDs.
- Remove the duplicate right-side page Name field, the Notebook top-right Agent button, and running/closed badges from the project hub; keep the current badge and language/data settings.

### Verification

- Add end-to-end coverage for SVG source editing and media resizing, unified command parity, Canvas drawing capture, native video outputs, tab refresh/scroll memory, CLI context copy and project-hub cleanup.

## v0.1.9 - 2026-12-05

### Regression fixes

- Make the grouped Draw / Insert / View tool menus mouse-accessible again: the rail no longer clips its fixed popups, Fill returns to the rail, and the active tool is reflected on the group summary.
- Focus the project-search input on first Ctrl/Cmd+K, accept typing immediately, and never tear down another dialog (Settings, source editor, Agent handoff) when the shortcut fires.
- Keep project search responsive with a cached index and event invalidation, avoid scanning the home directory from the projectless launcher, and isolate malformed documents instead of failing the whole search.
- Resolve `.hnb.md` cells without persisted ids by content anchor so search results and copied `hc://` links open the exact cell; keep legacy index-based links working.
- Use the first visible line as the title of an unnamed canvas block, and escape Markdown brackets/parentheses when copying internal links.
- Meet normal-text contrast for Midnight primary-button hover and danger actions, and stop auto-translating user content (document titles, names, prompts) in the search, Library and project-hub surfaces; fill in missing Chinese labels.
- Back up unreadable library/registry files instead of silently replacing them, retry atomic renames on transient Windows locks, and serialize library, registry and settings writes across windows.
- Canonicalize file roots so project files keep stable workspace-relative paths when the workspace path uses Windows 8.3 short names (for example CI runner temp directories); this fixes file Notebook Agent targets and Figure source paths in those environments.
- Dispose Notebook run-option listeners with their editor, report failed component saves, and keep secondary Notebook focus resolution working.

### Verification and docs

- Add toolbar hit-testing, Ctrl/Cmd+K typing, Midnight hover/danger contrast and real settings-value assertions to the E2E gate; run the Notebook figures and Agent target suites in CI and trigger PR E2E for package/bin/build-script changes.
- Refresh the English and Chinese documentation for 0.1.9, including the search, Library, appearance and project-hub behavior introduced in 0.1.8.

## v0.1.8 - 2026-12-04

### Appearance and interaction reliability

- Add four user-selectable appearance themes with immediate persistence, including a fully tokenized Midnight theme and accessible contrast.
- Make sidebars responsive with compact widths and overlay panels, remove narrow-window blank columns, and keep top controls and Notebook actions reachable.
- Complete dialog semantics, focus trapping, Escape layering, focus restoration, field labels and keyboard-accessible tabs and menus.
- Group Canvas tools by Draw / Insert / View, collapse advanced Agent IDs, separate layout from component actions, and add right-click Cut / Copy / Paste with keyboard navigation.
- Consolidate Notebook run controls, add a missing-kernel setup path, localize the interface and starter Notebook content, and split workspace modules for maintainability.

### Global search and internal links

- Search documents, pages, canvas blocks, native Notebook cells, `.hnb.md` files and Figure captions from one project-wide interface (`Ctrl/Cmd+K`).
- Add stable `hc://` links for documents, pages, blocks, cells and Figures, with Markdown link copying and exact backlink discovery.
- Open targets directly from search results or rendered Markdown links, including exact Figure focus and Ctrl/Cmd+click on covered canvas links.

### Project Library and project entry

- Add reusable page templates, including full Notebook extension data, plus project-persisted components with legacy localStorage migration and independent block insertion.
- Save, edit, run and delete reusable Agent actions against the current document and page.
- Add project favorites, recent-opened ordering, All / Favorites / Recent filters, project search and last-opened timestamps, persisted in the user project registry.

## v0.1.7 - 2026-12-01

### Notebook Figures

- Add inline SVG and interactive HTML Figure blocks with Preview / Source editing, safe persistence and offline export.
- Insert Figures through blank-line `+` or `/svg` and `/html` at the active Markdown block; preserve position after reload and `.hnb.md` saves.
- Keep Canvas drawing round trips on the same exact insertion position, and default new SVG Figures to Preview.

### Agent targeting

- Replace full-content context copying with compact, workspace-routed `hcanvas agent tree` commands that contain no cell source, outputs or block data.
- Add `--activate` to open target documents, pages and file Notebooks before tree or run requests.
- Rebind stale window sessions only when unambiguous, preserve strict legacy behavior without activation, and report available documents for missing targets.
- Include the source workspace in copied commands so multi-project desktops connect to the correct Hcanvas service without copying tokens.

### Notebook toolbar

- Separate title/save/export from run and session controls, simplify button groups and keep narrow layouts reachable.
- Combine Run all and Stop all into one live button across single-cell, selected, ranged and full Notebook execution.
- Add a dedicated Tasks icon, hide empty count badges and retain active-task counts and per-task cancellation.

## v0.1.6 - 2026-11-26

### Desktop-only interaction

- Remove the user-visible browser mode: `hcanvas app` is no longer advertised or available, and quick-start/API docs now point to `hcanvas desktop`.
- Keep the local HTTP service internal for the Electron window, agent integrations and E2E tests.
- Remove browser-specific project actions and replace them with desktop-required guidance.
- Move the language selector and data-location control out of the project manager; both now live only in Settings → General.
- Explain project `running` / `closed` badges and localize the project-manager footer.
## v0.1.5 - 2026-11-25

### Settings and runtimes

- Add a unified Settings dialog in Project Hub for interface language, data location, runtime paths, Notebook defaults, update preferences and cache management.
- Configure Python, GNU Octave and C++ compiler paths explicitly; auto-detect from `PATH` (plus the Windows Octave uninstall registry), test each path and report versions.
- Apply configured paths to kernel sessions: Python command override, C++ `CXX`, Octave `OCTAVE_BIN`; `hcanvas doctor` reads the same settings.
- Show actionable errors for missing runtimes and document when settings apply to new kernel sessions.

### Updates and Notebook

- Discover Hcanvas GitHub releases by stable/preview channel, wire electron-updater check/download/install IPC, and add auto-check/auto-download preferences.
- Choose the default kernel for new Notebook pages, configure the `.hnb.md` output-cache budget and clear cached outputs.
- Add an HTML export option to include or omit execution outputs and inlined images.
- Accept kernel completions with **Tab** in Notebook code cells; apply the same completion acceptance to code/files editors.

### Workspace tabs

- The top refresh reloads the active file from disk, preserves the file view and refreshes the file tree.
- Closing the last file tab returns to the canvas; closing the last tab shows an empty workspace while keeping pages available from Pages.
- Preserve sidecar artifact handling on Windows short paths.
## v0.1.4 - 2026-11-21

### Notebook

- Fix variable restoration across close/reopen, including legacy `variables:` frontmatter.
- Protect file saves with content hash/mtime checks; show Reload / Overwrite / Save-copy recovery instead of silently overwriting external edits.
- Keep Markdown YAML frontmatter and raw HTML on rich-text saves; refuse placeholder content as real data.
- Flush the previous Notebook document before switching files.
- Harden execution settlement, output replay, undo identity, and kernel reconnect handling.
- Inline images and current outputs in standalone HTML export; support offline viewing.

### Extensions and kernels

- Add a shared integrity-verified npm tarball installer with exact versions, safe extraction, staging/backup/rollback and provenance.
- Add user-scope install, list and uninstall with a unified Hcanvas data root and legacy migration.
- Enforce `engines.hcanvas` compatibility before install; disable incompatible installed extensions with a readable diagnostic.
- Ship bundled Python, C++ and GNU Octave kernel extensions and expose them in the Gallery.
- Add CLI extension management and `hcanvas doctor`; add GUI npm install, scopes, uninstall and compatibility badges.
- NPM `@hcanvas/*` kernel distribution remains a Preview channel; bundled kernels are the stable path.

### Release and verification

- Centralize the Hcanvas version in `hcanvas.version.json`.
- Add reusable CI verification, clean tarball installation checks, and no-clobber release publishing.
- Add Notebook/extension E2E coverage for conflicts, cross-document flush, offline HTML export and installed-package Notebook execution.
