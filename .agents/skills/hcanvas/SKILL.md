---
name: hcanvas
description: Read, create, edit, review, and export Hadamard Canvas (Hcanvas) documents through the hcanvas CLI. Use for Hcanvas or .hcanvas projects, canvas pages, Markdown/HTML blocks, Notebooks, notes, annotations, proposals, assets, or when the user refers to "this canvas".
---

# Hcanvas

Hcanvas is a local document model shared by humans and agents. Work through the
`hcanvas` CLI and its JSON API; do not edit `.hcanvas/docs/*.json`, `state.json`,
or `workspace.json` directly.

## Start

1. Run `hcanvas context --json` first when the user refers to "this canvas", the
   open page/selection, or an active Hcanvas window. It returns the active
   document, page, selection, and revision.
2. If there is no running service, run `hcanvas projects list`, choose the
   workspace, and start it with `hcanvas desktop --project <dir>` (or
   `--workspace <dir>`). Ask before opening a window. In a headless or
   browser-only environment, start the local server instead with
   `hcanvas serve --workspace <dir> --port 4319` and use the printed URL/token.
3. If no document is active or the context is ambiguous, run `hcanvas docs list`
   and ask which document to use before any write.
4. To activate a real Hcanvas window page, run
   `hcanvas open <doc> --page <pageId>`. Add `--session <windowSessionId>` when
   multiple windows are connected; `hcanvas agent windows` lists the sessions.
   This is UI navigation, not a content edit. Use `hcanvas open settings` to open
   the Settings dialog, or `hcanvas open app` to launch the desktop app.
   Manage supported preferences with `hcanvas settings get [key]` and
   `hcanvas settings set <key> <value>` (`appearance`, `language`,
   `notebook.defaultKernel`, `notebook.outputCacheBytes`,
   `notebook.htmlExportIncludeOutputs`, `runtimes.python|octave|cpp`).
5. For the full command list run `hcanvas guide` (usage plus agent notes) or
   `hcanvas --help`. Read `.hcanvas/CLI.md` inside the workspace for
   workspace-specific examples. Use `hcanvas schema scene|ops|layout` for
   machine-readable shapes.

When the workspace is not the current directory, pass `--workspace <dir>` or
`--project <dir>` to each command. All commands print JSON; add `--pretty` for
readable output.

## Read before writing

- `hcanvas read <doc> --format outline` for the document structure.
- `hcanvas read <doc> --format layout` for a compact page/block view.
- `hcanvas read <doc> --format html --page <pageId>` when HTML is relevant.
- `hcanvas lint <doc>` for structure and content checks.
- `hcanvas annotations list <doc>` for review notes; open annotations are also
  included in `hcanvas context`.

Record the latest revision returned by context or read. Document resolution is:
explicit id/title/URL, then `--doc` / `HCANVAS_DOC`, then active session, then a
unique document.

## Write

- Build the ops JSON from `hcanvas schema ops`. Dry-run first:
  `hcanvas apply <doc> --ops-file ops.json --base-revision <rev> --actor <name> --dry-run`
  then run the same command without `--dry-run`.
- Use the latest revision. Exit code 2 means the revision is stale: re-read the
  document, rebuild the ops, and retry once.
- For human review, use
  `hcanvas propose <doc> --ops-file ops.json --base-revision <rev> --intent "<text>"`.
  Read feedback with `hcanvas proposal list <doc>` and
  `hcanvas proposal feedback <doc> <proposalId> --text`; only accept or reject
  when the user asks.
- For new pages, use `hcanvas schema scene`, then
  `hcanvas compose scene.json <doc> --base-revision <rev> [--dry-run]`. Prefer
  compose or `hcanvas template list` over hand-calculating x/y/w/h.
- For HTML edits, patch `data-hc-id` targets instead of rewriting the whole
  document.
- After a write, re-read or lint the document and report the new revision. Keep
  writes within the scope the user asked for.

## Other workflows

- Notes: `hcanvas notes <doc>` / `hcanvas notes <doc> --set "<markdown>"`.
- Annotations: `hcanvas annotations list|add|edit|complete|delete ...`.
- Assets: `hcanvas assets list`, `hcanvas assets upload <file> --name <name>`.
- Multi-agent: `hcanvas sessions create <doc> --actor <name>`, then set
  `HCANVAS_SESSION` and run `hcanvas context --json` again.
- Export: `hcanvas export <doc> --format png|pdf|pptx|pptx-editable|docx|html --out <file>`.
- Health: `hcanvas doctor`.
