# Git history and compare

History shows the commit graph for local/remote branches and tags, lets a user
open a commit's first-parent diff, compare any two refs (or the working tree),
manage local branches, merge, revert and restore one file from an older commit.

## Sub-features

- `history-graph` draws a connected commit graph (one `.git-history-graph`
  overlay) for all local/remote branches and tags, with an all-branches /
  current-branch scope toggle and 200-commit pages plus Load more.
- `history-select` selects a commit row without leaving History and shows the
  `#gitCommitInspector` card (subject, refs, body, author, parents). ArrowUp/Down
  and Home/End move selection; Enter or double-click opens the diff.
- `commit-detail` opens a commit tab from `#gitCommitViewBtn` with message,
  author/date, changed files and first-parent diff; Hcanvas documents get the
  same semantic/raw diff toggle. `#gitCommitCompareBtn` compares the selected
  commit to WORKTREE and `#gitCommitCopyShaBtn` copies its full SHA.
- `compare-refs` opens a Compare dialog for any two refs or `WORKTREE`, swaps
  them, and renders the same file list and diff views.
- `branch-manager` creates a branch from HEAD or a ref (with switch-after-create),
  switches, renames, and deletes merged branches with `branch -d`.
- `merge` merges another local branch into the current branch
  (`#gitMergeBtn` or the branch row's **Merge…**), with ff-if-possible,
  conflict → Changes → Continue/Abort.
- `revert-restore` reverts a commit (conflicts go through Continue/Abort) and
  restores a single file to the version of a chosen commit.
- The CLI mirrors reads and explicit writes: `node bin/hcanvas.js git log|compare|diff`,
  `git branch ...`, `git merge`, `git revert`, `git restore`.

## How to get to it (user POV)

- In the **Git** sidebar choose the **History** tab (`#gitHistoryTab`).
- Click any commit row to select it; the inspector above the list offers
  **View changes** (`#gitCommitViewBtn`), **Compare to worktree**
  (`#gitCommitCompareBtn`) and **Copy SHA** (`#gitCommitCopyShaBtn`).
  Double-click a row or press Enter to open its detail tab; click a file in its
  changed-file list to see that file's diff.
- Choose **Compare…** (`#gitCompareBtn`), pick base and head (including
  `WORKTREE`), then Compare. The dialog starts from the selected commit.
- Click the branch pill (`#gitBranchManagerBtn`) in the state header for
  create/switch/rename/delete and per-branch **Merge…**; or choose the
  always-visible **Merge…** button (`#gitMergeBtn`) in the state header.
- Inside a commit diff, use **Revert commit** or **Restore file to this version**.
- From a terminal: `node bin/hcanvas.js git log --project <project> --pretty` and
  `node bin/hcanvas.js git compare ...`.

## Driving it with verify-hcanvas

Preconditions:

- `npm run build` is current; a fresh run was launched and `doctor` passed:

  ```bash
  RUN=git-history-proof
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id "$RUN" --seed git
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id "$RUN"
  ```

- Read `plan/verify-hcanvas/$RUN/session.json` for `url`, `token`, `projectDir`.
  Use a 1500×1000 Playwright viewport and the token header for all HTTP calls.
- The seed has five commits on `main` including
  `Merge verification timeline into main`; six across all branches because
  `experiment/pending` adds one; tag `verify-v1`; branch
  `feature/verify-timeline` is merged. There are working changes, so use a fresh
  clean seed for merge scenarios.
- `npm run test:hcanvas:git:e2e` is the canonical deep version of this recipe;
  it covers branch switching, merge conflict/Continue, abort, revert and restore.

- **Open the graph.** Click `#gitHistoryTab`; wait for `.git-commit-row` rows and
  `.git-commit-graph`. On the default all-branches scope
  (`[data-git-scope="all"]`, active) there are 6 rows; the toggles that filter
  out `experiment/pending` to 5 use `[data-git-scope="current"]`. Confirm the tag
  badge `verify-v1` and the branch badges in `.git-ref-badge`. The graph is one
  `.git-history-graph` overlay measured from row centers; rows still expose
  `.git-commit-row[data-git-lane]` and the HEAD node has `.git-graph-head-ring`.
  Switch back to all before comparing.
- **Select a commit.** On opening History the HEAD commit is selected by default:
  `.git-commit-row.selected[data-git-selected="true"]` and
  `#gitCommitInspector:not(.hidden)` show its subject. Click the row containing
  `Initial Hcanvas verification workspace`: `#gitCommitInspectorSubject` becomes
  that subject and the selected row changes, but History stays visible and no
  `.git-diff-shell` appears. Press ArrowUp: selection returns to the newer row
  and focus follows it. Assert `#gitCommitViewBtn`, `#gitCommitCompareBtn` and
  `#gitCommitCopyShaBtn` exist.
- **Open the commit diff.** Click `#gitCommitViewBtn` (or double-click the row /
  press Enter). Wait for `.git-diff-shell[data-git-diff-kind="commit"]`,
  `.git-commit-subject` and at least one `.git-diff-file`; assert the subject and
  that the changed-file list includes `session.docPath`. Screenshot this state.
  Clicking the doc row must show `.git-semantic-diff`; Raw JSON is
  `[data-git-diff-format="raw"]`. Close with
  `.workspace-tab.view-tab .tab-close` and wait for `.git-diff-shell` to detach.
- **Compare refs.** From History click `#gitCompareBtn`; wait for
  `.git-compare-modal`. The dialog opens with the selected commit as base (or
  HEAD) and `WORKTREE` as head. Read the full SHAs from
  `GET /api/git/log?scope=all&limit=20` (do not type a truncated SHA from the
  row). Fill `#gitCompareBase` with the initial commit SHA and
  `#gitCompareHead` with the latest main SHA; click
  `#gitCompareRunBtn`. Wait for
  `.git-diff-shell[data-git-diff-kind="compare"]` and a non-empty
  `.git-diff-file` list, which includes `session.docPath`. Screenshot and close.
- **Branch manager.** Click the branch pill `#gitBranchManagerBtn` in the state
  header (not a History toolbar button); wait for `.git-branch-modal` and rows
  `.git-branch-row[data-git-branch-row="main"]` /
  `[data-git-branch-row="experiment/pending"]`. A non-current row exposes
  `[data-git-branch-action="switch|rename|delete|merge"]`. Click
  `[data-git-branch-row="experiment/pending"] [data-git-branch-action="switch"]`,
  poll `/api/git/state` until `repo.branch === "experiment/pending"`, then switch
  back to `main`. Close the modal with `.git-branch-modal [data-close]` and wait
  for `#gitPanel[aria-busy="false"]`.
- **Merge creation.** From a clean `main` with another branch, click
  `#gitMergeBtn`: `.git-merge-modal`, `#gitMergeTarget` reads `main`, choose a
  source with `#gitMergeSource` (a `<select>`) and click `#gitMergeConfirmBtn`.
  A conflict closes the dialog, switches to Changes, and shows
  `#gitOperationBanner` plus `.git-change-group[data-git-group="conflicted"]`;
  edit the file via the conflict row's `[data-git-action="edit"]`, click
  `[data-git-action="stage"]` (**Mark resolved**), then `#gitContinueBtn`; the
  merge commit appears at HEAD and `operation` is null. `#gitAbortBtn` cancels.
  This needs a fresh run: the seeded working changes make merge refuse a dirty
  tree.
- **Revert/restore.** In a commit detail tab, `[data-git-diff-action="revert"]`
  opens the existing confirm flow and creates a revert commit (conflicts use the
  same banner/Continue/Abort path). `[data-git-diff-action="restore"]` restores
  one file to that commit version and leaves a working change for Changes.
  Verify with `/api/git/log` or `/api/git/state`; use the canonical E2E for the
  prewritten assertions.
- **Evidence and cleanup.** Save graph/commit/compare screenshots and copied
  `/api/git/log` JSON under `plan/verify-hcanvas/$RUN/`. Run
  `cleanup --run-id "$RUN"` and confirm those files survived.

## Gotchas

- `#gitCompareBtn`, `#gitFetchBtn`, `#gitPullBtn` and `#gitPushBtn` exist only in
  the History view; switch `#gitHistoryTab` first. `#gitBranchManagerBtn` is now
  the branch pill in the state header and is visible in both tabs.
- A single click only selects a commit. Use `#gitCommitViewBtn`, Enter, or
  double-click to open `.git-diff-shell[data-git-diff-kind="commit"]`; the old
  click-row-opens-tab behaviour is intentionally gone.
- The commit graph is one absolute `.git-history-graph` overlay, not one SVG per
  row. It is measured only when History is visible; hidden render skips it and
  window resize recomputes it. Do not assert `.git-commit-graph` count equals the
  row count.
- The all-branches graph includes commits on unmerged branches, so its row count
  is larger than the current-branch scope. Do not compare those numbers blindly.
- A Compare dialog accepts refs, full SHAs and `WORKTREE`, not the UI's truncated
  SHA text; use `/api/git/log` values.
- Clicking another commit may reuse the existing commit view tab. Close
  `.workspace-tab.view-tab .tab-close` before using a toolbar control.
- `#gitLoadMoreBtn` is only present when more than the 200-commit page exists;
  the seed does not exercise that path (the canonical E2E covers paging).
- The branch modal stays open after create/switch; close it explicitly and wait
  for `#gitPanel[aria-busy="false"]` before clicking behind it.
- Deletion is `git branch -d`: a merged branch such as `feature/verify-timeline`
  can be deleted, `experiment/pending` cannot until merged. Renaming the current
  branch changes the branch chip; do not clean that state by force.
- Merge and revert are refused on a dirty tree. Do not reset the seed with
  `--hard`; launch a fresh run id instead.
- Read-only graph/commit/compare steps do not create commits. Verify that
  `/api/git/log` count did not change when proving the read-only entry points.
