# Documents and pages

Hcanvas documents hold ordered pages. A user can browse documents and pages,
create a page from a preset, rename pages, edit rich content, and see the change
persist after a reload. The document revision model and Git commits are separate.

## Sub-features

- `docs-list` shows the workspace documents in the **Documents** sidebar
  (`canvases`) with a sidebar filter and document counts.
- `pages-list` shows the active document's pages in the **Pages** sidebar,
  including keyboard arrow/Enter navigation and the active page marker.
- `page-presets` opens `#addPageMini` and creates a page from a preset such as
  `canvas-16-9` (HTML canvas) or `markdown-a4` (Markdown).
- `page-rename` lets F2 focus `#pageName`; the new name persists in the
  document JSON.
- `markdown-edit` edits a Markdown page in its contenteditable document frame
  and autosaves; a reload shows the same content.
- `doc-title` edits the active document title with `#docTitle` (the header also
  shows the active title).
- `tabs` keeps multiple canvas/file tabs open and lets a user close one without
  deleting its page.

## How to get to it (user POV)

- Use the left workspace navigator: **Documents** (`canvases`) for `#docsList`
  and **Pages** (`pages`) for `#pagesList`; the active document header is
  `#docTitle`.
- In Pages, click a page to open it; focus a `.page-open` and press
  `ArrowUp`/`ArrowDown` then `Enter` to change pages; press `F2` to rename the
  active page in `#pageName`.
- Click `#addPageMini` (the sidebar add button) and choose a preset such as
  `[data-preset="markdown-a4"]` or `[data-preset="canvas-16-9"]`.
- Edit HTML or Markdown text directly in the page; Markdown pages are a
  contenteditable `.html-page-surface iframe`.
- From a terminal: `node bin/hcanvas.js read --doc <id> --format outline` or
  `node bin/hcanvas.js docs list --project <project> --pretty`.

## Driving it with verify-hcanvas

Preconditions:

- A fresh isolated run is launched and `doctor` passed:

  ```bash
  RUN=documents-proof
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id "$RUN" --seed git
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id "$RUN"
  ```

- Read `session.json` for `url`, `token`, `docId`. The seed document is
  `Hcanvas verification document` with its first page renamed to
  `Verification overview — working change`; it starts with 3 pages. Use a
  1500×1000 Playwright viewport.
- The canonical deep suite for this area is `npm run test:hcanvas:e2e` (133
  checks; it exercises pages, Markdown editing, tabs, files, assets and history).
  The steps below are the small user-path proof.

- **Documents list.** Open `session.url`, wait for seven
  `.workspace-nav-item` nodes; click `[data-sidebar-target="canvases"]` and wait
  for `#docsList .doc-item`. The list includes `Hcanvas verification document`.
  Fill `.sidebar-filter input` with `verification`; the visible doc count
  narrows (locator `#docsList .doc-item:visible`). Clear the filter and assert the
  full list is back. Screenshot.
- **Pages list and rename.** Click `[data-sidebar-target="pages"]`; wait for
  `#pagesList .page-item` and the seeded page name in the list. Click that
  `.page-open`, then press `F2`; assert `document.activeElement ===
  document.querySelector('#pageName')`. Fill `#pageName` with
  `Verification page`, press Enter/blur, and poll `GET /api/docs/<docId>` until a
  page has that name (do not only read the input value).
- **New Markdown page.** Click `#addPageMini`; click
  `[data-preset="markdown-a4"]`; wait for the active `.canvas-tab` and for the
  page count in `GET /api/docs/<docId>` to increase from 3 to 4. Fixed sleeps are
  not sufficient — poll the document.
- **Edit and persist.** Locate the Markdown body with
  `page.frameLocator('.html-page-surface iframe').locator('body')`, click it,
  press `Control+End`, type `verify-hcanvas markdown edit`, and wait until
  `/api/docs/<docId>` contains that marker. Reload the page, reopen Pages, and
  confirm the text is still rendered — this is the second view that proves
  autosave. Screenshot the page and save the document JSON response.
- **Title entry.** Click `#docTitle`, change the title to
  `Hcanvas verification document — edited`, commit with Enter/blur, and poll
  `/api/docs` until the title matches. Reload if you need the visible header to
  update; the API value is the persisted state.
- **Cleanup.** Run `cleanup --run-id "$RUN"`; the screenshots and JSON responses
  saved in `plan/verify-hcanvas/$RUN/` must remain.

## Gotchas

- `[data-sidebar-target="canvases"]` is the **Documents** list (`#docsList`);
  `[data-sidebar-target="pages"]` is the **Pages** list (`#pagesList`). A fresh
  profile opens on Pages by default; click a section explicitly rather than
  assuming the initial sidebar.
- There is no topbar add-page button in the current UI. Use the sidebar's
  `#addPageMini` then a `[data-preset="..."]` option.
- Markdown content lives in `page.frameLocator('.html-page-surface iframe')`, not
  in the outer document; `page.locator('body')` will not see it.
- Autosave is asynchronous. Poll `/api/docs/<docId>` for the text marker before
  reloading; a quick reload can land before the write and look like data loss.
- `#pageName` is a plain input: F2 only opens/focuses it. Commit the change (Enter
  or blur) and verify the API value; the draft input value is not proof.
- The seed's working changes are intentional: document edits add another dirty
  file or history snapshot. Use a fresh run id for the Git Changes proof, not a
  clean-tree reset.
- Do not delete seed pages or edit `.hcanvas/docs/*.json` by hand; add a new page
  and use the UI/API for the proof.
- Button labels are localized; assert ids, `data-*` attributes and API state.
