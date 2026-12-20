# Hadamard Canvas

AI-native visual canvas and document workspace. Build presentations, documents, diagrams, and Markdown pages, then let AI agents read and modify them through a JSON-first CLI.

## Install

```bash
npm install -g hadamard-canvas
```

## Quick Start

```bash
# Launch the Electron desktop window
hcanvas desktop --workspace ~/my-canvas
```

The desktop app is the supported interactive UI. The local API used by the window and agent integrations is internal.

## Page Types

| Type | Description |
|------|-------------|
| **HTML** | Full HTML documents with rich text editing and CSS control |
| **Canvas** | Fixed-size slides mixing text, shapes, images, code blocks |
| **Infinite** | Boundless canvas for diagrams, mind maps, workflows |
| **Markdown** | A4 documents with live rich-text editing, LaTeX math, tables |

## CLI for AI Agents

```bash
# Read the current document outline
hcanvas read --format outline

# Apply changes
hcanvas apply --ops-file changes.json --base-revision 5 --actor my-agent

# Export as image (for visual verification)
hcanvas export --format png --page page_001 --out preview.png

# Export as PDF, PPTX, DOCX, HTML
hcanvas export --format pptx --out deck.pptx
```

No MCP or browser automation required. Just HTTP + JSON.

Install the portable **Hcanvas Agent Skill** so coding agents know this CLI workflow:

```bash
hcanvas skill install     # writes ~/.agents/skills/hcanvas/SKILL.md
```

Agents that scan `.agents/skills` discover it automatically. Use `--project <dir>` for a project-level copy, or `--dest <dir>` for another skills root.

### Desktop-bundled CLI (Windows)

The Windows Hcanvas desktop installer also provisions the same bundled `hcanvas` CLI (using Electron's built-in Node) and syncs the Hcanvas Agent Skill to `~/.agents/skills/hcanvas`, updating both with Hcanvas updates. The desktop-bundled CLI takes priority over an npm-installed CLI and shows a one-time notice on the first switch. On macOS/Linux and for headless/CI use, npm remains the CLI channel; both ship the same CLI code and version.

### CLI without the desktop app

`hcanvas serve --workspace <dir> --port 4319` starts a headless server and serves the browser UI without Electron. Add `--open` for the local browser; the JSON startup line includes `url`, `token`, `urls`, `accessUrls` and `requiresUiToken`. For remote use, either tunnel the default loopback port (`ssh -N -L 4319:127.0.0.1:4319 user@host`) or bind `--host 0.0.0.0` and open an `accessUrls` entry containing `?token=...`; the remote UI requires that token (then sets an HttpOnly cookie). Anyone with the access URL can edit the workspace, so use TLS/authenticated proxy or SSH on untrusted networks. `workspace init`, `skill install`, `doctor`, `guide`, `schema`, `extension ...`, `template list`, `audit local` and `--version` also work offline. `hcanvas desktop` is the only command that needs Electron (the optional dependency).

## Skills panel and the Skills guide

The **Skills** tab lists installed skills from global `~/.agents/skills` and the current project's `.agents/skills` only. Open the dedicated Notebook-format **Skills guide** to maintain each skill's purpose, trigger mode (model-invoked or manual-only), usage example, dependencies and known source. Its Inspector exposes one **Copy Skills CLI** command: `hcanvas skills guide --workspace <workspace>` returns the guide summary, coverage, current skill metadata and maintenance instructions. `hcanvas skills list` returns a fresh scan. Each skill also has a **View files** browser for its SKILL.md and the complete directory tree — nested folders, hidden files, scripts, references and assets — with text, image preview and binary metadata views.

## Git changes, branches and version diffs

When the project is inside a Git worktree, the Hcanvas UI adds a **Git** sidebar and a top-bar branch chip. Use the same panel in the desktop window or in a browser through `hcanvas serve`: stage files, commit, amend, ignore, create/switch/rename/delete branches, merge (with in-editor conflict resolution and Continue/Abort), compare any two refs or commits, revert, restore a file to an old version, and fetch/pull/push with your system Git credentials. Hcanvas document JSON gets a semantic page/block diff (with Raw JSON toggle); `.hnb.md` adds a rendered preview; images compare before/after. Hcanvas never auto-commits and never force-pushes. The same operations are available deliberately via `hcanvas git --help`.

## Notebooks

Create a **Notebook page** in the app, or open a `.hnb.md` file from **Files**. Markdown is edited directly in the document, code cells run through enabled kernel extensions, and variables keep separate initial/current values. Bundled Python, C++ and GNU Octave kernel extensions are included; install the matching language runtime on PATH and trust the workspace before running process kernels. Jupyter `.ipynb` files are not imported or exported.

Use **Add to canvas** on a code cell to place a live source/output reference on a Canvas or Infinite page. References retain the source Notebook and cell ID, resolve the latest output after a run, and can open and focus the source cell. They remain diagnostic placeholders if the source is missing; no output copy is stored in the canvas block. Use **▶** on a reference to run the source without leaving the canvas, or **Ctrl/Cmd+Shift+Enter** in a Notebook to run all cells. Notebook also provides a collapsible heading outline, `#` shortcuts, and `/` commands shared with Markdown pages.

## Project search and reusable Library

Use **Ctrl/Cmd+K** or the search icon to find documents, pages, canvas blocks, native Notebook cells, `.hnb.md` files and Figure captions across the current project. **Copy link** creates a stable Markdown `hc://` reference; **References** shows backlinks, and results open the exact target.

Open **Library** to save and reuse page templates (including Notebook pages), project-persisted canvas components and reusable Agent actions. Components are stored in `.hcanvas/library.json` and legacy local components are migrated automatically. The **Projects** hub adds favorites, recent-opened ordering, filters, project search and last-opened timestamps.

## Extensions

Manage extensions in the app or from the CLI. User-scope extensions live under your Hcanvas data root; project-scope extensions live in `.hcanvas/extensions/`. NPM installation verifies the tarball integrity and never runs package lifecycle scripts.

```bash
hcanvas extension list
hcanvas extension install @hcanvas/kernel-python@0.1.0 --user
hcanvas extension install --folder ./my-extension --project
hcanvas extension install --tarball ./my-extension.tgz --project
hcanvas extension uninstall <extension-id> --user
hcanvas doctor
```

## Key Features

- **Direct editing** - click text to edit, right-click for source
- **Notebooks** - Markdown-first `.hnb.md` and native Notebook pages with Python/C++/Octave kernels
- **Extensions** - folder or integrity-verified npm packages, with explicit trust and a doctor command
- **Auto-save** - changes save automatically with revision history
- **LaTeX math** - inline and display formulas with live preview
- **Presentation mode** - present Markdown, HTML, and canvas pages
- **Export** - PNG, PDF, PPTX (visual + editable), DOCX, HTML
- **Plugin system** - declarative HTML templates, no JS execution
- **Multi-agent** - session-based presence and conflict resolution
- **Revision history** - 120 snapshots per document, restore anytime
- **Bundled fonts** - Inter, Source Serif 4, JetBrains Mono

## Desktop App

```bash
npm install -g hadamard-canvas electron
hcanvas desktop --workspace ~/my-canvas
```

## Data Location

Default workspace: `~/.hcanvas/`

Change this from the Projects page or via `--workspace <dir>`.

## Known limitations

- Jupyter `.ipynb` files are not imported or exported; use the Hcanvas Markdown-first `.hnb.md` format or native Notebook pages.
- Python, C++ and GNU Octave kernels require the matching language runtime on `PATH`; Hcanvas does not bundle system runtimes. Bundled kernel extensions are included in the app.
- `@hcanvas/*` kernel packages on npm are a Preview channel; the stable path is the bundled kernels.
- `.hnb.md` output caches live in the local Hcanvas profile, so the Markdown file alone does not carry outputs across devices. Use HTML export to share the current visible outputs.
- Process-backed extensions require an explicit workspace trust and extension trust decision; Restricted Mode keeps them disabled.

## Documentation

- [Full Guide (English)](https://github.com/DeconBear/hadamard/blob/main/docs/en/hadamard-canvas.md)
- [Full Guide (Chinese)](https://github.com/DeconBear/hadamard/blob/main/docs/zh/hadamard-canvas.md)
- [Agent CLI Reference](https://github.com/DeconBear/hadamard/blob/main/docs/en/hadamard-canvas.md#agent-protocol-cli-first)

## License

MIT
