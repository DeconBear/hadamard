---
title: Hcanvas Quickstart
description: Go from download to a local-first, agent-ready canvas in minutes.
---

<div class="hc-hero">
  <div class="hc-kicker">Hadamard Canvas · v0.1.24</div>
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

The desktop installers include the Electron app only. Install the CLI separately when you want terminal or agent commands.

### CLI and agent commands

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace ~/.hcanvas
~~~

Node.js 22.13+ or Node.js 24 is required. The interactive UI runs in the Electron desktop window:

~~~bash
hcanvas desktop --workspace ~/.hcanvas  # Electron desktop window
~~~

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

Need a stable target? Open the page Inspector and copy the **document CLI command** or **page CLI command**, or right-click a page (or multi-select pages/canvases) in the sidebar for the same actions. Right-clicking a Notebook cell also copies a cell-scoped `hcanvas agent tree --target ...` context command. Document/page commands include `--workspace` and avoid a Target JSON blob; the cell context command carries only that cell's target payload.

Agent proposals are reviewed in **Proposals**: each card summarizes the operations, **Preview** shows before/after page and Notebook-cell changes, and feedback stays attached to the proposal for the agent to read (`hcanvas proposal list`, `hcanvas proposal feedback`). Use **Notes** to leave whole-document or page-scoped annotations for the agent; open annotations are included in `hcanvas context` and can be managed with `hcanvas annotations`.

<div class="hc-note"><strong>Installing with an agent?</strong> Point it at the <a href="https://github.com/DeconBear/hadamard#quick-start-with-ai-agents">Quick start with AI Agents</a> section in the README. The desktop and CLI are separate installs: the desktop installer provides the GUI, while <code>npm install -g hadamard-canvas</code> provides the CLI and launcher.</div>

## Built-in Agent tasks and operation audit

Open **Agent ↗** in the top bar to use the managed Hcanvas Agent instead of starting an external CLI. Choose **Current page**, **Current document**, **Workspace**, or a selection when one is active. Workspace scope enables cross-document search on demand; it does not inject every document into the prompt. Write modes are **Read only**, **Ask before write**, and **Allow edits in scope**.

Tasks have persistent Session/Task/Run records. The Agent panel provides a task list, run dividers, streamed replies, collapsible reasoning, tool cards, token/cost usage and a model picker; **Enter** sends and **Shift+Enter** inserts a newline. Approval cards show the operation summary and a visual before/after diff for pages, blocks and Notebook cells. Preview uses Dry Run and does not change the document; review history can open the changed document before Accept. Writes use the current document revision plus page-content tokens or `.hnb.md` file hashes. If Electron restarts while approval is pending, the same approval can be resumed without replaying the write. Selection **Agent ↗** opens a natural-language draft; **Code** remains the separate advanced Worker/JavaScript path. Library Agent actions start the same managed tasks in this panel.

Configure the built-in provider in **Project Hub → Settings → Agent Provider**. Presets cover DeepSeek, Kimi/Moonshot, GLM/Zhipu, MiniMax, Qwen/DashScope, Xiaomi MiMo and StepFun, plus custom OpenAI-compatible endpoints. Select a preset, enter its API key and choose **Save & load models** to fetch model IDs and select a recommended model automatically; no model ID typing is required. A failed fetch shows the real error, and **Save manually** accepts an explicit model ID as a fallback. Credentials are isolated by provider and endpoint and encrypted in the local profile. Settings JSON and API responses expose only a SecretRef and `hasApiKey`, never the plaintext key. New runs use the new configuration while existing runs keep their AgentSpec. Legacy `HCANVAS_LLM_*`, workspace `agent.json`, Hadamard and OpenAI configuration remains supported. No external Agent runtime is required.

On desktop, Agent opens in an independent movable, resizable, always-on-top window and restores its bounds. The window boots only the lightweight Agent shell, not the canvas editor, file browser, plugins or document event stream. Selections, Library tasks and task-list entries from the main window are handed to the open Agent window; reopening restores the most recent managed task. The browser fallback uses the same floating panel. The model picker lists the active Provider's models and can switch models before a new run.

Managed task diagnostics are also available from the CLI:

~~~bash
hcanvas agent tasks list --limit 20
hcanvas agent task show <taskId> --events --after-seq 0 --limit 100
hcanvas agent task cancel <taskId>
~~~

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

## Settings

Open **Project Hub → Settings** in the desktop app. The dialog stores preferences in `hcanvas-settings.json` under the Hcanvas config directory.

- **Runtimes**: optional absolute paths for Python, GNU Octave and the C++ compiler (`g++`/`clang++`). Empty means auto-detect from `PATH` (Windows Octave also checks the uninstall registry). Use **Test** to verify a path and **Auto-detect all** to probe the machine. Changes apply to new kernel sessions; running sessions keep their current interpreter.
- **General**: interface language (English/中文) and the data location. Changing the data location still requires a desktop restart.
- **Appearance**: interface style — **Warm paper**, **Porcelain**, **Sage** or **Midnight**; the choice is applied and saved immediately.
- **Notebook**: default kernel for new Notebook pages and the local output-cache budget for `.hnb.md` files; clear cached outputs from the same panel.
- **Updates**: check for updates now, auto-check on startup, auto-download, and the stable/preview channel. Stable checks read the site manifest at `https://www.deconbear.cn/hcanvas/latest.json` first, fall back to GitHub Releases if the site is unavailable, and also check GitHub once when the site still advertises the running version (catching a stale manifest); **Download page** opens the site. Automatic install is available in packaged desktop builds. Auto-download uses a site-owned `feedBase` when the manifest declares one, otherwise it derives the feed from the manifest's download URLs. The current page links to GitHub release assets, so host the matching `latest.yml` and installers on the site (optionally declaring `feedBase`) to serve automatic updates entirely from the site. CLI users update through their installer or npm.

`hcanvas doctor` reads the same runtime settings and reports whether each runtime came from a configured path or auto-detection.
## Notebooks

Create a Notebook page from **Pages**, or open a `.hnb.md` file from **Files**. Markdown is edited directly in the continuous document; select text and use **Ctrl/Cmd+B** / **Ctrl/Cmd+I** for bold / italic. Typing or pasting `**bold**` / `*italic*` converts to rich text when the cell loses focus. Agent-authored prose can be plain Markdown or a fenced Markdown block; both render as Markdown. Display formulas (`$$…$$` and the slash **Formula** command) are centered and use KaTeX HTML rendering, so matrix and stretchy-delimiter parentheses match their content. SVG, HTML and Canvas Figures have a visible Delete control; right-clicking a Figure or a Notebook cell also offers delete, and selected Figures support Delete/Backspace. Code cells run through enabled kernel extensions. The Python kernel uses the Agg matplotlib backend, so `plt.show()` completes and captured figures appear as cell output. Matplotlib labels use installed CJK font fallbacks (for example Microsoft YaHei, SimHei or Noto Sans CJK) when available. Kernel processes stay warm for 5 minutes after their last execution, then release automatically; outputs and variables are persisted for the next run. Kernel completion opens while typing or with **Ctrl+Space**; press **Tab** to accept the selected completion. Variables keep separate **initial** and **current** values: Initialize/Run all applies initial values, while normal runs publish current values. Shared variables flow across Python, C++ and GNU Octave kernels.

Use **Add to canvas** in a code cell header to reference the whole cell, source only, or output only from a Canvas/Infinite page, or create a new Infinite page. The canvas stores the Notebook source and cell ID rather than a content copy; re-running the source cell lets the reference resolve the latest result. Open and focus the source cell with **↗** on the reference or **Open source cell** in the Inspector. A reference remains visible with a diagnostic if its source file, page, or cell is missing, and can be refreshed after the source is restored. Use **▶** on a reference to run the source cell and persist its result without leaving the canvas. Expand **Outline** on the Notebook left rail to navigate all headings; type `#` for quick headings or `/` for commands including tables, formulas, and runnable code. In a Notebook, press **Ctrl/Cmd+Shift+Enter** to run all cells.

Notebook outputs are cached in the local Hcanvas profile for `.hnb.md` files, and stored in the native page for Notebook pages. HTML export embeds the visible output (including image assets) so it can be opened outside Hcanvas. Jupyter `.ipynb` files are not imported or exported.

If another window, the CLI or an Agent deletes an open page, file or document, Hcanvas removes the affected tabs, falls back to a remaining page/document, and stops kernels owned by the deleted page or file. A clean file tab deleted on disk closes within a few seconds; a dirty editor tab stays open so you can save a copy. Deleting the last document leaves the workspace intentionally empty, and a server restart does not recreate the demo document. The top **Refresh** button flushes and remounts file/custom viewers, reloads the active canvas document, drops pages deleted elsewhere, and switches to the next document if the current one is gone. Right-click any open tab to close it, close all tabs, or close every other tab. Page images stay decoded in memory when switching between pages, so returning to a page does not reload them. Deleting a document writes a durable marker under `deleted/` and then unlinks its JSON file directly instead of renaming it first, so a cloud-sync client sees a real removal. If the provider restores the old JSON, the marker keeps the document hidden and prevents reads, saves and patches through Hcanvas. A sync provider can still retain its own cloud copy, so when Hcanvas detects a known sync folder (WPS Cloud, OneDrive, Dropbox, iCloud Drive, …), the delete confirmation explains how to remove the cloud copy as well.

## What's new in 0.1.26

- **One Agent chat surface** — Hcanvas Agent and Harness share the composer, tool cards, run dividers and theme; Enter sends, Shift+Enter inserts a newline, streamed text is aggregated, reasoning is collapsible, tool cards update in place, and the task list, run history and token/cost usage are visible.
- **Approval diffs** — approval cards show the operation summary and a before/after view for pages, blocks and Notebook cells. Preview remains a non-mutating Dry Run. Review history can open the changed document before Accept.
- **Lightweight Agent window** — desktop Agent now opens the dedicated `/agent` entry instead of booting the canvas editor, file browser, plugins or document event stream. Canvas selections, Library tasks and task-list entries hand off to the open window.
- **Task and Provider correctness** — a missing Provider or failed model resolution can no longer leave a permanent orphan `running` run. Review is based on the current run and covers `notebook_apply`; Agent state moves to an independent `agent.sqlite`.
- **DeepSeek / reasoning Providers** — Hcanvas OpenAI-compatible providers explicitly enable reasoning replay, so DeepSeek Flash and similar reasoning models can complete a multi-turn "read → tool result → answer" loop.
- **Chinese UI and verification** — Agent strings are translated, and Hcanvas browser E2E, Agent panel/window/desktop-recovery E2E plus Harness browser and desktop E2E pass.

This release builds on 0.1.25's concurrent-editing and Harness recovery work, focusing on Hcanvas Agent usability and state consistency.

## Keep exploring

- [Hcanvas reference](./hadamard-canvas.md) — page types, blocks, CLI protocol, plugins and storage
- [Extension authoring](./hcanvas-extensions.md) — npm package layout, version rules, trust and publishing
- [Hcanvas on npm](https://www.npmjs.com/package/hadamard-canvas)
- [Hadamard Harness](./hadamard-harness.md) — the standalone minimal agent product and the complete agent runtime
