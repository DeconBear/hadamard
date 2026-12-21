---
name: verify-hcanvas
description: Verify the Hcanvas app end to end through its browser UI (and same-renderer Electron desktop) — launch an isolated seeded workspace, run the read-only doctor, drive real Git/doc/page/Skills flows with Playwright, capture durable evidence, and clean up. Use when asked to verify or regression-check Hcanvas behavior, reproduce a UI bug, or prove a Hcanvas feature still works.
---

# Verify Hcanvas

Hcanvas is a local document canvas app with a browser UI served by `hcanvas serve` and
an Electron desktop window that renders the same UI. This skill is the project-local
verification recipe for agents: it launches a disposable instance, records exactly
what a user does, keeps evidence after cleanup, and never borrows a user's live
workspace.

Read `features/README.md` before choosing a feature file. Run the helper from the
repository root; `bin/hcanvas.js` loads `dist/`, so a stale build is not the app
you edited.

## Launch

Primary surface: the browser UI served by the local Hcanvas server. Desktop-only
behavior (native window, bundled CLI, install profile) belongs to
`npm run test:hcanvas:desktop:e2e`; only open a desktop window when the user asks
for one.

1. Build the app once: `npm run build`. `dist/src/hcanvas/cli.js` and
   `dist/hcanvas/index.html` must exist; `bin/hcanvas.js` is only a launcher for
   that build. Node 22.13+ and Playwright Chromium are required; Git is required
   for the Git feature.
2. Start an isolated seeded instance:

   ```bash
   node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id git-changes-proof --seed git
   ```

   `launch` creates `%TEMP%/hcanvas-verify-<run-id>/project` (or the platform
   temp equivalent), isolates `HCANVAS_CONFIG_HOME`, `HCANVAS_HOME`,
   `HADAMARD_HOME` and `GIT_CONFIG_GLOBAL`, runs `hcanvas workspace init`,
   starts `node bin/hcanvas.js serve --project <project> --port 0`, waits for the
   startup `{url,token,workspace}` JSON, and seeds a real Git repository. Its
   evidence directory is `plan/verify-hcanvas/<run-id>/`. It prints the run id and
   the next `doctor` command. Without `--run-id`, launch generates one; then
   `doctor`, `drive` and `cleanup` use the latest-pointer default (pass
   `--run-id` whenever more than one run is active).
3. The `--seed git` baseline has five commits on `main` (including a merge
   commit), the tag `verify-v1`, the merged branch `feature/verify-timeline`,
   the unmerged branch `experiment/pending`, and five working changes:
   unstaged `.hcanvas/docs/<doc>.json`, `.hcanvas/state.json`, `README.md`;
   untracked `.hcanvas/history/<doc>/rev-2.json` and `verify-scratch.md`.
   `session.docPath` records the doc's repo-relative path. The seed also warms
   the Skills guide before the first commit so the browser's background skills
   scan will not create files mid-verification.
4. Ready means the server answers, not just that a process exists:
   `GET /api/health` is 200 with `ok:true`, the workspace and
   `hcanvas.version.json` version; `GET /api/state` and `GET /api/docs` answer
   with the session token; `GET /api/git/state` reports `repo.branch === "main"`
   and working changes. Run the doctor below to confirm all of it.
5. Teardown is `cleanup` (below). Never kill by process name and never reuse a
   user-started Hcanvas window: the helper uses an ephemeral loopback port and
   its own scratch workspace. The existing `hcanvas desktop --project <dir>`
   entry is for a manual look only; it shares the user profile and is not the
   automated verification target.


## Doctor

```bash
node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id git-changes-proof
```

Read-only; no mutations, no screenshots. It checks: session/evidence present,
recorded PID alive, URL is loopback, dist artifacts exist, build HEAD equals
current HEAD, `/api/health` accepts the session token and reports the expected
`hcanvas.version.json` version + this workspace, `/api/state` and
`/api/docs` respond, the seeded document is listed, and `/api/git/state` is on
`main` with working changes. If any line says `FAIL`, do not drive: note it,
run `cleanup --run-id <id>`, and launch a fresh run id. A `FAIL` is a real
finding, not a reason to weaken a check.

## Drive

Prefer existing committed E2E suites when they cover the same path; they are the
canonical deep harness. For a quick, evidence-capturing proof use the helper.

- `npm run test:hcanvas:git:e2e` — 40-check Playwright flow for Git: init,
  identity, staging, diff, commit, semantic diff, compare, ignore, discard,
  branch, merge conflict/Continue, delete, push/fetch, CLI. Also
  `npm run test:hcanvas:e2e` (main browser flow), `npm run test:hcanvas:skills:e2e`,
  and other `tests/e2e/hcanvas/verify-hcanvas-*.mjs` scripts listed in
  `package.json`.
- Helper drive for the Git Changes feature (Playwright, default viewport
  1500×1000): `node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs
  drive git-changes --run-id <id>`. It opens the real UI, reads the Git state,
  opens the Hcanvas semantic diff, clicks Stage all (refreshing and retrying if a
  background scan added files), fills the commit message, commits, then confirms
  the new SHA in `/api/git/log` and with `git -C <project> log -1 --pretty=%s`.
- For ad-hoc driving, use Playwright headless Chromium against `session.url`
  with `session.token` from `plan/verify-hcanvas/<id>/session.json`. Every API
  request needs `x-hcanvas-token: <token>`. These are the stable handles from the
  current UI:
  - Workspace sections: `.workspace-nav-item` (7),
    `[data-sidebar-target="canvases|pages|files|assets|extensions|skills|git"]`.
  - Git: `#gitBranchChip[data-git-branch][data-git-dirty-count]` (visible at
    this viewport; hidden below ~1100px), `#gitViews`, `#gitChangesTab`,
    `#gitHistoryTab`, `.git-change-row[data-git-path]`,
    `[data-git-action="open-diff|stage|unstage|discard|ignore|edit"]`,
    `#gitStageAllBtn`, `#gitUnstageAllBtn`, `#gitCommitMessage`,
    `#gitCommitBtn`, `#gitCommitGuide`, `#gitRefreshBtn`,
    `#gitPanel[aria-busy="false"]`. History: `[data-git-scope="all|current"]`,
    `.git-commit-row[data-git-sha]`, `.git-commit-graph`, `.git-ref-badge`,
    `#gitCompareBtn`, `.git-compare-modal`, `#gitCompareBase`,
    `#gitCompareHead`, `#gitCompareRunBtn`, `#gitBranchManagerBtn`,
    `.git-branch-modal`, `#gitBranchNameInput`, `#gitBranchCreateBtn`.
    Diff tabs: `.workspace-tab.view-tab`, close with
    `.workspace-tab.view-tab .tab-close`; `.git-diff-shell[data-git-diff-kind="commit|compare|worktree"]`,
    `.git-diff-file`, `.git-diff-body`, `.git-semantic-diff`,
    `[data-git-diff-format="semantic|raw|diff|preview"]`,
    `[data-git-diff-view="unified|split"]`, `.git-diff-truncnote`.
  - Docs/pages: `#docsList .doc-item`, `#pagesList .page-item`,
    `.page-open[data-page-id]`, `#addPageMini`, `[data-preset="canvas-16-9"]`,
    `[data-preset="markdown-a4"]`, `#docTitle`, `#pageName`.
  - Skills: `#skillsPanel .skill-item`, `#skillsSearchInput`,
    `[data-skills-clear]`, `.skills-no-results`, `[data-skill-open]`,
    `.skill-files-modal`, `#skillFileFilter`, `#skillBrowserFilterMeta`,
    `#skillBrowserTree`, `#skillBrowserFilePath`, `#skillBrowserContent`,
    `#copySkillsGuideCliBtn`, `.skills-agent-id-section`, `#docTitle`.
- Wait on state, not time: poll `/api/git/state` or `/api/docs/:id` for the
  expected end state; after a UI write wait for `#gitPanel[aria-busy="false"]`
  before the next click. `GET /api/git/state` can include files from a
  background Skills-guide scan that the UI's loaded state did not know about when
  Stage all was clicked; click `#gitRefreshBtn` and stage again (the helper retries
  up to three times). Close a diff view tab before using a Changes control.
- Read `features/git-changes-and-commit.md` for the full user recipe and
  `features/README.md` for entry conventions. Use real UI actions via selectors;
  do not call test-only setters or write `.hcanvas/docs/*.json` directly.

## Evidence

Evidence goes to `plan/verify-hcanvas/<run-id>/` (gitignored and local-only; never
commit it and never delete it during cleanup). The helper drive creates:

- `state-before.json`, `state-after.json` — full `/api/git/state` before and
  after (SHA, counts, file paths).
- `01-git-changes.png` — Git → Changes after opening the seeded change list.
- `02-semantic-diff.png` — Hcanvas document semantic page diff in a worktree tab.
- `03-after-commit.png` — Changes after the commit (clean state).
- `result.json` — the exact checks, before/after SHAs, evidence list and
  `passed` flag; `session.json`, `seed-status.txt`, `server.log`,
  `cleanup.json` keep the run reproducible.

Proof standards: capture the user action and resulting state, not just a final
screen; verify the side effect in two independent views (UI + API and, for a
commit, `git -C <project> log`); assert before/after SHA, counts and commit
subject; require zero browser page errors. A clean screenshot alone is not proof.
A failed run must still save its `result.json` error, screenshots or logs, and
then run `cleanup`; report the command/selector and unmet precondition rather than
weakening it. The helper proves the browser UI against a seed project and does not
prove Electron-only behavior, LAN auth, or the packaged app — use the dedicated
E2E scripts for those.

## Cleanup

```bash
node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup --run-id git-changes-proof
```

`cleanup` reads the recorded PID in `session.json`, kills only that process tree
(Windows `taskkill /PID <pid> /T /F`, otherwise `SIGTERM`), waits for it to stop,
removes only the validated scratch directory (`.../hcanvas-verify-<run-id>` inside
the OS temp dir), writes `cleanup.json`, and confirms evidence still exists. It
never touches `plan/verify-hcanvas/<run-id>/` or any user workspace. After cleanup,
`ls plan/verify-hcanvas/<run-id>/` and confirm `result.json` plus the screenshots
are still there. If a run failed, clean it before the next attempt; never kill by
process name, and if the session does not exist for a process you did not start,
leave it alone.

## Helpers

The only helper is `.agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs`
(executable via `node`; run from the repository root). Its commands are shown
above and by `--help`:

| Command | What it does |
| --- | --- |
| `launch [--run-id <id>] [--seed git]` | Create isolated scratch project, start `hcanvas serve --port 0`, seed docs + Git baseline, write `session.json` and `latest.json`. |
| `doctor [--run-id <id>]` | Read-only health/build/auth/workspace/docs/Git state check. |
| `drive git-changes [--run-id <id>]` | Playwright user-path proof for the Git Changes feature, screenshots + state + result. |
| `cleanup [--run-id <id>]` | Kill the recorded PID tree, remove scratch, keep evidence. |

When `--run-id` is omitted, doctor/drive/cleanup use `plan/verify-hcanvas/latest.json`;
pass `--run-id` explicitly for concurrent runs. The helper has no drive recipe for
the other features yet — use the canonical `npm run test:hcanvas:...` suites or
the selectors in the feature file.

A complete proof ran with `--run-id proof-20261221-git-changes`: launch →
doctor (all PASS) → `drive git-changes` (all PASS) → cleanup (evidence kept).
Read that directory under `plan/verify-hcanvas/` for a concrete example:
`01-git-changes.png`, `02-semantic-diff.png`, `03-after-commit.png`,
`state-before.json`, `state-after.json`, `result.json` (`checks` has all 10
drive assertions), `cleanup.json`.
