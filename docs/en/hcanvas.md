---
title: Hcanvas Quickstart
description: Go from download to a local-first, agent-ready canvas in minutes.
---

<div class="hc-hero">
  <div class="hc-kicker">Hadamard Canvas · v0.1.34</div>
  <h1>Make the page<br /><span>the workspace.</span></h1>
  <p class="hc-sub">Hcanvas is a local-first canvas for serious visual work. Build pages, slides and diagrams, then let people and agents edit the same document through one clean, JSON-first interface.</p>
  <div class="hc-actions">
    <a class="hc-btn hc-btn-primary" href="#install">Install Hcanvas</a>
    <a class="hc-btn" href="https://github.com/DeconBear/hadamard/releases">Download for desktop</a>
  </div>
  <div class="hc-proof">Local-first · Human + agent · HTML + Canvas + Infinite</div>
</div>

<div class="hc-shot">
  <img src="../assets/screenshots/hcanvas-canvas.png" alt="Hcanvas workspace showing the page inspector, canvas blocks and agent plugin panels" />
  <p>The same document in Hcanvas: canvas pages, editable HTML, Markdown, code blocks and an inspector for people and agents.</p>
</div>

> Prefer a screenshot-led walkthrough? Start with the [Hcanvas Illustrated Guide](./hcanvas-tutorial.md).

## What you can build

<div class="hc-grid">
  <div class="hc-card"><h3>HTML pages</h3><p>Write and edit real HTML, preview it in a sandbox, or open the source editor when you want full control.</p></div>
  <div class="hc-card"><h3>Canvas pages</h3><p>Mix text, Markdown, code, images, shapes, formulas, curves and connectors on a fixed slide surface.</p></div>
  <div class="hc-card"><h3>Infinite diagrams</h3><p>Pan and zoom without page bounds — useful for research maps, system diagrams and early thinking.</p></div>
  <div class="hc-card"><h3>Documents that ship</h3><p>Export HTML, PDF, PNG, visual or editable PPTX, and DOCX. Present full-screen with speaker notes.</p></div>
</div>

## Install

### Desktop app

Download the installer for your platform from [GitHub Releases](https://github.com/DeconBear/hadamard/releases):

- **Windows:** `Hadamard-Canvas-Setup-*.exe` or the portable `.exe`
- **macOS:** `Hadamard-Canvas-*.dmg` or `.zip` for x64 and arm64
- **Linux:** `Hadamard-Canvas-*.AppImage` or `Hadamard-Canvas-*.deb` for x64

On **Windows**, the desktop installer also provisions the bundled `hcanvas` CLI and the Hcanvas Agent Skill (added to your user PATH; the desktop CLI takes priority over an npm-installed one and shows a one-time notice on first switch). On macOS and Linux, and for headless/CI use, install the npm CLI below.

### CLI and agent commands

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace ~/.hcanvas
~~~

Node.js 22.13+ or Node.js 24 is required for the npm CLI. The interactive UI runs in the Electron desktop window:

~~~bash
hcanvas desktop --workspace ~/.hcanvas  # Electron desktop window
~~~

### Headless server and remote browser UI

Without a desktop app, `hcanvas serve --workspace <dir> --port 4319` starts a headless server and serves the browser UI. Add `--open` to launch your local browser. The JSON startup line contains `url` (local/CLI), `token`, `urls`, `accessUrls` (tokenized browser links) and `requiresUiToken`. `workspace init`, `skill install`, `doctor`, `schema`, `extension`, `template list`, `audit local` and `--version` also work offline.

- **Local:** open `url`.
- **Remote via SSH (recommended):** run `hcanvas serve --workspace /srv/hcanvas --port 4319` on the server, then `ssh -N -L 4319:127.0.0.1:4319 user@host` locally and open `http://127.0.0.1:4319/`.
- **Direct LAN:** `hcanvas serve --workspace <dir> --port 4319 --host 0.0.0.0` prints `accessUrls` with `?token=...`. The UI requires that tokenized URL (then sets an HttpOnly cookie) whenever the server is bound beyond loopback or reached through a non-loopback Host. Anyone with an access URL can read and edit the workspace; use SSH, TLS or an authenticated reverse proxy on untrusted networks.
- **Browser mode:** one server serves one workspace. The Projects hub shows the `hcanvas serve --project <dir>` command for another project; data-root changes, update installs and native folder reveal remain desktop-only.

### Static read-only site (HTML bundle)

`hcanvas export <doc> --format site [--out <dir>] [--single-file]` produces a read-only site you can open offline or host as static files:

- **Directory bundle** (default): `index.html`, `viewer.css`, `viewer.js`, `data.js`; workspace image/video assets are copied into `assets/` and references are rewritten.
- **Single-file bundle** (`--single-file`): inlines styles, scripts, page data and images into one `.html` that opens directly from `file://`.
- **Page modes**: finite canvas pages scale to fit with zoom/pan; infinite canvas pages keep their content bounds in a read-only camera with pan, wheel/pinch zoom and Fit reset; HTML pages run inside a sandboxed iframe; Notebook pages export as a **read-only snapshot** (code and cached outputs, including table copy/download CSV) with **no kernel and no Python execution**; unknown extension pages show a placeholder notice.
- **Local preview**: `hcanvas site serve <site-dir|file.html> [--port 4320] [--host 127.0.0.1] [--open]` serves the bundle over plain static HTTP without editor APIs, asset writes or kernel endpoints.
- The GUI export menu item **Static site (single HTML)** exports the single-file variant.

#### Website preview from the GUI

Open **Export → Website preview…** to export the whole document and start its read-only service directly from the editor. Choose **This computer only** or **Local network**, set a port (`0` selects an available port automatically), and optionally require a password of at least 8 characters. HTTPS deployments can also mark the session cookie **Secure**.

Select **Export & start website** to display the local and, when applicable, LAN addresses. Open a link or copy it with **Copy URL**. **Update content** exports the latest revision to the same directory and reuses the running process, including for password-protected sites; it does not ask for the password again. **Stop service** stops the managed background process before you change its host, port, password or cookie settings. The service is a static snapshot, so later document edits take effect only after **Update content**.

### Password-protected access

Both `site serve` and `site start` accept `--auth`: enter and confirm a hidden password in the terminal (minimum 8 characters), or set `HCANVAS_SITE_PASSWORD` for noninteractive use. Plaintext passwords are never placed in command arguments, URLs, instance state, or logs. Restarting a protected background instance requires the password again.

- Pages and static assets are protected until login. `POST /login` creates an in-memory random session with an `HttpOnly; SameSite=Strict` cookie (12 hours by default); the Viewer includes **Log out**.
- Failed logins are rate-limited per IP, post-login redirects are local paths only, and old sessions become invalid after a service restart.
- Behind an HTTPS reverse proxy, add `--secure-cookie` to mark the cookie `Secure`. Public access requires HTTPS; a password alone is not enough over plain HTTP.
- Protection lives in the HTTP service: **offline single-file and directory bundles are not encrypted**. Anyone with those files can read them, so share the protected URL rather than the HTML bundle for confidential content.

### Long-running background static sites

`hcanvas site start <site-dir|file.html> [--port 4320] [--host 127.0.0.1] [--open]` starts a **detached background process**, waits until it is ready, then returns immediately. The service does not depend on the CLI terminal or an Hcanvas daemon. The existing `site serve` command remains foreground-only.

- `hcanvas site status [id|--port <n>|--target <path>]`: lists instances with PID, URL, and running/stopped/exited/unreachable state; omit the selector to list all.
- `hcanvas site restart <id|--port <n>|--target <path>>`: keeps the instance id and logs while starting a fresh process; accepts `--port`, `--host`, and `--open`.
- `hcanvas site stop <id|--port <n>|--target <path>>`: verifies the instance identity before stopping it; use explicit `--force` only for an unresponsive or unverifiable worker.
- `hcanvas site logs <id|--port <n>|--target <path>> [--lines 80]`: prints stdout/stderr tails and log paths.
- Per-instance JSON state, PID, and logs live under `site-services/` in the user config directory (override with `HCANVAS_CONFIG_HOME`). Starting the same healthy target/port reuses the instance; port conflicts fail before startup.

Background instances can run independently of the CLI indefinitely, but this version **does not change OS startup entries** and does not provide boot-time startup or automatic crash restart. For those system-level policies, supervise `site serve` with Task Scheduler, NSSM, or systemd.

## First 10 minutes

<div class="hc-step"><div class="hc-step-num">1</div><div><strong>Choose a workspace</strong><p>Start with <code>~/.hcanvas</code>, or pass <code>--project &lt;dir&gt;</code> to keep a deck, report or research project self-contained.</p></div></div>
<div class="hc-step"><div class="hc-step-num">2</div><div><strong>Make a page</strong><p>Use an HTML page for a landing page, a Canvas page for a slide, an Infinite page for a diagram, or a Markdown page for a paper.</p></div></div>
<div class="hc-step"><div class="hc-step-num">3</div><div><strong>Add real content</strong><p>Double-click text to edit. Add Markdown, code, images, shapes, formulas or a component from the block library.</p></div></div>
<div class="hc-step"><div class="hc-step-num">4</div><div><strong>Bring in an agent</strong><p>Agents read the document through <code>hcanvas</code> and write patches with stable revisions. Human edits and agent edits use the same model.</p></div></div>
<div class="hc-step"><div class="hc-step-num">5</div><div><strong>Present or export</strong><p>Present the deck, restore a revision from History, or export a PDF, PNG, PPTX or DOCX for delivery.</p></div></div>

## Let an agent work on it

Give your agent the document context and a small, reviewable patch. Useful commands:

~~~bash
# Read the current document outline
hcanvas read --format outline

# Create a new canvas document
hcanvas docs create --title "Research sync" --preset canvas

# Apply a reviewed patch against a known revision
hcanvas apply --ops-file changes.json --base-revision 5 --actor my-agent
~~~

Open a real Hcanvas window, activate a page, open Settings, or launch the desktop app:

~~~bash
hcanvas open "My document" --page page_intro
hcanvas open settings
hcanvas open app --project /path/to/project
~~~

`--session <windowSessionId>` selects a window when several are connected. `open app` also accepts `--user-data-dir <dir>` and `--remote-debugging-port <n>` for isolated launches and inspection.

Read and update supported preferences through the same settings service used by the desktop UI:

~~~bash
hcanvas settings get
hcanvas settings get notebook.defaultKernel
hcanvas settings set appearance midnight
hcanvas settings set notebook.defaultKernel cpp
hcanvas settings set runtimes.python /path/to/python
hcanvas settings set notebook.outputCacheBytes 8388608
hcanvas settings set notebook.htmlExportIncludeOutputs false
~~~

Appearance options are `warm`, `porcelain`, `sage` and `midnight`; kernels are `python`, `cpp` and `octave`. Empty runtime paths restore auto-detection. Theme changes apply immediately to open windows and are persisted for later launches.

Install the portable **Hcanvas Agent Skill** so coding agents can discover this workflow:

~~~bash
hcanvas skill install     # writes ~/.agents/skills/hcanvas/SKILL.md
~~~

Agents that scan `.agents/skills` pick up the skill from their next session. Use `hcanvas skill install --project <dir>` for a project-level copy (`.agents/skills/hcanvas`), or `--dest <dir>` for another skills root (for example `~/.claude/skills/hcanvas`). The skill starts with `hcanvas context --json`, reads before writing with `--base-revision`, prefers `compose` for new pages, and verifies with `lint`; `hcanvas guide` and `hcanvas schema scene|ops|layout` remain the full reference, and `.hcanvas/CLI.md` has the workspace-specific examples.

Need a stable target? Open the page Inspector and copy the **document CLI command** or **page CLI command**, or right-click a page (or multi-select pages/canvases) in the sidebar for the same actions. Double-click a document in **Documents** to open it and switch to its page directory; a single click opens the document without leaving the list. Right-clicking a Notebook cell also copies a cell-scoped `hcanvas agent tree --target ...` context command. Document/page commands include `--workspace` and avoid a Target JSON blob; the cell context command carries only that cell's target payload.

Agent proposals are reviewed in **Proposals**: each card summarizes the operations, **Preview** shows before/after page and Notebook-cell changes, and feedback stays attached to the proposal for the agent to read (`hcanvas proposal list`, `hcanvas proposal feedback`). Pending proposals stay expanded for review; accepted and rejected proposals collapse by default, with a **Show details** toggle to inspect their operations and feedback. Use **Notes** to leave whole-document or page-scoped annotations for the agent; open annotations are included in `hcanvas context` and can be managed with `hcanvas annotations`.

<div class="hc-note"><strong>Installing with an agent?</strong> Point it at the <a href="https://github.com/DeconBear/hadamard#quick-start-with-ai-agents">Quick start with AI Agents</a> section in the README. On Windows the desktop installer also provisions the bundled CLI and the Hcanvas Agent Skill automatically; on macOS/Linux and for headless use, <code>npm install -g hadamard-canvas</code> provides the CLI.</div>

## Skills panel and the Skills guide

The **Skills** tab in the left sidebar lists installed skills from two roots only for now: global `~/.agents/skills` and the current project's `.agents/skills`. Each entry shows its description and whether it is model-invoked (its description is available to the agent and the full `SKILL.md` is loaded on demand) or manual-only (`disable-model-invocation: true`). Expand an entry for its usage, dependencies, source (omitted when unknown) and path. Use the **Skills search** box to filter by name, description or scope, with per-group match counts and a clear action. Every skill also has a **View files** button that opens the entire skill directory: `SKILL.md` opens by default, the tree includes every nested folder, hidden file, script, reference and asset, images get inline previews, and other binaries show metadata. Markdown files such as `SKILL.md` and `references/*.md` open as **editable rich text**, with a source/rich-text toggle and YAML frontmatter kept as a separate source editor. Use **Save** or Ctrl+S to write back to the original file. Saving checks a SHA-256 base hash and refuses to overwrite a file that changed on disk since it was opened. Non-Markdown files remain read-only. Right-click a skill card and choose **Delete skill** to permanently delete its entire directory after confirmation. Only scanned regular directories are allowed; symlinks and out-of-root paths are rejected, and the list refreshes automatically. The browser also has a **Filter files** box that keeps matches with their parent folders; large trees and text previews show truncation notices.

The Skills panel provides two Notebook-format guides: **Global skills guide** (`doc_skillsguideglobal`), shared across projects and stored in the user-local Hcanvas config area, and **Project skills guide** (`doc_skillsguide`), stored separately in each workspace. Neither appears under ordinary Documents. Initial guides cover purpose, usage, examples, dependencies and known sources for their respective scopes; later refreshes preserve edits and report missing entries instead of overwriting the documents. Existing mixed guides are migrated by moving global cells into the shared guide while retaining project and custom cells in the project guide. The Agent target shows only **Copy Skills CLI**. The copied `hcanvas skills guide --workspace <workspace>` command returns both documents with their summaries, scoped skills, coverage and maintenance commands; `hcanvas skills list` returns a fresh combined scan. Edits go through `hcanvas read` / `hcanvas apply` with the corresponding document ID and `--base-revision`.

## Git changes, branches and version diffs

When the project sits inside a Git worktree, Hcanvas adds a **Git** section to the left sidebar and a branch/dirty chip to the top bar. Git runs through the system Git CLI on the Hcanvas server, so the same panel works in the desktop window and in the browser served by `hcanvas serve`. If there is no repository, **Initialize Git** creates one without adding or committing files.

- **Changes and commits** — file-level stage/unstage, discard, and commit/amend. Ignore writes a `.gitignore` rule for a file, a directory or an extension. A commit needs a non-empty message; the composer includes a short writing guide, links to existing repo guides (`CONTRIBUTING.md`, `AGENTS.md`, …) and recent commit messages. Identity comes from Git config; if missing, Hcanvas asks and saves `git config --local` values. Hcanvas document revisions remain separate and automatic — Git commits are always explicit.
- **Branches and merges** — create a branch from HEAD or any ref, switch, rename, or delete a merged branch; merge another local branch into the current one. Conflict files appear under Changes, where **Edit file** opens the conflicted file in the Hcanvas editor; **Mark resolved** then **Continue** or **Abort** finishes the operation.
- **History and comparison** — the History tab draws a connected graph of local branches, remote branches and tags (or the current branch only), 200 commits at a time. Click a commit to select it and see its detail card (message, refs, author, parents); the card offers **View changes** (first-parent diff), **Compare to worktree** and **Copy SHA**. Arrow keys move the selection and Enter/double-click opens the diff. The branch pill opens branch management; compare any two refs, revert a commit or restore one file to a selected version.
- **Diffs** — unified inline by default with a side-by-side toggle. Hcanvas document JSON (`.hcanvas/docs/*.json`) opens as a semantic page/block/text diff with a Raw JSON switch; `.hnb.md` adds a rendered before/after preview; images compare before/after; binaries show metadata. Large patches load a truncated view first (1 MB / 2,000 lines) with **Load full patch**.
- **Remote** — Fetch, Pull (merge, `--no-rebase`) and Push. Missing upstream asks for a remote and sets `-u`; a non-fast-forward push is rejected instead of silently force-pushing. Credentials stay with your system Git (credential helper / SSH agent); Hcanvas stores no tokens. Remote configuration is read-only in the UI.
- **CLI and safety** — the same operations are available through `hcanvas git status|log|compare|diff|stage|unstage|discard|commit|branch|merge|revert|continue|abort|fetch|pull|push|ignore|restore|init|identity|remotes`; run `hcanvas git --help`. Git writes are audited. Hcanvas does not expose force push, `reset --hard`, rebase or cherry-pick; destructive actions ask for confirmation. The repository card also offers **Delete repository**: the dialog shows the exact root and history-loss risks and requires the repository name, while `POST /api/git/delete` validates both `repoRoot` and `confirmation`. Only a standard `.git` directory is removed; project files and remote-hosted repositories stay intact. In-progress operations block deletion, and linked worktrees/submodules are rejected for CLI handling.

## Hadamard interoperability

> **Current status:** Agent entry points are hidden by default while Hcanvas and Hadamard are stabilized separately. Set `HCANVAS_AGENT_UI=1` to show the Agent buttons described below; the connection code and Hadamard settings remain.

Hcanvas no longer runs its own Agent. The top-bar **Agent ↗**, selection **Agent ↗**, Notebook Agent action and Library Agent actions open the standalone Hadamard desktop app.

- **Hadamard not installed**: Hcanvas shows a download prompt and a Releases link.
- **Installed but not running**: Hcanvas launches it through `hadamard://` or the detected executable.
- **Connected**: Hadamard receives `hcanvas_context`, `hcanvas_list`, `hcanvas_read`, `hcanvas_search`, `hcanvas_apply`, `hcanvas_notebook_read` , `hcanvas_notebook_apply` and `hcanvas_annotations`.
- **Context**: the active page, selected blocks/Notebook cells and Library prompts are published to Hcanvas's local integration context, which Hadamard's `hcanvas_context` tool reads directly.

The two apps connect automatically through local peer manifests under `~/.hadamard/integration/peers`; no pairing code or confirmation is required. Hcanvas Settings → **Hadamard integration** shows install/running/version status. Hadamard Settings → **Hcanvas** shows the connection and tool contract.

Writes still use Hcanvas revisions, page-content tokens and `.hnb.md` file hashes. After Hadamard approval, Hcanvas records structured audit entries with actor `hadamard-agent`. The CLI `hcanvas agent tree/run` Worker Bridge, `hcanvas audit`, revision history and Advanced **Code** remain.

~~~bash
hcanvas agent tree --pretty
hcanvas agent run --target <target> --file script.js
hcanvas audit list --action document.apply --limit 20
~~~

The managed Agent backend remains for CLI/API compatibility; it is no longer exposed in the Hcanvas desktop UI.

Every service-accepted CLI, GUI, Agent, extension and Bridge operation has a structured audit record with source, target, request ID, revision, result and error metadata. Local CLI invocations, including offline commands and connection failures, have separate redacted lifecycle records. Tokens, API keys, prompts, code, full operations and document bodies are not written to these logs.

~~~bash
hcanvas audit list --source cli --limit 20
hcanvas audit show <operationId>
hcanvas audit local --limit 20
hcanvas audit export --out ./hcanvas-audit.jsonl --include-local
~~~

Documents and Notebook content remain in `.hcanvas` or the project. Active Agent runtime and audit SQLite state lives under the user-local Hcanvas config directory, outside cloud-synced document folders. Use `audit export` for a portable JSONL audit export; do not copy the active SQLite/WAL files as a backup.

## Extensions and kernels

Hcanvas extensions are v2 packages with a `manifest.json`; built-in Notebook and the three bundled kernel extensions ship with the app. Open **Extensions** from the workspace to install a folder, install an exact npm package, enable/disable, trust, or uninstall:

~~~bash
hcanvas extension list
hcanvas extension install @hcanvas/kernel-python@0.1.0 --user
hcanvas extension install --folder ./my-extension --project
hcanvas extension install --tarball ./my-extension.tgz --project
hcanvas extension update @hcanvas/kernel-python@0.1.0 --user
hcanvas extension uninstall <extension-id> --user
hcanvas doctor
~~~

NPM distribution is a **Preview** channel for the official `@hcanvas/*` kernel packages; the bundled kernels shipped with the app are the stable path. User extensions live under your Hcanvas data root; project extensions live in `.hcanvas/extensions/`. Process-backed extensions (kernels, sidecars, terminals, tools) stay disabled in Restricted Mode; they need an explicit Trust decision after you trust the workspace. `hcanvas doctor` reports Node, Python, g++, GNU Octave and extension compatibility.

## Offline component packs (.hcanvas-pack)

Select an SVG block, a transparent frame, or a multi-block selection and use **Export .hcanvas-pack** in the inspector. The right **Components** tab provides **Import pack** for component packs. A single JSON file can hold one or more components with schema, version, name, author, license, tags, parameters, preview and structure—no community server is required.

- The **SVG** button in the left vertical tool rail opens the SVG component picker directly, so built-in or custom components can be inserted with one click. The right **Components** tab lists SVG blocks and groups in the current document with search, select, duplicate, rename, export, delete and pack import.
- Components support folder-style classification: **New folder** creates folders with nested subfolders, components or folders can be dragged onto a target folder, and each component row has a **Move to folder** menu. Folders can be collapsed, renamed and deleted; deleting a folder only clears its classification and never deletes canvas components. Folders are stored on the page, follow document sync and support undo/redo. Each folder row has **⇩** (Export folder) to bundle every component in that folder and its subfolders into one `.hcanvas-pack`; the pack keeps the folder hierarchy and restores it on import.
- The right **Components** tab switches between **This page** and **Component library**. Project and user libraries are persisted separately and support saving the current selection or folder, installing packs, inserting into the canvas, exporting, renaming, deleting and explicitly switching versions. Installing a new version of an existing pack id never silently replaces the active version, and reusing a version with different content is rejected.
- Library entries open a preview with folder/group structure, live SVG preview, parameter trial, reset and error reporting; inserting can apply the trial values. Selecting a component instance shows **Component parameters** in the Inspector; edits update every bound descendant SVG and **Reset parameters** restores defaults.
- With `HCANVAS_AGENT_UI=1`, the component library offers **Generate with Hadamard**: Hcanvas sends a prompt plus the current page/selection reference as a Hadamard composer draft, and Hadamard submits a complete pack or `name + svg` through the controlled `hcanvas_component_draft` tool. Validated drafts appear only as pending **AI component drafts** and are never auto-inserted, saved to a library or published; users can preview and trial parameters, then save to the project/user library, insert into the canvas or discard. Saving a revised draft with the same pack id creates the next patch version instead of conflicting with the existing version. The cross-product capability is advertised as `hcanvas.component-drafts.v1`.
- Atomic SVG keeps source, parameters and styles. Composite components keep transparent frames, nested frameIds, relative coordinates and z-order, so the imported group can move as a unit or be edited block by block.
- Import remaps internal block IDs, frameIds and bindings to avoid collisions with the current document. Each instance root stores its component ID, version and parameter values.
- Built-in and custom SVG presets can also be exported from the download button on their preset cards; existing `svg-presets.json` files do not need to be rewritten.
- The default license is `LicenseRef-Proprietary`; choose an SPDX license or license reference when appropriate. Validation rejects unsafe SVG, invalid structures, invalid parameters and missing licenses.
- Local API routes: `POST /api/component-pack/validate`, `/api/component-pack/export`, `/api/component-pack/import`, and `/api/component-pack/from-preset`. Import requires `baseRevision` and never overwrites a concurrent revision.

## Settings

Open **Project Hub → Settings** in the desktop app. The dialog stores preferences in `hcanvas-settings.json` under the Hcanvas config directory.

- **Runtimes**: optional absolute paths for Python, GNU Octave and the C++ compiler (`g++`/`clang++`). Empty means auto-detect from `PATH` (Windows Octave also checks the uninstall registry). Use **Test** to verify a path and **Auto-detect all** to probe the machine. Changes apply to new kernel sessions; running sessions keep their current interpreter.
- **General**: interface language (English/中文) and the data location. Changing the data location still requires a desktop restart.
- **Appearance**: interface style — **Warm paper**, **Porcelain**, **Sage** or **Midnight**; the choice is applied and saved immediately. The main window, same-origin iframes, open file/Notebook/source editors, CodeMirror backgrounds, text and syntax highlighting all switch together. Dark mode also improves page-label and SVG-preset thumbnail contrast.
- **Notebook**: default kernel for new Notebook pages and the local output-cache budget for `.hnb.md` files; clear cached outputs from the same panel.
- **Updates**: check for updates now, auto-check on startup, auto-download, and the stable/preview channel. Stable checks read the site manifest at `https://www.deconbear.cn/hcanvas/latest.json` first, fall back to GitHub Releases if the site is unavailable, and also check GitHub once when the site still advertises the running version (catching a stale manifest); **Download page** opens the site. Automatic install is available in packaged desktop builds. Auto-download uses a site-owned `feedBase` when the manifest declares one, otherwise it derives the feed from the manifest's download URLs. The current page links to GitHub release assets, so host the matching `latest.yml` and installers on the site (optionally declaring `feedBase`) to serve automatic updates entirely from the site. CLI users update through their installer or npm.

`hcanvas doctor` reads the same runtime settings and reports whether each runtime came from a configured path or auto-detection.
## Notebooks

Create a Notebook page from **Pages**, or open a `.hnb.md` file from **Files**. Markdown is edited directly in the continuous document; select text and use **Ctrl/Cmd+B** / **Ctrl/Cmd+I** for bold / italic. Typing or pasting `**bold**` / `*italic*` converts to rich text when the cell loses focus. Agent-authored prose can be plain Markdown or a fenced Markdown block; both render as Markdown. Display formulas (`$$…$$` and the slash **Formula** command) are centered and use KaTeX HTML rendering, so matrix and stretchy-delimiter parentheses match their content. SVG, HTML and Canvas Figures have a visible Delete control; right-clicking a Figure or a Notebook cell also offers delete, and selected Figures support Delete/Backspace. Code cells run through enabled kernel extensions. The Python kernel uses the Agg matplotlib backend, so `plt.show()` completes and captured figures appear as cell output. Matplotlib labels use installed CJK font fallbacks (for example Microsoft YaHei, SimHei or Noto Sans CJK) when available. Kernel processes stay warm for 5 minutes after their last execution, then release automatically; outputs and variables are persisted for the next run. Kernel completion opens while typing or with **Ctrl+Space**; press **Tab** to accept the selected completion. Variables keep separate **initial** and **current** values: Initialize/Run all applies initial values, while normal runs publish current values. Shared variables flow across Python, C++ and GNU Octave kernels.

Use **Add to canvas** in a code cell header to reference the whole cell, source only, or output only from a Canvas/Infinite page, or create a new Infinite page. The canvas stores the Notebook source and cell ID rather than a content copy; re-running the source cell lets the reference resolve the latest result. Open and focus the source cell with **↗** on the reference or **Open source cell** in the Inspector. A reference remains visible with a diagnostic if its source file, page, or cell is missing, and can be refreshed after the source is restored. Use **▶** on a reference to run the source cell and persist its result without leaving the canvas. Expand **Outline** on the Notebook left rail to navigate all headings; type `#` for quick headings or `/` for commands including tables, formulas, and runnable code. In a Notebook, press **Ctrl/Cmd+Shift+Enter** to run all cells.

Notebook outputs are cached in the local Hcanvas profile for `.hnb.md` files, and stored in the native page for Notebook pages. HTML export embeds the visible output (including image assets) so it can be opened outside Hcanvas. Jupyter `.ipynb` files are not imported or exported.

If another window, the CLI or an Agent deletes an open page, file or document, Hcanvas removes the affected tabs, falls back to a remaining page/document, and stops kernels owned by the deleted page or file. A clean file tab deleted on disk closes within a few seconds; a dirty editor tab stays open so you can save a copy. Deleting the last document leaves the workspace intentionally empty, and a server restart does not recreate the demo document. The top **Refresh** button flushes and remounts file/custom viewers, reloads the active canvas document, drops pages deleted elsewhere, and switches to the next document if the current one is gone. Right-click any open tab to close it, close all tabs, or close every other tab. Page images stay decoded in memory when switching between pages, so returning to a page does not reload them. Deleting a document writes a durable marker under `deleted/` and then unlinks its JSON file directly instead of renaming it first, so a cloud-sync client sees a real removal. If the provider restores the old JSON, the marker keeps the document hidden and prevents reads, saves and patches through Hcanvas. A sync provider can still retain its own cloud copy, so when Hcanvas detects a known sync folder (WPS Cloud, OneDrive, Dropbox, iCloud Drive, …), the delete confirmation explains how to remove the cloud copy as well.

## What's new in 0.1.34 — Component libraries, AI drafts and website preview

- **Reusable component libraries** — project and user libraries keep component versions, live previews and parameter trials; inserted instances expose bound parameters in the Inspector.
- **Hadamard AI component drafts** — generate validated packs or SVG drafts, preview and trial them, then explicitly save or insert; revised drafts become a new patch version.
- **Website preview from the GUI** — export and serve a read-only document from **Export → Website preview…**, with local/LAN access, optional passwords, link copying, snapshot updates and stop controls in both browser and desktop builds.
- **CLI and workspace controls** — `hcanvas open` activates pages, Settings or the desktop app, while `hcanvas settings get/set` manages supported preferences; global and project Skills guides are now separate.
- **Review and Git polish** — decided proposals collapse by default, and a guarded Git repository deletion flow removes only local metadata after exact confirmation while preserving project files.

## What's new in 0.1.33 — Component packs, SVG components, folders, Skills editing and static sites

- **SVG and composite components** — a dedicated SVG button in the vertical tool rail opens built-in or custom SVG components; the right **Components** tab supports search, select, duplicate, rename, export and delete.
- **Offline component packs** — atomic SVG, transparent frame groups, multi-selection synthesis and whole-folder export are supported. `.hcanvas-pack` keeps parameters, preview, license, structure and folder hierarchy; import remaps IDs and restores classification.
- **Skills rich text and file management** — `SKILL.md` switches between rich text and source, keeps YAML frontmatter, saves in-app and can be deleted from the context menu.
- **Static sites** — read-only static site export in single-file or directory form, detached services and optional password access protection.
- **UI and reliability** — editor theme synchronization with a neutral palette, insert-menu overlap fix, stale presence cursor cleanup, scrollable right-panel tabs and component-folder/Agent JSON-output compatibility fixes.

## What's new in 0.1.32 — Skills/Git polish, mini rail and smoother project opening

- **Skills search and files** — filter skills by name, description or scope with clear/no-results states and per-group counts; skill cards keep full names and icon Files buttons; the read-only skill file browser now has a file filter that preserves parent folders, match counts and loading indicators.
- **Git polish** — shared SVG icons across the Git state card, Changes groups, bulk actions, commit composer and inspector; history rows show author avatars, and commit actions keep View changes, Compare to worktree and Copy SHA close at hand.
- **Mini rail sidebar** — collapsing the left sidebar leaves a compact icon rail for all seven sections, with count badges, an expand button, Ctrl+B tooltip hints and a smooth width transition.
- **Project opening** — project windows show a branded boot splash until the first workspace render, rather than flashing an empty workspace. Reveal in folder resolves the real file root and reports missing paths; PDF Fit width gives visible feedback.

## What's new in 0.1.31 — Git workspace, skill files, and a clearer history

- **Git in Hcanvas** — the new **Git** sidebar and top-bar branch chip bring file-level staging, commit/amend, ignore/discard, branch create/switch/rename/delete, merge with conflict Continue/Abort, revert, restore file, compare any refs or the working tree, and fetch/pull/push through the system Git CLI. Diffs support unified/side-by-side modes, Hcanvas document semantic diffs with a Raw JSON toggle, rendered Notebook previews, image before/after comparison and large-diff truncation. `hcanvas git` exposes the same operations with audit records; Hcanvas never auto-commits.
- **Select and inspect commits** — History draws a connected commit graph across local/remote branches and tags. Click a commit to see its message, refs, author and parents, then use **View changes**, **Compare to worktree** or **Copy SHA**; arrow keys move the selection, Enter or double-click opens the diff. The branch pill opens branch management, and Compare starts from the selected commit.
- **Every skill's files** — each skill in the Skills panel has a **View files** button opening a read-only browser for the entire skill directory: SKILL.md is selected first, and the tree includes nested folders, hidden files, scripts, references and assets with text views, inline image previews and binary metadata.
- **Verification** — the repository adds the project-local `verify-hcanvas` skill for isolated launch, doctor and an evidence-capturing Git Changes drive.

## What's new in 0.1.30 — Agent Skill, desktop-bundled CLI, and remote browser UI

- **Portable Agent Skill** — `hcanvas skill install` writes the Hcanvas skill to `~/.agents/skills/hcanvas` (also `--project` or `--dest` for other roots); the skill is bundled in the npm package and desktop build. The new **Skills** sidebar and dedicated **Skills guide** list installed global/project skills with invocation details and usage coverage.
- **Desktop-bundled CLI and skill (Windows)** — the Setup installer and updates provision `hcanvas`, `hadamard-canvas` and `hcanvas-desktop` shims on the user PATH ahead of any npm CLI, sync the global skill, and show a one-time notice on the first switch. Portable builds stay untouched; uninstall removes the wrappers/PATH entry but keeps the skill. `hcanvas --version` prints the canonical version.
- **Headless server and remote browser UI** — `hcanvas serve` reports reachable `urls` plus tokenized `accessUrls`, supports `--open`, and requires the access URL (then sets an HttpOnly cookie) whenever the server is exposed beyond loopback or through a reverse-proxy Host. `--host 0.0.0.0` keeps a loopback URL for CLI/daemon use. Browser mode adds a clipboard fallback for plain HTTP, Project Hub server-command guidance and server path copy.
- **One CLI for npm and desktop** — the npm CLI remains the headless/CI, macOS/Linux and no-desktop channel with the same commands and version as the desktop-bundled CLI.

## What's new in 0.1.29 — Illustrated guides, background jobs and reliable caching

- **Illustrated guides** — new Chinese and English tutorials use real screenshots to explain projects, rich Markdown, selection annotations, Notebooks, background jobs and file tabs.
- **Stronger document workflows** — add selection notes/todos, scheduled background jobs, enhanced tables, reusable templates and persistent wrapping across CSV, Markdown and Notebook surfaces.
- **More reliable caching** — external file, Notebook and canvas changes are revalidated in the background and refresh clean pages; unchanged pages retain their DOM, scroll position and canvas camera. Background conflicts, dirty viewers and rapid HTML-edit switches are protected explicitly.
- **Behavior-preserving simplification** — shared input dialogs, rich-block creation/commit recovery, viewer remounting, canvas view-state and queued job updates remove duplicated implementations.
- **Video acceptance and privacy** — nine real-operation MP4 videos cover the major feature families and pass both assertions and decode checks; tutorial screenshots and their generator hide local workspace paths.

## What's new in 0.1.28 — Project home, safe deletion and tab cache

- **Projects as the home page** — the desktop app opens directly on the project page when launched without `--project` or `--workspace`; project cards still open in a new window. Explicit flags continue to open the requested canvas directly.
- **Delete projects** — project cards have a delete action. You must type the full project name to confirm; confirming closes that project's window/server, permanently deletes every file in the project folder (canvas data, history and ordinary files) and removes it from the list. If deletion fails, the registry entry is kept and the error is shown.
- **Revision diffs in tabs** — the history list stays in the right sidebar. Clicking a revision opens a workspace tab with the read-only preview, This edit / Vs current comparison and restore action instead of squeezing the diff into the sidebar.
- **Three-hour tab cache** — switching tabs does not refetch documents or remount PDF, file and Notebook viewers. Scroll positions, PDF state, editor state and canvas zoom/pan are preserved. Returning to an inactive tab checks versions and preserves view state where possible; changed clean content refreshes, while dirty files and Notebooks are never discarded by cache expiry or external deletion. Top-bar Refresh still reloads the current file or viewer immediately.
- **Finer wheel zoom** — each mouse-wheel notch makes a much smaller pointer-anchored zoom change and the canvas eases toward the target instead of jumping in one step. Trackpad / Ctrl/Cmd-wheel pinch uses the same eased path with a separately tuned step size.


## What's new in 0.1.27 — Hadamard interoperability

- **No built-in Hcanvas Agent** — the top-bar **Agent ↗**, selection **Agent ↗**, Notebook Agent action and Library Agent actions now open the standalone Hadamard desktop app. Hcanvas's Agent panel, Agent window, Provider settings and `/agent` entry are removed.
- **Automatic discovery** — the two apps connect through local peer manifests under `~/.hadamard/integration/peers`; there is no pairing code or confirmation. Windows detects the installed executable and the `hadamard://` protocol first.
- **Install prompt** — if Hadamard is missing, Hcanvas shows a download prompt; if it is installed, Hcanvas launches it or focuses the existing window.
- **Hcanvas tools in Hadamard** — once connected, the Hadamard agent automatically receives `hcanvas_context`, `hcanvas_list`, `hcanvas_read`, `hcanvas_search`, `hcanvas_apply`, `hcanvas_notebook_read` , `hcanvas_notebook_apply` and `hcanvas_annotations`. Writes use revisions/page tokens and are recorded by Hcanvas audit with actor `hadamard-agent`.
- **Context handoff** — the active page, selected blocks/cells and Library prompts are published to Hcanvas's local integration context, which Hadamard's `hcanvas_context` tool reads directly.
- **CLI and audit stay** — the `hcanvas agent tree/run` Worker Bridge, operation audit, revision history and Advanced Code remain. The managed Agent backend is kept only for CLI/API compatibility and is no longer exposed in the desktop UI.

The 0.1.26 Agent panel/window/Provider work was transitional and is superseded by 0.1.27's Hadamard integration.

## Keep exploring

- [Hcanvas reference](./hadamard-canvas.md) — page types, blocks, CLI protocol, plugins and storage
- [Extension authoring](./hcanvas-extensions.md) — npm package layout, version rules, trust and publishing
- [Hcanvas on npm](https://www.npmjs.com/package/hadamard-canvas)
- [Hadamard Harness](./hadamard-harness.md) — the standalone minimal agent product and the complete agent runtime
