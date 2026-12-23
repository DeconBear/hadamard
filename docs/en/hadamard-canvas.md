# Hadamard Canvas (hcanvas)

New to Hcanvas? Start with the [Hcanvas Quickstart](./hcanvas.md).

Hadamard Canvas is a standalone, AI-native canvas application. It runs independently from the desktop GUI (`hadamard-gui`) and exposes one document model to humans and agents:

- **HTML pages** are rendered in a sandbox and can be edited directly in place (text, element styles) or through a full HTML/CSS source editor.
- **Canvas pages** mix HTML, text, Markdown, code, image, shape, native freehand, curve and arrow blocks. Use the **Curve (C)** tool to drag a smooth cubic Bezier; curves have tight selectable bounds (unlike full-page freehand strokes), editable stroke color/width/dash and move/resize handles. Selecting a curve exposes four native node handles (start, two Bezier controls, end); drag a handle to reshape the curve in place.
- **Agents** read and patch the same document through a small JSON-first CLI; no MCP or browser automation is required.

## Install

The standalone CLI and desktop launcher are published as the `hadamard-canvas` npm package. It exposes `hadamard-canvas`, `hcanvas` and `hcanvas-desktop` commands:

```bash
npm install -g hadamard-canvas
```

Desktop downloads are available from [GitHub Releases](https://github.com/DeconBear/hadamard/releases) for Windows (installer/portable), macOS (DMG/ZIP, x64 and arm64) and Linux (AppImage/DEB, x64). On Windows, the installer also provisions the bundled `hcanvas` CLI and the Hcanvas Agent Skill, and updates them with the desktop app; the desktop CLI takes priority over an npm-installed one with a one-time switch notice. On macOS/Linux (and for headless/CI use), install the npm package as the CLI channel.

## Run it

```bash
# Start the Electron desktop window
hcanvas desktop --workspace ~/.hcanvas

# Or without a global install
npx hadamard-canvas desktop --workspace ~/.hcanvas
```

In this repository, build and run from source:

```bash
npm run build:hcanvas  # compiles the independent Hcanvas service/CLI and bundles the UI
node bin/hcanvas-desktop.js --workspace plan/hcanvas-demo
```

### Standalone desktop app

Hadamard Canvas runs as its own Electron desktop window:

```bash
npm install -g hadamard-canvas
hcanvas desktop --workspace <dir> [--port 4319]
# or: npx hadamard-canvas desktop --workspace <dir>
# from this repository: npm run hcanvas:desktop -- --workspace <dir>
```

The desktop entry starts the local hcanvas service, opens a native window and closes the server when the window closes.

Package a Windows portable build with the Canvas icon:

```bash
npm run build:hcanvas:desktop
# dist_electron/canvas/Hadamard-Canvas-0.1.32-portable.exe
```

Run the portable exe with an explicit workspace when you want a self-contained copy:

```powershell
.\Hadamard-Canvas-0.1.32-portable.exe --workspace C:\Users\me\hcanvas --port 4319
```

Build the Windows installer instead of the portable exe:

```bash
npm run build:hcanvas:installer
# dist_electron/canvas/Hadamard-Canvas-Setup-0.1.32.exe
```

The installer is a normal NSIS wizard: choose the install directory, creates Start Menu and desktop shortcuts, and includes an uninstaller. It does not require a system-wide install.

Build macOS packages on macOS (DMG and ZIP for x64 and arm64):

```bash
npm run build:hcanvas:mac
# dist_electron/canvas/Hadamard-Canvas-0.1.32-<arch>.dmg
# dist_electron/canvas/Hadamard-Canvas-0.1.32-<arch>.zip
```

Build Linux packages on Linux (AppImage and DEB for x64):

```bash
npm run build:hcanvas:linux
# dist_electron/canvas/Hadamard-Canvas-0.1.32-x86_64.AppImage
# dist_electron/canvas/Hadamard-Canvas-0.1.32-amd64.deb
```

### Hadamard suite installer (optional Hcanvas component)

```bash
npm run build:desktop:suite
# dist_electron/suite/Hadamard-<hadamard-version>-win-x64.exe
```

The suite installer builds the current Hcanvas `hcanvas.version.json` installer first, embeds it as `resources/hcanvas-setup.exe`, and adds an optional **Install Hadamard Canvas (standalone)** choice to the Hadamard installer. Choosing it runs the standalone Hcanvas NSIS installer silently. Hcanvas keeps its own version, Start Menu entry and uninstaller; uninstalling Hadamard does not remove Hcanvas.

### Independent releases

Hcanvas releases use their own tag namespace and workflow: `hcanvas-v<version>` (for example `hcanvas-v0.1.32`). The workflow checks that the tag matches `hcanvas.version.json`, builds Windows, macOS and Linux installers in parallel, and uploads them to the Hcanvas release. It never writes Hadamard `v*` releases. Browser E2E is available with `npm run test:hcanvas:e2e` or the **Hcanvas E2E** workflow.

The packaged desktop updater reads the site-owned stable manifest at `https://www.deconbear.cn/hcanvas/latest.json`, falls back to GitHub Releases when the site is unavailable, and checks GitHub once when the site still advertises the running version so a stale manifest cannot hide a release. The **Download page** action opens `https://www.deconbear.cn/hcanvas/#download`. Automatic downloads use the manifest's optional `feedBase`, or derive a generic feed from its download URLs. The site currently links to GitHub release assets, so mirror the installers and a matching `latest.yml` on the site (and optionally set `feedBase`) to serve automatic updates entirely from the site.

The npm package `hadamard-canvas` is published automatically by **Publish Hcanvas npm Package** (`publish-hcanvas-npm.yml`) after the installer workflow succeeds, using npm trusted publishing (OIDC) with no `NPM_TOKEN` secret. Configure it once on npmjs.com: **package → Settings → Trusted Publishing → GitHub Actions**, owner `DeconBear`, repository `hadamard`, workflow `publish-hcanvas-npm.yml`, environment empty. Bump `hcanvas.version.json` and push the matching `hcanvas-v<version>` tag to start both workflows. The npm workflow skips a version that is already published.

The workspace stores documents, state and exports:

```
<workspace>/docs/<docId>.json     # document model (pages, blocks, HTML)
<workspace>/state.json            # active document/page/block and agent sessions
<workspace>/daemon.json           # URL + token for the running local service
<workspace>/exports/              # HTML/PDF/PNG output
```

## Page thumbnails and deck management

The **Pages** panel in the workspace navigator renders live thumbnails: HTML pages are previewed in a sandboxed iframe, canvas/infinite pages render their blocks. Drag a page to reorder the deck; right-click a page for **Edit Markdown source** (Markdown pages), **Duplicate page** and **Delete page**, and press **F2** to rename the active page.

## Markdown document pages

A **Markdown** page is a full A4 document, not a Markdown block. Create one from **+ Page → Markdown · A4**. The page renders through `markdownPageHtml` and its body is directly editable: click into the prose to edit it as rich text; changes save automatically through the revision-checked `set_page_markdown` op. Right-click the page in the **Pages** panel or right-click any blank area of the rendered document to choose **Edit Markdown source** and edit the Markdown source in a full-screen workspace with live preview. The source workspace auto-saves: there is no Save button, pending edits are flushed when you press **Done**, the **×** close control or **Esc**, and **Ctrl/Cmd+S** saves immediately. Each save regenerates the HTML snapshot used by Present/PDF/PPTX/HTML export. The Markdown source is stored alongside the page as `page.markdown`.

In rich-text mode, Markdown shortcuts work as you type: `# `, `## ` and `### ` create headings; `- ` / `* ` create bullet lists; `1. ` creates a numbered list; `> ` creates a quote; a fenced-code marker creates a code block; `---` creates a divider. Type `/` at the start of a block to open the slash-command menu (Text, headings, lists, code, quote, divider, link, task list, table, highlight, note block and formula), with arrow keys/Enter and Escape support.

A **?** help button sits on every Markdown page. It opens a short editing-help popover (shown automatically on first visit) with **Dismiss** and **Don't show again** actions, and stays available to reopen the help later.

A single click on an inline or display formula selects it as an object, so it participates in normal text selection: drag across formulas to select them with the surrounding prose, press **Ctrl/Cmd+C** to copy (a single formula copies only its raw LaTeX, e.g. `E=mc^2`, without `$` or Markdown markers such as `##`; mixed text/formula selections copy Markdown), and paste LaTeX-looking text to render formulas again. Double-click a formula to edit it in a small LaTeX popover with a live preview. **Enter** applies the change, **Esc** cancels, clearing the input removes the formula, and clicking outside the popover applies the edit.

Collapsible note blocks keep long asides out of the reading flow. In a Markdown page type `/note`, or use the notebook's **+ Note** / insert menu. The block renders as a folded panel with a title, and its state is stored in Markdown:

```markdown
:::note Optional title
Any Markdown, lists or formulas.
:::

:::note collapsed Folded from the start
:::
```

Click the note title to fold or unfold it; double-click the title to rename it. Notes may be nested.

## Page types and local HTML

Page modes: **HTML** (one editable HTML document per page), **Canvas** (fixed-size block layout), **Infinite** (boundless block surface; blocks live in world coordinates, the viewport paints the grid). Canvas/infinite pages use **HTML, text, Markdown, code, Notebook reference (`notebook-ref`), image, shape, freehand and arrow blocks**. Select blocks with **drag-marquee**, **Shift+click**, or by clicking a grouped block; **Ctrl/Cmd+G** groups / **Ctrl/Cmd+Shift+G** ungroups, and dragging any selected block moves the whole selection. Frames contain converted Excalidraw children: dragging a frame moves its `frameId` children with it. **Arrow (A)** snaps its endpoints to shapes, text, images and frames when dropped on them; bindings are stored as `startBinding` / `endBinding` and the arrow follows when a bound block is moved or resized. Text blocks can be dragged by their body after selection or by the small **label handle** above the block; double-click edits in place, `Esc` finishes. When blocks overlap, **Alt+click** cycles through the stacked blocks. On Infinite pages, choosing an insert type (HTML/Text/Markdown/Code/Shape) enters **click-to-place** mode: the next canvas click creates the block at that world coordinate. Infinite coordinates are unbounded (negative x/y are valid) and frames never clip or constrain blocks; a frame can be **dissolved** from its Inspector while keeping its children. **Pen (P)**, **Arrow (A)** and **Eraser (E)** draw/erase native vectors directly on Infinite pages; freehand strokes are smoothed into paths, stored in the document JSON as block points, resizable, and use stroke color/width from the Inspector. **Ctrl/Cmd+Z** / **Ctrl/Cmd+Shift+Z** undo and redo block edits, **Ctrl/Cmd+C/V** copy and paste the selected block. Add Page also provides 19 presets: blank/HTML slides, Cover/Section/Two columns/Quote/Agenda, Canvas PPT cover/content, A4/square canvas, HTML A4, Résumé Classic/Modern/ATS, Event/... (line truncated to 2000 chars)

The **Files** section of the workspace navigator browses workspace folders directly; add more folders with **+**. Open an HTML file to preview it as a page, or open Markdown/code/text files for direct editing; code and text open editable immediately, with undo/redo, automatic save after edits, dirty-tab state, and **Ctrl/Cmd + wheel** font zoom. The original file stays authoritative on disk. Text editing is capped at 4 MB because the whole document is loaded into the editor and written back as a whole file, but the cap no longer blocks opening: larger HTML files stream directly from disk into the preview, while larger Markdown/text files open a preview-only notice with a link to the raw file (5 MB-sized HTML reports therefore open normally). Word, PowerPoint, Excel and PDF files open as read-only previews (Office formats are converted to PDF through LibreOffice; LibreOffice must be installed on the machine).

The **Files** tree supports search, right-click new file/folder, rename and delete, in addition to opening, editing and autosaving files. Hidden dotfiles and dotfolders are listed too. The new-file/new-folder/rename prompts are in-app dialogs (Electron does not support `window.prompt`). Files are not watched continuously: use the ↻ button in the Files header to reload the tree, or let the app refresh it when the window regains focus. Click an image or video asset row to preview it before using Insert or drag-and-drop.

### PDF preview

PDF files open in the browser's native PDF viewer (Chromium PDFium, also enabled in the desktop app) with continuous scrolling, page navigation, zoom-to-fit, text selection, search and printing. A compact toolbar offers **Fit width** and **Open in new tab**; PDFs are streamed from disk, so no page-image conversion or Poppler installation is required.


## Auto layout and smart connectors

Canvas pages now include layout and connector tools in the selection toolbar. Select two or more blocks, then choose an action from the **Auto layout** menu:

- **Stack** — align selected blocks vertically with a consistent gap.
- **Row** — align selected blocks horizontally.
- **Grid · 2 / Grid · 3** — place blocks in equal-width columns.
- **Distribute H / Distribute V** — equalize the spacing between selected blocks.
- **Frame · Stack / Frame · Grid 2** — lay out the children of a selected frame inside its bounds.

Auto layout is animated and recorded as a normal undoable edit. Text blocks grow vertically when their text or width changes so content does not silently overflow.

Selecting an arrow exposes **Route**, **Start anchor**, **End anchor** and **Label** fields:

- **Straight** keeps a direct line.
- **Orthogonal** chooses a Manhattan route and avoids other blocks when a cleaner path exists.
- **Anchors** may be automatic or fixed to the top, right, bottom, left or center of a block.
- Arrows remain attached to their source and target blocks; moving or resizing a block re-routes connected arrows.

The same menu also includes **Theme · Neon / Paper / Mono** presets, **Save component** / **Insert component** for reusable selection snippets, and **Check layout** for an in-page report of out-of-bounds blocks, overlaps and likely text overflow. Frame children reflow when the frame is resized, and layout changes use a short transition.

## Sidebar selection and actions

**Canvases**, **Pages** and **Assets** support multi-selection in the left navigator: **Ctrl/Cmd+click** toggles items, **Shift+click** selects a range, and **Delete/Backspace** removes the selection. Right-click a row for **Duplicate** and **Delete** (the actions apply to the whole selection). Canvas duplication creates an independent document with fresh metadata; page duplication inserts copies after the originals; asset duplication copies the file. Pages always keep at least one page, while deleting every canvas leaves the empty-canvas state. Asset preview now opens on double-click so a single click can select.

## Workspace navigator

The left sidebar is a single-panel workspace navigator with five sections: **Canvases**, **Pages**, **Files**, **Assets** and **Plugins**. Click a section icon to switch panels, and press **Ctrl/Cmd+B** to show or hide the navigator. The active section is remembered per Hcanvas profile. **Canvases** and **Pages** show a live item count; the **Plugins** section opens the plugin manager and gallery without leaving the current document.

Only one section is visible at a time. With a section tab focused, **←/→/↑/↓** move between sections and **Home/End** jump to the first/last section; **↑/↓** browse the items of the active panel, **Enter** opens the focused item and **F2** renames a page. **Ctrl/Cmd+F** focuses the panel filter. The filter (labelled **Find a canvas…** or **Find a page…**) matches names as you type, reports the number of matches, and **Esc** clears it; **Canvases** and **Pages** each keep their own filter text. On a Notebook page, **F2** focuses the inline title; on other page modes it focuses the Inspector **Name** field.

### Workspace tabs

Canvases and files open as tabs above the canvas. Every tab has a **×** close control and can also be closed by middle-clicking the tab; closing a canvas tab only closes the tab and never deletes the page. Closing the last tab shows an empty workspace with the page still available; opening it again from **Pages** reopens its canvas tab, while selecting a file tab switches from the canvas to the file viewer.

## Direct HTML editing

HTML pages and HTML blocks render in a sandboxed iframe:

- **Selection edit**: select text in the page preview and click the floating **Edit text** chip, or click **Edit** in the page badge, to enter direct text editing.
- **Visual mode**: click once to select an element, then click the selected text again (or press Enter) to edit it in place; hover any element to see its hit outline and click to inspect it. The edit banner's **Insert +** opens a compact element palette (heading, paragraph, button, link, image, list, quote, card, divider); the Inspector also shows the element path, element tree, quick actions and a live style panel. Style changes apply automatically (no Apply button); Title/Body/Muted/Accent/Card presets cover common typography and surface styles, with color, background, size, weight, spacing, padding, radius and alignment controls. Changes are patched back to the HTML source with stable `data-hc-id` targets.
- **Source mode**: open the source editor (CodeMirror) for full HTML/CSS editing with a live preview. The editor auto-saves: there is no Save button, edits save shortly after you stop typing (the status shows **Editing…**, **Saving…** or **Auto-save on**), and **Ctrl/Cmd+S** saves now. **Done**, **×** or **Esc** flush pending changes before closing; if a save fails, the editor stays open so you can retry.
- **SVG text**: `<text>` / `<tspan>` labels open a compact floating editor. Browsers do not support `contenteditable` on SVG text, so axis names and diagram annotations remain directly editable.
- **Inline LaTeX**: type `$...$`, `\(...\)`, `$$...$$` or `\[...\]` into HTML text. On commit it becomes a KaTeX formula; click the formula to edit its source with a live preview. The **Insert** palette also has a **Formula** preset.
- **SVG formulas**: when an edited SVG label contains LaTeX, it is converted to an editable `foreignObject` formula label. Browser rendering, PDF/PNG export and presentation use the rendered MathML; if you need native SVG `<text>` for an external pipeline, keep that label plain text.
- **Agent IDs**: the Page Inspector shows **Canvas ID** and **Page ID** with copy buttons; right-click any page to copy either ID for an agent.
- Stable IDs mean an agent can patch one element without rewriting the page.
- In edit mode scripts are disabled; in preview mode the iframe runs with a sandboxed opaque origin.

## Canvas pages

Canvas pages contain absolutely positioned blocks:

| Block | Content |
|---|---|
| HTML | Sandboxed HTML fragment, directly editable |
| Text | Plain text with font/color controls |
| Markdown | Markdown source rendered on the canvas |
| Code | Syntax-preserved code preview |
| Image | Drop an image file from a folder, or paste an image from the clipboard; URL still editable in Inspector |
| Shape | Rectangle, ellipse, diamond, triangle, parallelogram, trapezoid, hexagon, octagon, star, cross, line or frame; fill, stroke, stroke style, radius; optional centered text label |

Hover the left-rail **Shape** tool to open a categorized flyout with 60+ PowerPoint-like shapes (Basic, Lines, Flowchart, Stars & Banners, Callouts, Action Buttons). Select a rectangle or polygon and use **Slice** in the selection toolbar to draw a cutting line; the shape becomes two editable polygon blocks (undo restores it). A **Components** section in the page Inspector adds style-linked components such as the Slider, whose label/value/min/max/accent/track/text can be adjusted in the Inspector. Click a shape in the flyout, then click/drag on the canvas to place it. The same flyout opens from the Shape click/6 shortcut.

Markdown supports blockquotes (`> quote`), GFM, and LaTeX math: inline `$E=mc^2` / `\(x^2\)`, display `$...$` / `\[...\]`. Math is rendered through KaTeX to MathML, so it also works in exports and Present. The left-rail **∑ Formula** tool (or key `7`) inserts a dedicated LaTeX block; double-click or **Edit formula** opens a source + live-math editor.

Images are inserted by dragging a file from the filesystem directly onto a Canvas/Infinite page, or by pasting an image from the clipboard. The old sidebar Image insertion button has been removed; selecting an existing image still lets you replace its URL in the Inspector.

Shapes behave like PowerPoint/Figma objects: select one to get eight resize handles (corners and edges), drag the label to move, double-click the shape to edit its centered text, and use the Inspector for text font/size/color. Lines are different: they expose two endpoint handles so either end can be moved freely instead of scaling a bounding box. While dragging, edge/center smart guides snap the block to other blocks and page centers.

Drag modifiers follow common canvas/PPT conventions: hold **Shift** while moving to lock the dominant axis, **Ctrl/Cmd-drag** to duplicate, **Shift** while resizing to keep the aspect ratio, and **Ctrl/Cmd** while resizing to resize around the center. A selected block has a rotation handle placed a fixed screen distance above the rotated selection; dragging shows the center pivot and live angle, hold **Shift** to snap to 15° increments, and press **Esc** to cancel. Resizing a rotated block follows its local axes rather than the screen axes. The right-click Transform section provides 90° rotations and **Flip horizontal / vertical**.

Selecting a block directly on the canvas exposes **Opacity**, **Color**, eyedropper and (for images) **Cutout** controls in the floating selection toolbar. Opacity is a 0–100% live style control with reset to 100%. Images have a built-in **Remove image background** cutout: right-click an image or use **Cutout**, adjust background tolerance/soft edges, preview the transparent result on a checkerboard, then apply it as a new PNG data URL. The cutout samples the border color and works best on solid backgrounds; cross-origin images must be uploaded locally first. Right-click any block for a context menu with Edit, Duplicate, Bring forward / Send backward / Bring to front / Send to back, Change color, Stroke color, Pick color from screen, Solid/Dashed/Dotted line style, and Delete. Line style applies native `strokeStyle` to shapes, curves, freehand and arrows and supports undo. Color and layer changes are native edits with undo; the eyedropper uses Chromium's EyeDropper API when available.

The right-side **Layers** tab is a user-layer tree. A page starts with one implicit **Default layer** containing every block; create new layers with **+**, delete non-default layers with **−** (contents are removed after confirmation), double-click a layer name to rename it, and click a layer header to make it the active layer for new blocks. Each layer has eye and lock toggles; hidden layers are omitted from the editor/export/Present, and locked layers cannot be selected or filled. Layers can be reordered by dragging their headers, and objects can be dragged from one layer to another. Within a layer blocks keep their own `z` order; the layer stack and block order both support undo/redo.

Use **Color** for solid fills or pick a **Fill / gradient** preset in the same popover to apply a linear gradient fill to shapes and closed curves. The rail **▣ Fill** tool fills a closed shape/path directly on the canvas; selecting an element and using **Fill / gradient…** in the right-click menu does the same. Gradient paint is rendered natively in SVG, Present and exports.

Pages can use slide (16:9), A4, poster (4:5), square and custom sizes. Present mode shows pages full screen; exports support HTML, PDF and PNG (local Chrome/Edge/Chromium). Page master/layout templates and editable PPTX export are future work.

### Undo / redo

`Ctrl/Cmd+Z` and `Ctrl/Cmd+Shift+Z` (or `Ctrl/Cmd+Y`) undo and redo block transforms, text edits, HTML element patches, grouping, page reordering and shape changes. Mutations are serialized, inverses are captured before local state is changed, and rapid repeated shortcuts queue their history steps instead of racing.

## Infinite canvas and tools

Choose **Infinite canvas** when adding a page (or use the demo's Infinite canvas page). It has no page bounds: pan with the Hand tool, hold Space, middle-drag, or use a two-finger trackpad scroll; pinch or Ctrl/Cmd+wheel to zoom at the pointer; Shift+wheel pans horizontally. Place any block anywhere. The dot grid and 8px snapping can be toggled from the tool rail. Exports crop infinite pages to their content bounds, and Present fits them to their content.

## Presentation workflow

- **Slide templates**: Cover, Section, Two columns, Quote and Agenda (16:9 HTML pages), plus blank slide/A4/poster.
- **Speaker notes**: edit per-page notes in the Inspector; Present mode has a Notes toggle and PPTX export writes notes into the deck.
- **Present**: full-screen presentation with speaker notes. Document-style pages use a dedicated layout instead of slide scaling: Markdown pages open as a **Markdown · reading view** with a centered reading column that scrolls naturally, and HTML pages open as an **HTML · interactive view** — a responsive viewport that keeps scripts and page scrolling. On those pages the wheel scrolls the document instead of changing slides, and clicks interact with the page. Canvas pages fit the whole page, while Infinite pages fit their content bounds. Use **←/→** or **PageUp/PageDown** to change pages and **Esc** to exit; on slide-style pages (canvas and Infinite) click or wheel still advance. Right-click for previous/next, laser pointer, notes and exit, and press **L** to toggle the laser pointer.
- **PowerPoint export**: `hcanvas export <doc> --format pptx` produces a 16:9 PPTX with one slide per page and speaker notes.
  - **Canvas pages** with text/shape/image blocks become **editable PowerPoint** text boxes and shapes (no HTML blocks).
  - `format=pptx-editable` additionally maps HTML headings, paragraphs, lists, inline labels and background cards to native PowerPoint text boxes/shapes using real browser layout data; pages with no extractable text fall back to images.
  - HTML and Infinite pages are embedded as high-fidelity slide images in the default visual deck.
  - Create a **Canvas · 16:9** page from **+ Page**; add text/shape blocks for editable PowerPoint output.
  
## Documents, résumés and posters

Use the generic **Canvas · A4** size for documents and résumés, and **Canvas · 4:5** for posters. These are ordinary canvas pages: add text/shape/image blocks, edit directly, then export. The purpose comes from the size and content, not a separate “Résumé” or “Slide” page type.

- **PDF / PNG / HTML**: vector print via the local browser; A4 and poster page sizes are preserved.
- **Print PDF**: Export → **Print PDF · 3mm bleed** (or `--format pdf --bleed-mm 3 --crop-marks`) adds a 3mm bleed and crop marks in a slug area. Output is RGB PDF; CMYK conversion is not performed.
- **DOCX (ATS)**: export a semantic HTML page or an HTML-page document with `format=docx` (UI: **Word résumé (.docx)**). The exporter walks semantic HTML (headings, paragraphs, lists) and writes a single-column A4 Word document with selectable text, suitable for ATS submission. Use a single-column, plain-text layout for the safest ATS result.
- **PPTX**: résumé/poster pages can also be embedded into a PPTX deck as full-page slides.

## Page masters

Any page (HTML, canvas or infinite) can be saved as a **workspace-scoped page master** and reused as a starting point:

- UI: Page inspector → **Save as master**; **+ Page** → **My page masters** shows live thumbnails of saved HTML/canvas layouts, with **Use** and **Delete** actions.
- CLI:
```bash
hcanvas masters save <doc> --page <pageId> --name "Title slide"
hcanvas masters list
hcanvas masters apply <masterId> <doc> --base-revision <rev>
hcanvas masters delete <masterId>
```

Masters are stored in `<workspace>/masters.json`; applying a master creates a new page with fresh page/block IDs and the original mode, size, background, HTML/blocks and speaker notes. Editing the new page never changes the master.

## Excalidraw scene import/export

hcanvas can import an `.excalidraw` file as a native Infinite page and export Canvas/Infinite pages back to `.excalidraw`. This is a compatibility bridge.

```bash
hcanvas import-scene ./board.excalidraw <doc> --title "Imported board"
hcanvas export-scene <doc> --page <infinitePageId> --out ./exports/board.excalidraw
```

Infinite pages also expose **Export → Excalidraw scene** in the top bar. Elements that have no native representation yet (rare embeds) are skipped and reported in the page notes.

### Multi-agent presence

Create a session per agent and keep it alive; hcanvas shows live actors as avatars in the top bar:

```bash
hcanvas sessions create <doc> --actor your-agent
export HCANVAS_SESSION=session_...
hcanvas context --json          # heartbeats automatically
hcanvas read <doc> --format outline
hcanvas apply <doc> --ops-file ops.json --base-revision <rev>
hcanvas sessions list           # all live/stale sessions
hcanvas sessions heartbeat <id> --doc <doc> --page <page> --block <block>
hcanvas sessions delete <id>
```

Agents may be external clients or the standalone Hadamard desktop app. Hcanvas no longer ships an in-app Agent/Copilot chat panel, and no vendor-specific agent name is hard-coded. External agents use the JSON-first CLI/HTTP protocol below; live sessions still appear as presence avatars in the top bar, and `hcanvas context --json` provides the active document/page/revision.

### Native semantic Agent Bridge

`window.hcanvasAgent` is the native automation surface for Hadamard-owned runtimes; it is not an MCP server or a chat UI. `snapshot()` returns bounded, cursor-paginated semantic nodes with document/page/block/cell IDs, roles, state, bounds and revision. `runCode()` executes constrained JavaScript with `hc.ui.tree/click/fill/press/waitFor` and `hc.find`, and records an audit trail. Model code runs in an isolated Worker owned by an opaque-origin iframe: Node, filesystem, parent DOM and arbitrary network capabilities are unavailable, and timeout/cancellation terminate the Worker. No external Agent runtime is required.

#### Send a selection to Agent

Select one or more canvas blocks, then click **Agent ↗** in the selection toolbar. Hcanvas publishes the shared items, source, revision and type to its local integration context and opens the standalone Hadamard desktop app; if Hadamard is missing, it shows the download prompt. Notebook cells expose the same Agent action. Use **Code** for the restricted JavaScript path: review or edit the code, then explicitly click **Run code**. Results and the action audit appear in the same dialog; Cancel terminates the active Worker.

`hc.selection.get()` returns the immutable selection bound to that run, not the whole document. Each snapshot has a unique `selectionId` and remains only in the window that created it. Storage is bounded to 32 snapshots, at most 200 items / 2 MiB each, with a 30-minute expiry. Missing, expired and wrong-window IDs produce distinct diagnostics. The default example only reads the selection; it does not run Notebook cells or edit the canvas. Running a cell requires an explicit `hc.ui.click('runCell:<cellId>')` action in code that the user starts.

#### Request a window from the CLI

Any external agent that can run local commands can use this interface without MCP or a vendor-specific adapter. Hcanvas automatically discovers and launches the standalone Hadamard app; other external agents are not auto-discovered, and Hcanvas does not provide a general-purpose chat UI.

```bash
# List connected windows; --session is optional when only one is connected
hcanvas agent windows --pretty
hcanvas agent tree --session session_... --role codeCell --limit 50 --pretty

# script.js runs in the selected window's isolated Worker, never in the server
hcanvas agent run --file script.js --session session_... --selection sel_... --timeout 20000 --pretty
```

Use `agent run --file -` to read code from stdin. `--timeout` is in milliseconds. Example `script.js`:

```js
const selection = await hc.selection.get();
const tree = await hc.ui.tree({ role: 'codeCell', limit: 50 });
return { selection, cells: tree.nodes };
```

Successful responses contain `requestId`, the actual execution `session`, `result` and `audit`. Errors are JSON and use a non-zero exit code. With multiple windows, `--session` is required. Selection IDs cannot be used across windows; a closed window, timeout or cancellation rejects the pending CLI request with a structured error. If `--selection` is omitted, the Worker reads the window's most recent explicit handoff. If no handoff exists, it reports an error instead of sharing the whole document.

#### Agent CLI commands

The Inspector's **Agent target** exposes exactly two copy actions:

- **Copy document CLI** — `hcanvas read "<docId>" --workspace "<workspace>" --format outline --pretty`
- **Copy page CLI** — `hcanvas read "<docId>" --workspace "<workspace>" --page "<pageId>" --format page --pretty`

Paste either command into any agent that can run local commands. The document command prints the document outline; the page command returns that page, including Notebook cells or canvas blocks. Both include `--workspace` so the CLI reconnects to the service that owns the item even when several projects are running. They contain no service token, document content, selection JSON, or raw IDs outside the CLI arguments.

The same two actions appear when you right-click a page or canvas row in the workspace navigator (a canvas row only has the document command) and when you right-click a page-backed Notebook cell or canvas block. A cell inside a `.hnb.md` file keeps one file-level CLI action because file notebooks have no canvas page. **Ctrl/Cmd+click** selects multiple pages or canvases; right-click then copies commands for all of them at once, one command per line. The duplicate actions are labelled **Duplicate page(s)** / **Duplicate canvas(es)**, not Copy, to keep them distinct from these commands.

The older **Copy target**, **Copy Agent target**, **Copy page/canvas ID** and **Copy context** actions were removed. The lower-level `hcanvas agent tree|run --target <json>` protocol remains available for existing automation; the UI no longer copies target JSON.

#### Notebook Figures

The **+** menu on a blank line and the `/` menu in Markdown expose the same commands in the same order and with the same behavior; `/` is the shortcut for opening the **+** menu at the caret. Basic blocks, formulas, SVG/HTML/Canvas Figures and installed kernels all appear in both entry points.

Use **+ → Figures** on a blank line to insert **SVG diagram**, **Interactive HTML** or **Canvas drawing**, or type `/svg`, `/html` or `/canvas` in continuous Markdown. SVG opens in **Preview** by default; click **Source** inside the block when you want to edit it. **Insert as figure** beside a code output explicitly promotes an SVG/HTML output into the document. Ordinary execution only updates outputs and never rewrites Markdown.

Every Figure block has **Preview / Source** tabs. Edit SVG or HTML source directly inside the block, then use **Save preview** to update the same Figure or **Cancel** to discard changes. The source textarea is runtime-only and is never written into the Markdown document.

Insertion follows the current Markdown block: **+** replaces the chosen blank line, while a slash command inserts into an empty block or immediately after a non-empty block. Canvas drawings also return to their original blank line. These entry points do not default to the end of the cell, and reloads and `.hnb.md` saves preserve the same order.

Figures live inside continuous Markdown and **do not create executable cell boundaries**. Native Notebook pages and `.hnb.md` files persist the Figure ID, source, revision, caption, target and asset references; SVG/HTML/snapshots are stored as workspace Assets. HTML export inlines these resources, so SVG remains visible and self-contained interactive HTML keeps working offline.

- **SVG**: sanitized through a static-element allowlist that removes scripts, event handlers and external resources. Download as SVG or PNG.
- **HTML**: runs in an opaque-origin sandboxed iframe without network, parent DOM, popup or top-navigation capabilities, suitable for sliders, animations and interactive explanations.
- **Canvas**: draw on the temporary Infinite page; every block on that page is captured automatically, then click **Insert into Notebook** to place the snapshot at the original blank line. The Notebook displays a static SVG snapshot rather than a live canvas instance. Double-click a Figure to return to its source, then select multiple objects and click **Update Notebook figure** to refresh the same Figure and revision without duplication. A missing source page preserves the saved snapshot and reports a diagnostic.

Static Canvas snapshots support shapes, arrows, text, freehand strokes, simple code and Markdown. Complex HTML, image and plugin blocks use read-only placeholders and do not execute in the Notebook.

Agents use the same Worker API. Results include `figureId`, asset URL, target cell and audit entries. The target Notebook must be open; when a selection context is supplied, the target cannot escape that shared selection.

```js
const selection = await hc.selection.get();
return hc.notebook.insertFigure({
  kind: 'svg',
  targetCellId: selection.items[0].id,
  caption: 'Principle diagram',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="160"><rect x="10" y="10" width="380" height="140" fill="#6651b8"/></svg>'
});
```

Use `kind: 'html'` with an `html` field for interactive content. Canvas input has the following shape; `notebook` identifies the destination Notebook, while `docId/pageId/blockIds` identify the drawing to snapshot:

```js
return hc.notebook.insertFigure({
  kind: 'canvas',
  docId: 'doc_canvas', pageId: 'page_drawing', blockIds: ['block_shape'],
  notebook: { kind: 'page', docId: 'doc_notes', pageId: 'page_notebook' },
  targetCellId: 'nbcell_target', caption: 'Canvas diagram'
});
```

Agents with a session on the current page appear as colored cursors inside the canvas. Canvas/infinite cursors anchor to their block; HTML cursors are measured against the rendered page and anchored to the reported `data-hc-id` element; Click a cursor to **follow** that agent: hcanvas opens its document/page and selects the reported block or HTML element.

## Agent protocol (CLI-first)

The CLI prints JSON by default, uses stdin/stdout, has structured errors and exit codes, and is the primary interface for agents (Claude Code, Kimi Code, DSH, Hadamard, Codex, ...):

```bash
hcanvas context --json                         # active document/page/selection + sessions
hcanvas read <doc> --format outline            # semantic outline
hcanvas read <doc> --format html --page <id>   # exact HTML source
hcanvas apply <doc> --ops-file ops.json --base-revision 7 --actor your-agent
hcanvas propose <doc> --ops-file ops.json --base-revision 7 --intent "Add a slide"
hcanvas proposal list <doc>
hcanvas proposal accept <doc> <proposalId>
hcanvas export <doc> --format pdf --out deck.pdf
```

### Agent-friendly reads and checks

For authoring, prefer the compact views over the raw DOM dump:

```bash
hcanvas read <doc> --format layout --page <pageId> --limit 80
hcanvas lint <doc> --page <pageId>
hcanvas schema scene|ops|layout
```

`layout` returns page dimensions, block bounds, short text previews, editable HTML/SVG targets and a limited number of blocks. It filters KaTeX/MathML internals and SVG geometry, so an agent can find the right label without reading the full source. `lint` reports `text-overflow`, `block-overlap`, `block-outside-page`, `empty-page` and containment warnings without exporting a screenshot.

### Compose a page instead of calculating coordinates

`compose` accepts a high-level scene and computes positions, sizes, styles and IDs:

```json
{
  "title": "Maxwell 方程",
  "pages": [{
    "name": "封面",
    "layout": "stack",
    "padding": 64,
    "gap": 24,
    "blocks": [
      { "type": "heading", "level": 1, "text": "经典 Maxwell 方程组" },
      { "type": "paragraph", "text": "电磁学的四条基本方程。" },
      { "type": "divider" },
      { "type": "markdown", "markdown": "## 四条方程\n\n- 电的高斯定律\n- 磁的高斯定律" }
    ]
  }]
}
```

```bash
hcanvas compose deck.json --dry-run                 # inspect the computed layout
hcanvas compose deck.json --title "Maxwell 方程"     # create a new document
hcanvas compose extra.json <doc> --base-revision 7  # append pages to an existing document
```

Layouts: `stack` (default), `grid` with `columns`/`span`, and `free` with explicit `x/y/w/h`. Supported blocks include heading, text, paragraph, caption, markdown, code, math/formula, image, shape, html, spacer and divider. Use `autoHeight` for a page height that follows its content.

Addressing rules:

1. explicit document id / title / `hcanvas://doc/<id>` reference;
2. `HCANVAS_DOC` / session context;
3. unique document in the workspace;
4. otherwise the CLI returns candidates and the agent should ask, never guess for writes.

Writes are revision-checked with `--base-revision`. A stale revision fails with exit code `2` and the latest revision. Page-replacing writes from the UI also carry a content token for the page they were based on, so an editor that still holds an older Notebook/Markdown page cannot overwrite a newer CLI/Agent edit even after the shell has adopted a newer document revision. Agent sessions can be bound to a document/page/selection with `HCANVAS_SESSION`; the service records active context for `hcanvas context`.

Use the Page Inspector's **Canvas ID** / **Page ID** copy buttons, or right-click a canvas/page in the sidebar, when telling an agent which document or page to edit.

### Context, discovery and safer writes

```bash
hcanvas context --brief
hcanvas docs list --query maxwell --recent --limit 5
hcanvas apply <doc> --ops-file ops.json --base-revision 7 --compact --idempotency-key add-cover-v1
```

- `context --brief` returns the active context plus only the five most recently updated documents.
- `docs list` filters by id/title, can sort by recency, and limits the result.
- `--compact` returns revision, page summaries and created/updated/deleted ids instead of the whole document.
- `--idempotency-key` makes retries safe: replaying the same apply returns the cached result, while reusing a key with a different payload returns a conflict.
- Errors include a machine-readable `code` and a human/agent-readable `hint`; a stale write includes the latest revision so the agent can re-read and retry.

### Templates, autofit, arrows and images

```bash
hcanvas template list
hcanvas compose --template cover --title "Quarterly review"
hcanvas assets upload ./logo.png
```

- Built-in templates: `cover`, `section`, `two-column`, `quote` and `agenda`.
- Set `autoFit: true` on a text/markdown/code block to shrink its font until it fits the box.
- Set `type: "arrow"`, `from`/`to` to explicit block ids, and optionally `route: "orthogonal"`; compose calculates points, bounds and start/end bindings.
- `image.srcFile` uploads a local image and replaces it with the served asset URL. `hcanvas assets list|upload|delete` exposes the same asset library directly.

### Patch example

```json
[
  {
    "op": "html_patch",
    "pageId": "page_...",
    "patches": [
      { "op": "set_text", "target": "el_...", "text": "New heading" },
      { "op": "set_style", "target": "el_...", "styles": { "color": "#6d28d9", "font-size": "20px" } },
      { "op": "set_html", "target": "el_...", "html": "Hello <em>world</em>" }
    ]
  }
]
```

Proposals are the review path: an agent submits ops with `hcanvas propose`, and a human accepts or rejects them in the Proposals tab. Accepted proposals become a new revision; conflicts are surfaced, not overwritten.

### HTTP API

The desktop window and agent integrations use the local HTTP API:

- `GET /api/state`, `GET /api/context`, `GET /api/docs`
- `GET /api/docs/:id/read?format=outline|html|json|page`
- `POST /api/docs/:id/apply`
- `POST /api/docs/:id/proposals`, `POST .../proposals/:proposalId/accept|reject`
- `POST /api/export`, `GET /api/export/download`
- `GET /api/events` (SSE change stream)

Requests require the `x-hcanvas-token` header (or `?token=` for SSE), and the service binds loopback by default. When `hcanvas serve --host 0.0.0.0` or a reverse-proxy Host exposes the UI, `GET /` requires a tokenized access URL and sets an HttpOnly cookie before serving boot HTML.

## Revision history

The right-sidebar **History** tab lists saved revisions newest first: **rN**, a readable edit summary (for example **Edit Markdown**, **Add shape**, **Rename page** or **Restore revision 4**), the actor and a relative timestamp, with the current revision marked **Current**. The **Filter edits…** box narrows the list by summary, actor or revision number and reports how many revisions match; **↑/↓** move through the list and **↻** refreshes it.

Selecting a revision shows a read-only page preview (pick the page from the preview selector) plus a diff. The comparison buttons switch between **This edit** (the selected revision against its predecessor) and **Vs current** (against the live document). Added and removed pages are called out, unchanged content is collapsed, and the initial revision reports that there is no earlier version to compare. HTML/Markdown pages are diffed line by line; canvas and Infinite pages are diffed as block summaries.

**Restore** applies the selected snapshot as a **new revision**: it never rewrites history, so the current document and all later revisions stay available. Restore is disabled on the current revision, and a confirmation notes that a new revision will be created. Snapshots live in the workspace's `history/<docId>/` directory (`.hcanvas/history/<docId>/` in a project workspace) and are capped to the most recent 120 revisions per document.

## Security

- Loopback binding by default with a per-process token; `daemon.json` stores URL/token for CLI discovery. Remote UI access (`--host`/reverse proxy) is token-gated; use SSH, TLS or an authenticated proxy on untrusted networks.
- HTML rendering is sandboxed: edit iframes use `allow-same-origin` without scripts; preview iframes use scripts without same-origin.
- No remote CDN is required; source editor and UI assets are bundled locally.
- Writes are serialized per document, revision-checked and recorded in history.

## Limits

- Each desktop window shows one workspace; the app can open each project in its own native window.
- Visual HTML editing focuses on text and style; structural edits use the source editor.
- No real-time multi-user CRDT yet; multiple agents/hosts coordinate through revisions and proposals.
- PPTX visual deck keeps HTML pages as images; the separate editable deck maps HTML text to native PowerPoint objects (layout is approximate; complex CSS effects are not reconstructed).
- DOCX export is intentionally text-first/ATS-oriented; it does not reproduce visual layout, cards or decorative graphics.

## Project workspaces

Select a project folder and let hcanvas initialize it; all product data lives inside `<project>/.hcanvas`:

```bash
hcanvas workspace init ~/projects/my-deck
hcanvas projects list
hcanvas desktop --project ~/projects/my-deck
```

The **Projects** button opens a full-screen project manager page backed by the global registry in the configured data location (default `~/.hcanvas/projects.json`). The current data location is shown and changed in **Project Hub → Settings → General**. The setting is stored in the app profile (`%APPDATA%\Hadamard Canvas\hcanvas-settings.json` on Windows), outside the install directory, so reinstall/upgrade keeps it. Changing it copies existing data when the destination is empty, leaves the old location as a safety copy, and offers **Restart now**. From the canvas, the top-bar **Open folder** button opens the current project root, and the Page Inspector's **Open page files** button opens `<workspace>/docs` where document JSON lives. In the project manager, each project is a card with its paths and running state; **📁 Open folder** reveals the project folder in the system file manager (the same button is available in the Workspace dialog). In the desktop app, clicking a project opens it in a **separate native window** (multiple projects can stay open); **New Project…** opens a native folder picker and creates/opens `<project>/.hcanvas`. Clicking the current project's card returns to its canvas. Clicking the workspace path in the bottom-left opens a Workspace dialog with the resolved paths, the generated CLI guide and a copy button. Initialization is non-destructive and creates:

```text
<project>/.hcanvas/
  CLI.md          # generated CLI guide
  workspace.json  # project identity / schema
  docs/           # documents
  exports/        # exported files
  .gitignore      # daemon.json + exports/
```

The project hub lists the projects in the global registry, ordered with favorites first and then by last-opened time. Star a project card to add or remove a favorite, switch the list with **All projects / Favorites / Recent** (**Recent** shows the five most recently opened projects), and type in the search box to match a project name or path. Favorites, ordering and last-opened times are stored in the user-level project registry (`projects.json` in the Hcanvas data location), so they persist across windows, projects and upgrades.

## Storage format

A workspace (usually `<project>/.hcanvas`) is a plain directory:

```
<workspace>/docs/<docId>.json   # document: pages, html/blocks/scene, history, proposals
<workspace>/state.json         # active canvas/page and agent sessions
<workspace>/masters.json        # reusable page masters
<workspace>/history/<docId>/   # revision snapshots (most recent 120)
<workspace>/daemon.json         # local URL + token for the running service
<workspace>/exports/            # HTML/PDF/PNG/PPTX/DOCX outputs
```

Deleting a document first writes `deleted/<docId>.json`, then unlinks `docs/<docId>.json` directly and removes its revision directory. Hcanvas does not rename the document to a temporary path first: a rename can be observed by cloud-sync clients as a move and leave the original remote file available to be downloaded again. The deletion marker remains authoritative, so if a sync provider restores the old document JSON, the document stays hidden and cannot be read, saved or patched through Hcanvas. Crash leftovers from older save/delete paths are cleaned up from `docs/` on startup. This only deletes the local document; a cloud provider may still retain its own copy, so pause sync, exclude the workspace, or delete the cloud copy there when a provider-side deletion is required. The delete confirmation warns when a known sync root is detected. Deletion uses the platform file API rather than a shell command: Windows clears the read-only bit and retries Windows sharing violations, macOS clears the user-immutable flag and retries, and Linux uses unlink with retries. Common roots include Windows `WPS Cloud`/`OneDrive`/`Dropbox`, macOS `~/Library/CloudStorage/*` and `~/Library/Mobile Documents/com~apple~CloudDocs`, and Linux `Nextcloud`/`ownCloud`/`Dropbox`.

Documents use the JSON schema `hadamard-canvas/1`. HTML pages store their full source in `page.html`; canvas/infinite pages store `page.blocks`. Without a project, the desktop app falls back to the configured data location (`~/.hcanvas` by default); `--workspace <dir>` still addresses a store root directly. `--project <dir>` is the recommended project-scoped mode.

## Assets

The **Assets** section of the workspace navigator stores workspace-scoped images and attachments under `.hcanvas/assets/`. Upload with **+** or drop files on the panel; images show thumbnails, other files show a type badge. Every asset gets a stable token URL that survives server restarts and can be inserted into the current Markdown/HTML page or dropped onto a canvas/infinite page as an image block. Deleting an asset warns when the current document still references it.

## Workspace panels

The left workspace navigator and the right inspector sidebar can both be resized by dragging their inner edge; double-click the splitter to collapse a panel (on narrow windows the toggles open an overlay instead; see Responsive sidebars). The top-bar ▤ / ▥ buttons toggle the left and right sidebars, and **Ctrl/Cmd+B** toggles the left navigator. Widths and collapsed state are remembered per Hcanvas profile.

The right sidebar has four tabs:

- **Inspector** — page/block properties, layout, styles, grouping, history and export controls.
- **Layers** — the page's user-layer tree (create, rename, reorder, hide, lock).
- **Proposals** — review queue for changes proposed by agents; accept or reject before they are applied to the document.
- **History** — revision list, read-only preview, diff comparison and restore (see Revision history).

### Responsive sidebars

Below 1100px the right sidebar no longer takes layout width: its toggle opens it as a compact overlay above the canvas. Below 700px the left workspace navigator behaves the same way. Only one overlay is open at a time; **Esc** or a click outside the panel closes it, and **Ctrl/Cmd+B** still toggles the left navigator. Wider windows keep the normal resizable, collapsible layout, with the widths saved per Hcanvas profile restored.

## Search and internal links

Press **Ctrl/Cmd+K** or use the top-bar search button to search the whole project from any document. Results update as you type and cover document titles, page names, canvas block text, Notebook cells, `.hnb.md` Notebook files and Figure captions; filter them by content type, then pick a result to open the exact page, selected block, Notebook cell or Figure.

Every result has **Copy link**, which copies a Markdown link to the stable `hc://` target, and **References**, which lists the documents, pages, blocks, cells and Figures that link to it. **Current page refs** switches the same view to backlinks for the page you are on. `hc://` links address documents, pages, blocks, Notebook cells, Figures and files; opening one navigates inside Hcanvas, and a missing target reports a readable message instead of breaking the page.

## Library

The top-bar **Library** button opens the project library. **Pages** lists reusable page templates saved in this project: **Save current page** stores the current layout, **Add to document** creates a new page from a template, and **Built-in templates** opens the starter set. **Components** saves reusable groups of canvas blocks: select blocks, name the component and choose **Save selection**; it is written to the project at `.hcanvas/library.json`, shared by every document and window, and can be inserted on any Canvas/Infinite page with **Insert**. Components that earlier versions kept in browser storage are migrated into the project library the first time Library opens.

**Agent actions** stores reusable prompts, such as “Summarize this page” or “Check layout and suggest fixes”, and runs them against the current document and page with **Run**; saved actions can be edited or deleted. Library data lives with the project folder.

## Appearance themes

Open **Project Hub → Settings → Appearance** and choose one of four interface styles: **Warm paper** (soft ivory and violet), **Porcelain** (clean white and blue), **Sage** (muted green and stone) or **Midnight** (dark slate and lavender). The selection is applied immediately across the editor and project hub and saved to the app profile, so it survives a reload; no restart is needed.



## Language

Open **Project Hub → Settings → General** and choose **Interface language → English / 中文**. The choice is stored in the app profile (`hcanvas-settings.json`) and shared across projects, windows and upgrades. It switches the interface, Inspector, modals, shortcuts, history, plugin manager and toasts; document content (page text, HTML, file names) is never machine-translated. The desktop window boots in the saved language and the Projects page always exposes the selector.


## Color picker

Color swatches in Inspector (text color, fill, stroke and page background) open an inline picker instead of the native dialog. The saturation/value area and hue slider update the canvas **live** while dragging; the edit is committed as one revision when the picker closes. The picker shows the HEX value, RGB triplet and a readable color name, and includes an eyedropper button on Chromium builds that support the EyeDropper API.

## Typography

Hcanvas bundles **Inter**, **Source Serif 4** and **JetBrains Mono** as variable WOFF2 fonts, and also offers system **Georgia**, **System UI**, **Microsoft YaHei** and **Songti** choices. Selecting a text, shape or Markdown block exposes **Font** in the Inspector; the choice is stored as a CSS font-family stack on the block. HTML pages/blocks can still use arbitrary CSS fonts, but bundled fonts are available for canvas rendering. Standalone HTML/PDF/PNG exports embed the bundled fonts; PPTX maps bundled families to Arial/Georgia/Consolas so decks remain readable on machines without the fonts. Chinese glyphs fall back to installed system CJK fonts.

## Plugin blocks

hcanvas can load declarative block plugins without executing a JavaScript bundle. A plugin is a folder with a `manifest.json`:

```text
<project>/.hcanvas/plugins/<plugin-id>/manifest.json
~/.hadamard/hcanvas/plugins/<plugin-id>/manifest.json
```

Project plugins take precedence; duplicate block types are skipped and reported. The minimal manifest is:

```json
{
  "schema": "hcanvas-plugin/1",
  "id": "sticky-notes",
  "name": "Sticky Notes",
  "version": "1.0.0",
  "apiVersion": "hcanvas-plugin/1",
  "blocks": [{
    "type": "sticky-note",
    "label": "Sticky note",
    "hint": "A small paper note",
    "defaultSize": { "w": 280, "h": 200 },
    "defaultData": { "title": "Sticky note", "body": "Write something here." },
    "fields": [
      { "key": "title", "label": "Title", "kind": "text" },
      { "key": "body", "label": "Body", "kind": "textarea" }
    ],
    "render": "<div style=\"padding:18px;background:#fff7d6\">{{title}}<br>{{body}}</div>"
  }]
}
```

`render` is an HTML template; `{{fieldKey}}` placeholders are HTML-escaped. Inline scripts, iframes, event-handler attributes and `javascript:` URLs are rejected. Supported field kinds are `text`, `textarea`, `color`, `select` and `number`. After adding or editing a manifest, open a Canvas/Infinite page Inspector and click **Reload plugins**; plugin blocks appear under **Plugin blocks**.

Open **Manage** next to the Plugin blocks section to enable/disable installed plugins and use **Create block sample** / **Create page sample** to generate a valid manifest under `.hcanvas/plugins/`. **Gallery** installs the bundled samples (Sticky Notes, Starter Pages); **Import JSON** accepts a pasted or selected manifest and installs it into the project. Project plugins can be removed from the manager with **Remove** (user-level plugins are never removed from a project). Toggle state is persisted in `.hcanvas/plugin-settings.json`; disabled plugins are not registered, so their blocks show the safe unknown-block fallback. A working sample lives at [examples/hcanvas-plugins/sticky-notes/manifest.json](https://github.com/DeconBear/hadamard/blob/main/examples/hcanvas-plugins/sticky-notes/manifest.json). Plugin blocks are stored in the document as normal blocks with a `data` payload, so they survive save/reload, undo/redo, copy/paste and Present. Declarative templates are local, trusted UI content; only install manifests you understand.

### Plugin Studio

Open **Plugins → Manage → New plugin**, or click **Edit** on any installed plugin, to open **Plugin Studio** inside the app. The Studio is a JSON manifest editor with validation and a live preview:

- Edit the block label, fields, default values, HTML template and page presets.
- **Validate** checks the manifest through the same server-side validator used on install.
- **Preview** renders the first block with its default field values.
- **Save & Reload** writes the manifest to `<project>/.hcanvas/plugins/<id>/manifest.json` and reloads the runtime immediately.
- **Duplicate** creates a new id you can customize; user-level plugins are read-only, but can be duplicated into the project.
- **Export** downloads the manifest; project plugins can be removed from the Studio or the manager.

### Plugin actions

A plugin block can expose editable buttons that run safe, declarative canvas operations. Add an `actions` array to a block:

```json
{
  "type": "my-card",
  "label": "My card",
  "render": "<div>{{title}}</div>",
  "actions": [
    { "id": "reset", "label": "Reset", "kind": "set-data", "data": { "title": "Hello" } },
    { "id": "accent", "label": "Accent", "kind": "apply-style", "style": { "color": "#0f766e" } },
    { "id": "insert", "label": "Insert another", "kind": "insert-block", "blockType": "my-card", "text": "More" }
  ]
}
```

Supported action kinds are `set-data` (merge block data), `apply-style` (merge block style), `insert-block` (add a block on the current page) and `add-page-preset` (add a page from the plugin's page templates). Actions still use the normal canvas operation path, so they are undoable and revision-checked. They do not execute arbitrary JavaScript, iframes, event handlers or `javascript:` URLs.

### Sandboxed JavaScript actions

For logic beyond declarative actions, a plugin can opt into a Worker sandbox:

```json
{
  "runtime": "sandbox",
  "script": "self.hcanvas.register({ actions: { bump(ctx) { const n = Number(ctx.block.data.count || 0) + 1; return [{ kind: 'set-data', data: { count: n } }]; } } });",
  "blocks": [{
    "type": "counter-card",
    "label": "Counter",
    "render": "<div>{{count}}</div>",
    "defaultData": { "count": 0 },
    "actions": [{ "id": "bump", "label": "Bump", "kind": "script" }]
  }]
}
```

The script runs in a Web Worker, not in the canvas DOM. It receives `ctx.action`, `ctx.block` and `ctx.page`, and returns an array of allowed effects: `set-data`, `apply-style`, `insert-block` or `add-page-preset`. The host validates every effect, applies it through normal canvas operations and enforces a five-second timeout. A Plugins Studio **Sandbox template** button adds a starter script and a script action. The Worker is a crash and DOM-isolation boundary, not a hard security boundary: only install sandbox plugins you trust.

### Plugin shapes

A plugin can contribute native shapes to the shape picker. Add a `shapes` array to the manifest:

```json
{
  "shapes": [{
    "id": "blob-badge",
    "label": "Blob badge",
    "hint": "A soft badge for status labels",
    "category": "Custom",
    "paths": [
      "M50,3 C88,3 98,42 50,97 C2,42 12,3 50,3 Z",
      "M50,20 C68,20 78,46 50,80 C22,46 32,20 50,20 Z"
    ]
  }]
}
```

Paths use a `0 0 100 100` viewBox. Hcanvas validates them against an SVG-path character whitelist, registers them under the **Custom** category, and renders them with the block's normal fill, stroke, opacity and gradient settings. Plugin shapes work in Canvas blocks, HTML/PNG/PDF export paths that render the canvas, Present and the shape picker. A plugin can contribute blocks, shapes and page presets together.
### Trusted iframe blocks

A block can opt into an isolated iframe when it needs DOM, WebGL or a third-party UI library:

```json
{
  "type": "leaflet-map",
  "label": "Leaflet map",
  "runtime": "iframe",
  "render": "<div id=\"map\"></div><script src=\"https://unpkg.com/leaflet@1.9.4/dist/leaflet.js\"></script><script>/* map code */</script>"
}
```

Iframe blocks are rendered in a `sandbox="allow-scripts"` frame; they cannot read the Hcanvas DOM. Template values are available as `window.hcPluginData`. Double-click the block to enter interaction mode; press Escape to return to canvas editing. This is the supported path for interactive maps, charts and other trusted DOM plugins. See [the Leaflet map example](https://github.com/DeconBear/hadamard/blob/main/examples/hcanvas-plugins/leaflet-map/manifest.json).

### Plugin host

Every loaded manifest is indexed by the client plugin host. The host tracks contributed block types, shapes, page presets, runtime capabilities (`declarative`, `sandbox`, `iframe`) and enabled state; the Plugins manager shows the current host summary. This host is the foundation for future panel, renderer and importer contribution points.
### External renderers

Iframe plugins can call a trusted local render service without giving the sandbox host process access. Declare renderer endpoints in the manifest:

```json
{
  "renderers": [{
    "id": "manim",
    "label": "Manim renderer",
    "kind": "http",
    "endpoint": "http://127.0.0.1:8765/render"
  }]
}
```

Inside an iframe block, call `window.hcRequestRenderer("manim", { scene: source })`. Hcanvas posts a scoped request to the host, calls the endpoint as JSON with a 60-second timeout, and returns the JSON/text result to the same iframe. The renderer service is responsible for its own process isolation, allowlists and output assets. The endpoint must accept browser CORS if it is cross-origin. This is the safe bridge for tools such as Manim: Hcanvas never executes Python directly; the trusted renderer service does.
### Components and plugin blocks

A **plugin block** is a declarative HTML template with manifest-defined fields; it can render custom cards and be edited through its fields, but it does not execute JavaScript. **Components** are plugins marked `component: true`; they appear in the Inspector’s Components section instead of the normal block picker. The built-in **Slider** component is interactive on canvas: drag the track or click a position to change its value; the value is stored in `block.data.value` and is reflected in the Inspector and exports. Other plugin blocks and components are declarative/static unless they add their own interaction in the future.

### Page-template plugins

A plugin can also contribute whole page templates. Add `pagePresets` to the same manifest:

```json
{
  "pagePresets": [{
    "id": "project-brief",
    "label": "Project brief",
    "mode": "canvas",
    "width": 1280,
    "height": 720,
    "background": "#fffdf8",
    "blocks": [
      { "type": "text", "x": 72, "y": 56, "w": 900, "h": 80, "text": "Project brief", "style": { "fontSize": 48, "fontWeight": 700 } },
      { "type": "shape", "x": 72, "y": 250, "w": 340, "h": 220, "shape": "rect", "text": "Goals" }
    ]
  }]
}
```

Modes: `canvas`, `infinite` and `html`. Canvas/infinite templates provide blocks; HTML templates provide an `html` string. Open **Add a page** and use **Plugin page templates**; the new page is created through the normal document operation path and supports undo/redo. A page-template-only manifest does not need a `blocks` array. Sample: [examples/hcanvas-plugins/starter-pages/manifest.json](https://github.com/DeconBear/hadamard/blob/main/examples/hcanvas-plugins/starter-pages/manifest.json).

## Extension platform (v2)

Hcanvas also has a sandboxed extension platform (manifest schema `hcanvas-extension/1`) alongside the legacy declarative plugin blocks. Extensions are plain directories with a `manifest.json`; they can contribute file viewers, workspace tabs, commands, sidecar processes, language kernels, executable code cells and custom page formats. The legacy plugin-block format under `plugins/` keeps working.

### Install locations

| Scope | Directory |
| --- | --- |
| Workspace | `<workspace>/extensions/<id>/manifest.json` |
| User | `~/.hadamard/hcanvas/extensions/<id>/manifest.json` |
| Bundled | shipped first-party extensions (for example the notebook viewer) |
| Legacy v1 plugins | `<workspace>/plugins`, `~/.hadamard/hcanvas/plugins` |

For a project workspace the data directory is `.hcanvas`, so workspace extensions live in `.hcanvas/extensions/`. Use **Plugins → Extensions** to enable/disable, trust, inspect diagnostics, install a folder, or open the Gallery of first-party examples. Discovered extensions are untrusted by default when they declare process capabilities; a trusted workspace remembers the decision in `extensions.json`.

### Trust and capabilities

An extension declares what it needs in `capabilities` and can only use granted surfaces:

- `document` — read/apply document operations through the host.
- `workspace` — read/write files under workspace-relative allowlists.
- `network` — fetch allowlisted hosts through the host proxy (viewers never get raw cross-origin network access).
- `process` — start declared sidecars and terminals, and use user tools.
- `commands`, `menus`, `keybindings`, `configuration` — UI contributions.

The trust dialog lists the declared capabilities, sidecar commands, kernels and network allowlists before anything is started. The extension manager also exposes a workspace **Restricted Mode** toggle and a **Gallery** of first-party examples when running from a source checkout. **Restricted Mode** blocks sidecars, kernels and process-backed commands for the workspace regardless of individual extension trust. Extension code never runs in the Node/Electron process:

- iframe viewers run in an opaque-origin sandbox (`sandbox="allow-scripts"`, no `allow-same-origin`) with a CSP that only permits host-served assets.
- sidecars are separate processes started with argv arrays (`shell: false`), a filtered environment, and supervised lifecycle.
- declarative canvas blocks have no JavaScript execution.

### Manifest

```json
{
  "schema": "hcanvas-extension/1",
  "id": "com.example.json-viewer",
  "name": "JSON Viewer",
  "version": "0.1.0",
  "engines": { "hcanvas": ">=0.2.0" },
  "capabilities": {},
  "contributes": {
    "formats": [{ "id": "json", "label": "JSON", "extensions": [".json"], "viewer": "json.viewer", "surfaces": ["file"] }],
    "viewers": [{ "id": "json.viewer", "type": "iframe", "entry": "ui/entry.html", "surfaces": ["file"] }],
    "views": [{ "id": "json.tools", "title": "JSON tools", "slot": "workspace-tab", "viewer": "json.viewer" }],
    "commands": [{ "id": "json.open", "title": "JSON: Open tools", "category": "JSON", "exec": { "kind": "view", "viewId": "json.tools" } }]
  }
}
```

Contribution kinds include `formats`, `viewers`, `views`, `commands`, `menus`, `keybindings`, `sidecars`, `kernels`, `canvas.blocks`, `canvas.shapes`, `pagePresets`, `configuration`, `tools` and `terminals`. A viewer declares where it can render through `surfaces`: `file`, `tab` and/or `page`.

### File viewers

A format maps extensions to a viewer. Opening a matching file from **Files** mounts the viewer in a workspace tab:

```html
<script src="/api/extension-sdk/hc-extension-api.js"></script>
<script>
  const hc = await HcanvasView.acquire();
  const { rootId, path } = hc.context.file;
  const { content } = await hc.files.read(rootId, path);
  document.getElementById('out').textContent = content;
</script>
```

The SDK exposes `hc.context` (`surface`, `file`, `page`), `hc.files` (read/stat/write within the granted workspace), `hc.document` (read/apply ops for document surfaces), `hc.commands`, `hc.config`, `hc.ui` (toast/title), `hc.sidecars` and `hc.kernels`. Viewer requests time out after 30 seconds; sidecar-backed viewer requests use a longer host budget. Network access must go through `hc.network.fetch` and is host-allowlisted.

### Commands and workspace views

A contributed `view` mounts its viewer as a workspace tab. A `command` adds an entry to the command palette; `exec.kind` can be `view` (open a tab), `command` (run another host command) or `script` where supported. The examples below use this path to open a C++ toolbox or an Octave console without touching the app shell.

### Terminal, Output and Problems

The command palette includes **Terminal: Toggle terminal panel**, a bottom dock backed by a real PTY session rendered with xterm.js. A profile selector lists manifest-contributed terminals (or the platform default shell); typing is forwarded to the PTY, resizing is synced, and **Restart** creates a fresh session. The adjacent **Output** tab collects sidecar stderr/log records from the runtime event stream, and the **Problems** tab lists diagnostics parsed from user-tool output (`file:line:col: error|warning: message`). Terminal and tool execution require a trusted workspace; when node-pty is unavailable the dock reports it instead of failing silently.

### User tools

A manifest can declare small argv-only tools under `contributes.tools`:

```json
{
  "capabilities": { "process": { "tools": ["cpp.version"] } },
  "contributes": {
    "tools": [{ "id": "cpp.version", "label": "C++ compiler version", "command": ["g++", "--version"], "cwd": "extension", "output": "terminal" }]
  }
}
```

Run them with **Tools: Run a contributed tool**. Commands are spawned with `shell: false`, a filtered environment, the extension folder (or workspace) as cwd and an output cap; both the workspace and the extension must be trusted. stdout/stderr are shown in the bottom Output panel, and compiler-style diagnostics are collected in Problems. The C++ toolbox example contributes a version tool and a deliberately failing syntax-check tool for this flow.

### Sidecars

Sidecars are supervised long-running services for toolchains, language servers and renderers. A manifest declares the executable, protocol and allowed requests:

```json
{
  "sidecars": [{
    "id": "cpp-runner",
    "command": ["node", "sidecar/cpp_runner.mjs"],
    "cwd": "extension",
    "role": "service",
    "protocol": "jsonrpc-stdio",
    "requests": [{ "method": "run", "timeoutMs": 120000 }],
    "limits": { "maxStdoutBytes": 4194304, "maxStderrBytes": 1048576 }
  }]
}
```

Supported protocols are JSON-RPC 2.0 over stdio (LSP `Content-Length` framing) and raw line protocols where declared. The host starts sidecars only after trust; it keeps stderr/stdout limits, request timeouts, a shutdown handshake and a tree kill. Viewers call them with `hc.sidecars.request(sidecarId, method, params)` and receive `onOutput`, `onProgress` and `done`.

Examples: [C++ Toolbox](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/cpp-toolbox), [GNU Octave Console](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/octave-console).

### Kernels and executable cells

A kernel contribution describes a language and a sidecar command implementing the Hcanvas kernel protocol (HKP): `initialize`, `execute`, `interrupt`, `shutdown` over the same framed stdio transport. Canvas `exec` blocks and both file and page notebooks share one kernel session per scope (document, file or page), stream stdout/stderr/display MIME values, and persist the last outputs in the document or notebook cache.

- **Cell: Insert code cell** adds an executable cell to a canvas page.
- **Cell: Run all code cells** runs every cell on the page in order.
- The Python kernel example is a real persistent kernel with globals, `hc_display(...)`, matplotlib figures and structured tracebacks: [python-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/python-kernel).
- The C++ kernel example compiles each cell with g++/clang++ and streams compiler/runtime output; code without `int main` is wrapped in a main(), and C++ cells do not keep variables between cells: [cpp-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/cpp-kernel).
- The GNU Octave kernel example keeps one interactive Octave process alive so variables persist across canvas cells and notebook cells, streams text output, and captures newly created figures as PNG: [octave-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/octave-kernel). Interrupt/restart resets Octave state.
- **Notebook pages** are created from **Pages → Add a page → Notebook**. Every code cell picks its own kernel (Python, GNU Octave, C++, ...); Markdown is edited directly in place without cell frames or an edit mode — click into the rendered text and type, use Ctrl/Cmd+B/I/U to format, and the HTML is converted back to Markdown on blur/autosave. Click the notebook title in the toolbar to rename the page inline (Enter applies, Esc cancels); the Pages list and workspace tab update immediately. The Inspector omits its duplicate page-name field for Notebook pages and uses this inline title instead. To hand selected cells to an external agent, right-click and copy the document/page CLI command; there is no Notebook Agent button. Markdown supports GFM (headings, lists, tables, task lists, fenced code, links/images) and KaTeX math. Outputs render text, HTML, JSON, images and video; Python cells can call `display_video("clip.mp4")` (or `hc_display_video`) to show a local MP4/WebM/Ogg or a Manim render, persisted as a workspace asset (12 MB inline limit). Sources, selected kernels and outputs are stored in `page.extension.data`, i.e. inside the document JSON in the workspace's docs folder (`.hcanvas/docs/` for project workspaces), not as a separate file. The bundled **Hadamard Notebook** viewer still opens `.hnb.md` files for compatibility: Markdown + fenced executable cells, Run / Run all / Restart, autosave, output caching and HTML export. The main **Run all** button switches to **Stop all** while any task is active; clicking the same button stops execution, and completion or cancellation restores Run all.
- **Notebook references**: **Add to canvas** on a code cell creates a `notebook-ref` block on Canvas/Infinite, showing the whole cell, source only, or output only. `data.notebookReference` stores only the versioned source, `cellId` and `view`: native pages use `{ kind: "page", docId, pageId }`, while files use `{ kind: "file", rootId, path }`. Source and output remain Notebook-owned, runs refresh the resolved result, and the Inspector can switch views, refresh, or open and focus the source cell. Missing sources leave a diagnostic reference that can recover after restoration; Use **▶** on a reference to run and persist the source result without leaving the canvas; moving, deleting, or undoing a reference never edits the Notebook. The left **Outline** navigates all headings, and Notebook shares `#` and `/` commands with Markdown pages for tables, formulas, tasks, note blocks and runnable code. A click on a formula selects it (double-click edits it) and `Ctrl/Cmd+C` copies only its raw LaTeX (no `$` delimiters or Markdown markers). SVG images show a **Source** button at their top-right for switching between the rendered preview and source; every Markdown image and every code-output image/video has a drag handle for changing its displayed size. Notebook Markdown also supports the collapsible `:::note` block, inserted with **+ Note** or the floating **+** menu. Press **Ctrl/Cmd+Shift+Enter** in a Notebook to run all cells. The notebook remembers its scroll position when you switch tabs/pages or refresh, and the top refresh button reloads a `.hnb.md` viewer (and notebook pages) from disk in place instead of leaving the tab on the canvas.
- Kernel sessions are scoped and disposable; interrupts escalate from cooperative cancel to restart.

### Custom page formats

An extension viewer can render a whole page instead of a file. A page created for an extension stores `mode: "extension"` and `extension: { format, data }`; the viewer declares the `page` surface and reads the data through `hc.document.read()`. Use **Page: Add extension page** in the command palette to create one from installed page-capable formats.

```json
{
  "formats": [{ "id": "board-page", "label": "Board page", "extensions": [".board.json"], "viewer": "board.viewer", "surfaces": ["file", "page"] }],
  "viewers": [{ "id": "board.viewer", "type": "iframe", "entry": "ui/entry.html", "surfaces": ["file", "page"] }]
}
```

Extension pages participate in the normal page list, undo/redo and revision history, but blocks cannot be added to them. The built-in Notebook page uses this mechanism (format `hadamard-notebook`) and stores its cells and outputs in the page data. Presenting extension pages mounts the page viewer; exporting them is not supported yet and reports a readable message instead of producing a broken file. Example: [page-board](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/page-board).

### Bundled and example extensions

| Example | What it demonstrates |
| --- | --- |
| [svg-viewer](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/svg-viewer) | Minimal sandboxed file viewer |
| [json-viewer](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/json-viewer) | Formatted file viewer |
| [manim-http](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/manim-http) | Viewer + host renderer bridge for Manim |
| [python-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/python-kernel) | HKP kernel, charts, outputs |
| [cpp-toolbox](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/cpp-toolbox) | Sidecar compilation/run UI |
| [cpp-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/cpp-kernel) | Compile-and-run C++ kernel for cells and notebooks |
| [octave-console](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/octave-console) | Sidecar REPL UI for GNU Octave |
| [octave-kernel](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/octave-kernel) | Persistent Octave kernel for canvas cells and notebooks |
| [map-viewer](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/map-viewer) | Offline GeoJSON map viewer |
| [three-d-viewer](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/three-d-viewer) | WebGL OBJ viewer |
| [page-board](https://github.com/DeconBear/hadamard/tree/main/examples/hcanvas-extensions/page-board) | Custom extension page format |

Copy an example folder into `<workspace>/extensions/`, trust it if it declares process capabilities, and use the command palette or Files to open it. Legacy plugin blocks, renderers and page templates are documented in the sections above and remain supported.

### Extension SDK and validation

Type declarations and copy-paste templates for manifests, iframe viewers and sidecar services live in `src/hcanvas/sdk/`. Validate a manifest before installing:

```bash
npm run build:hcanvas
npm run hcanvas:extension:validate -- path/to/extension/manifest.json
```

The validator uses the same schema as the app and reports diagnostics with a stable path. The runtime SDK served to viewers is always the host version at `/api/extension-sdk/hc-extension-api.js`; do not bundle your own copy.

