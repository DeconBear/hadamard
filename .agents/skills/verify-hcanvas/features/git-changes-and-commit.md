# Git changes and commit

The Git sidebar lets a user see the project's working changes, inspect a diff
(including Hcanvas semantic document diffs), stage files and make an explicit
commit. Hcanvas revisions stay automatic; a Git commit is never automatic.

## Sub-features

- `git-open` opens the seventh sidebar section or the top-bar branch chip; a
  project with no repository offers **Initialize Git** (no auto add/commit).
- `git-changes` groups changes as conflicted, staged, unstaged and untracked,
  with counts and a first-500 disclosure.
- `git-diff` opens a worktree diff in a view tab (unified default,
  side-by-side toggle); `.hcanvas/docs/*.json` opens a semantic page/block diff
  by default with a Raw JSON toggle.
- `git-stage` stages/unstages one file or all, discards tracked edits after a
  confirmation, and writes an ignore rule for a file, directory or extension.
- `git-commit` requires a non-empty message, offers amend, shows built-in tips,
  links to repo guides (`CONTRIBUTING.md`, `AGENTS.md`) and the last five commit
  examples.
- `git-identity` prompts for a missing Git identity and saves it repo-locally.
- The CLI exposes the same read/write surface explicitly: `node bin/hcanvas.js
  git status|diff|stage|commit ...` (run `node bin/hcanvas.js git --help`).

## How to get to it (user POV)

- Click the **Git** item in the left workspace navigator
  (`[data-sidebar-target="git"]`), then the **Changes** tab
  (`#gitChangesTab`, selected by default).
- Click the top-bar branch/dirty chip (`#gitBranchChip`) to focus the Git
  section.
- In each change row, click the row/path (or its `data-git-action="open-diff"`
  control) for a diff; use **Stage**, **Unstage**, **Discard** or **Ignore**.
- Use **Stage all** / **Unstage all**, type in the commit message box and press
  **Commit**; expand **Commit guidance** for tips and examples.
- From a terminal: `node bin/hcanvas.js git status --project <project> --pretty`.

## Driving it with verify-hcanvas

Preconditions:

- `npm run build` is current and `doctor` reported only PASS for the run.
- Launch and doctor with a fresh run id:

  ```bash
  RUN=git-changes-proof
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id "$RUN" --seed git
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id "$RUN"
  ```

- Read `plan/verify-hcanvas/$RUN/session.json` for `url`, `token`, `docPath`,
  `projectDir`. The seed is on `main` with
  `counts = {staged:0, unstaged:3, untracked:2, conflicted:0}`, and the helper
  warmed the Skills guide so no extra untracked file appears mid-run.
- The helper command `node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs
  drive git-changes --run-id "$RUN"` executes the bullets below and writes the
  evidence named in each step. Otherwise use Playwright with a 1500×1000
  viewport against `session.url`.

- **Open Git.** Navigate to `session.url` and wait for seven
  `.workspace-nav-item` nodes. Click `[data-sidebar-target="git"]`; wait for
  `#gitViews:not(.hidden)` and a `.git-change-row`. The branch chip has
  `data-git-branch="main"` and `data-git-dirty-count` equal to the sum of the
  state counts (5). Capture `01-git-changes.png`.
- **Read the baseline.** With the token header, `GET /api/git/state` returns
  `repo.branch === "main"`, `counts.staged === 0`, `counts.unstaged === 3`,
  `counts.untracked === 2`, and a file entry for `session.docPath`. Save it as
  `state-before.json`.
- **Inspect the Hcanvas semantic diff.** Find the change row containing the doc
  filename (use `data-git-path === session.docPath` when constructing the
  locator; filter by filename to avoid CSS escaping) and click its
  `[data-git-action="open-diff"]` control. Wait for
  `.git-diff-shell[data-git-diff-kind="worktree"]` and `.git-semantic-diff`.
  The semantic text shows the page rename from `Verification overview` to
  `Verification overview — working change` (the owner node says page, not raw
  JSON). Screenshot `02-semantic-diff.png`. Toggle
  `[data-git-diff-format="raw"]` and `[data-git-diff-view="split"]` to confirm
  the Raw JSON and side-by-side views exist; then close the tab with
  `.workspace-tab.view-tab .tab-close` and wait for `.git-diff-shell` to go
  away.
- **Stage all.** Click `#gitStageAllBtn` and poll `/api/git/state` until
  `counts.staged === 5`, `counts.unstaged === 0`, `counts.untracked === 0`,
  `counts.conflicted === 0`. If a concurrently created file remains untracked,
  click `#gitRefreshBtn` and click `#gitStageAllBtn` again (the helper retries up
  to three times); do not proceed while counts are non-zero.
- **Commit from the UI.** Fill `#gitCommitMessage` with
  `Verify Git changes from the verify-hcanvas skill` and click
  `#gitCommitBtn`. Poll `/api/git/state` for a changed `repo.sha` and all
  counts zero. Save it as `state-after.json`. `GET /api/git/log?scope=all&limit=20`
  must show that subject at the new SHA, and
  `git -C <projectDir> log -1 --pretty=%s` must equal the message. Capture
  `03-after-commit.png`.
- **Empty-message guard (optional fresh run).** With a change staged and
  `#gitCommitMessage` empty, click `#gitCommitBtn`: a toast containing
  `commit message` appears and `repo.sha` does not change.
- **Cleanup and result.** Run `cleanup --run-id "$RUN"` and verify the evidence
  directory remains. `result.json.passed` must be `true`, with
  `beforeSha !== afterSha`, `afterCounts` all zero, and no browser page errors.
- **Deep coverage.** `npm run test:hcanvas:git:e2e` is the canonical 40-check
  flow (init, identity, ignore, discard, amend, branches, merge conflict,
  Continue/Abort, delete, revert, restore, push/fetch, CLI) for the remaining
  sub-features.

## Gotchas

- `#gitBranchChip` is hidden below ~1100 px; use a 1500×1000 viewport.
- The Git History toolbar (`#gitCompareBtn`, `#gitFetchBtn`, `#gitPullBtn`,
  `#gitPushBtn`) is only in History view; switch `#gitHistoryTab` first.
  `#gitBranchManagerBtn` is the state-header branch pill (opens branch
  management from either tab); `#gitMergeBtn` is also in the state head.
- `#gitCommitGuide` is a collapsed `<details>`; its examples are not visible
  until `#gitCommitGuide summary` is clicked.
- After a UI write, wait for `#gitPanel[aria-busy="false"]`. Reading
  `/api/git/state` can see the new state before the UI's buttons unlock.
- `GET /api/git/state` can include a background Skills-guide file that the UI
  had not loaded when Stage all was clicked; that is why the helper refreshes and
  retries. A concurrent writer must eventually make the count check fail.
- `.hcanvas` files are ordinary Git files here (only the normal
  `.hcanvas/.gitignore` applies). The semantic diff is automatic only for
  `.hcanvas/docs/*.json`; do not hand-edit those JSON files — use the document UI
  or API.
- Do not assert button copy: labels are localized. Prefer
  `data-git-*` attributes, ids, state JSON, SHA and counts.
- A failed drive leaves the server running for inspection; always run
  `cleanup --run-id "$RUN"` before relaunching. Never reuse a cleaned run id.
