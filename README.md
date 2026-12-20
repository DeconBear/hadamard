# Hadamard Harness & Canvas

[![CI](https://github.com/DeconBear/hadamard/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DeconBear/hadamard/actions/workflows/ci.yml)
[![Publish npm Package](https://github.com/DeconBear/hadamard/actions/workflows/publish-npm.yml/badge.svg?branch=main)](https://github.com/DeconBear/hadamard/actions/workflows/publish-npm.yml)
[![npm version](https://img.shields.io/npm/v/hadamard-canvas)](https://www.npmjs.com/package/hadamard-canvas)
[![Hcanvas](https://img.shields.io/badge/hcanvas-0.1.30-6d5bd0)](https://github.com/DeconBear/hadamard/releases)
[![Docs](https://img.shields.io/badge/docs-github%20pages-0f766e)](https://deconbear.github.io/hadamard/)

[English](./README.md) | [Chinese](./README-zh.md)

**Hadamard Canvas (Hcanvas)** is a local-first, AI-native canvas for engineering and research work. It is the standalone canvas product in the Hadamard repository: one document model for humans and agents, a desktop app, and a small CLI/HTTP surface that agents can read and patch directly.

Hadamard is a family of tools built around LLM harnesses: **Hadamard Harness** provides an independent minimal single-agent product plus the complete agent runtime, workflows and bridges, while **Hadamard Canvas** is the standalone visual workspace. Other complementary tools can sit alongside them. Install and development notes for the harness have moved to [docs/en/hadamard-harness.md](./docs/en/hadamard-harness.md).

<p align="center">
  <img src="./docs/assets/screenshots/hcanvas-canvas.png" alt="Hadamard Canvas — Canvas page with Markdown, HTML, code and shape blocks, page inspector, and agent plugin surfaces" width="100%">
</p>
<p align="center"><em>Hcanvas: a local document where people and agents edit the same pages, blocks and HTML.</em></p>

## Why Hcanvas

Most visual tools end up either human-only or agent-only. Hcanvas keeps a single local document model:

- **Humans** get direct manipulation, real typography, HTML/CSS, shapes, images, presentation, auto layout and smart connectors.
- **Agents** get a JSON-first CLI/HTTP protocol with stable IDs, patches, revisions and execution proposals.
- **Both** work on the same pages without exporting to a second format.

Hcanvas runs as its own app and keeps its own version (0.1.30) and release tags (hcanvas-v*). It connects automatically to the standalone Hadamard desktop app for the agent; Hcanvas no longer ships a built-in Agent UI.

## Quick start with AI Agents

If a user asks you to install or configure Hcanvas, use this checklist. Do not skip the Hcanvas Agent Skill: it teaches future agent sessions how to use the CLI. The npm path installs both the CLI and the optional Electron desktop launcher.

Copy this prompt into your agent:

~~~text
Set up Hadamard Canvas for me. Read the "Quick start with AI Agents" section at https://github.com/DeconBear/hadamard#quick-start-with-ai-agents, detect my OS, install Node.js 22.13+ if needed, install the CLI, run `hcanvas skill install`, verify both, and report the result. Ask before installing system packages or changing my PATH.
~~~

1. Check `node --version` is >=22.13.0; Node 24 is also supported.
2. Install the CLI with `npm install -g hadamard-canvas`.
3. Install the Hcanvas Agent Skill with `hcanvas skill install`. It writes `~/.agents/skills/hcanvas/SKILL.md`, so agents that scan the `.agents/skills` convention can discover the Hcanvas CLI workflow on future sessions. Use `--project <dir>` for a project copy in `.agents/skills/hcanvas`, or `--dest <dir>` for a different skills root (for example `~/.claude/skills/hcanvas` for Claude Code).
4. Verify `hcanvas --help` and `hcanvas guide` work, then launch `hcanvas desktop --workspace <dir>`.
5. Use a writable workspace (default `~/.hcanvas`) and do not delete existing documents.
6. Report Node/npm and `hadamard-canvas` versions, the installed skill path, workspace path and launch mode.

The Hcanvas skill teaches the CLI contract: start from `hcanvas context --json`, read before writing, use `--base-revision` and `--dry-run`, prefer `compose` for new pages, and verify with `lint`. Reopen or start a new agent session after installing it so the skill catalog refreshes.

The Page Inspector also exposes **Canvas ID** and **Page ID** with copy buttons; right-click a page for copy actions. Give those IDs to your agent when it should target a specific canvas or page.

On **Windows**, the Hcanvas desktop installer also provisions the bundled `hcanvas` CLI and the Hcanvas Agent Skill automatically. The desktop-bundled CLI takes priority over an npm-installed CLI and shows a one-time notice on the first switch. The npm path above remains recommended for headless/CI use and for macOS/Linux. Both channels ship the same CLI code and version.

## Highlights

### Git changes, branches and version diffs

- A **Git** sidebar for any project inside a Git worktree: file-level stage/unstage, discard, ignore, commit/amend, branch create/switch/rename/delete, merge with conflict Continue/Abort, revert, and restore a file from an old commit.
- A commit graph for local/remote branches and tags, first-parent commit diffs, arbitrary ref comparison, side-by-side diff toggle, and **Hcanvas-aware semantic diffs** for document JSON plus rendered Notebook previews.
- fetch/pull/push use your system Git credentials and never force push. Hcanvas stores no tokens, never auto-commits, and exposes the same operations through `hcanvas git ...`.

### Pages that fit the work

- **HTML pages** rendered in a sandbox, editable in place or in a source editor; SVG text labels use a compact floating editor.
- **Canvas pages** with a fixed-size slide/page surface.
- **Infinite pages** with unbounded coordinates and pan/zoom.
- **Markdown document pages** for long-form notes, papers and reports.
- Drag-to-reorder page deck, page thumbnails and page masters.

### A real content toolbox

- HTML, text, Markdown, code, images, LaTeX/MathML formulas and 66 PPT-style shapes.
- Curve, arrow, freehand, frame and connector tools with native points and bindings.
- Markdown rich editing, formula editing and source mode.
- Live inline color picker with saturation/hue controls and screen eyedropper.
- Bundled **Inter**, **Source Serif 4** and **JetBrains Mono**, plus system font choices.
- Built-in **Slider** component, declarative plugin blocks and an in-app **Plugin Studio** for editing and validating manifests; page-template plugins.
- Trackpad navigation: two-finger pan, pinch zoom and Shift+wheel horizontal pan.
- Inline KaTeX in HTML text and SVG diagram labels, with click-to-edit LaTeX source.

### Agent-native by design

- A CLI-first protocol for reading, patching and reviewing documents.
- Compact `read --format layout`, `lint` checks, high-level `compose` scenes and machine-readable schemas for agents.
- Brief context/search, compact idempotent writes, compose templates, auto-fit text, arrow routing and local image upload.
- Stable data-hc-id targets for HTML and block-level IDs for canvas content.
- Copyable **Canvas ID** and **Page ID** in the page Inspector and page context menu.
- Live agent presence and cursor tracking.
- Proposals that can be reviewed before applying.
- Bounded revision history with restore and diff.

### Built for delivery

- HTML, PDF, PNG, visual PPTX, editable PPTX and DOCX export.
- Full-screen presentation with speaker notes and a reading layout for documents.
- Local files, assets and project folders; no cloud account required.
- English and Chinese UI, switchable from the **Projects** page.
- Configurable global data location, kept outside the install directory.

## Run Hcanvas

### Desktop installers

Download the standalone Hcanvas build from [GitHub Releases](https://github.com/DeconBear/hadamard/releases) — look for the hcanvas-v0.1.30 release:

- **Windows:** Hadamard-Canvas-Setup-*.exe (installer) or Hadamard-Canvas-*-portable.exe
- **macOS:** Hadamard-Canvas-*.dmg or Hadamard-Canvas-*.zip (x64 and arm64)
- **Linux:** Hadamard-Canvas-*.AppImage or Hadamard-Canvas-*.deb (x64)

On **Windows**, the Setup installer also installs and updates the bundled `hcanvas` CLI and the Hcanvas Agent Skill. It prepends a wrapper directory to your user PATH, syncs `~/.agents/skills/hcanvas`, and refreshes both on every Hcanvas update, including auto-updates. If an npm-installed `hcanvas` already exists, the desktop-bundled CLI takes priority; the first switch shows a one-time notice. Uninstalling removes the wrapper/PATH entry and leaves the skill in place. The portable `.exe` remains self-contained and does not modify PATH.

On macOS and Linux the desktop installers currently include the Electron app only; use the npm CLI there.

### npm

Node.js 22.13+ or Node.js 24 is required when running Hcanvas from npm or source.

~~~bash
npm install -g hadamard-canvas
hcanvas desktop --workspace C:\Users\<you>\hcanvas
~~~

Or run it through npm without a global install:

~~~bash
npx hadamard-canvas desktop --workspace C:\Users\<you>\hcanvas
~~~

The `hadamard-canvas` package exposes the `hadamard-canvas`, `hcanvas` and `hcanvas-desktop` CLI entries. The supported interactive UI is the Electron desktop window; `hcanvas desktop` starts its local service and window.

### CLI without the desktop app

The npm CLI also works without installing the Hcanvas desktop app:

- `hcanvas serve --workspace <dir> --port 4319` starts the local Hcanvas server. Its JSON startup line includes `url` (local/CLI), `token`, `urls`, `accessUrls` (tokenized browser links) and `requiresUiToken`. Add `--open` to open a local browser.
- `hcanvas workspace init`, `hcanvas skill install`, `hcanvas doctor`, `hcanvas guide`, `hcanvas schema`, `hcanvas extension ...`, `hcanvas projects list`, `hcanvas template list`, `hcanvas audit local` and `hcanvas --version` work without a running service.
- Document commands (`read`, `apply`, `propose`, `compose`, `export`, `skills`, ...) need a running `hcanvas serve` or another local/remote Hcanvas server; pass `--url <url> --token <token>` to target an existing server.
- `hcanvas desktop` is the only command that needs Electron (the npm package's optional dependency).

**Remote access.** The server binds `127.0.0.1` by default. For a remote headless server, the recommended setup is an SSH tunnel — run `hcanvas serve --workspace /srv/hcanvas --port 4319` on the server, then `ssh -N -L 4319:127.0.0.1:4319 user@host` locally and open `http://127.0.0.1:4319/`. For direct LAN access, use `--host 0.0.0.0`: the output keeps a loopback `url` for CLI/daemon use and adds tokenized `accessUrls` for browsers. The browser UI requires the tokenized URL (or its HttpOnly cookie) whenever the server is bound beyond loopback or reached through a non-loopback Host header; anyone with an access URL can read and edit the workspace, so use SSH, TLS, or an authenticated reverse proxy on untrusted networks. In browser mode one server serves one workspace; the Projects hub shows the `hcanvas serve --project <dir>` command for another project, while data-root changes, updates and native folder reveal remain desktop-only.

### From source

~~~bash
npm install
npm run build
node bin/hcanvas-desktop.js --workspace ./hcanvas-demo
~~~

### Data and projects

By default Hcanvas stores documents under ~/.hcanvas. The **Projects** page can register project folders, open them in separate windows and change the global data location. On Windows, app settings live under:

~~~text
%APPDATA%\Hadamard Canvas\hcanvas-settings.json
~~~

Each project keeps its data in .hcanvas/ inside the project folder.

## Documentation

- Hcanvas full guide: [docs/en/hadamard-canvas.md](./docs/en/hadamard-canvas.md)
- Hcanvas 中文文档: [docs/zh/hadamard-canvas.md](./docs/zh/hadamard-canvas.md)
- Developer guide and repository map: [docs/developer/README.md](./docs/developer/README.md) · [docs/developer/repository-map.md](./docs/developer/repository-map.md)
- Hadamard harness installation and development: [docs/en/hadamard-harness.md](./docs/en/hadamard-harness.md) · [中文](./docs/zh/hadamard-harness.md)
- Docs site: https://deconbear.github.io/hadamard/
- Harness tutorial: [docs/en/README.md](./docs/en/README.md) · [docs/zh/README.md](./docs/zh/README.md)
- Security policy: [SECURITY.md](./SECURITY.md)

## Hadamard Harness

**Hadamard Harness** has two related surfaces:

- **Standalone minimal Harness** — an independent local-only single-agent product launched by `hadamard-harness`: a runtime workspace picker, configured model picker, six tools (Read/Glob/Grep/Edit/Write/Bash), AGENTS.md-only context, approvals, stop/cancel, durable Task/Run recovery, diff/checkpoints/verification review, and a minimal Electron/web UI. It deliberately excludes Team, Workflow, MCP, Skills, Memory, Bridge and subagents.
- **Complete Hadamard SDK and suites** — the same npm package still ships the full TypeScript runtime, TUI, desktop GUI, App Server, ACP, advanced modules and optional bridges for engineering and research.

Start the standalone product from the repository after `npm run build`:

```bash
npm run gui:harness
# or headless: npx hadamard-harness --web --workdir <dir>
```

The complete runtime and desktop suite remain exploratory — APIs and surfaces are still moving. Hcanvas is one of the tools in the same family; if you are looking for the full runtime layer, SDK, TUI or desktop suite, start here:

- [Hadamard harness: installation and development](./docs/en/hadamard-harness.md)
- [Hadamard harness 中文文档](./docs/zh/hadamard-harness.md)

## Contributing

Contributions are welcome. If you spot a bug or a documentation gap, please open an issue or submit a pull request.

Licensed under the [MIT License](./LICENSE).
