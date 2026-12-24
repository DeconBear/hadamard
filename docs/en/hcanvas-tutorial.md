---
title: "Hcanvas Illustrated Guide: Projects to Automated Documents"
description: "Learn projects, Markdown, Notebook, annotations, background jobs and tab caching through real UI screenshots."
---

# Hcanvas Illustrated Guide

This guide uses a hardware design review as a practical example. You can complete the workflow entirely in the UI—no Agent knowledge is required.

## 1. Projects and canvases are independent windows

The project home supports search, favorites and creating a project from a folder. A project card opens its canvas in a new window, leaving the project home available.

The **Project** button in a canvas also opens a separate project-manager window instead of replacing the canvas. There is no Back to canvas button because the two surfaces are independent.

![Project home and independent project management](<../assets/hcanvas/tutorial/project-home.png>)

## 2. Build a review document with Markdown

Choose **Pages → New page → Markdown · A4**. Edit text directly and type `/` to insert blocks.

![Markdown rich-text editor](<../assets/hcanvas/tutorial/markdown-editor.png>)

| Action | How |
| --- | --- |
| Headings and lists | Type `#`, `-` or `1.`, or use the `/` menu |
| Tasks | Click a checkbox to persist `[x]` / `[ ]` |
| Links, images, files and video | Insert a URL or upload a local file |
| Columns | Create 2–4 independently editable columns |
| Templates | Insert a preset or choose Save as template for your own reusable content |
| Sub-documents | Link another `doc_…` ID and click to open it |
| Sync blocks | Blocks with the same sync group ID share content |

Enhanced tables support editable cells, row/column insertion and deletion, filtering and per-column sorting. Controls and filter state are not serialized into Markdown.

The **↵** button on a code block switches between wrapped lines and horizontal scrolling. Each block remembers its setting.

## 3. Review with notes and todos

Select text and choose **+ Annotation** next to the selection. Write a **Note** for discussion context or a **Todo** for follow-up work.

![Selection notes, todos and the completed section](<../assets/hcanvas/tutorial/annotations.png>)

Annotations keep the selected excerpt and target page. Edit them inline in the sidebar. Completed todos move into a collapsible **Completed** section and can be reopened. Agents can use `hcanvas annotations` or `hcanvas_annotations` for the same operations.

## 4. Combine prose, code and outputs in Notebook

Open a `.hnb.md` file or create a Notebook page. Markdown cells explain the analysis; code cells perform it; source and outputs stay in the same workflow.

![Notebook Markdown and code cells](<../assets/hcanvas/tutorial/notebook.png>)

Use **Run all / Run options** for execution, **+ Code / + Markdown / + Note** to add cells, **Outline** for navigation, and **↵** to toggle code wrapping. **Add to canvas** references a cell or output without duplicating its content.

Use interactive execution for analysis. For recurring work, create a background job instead of running an infinite loop in a cell.

## 5. Schedule HTTP jobs that update documents

Choose **Jobs** in the Notebook toolbar.

![Background job management and run history](<../assets/hcanvas/tutorial/background-jobs.png>)

Configure a source URL, interval, text/JSON response format and optional JSONPath such as `data.message`. Select a target document/page and choose **Append on change** or **Replace marked region**.

Jobs support run-now, enable/disable, deletion and recent history. A content hash suppresses no-op revisions, so only actual changes update the document.

> Jobs run while Hcanvas is open; Windows logon autostart is not included. Private-network URLs require an explicit opt-in. External HTML is escaped to plain text. Respect the source site's terms and rate limits.

CLI equivalent:

~~~bash
hcanvas jobs list
hcanvas jobs add --url https://example.com/api/news --doc doc_xxx --page page_xxx --format json --json-path data.message --interval 300
hcanvas jobs run job_xxx
hcanvas jobs disable job_xxx
hcanvas jobs enable job_xxx
~~~

The **Jobs** dialog above is the simplest way to create a task. On the CLI, `jobs add --url` is always the target URL to fetch, never the Hcanvas service address. Use `--service-url` when you need an explicit service endpoint (and `--token` for its token). For other commands, `--url` remains a service-address alias.

## 6. Text, CSV and tab state

Text, CSV and code editors have the same icon-only **↵** action in the toolbar. The wrapping preference is remembered per file.

![CSV editor and wrapping control](<../assets/hcanvas/tutorial/files-and-tabs.png>)

Hcanvas preserves the state of open tabs where practical:

- Switching file, Notebook, PDF, Revision diff or canvas tabs preserves scroll position, PDF state, editor state and canvas pan/zoom.
- Reactivating a tab checks the disk/document version. Unchanged content keeps the live DOM, editor history and scroll position; changed clean content refreshes.
- Tabs inactive for more than three hours are checked on return while preserving view state. This is a version checkpoint, not a periodic purge or unconditional rebuild.
- Dirty files and Notebooks are never discarded by cache expiry or external deletion; their conflict recovery UI remains available.
- External changes are compared with editor state. Conflicts offer reload, overwrite or save-copy choices instead of silently overwriting edits.
- **Refresh** reloads the current file/document immediately.
- Right-click a tab to close the current, all or other tabs. Closing a tab does not delete the underlying page or file.

When a file disappears from disk, a clean tab closes automatically; a dirty tab remains available so you can save a copy.

## 7. CLI quick reference

~~~bash
hcanvas read --format outline
hcanvas apply --ops-file changes.json --base-revision 5 --actor my-agent

hcanvas annotations list
hcanvas annotations add --text "Check pulse power" --kind todo --selection "TVS clamp"

hcanvas jobs list
hcanvas jobs run job_xxx

hcanvas audit list --limit 20
~~~

## Next steps

- [Hcanvas Quickstart](./hcanvas.md): installation, page types, settings and full feature reference.
- [Hcanvas Reference](./hadamard-canvas.md): CLI, data model and storage.
- [Extension Development](./hcanvas-extensions.md): kernels and extension packages.
