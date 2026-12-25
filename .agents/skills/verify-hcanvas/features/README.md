# Hcanvas verification map

This directory is the maintained source for verifying the user-facing behavior of
Hadamard Canvas (Hcanvas). Read this index before driving the app, then use the
matching feature file as the recipe. Record every run's evidence under
`plan/verify-hcanvas/<run-id>/`.

## Baseline preconditions

- Build first with `npm run build`. `bin/hcanvas.js` loads `dist/src/hcanvas/cli.js`;
  a stale `dist/` is not the app you edited. Node 22.13+ and Playwright Chromium are
  required; the Git feature additionally needs Git on PATH.
- Primary surface: the browser UI served by `node bin/hcanvas.js serve --project
  <project> --port 0`. The Electron desktop window renders the same UI; desktop-only
  behavior belongs to `npm run test:hcanvas:desktop:e2e`.
- The standard isolated launch is:

  ```bash
  RUN=git-changes-proof
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs launch --run-id "$RUN" --seed git
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs doctor --run-id "$RUN"
  ```

  `launch` creates a disposable project under the OS temp dir
  (`hcanvas-verify-<run-id>/project`), sets isolated `HCANVAS_CONFIG_HOME`,
  `HCANVAS_HOME`, `HADAMARD_HOME` and `GIT_CONFIG_GLOBAL`, starts the server on an
  ephemeral loopback port, and writes `plan/verify-hcanvas/<run-id>/session.json`.
  It prints the URL and the next command. Use a fresh `--run-id` for every attempt.
  `doctor` must print only PASS lines before any driving.
- The seed is always the Git baseline: branch `main` with five commits including
  `Merge verification timeline into main`, tag `verify-v1`, merged branch
  `feature/verify-timeline`, unmerged branch `experiment/pending`, and five
  working changes (unstaged `.hcanvas/docs/<doc>.json`, `.hcanvas/state.json`,
  `README.md`; untracked `.hcanvas/history/<doc>/rev-2.json`,
  `verify-scratch.md`). Read `session.docPath` for the document path.
- Never drive a workspace or Hcanvas instance the user opened. Never take a URL,
  token or PID from anything but this run's `session.json`. Never reuse an app
  window or run cleanup against another run.
- Call `node bin/hcanvas.js` from this checkout, not a globally installed `hcanvas`;
  pass `--project` where a command needs the workspace.
- Run cleanup after every attempt, successful or not:

  ```bash
  node .agents/skills/verify-hcanvas/scripts/verify-hcanvas.mjs cleanup --run-id "$RUN"
  ```

## Driving conventions

- Use Playwright headless Chromium against `session.url` with the token header
  `x-hcanvas-token: <session.token>` for every HTTP request. Use a 1500×1000
  viewport (the branch chip hides below ~1100 px).
- Prefer stable handles from the current UI: `data-sidebar-target`, `#git...`
  ids, `data-git-*` attributes, `data-preset`, and ARIA data attributes. Avoid
  coordinate clicks, tab order, and localized button copy.
- Wait on state, not time. Poll `/api/git/state`, `/api/docs/:id` or
  `/api/git/log` for the expected end state; after a UI write wait for
  `#gitPanel[aria-busy="false"]` before the next click.
- Close a `.workspace-tab.view-tab` diff with its `.tab-close` and wait for
  `.git-diff-shell` to detach before using a Git Changes control.
- The Git History toolbar (`#gitCompareBtn`, `#gitFetchBtn`, `#gitPullBtn`,
  `#gitPushBtn`) exists only while `#gitHistoryTab` is active.
  `#gitBranchManagerBtn` is the state-header branch pill; `#gitMergeBtn` also
  lives in the state header.
- Prefer the helper: `drive git-changes --run-id "$RUN"` runs one mapped user flow
  with screenshots and result checks. The committed suites are the canonical deep
  harness: `npm run test:hcanvas:git:e2e`, `npm run test:hcanvas:e2e`,
  `npm run test:hcanvas:skills:e2e`, and the other
  `tests/e2e/hcanvas/verify-hcanvas-*.mjs` scripts in `package.json`.
- Do not write `.hcanvas/docs/*.json`, `state.json` or `workspace.json` directly;
  drive documents through the UI or the documented `hcanvas` CLI/HTTP routes.
- Record the feature ID/entry point with every artifact. Restore nothing in the
  scratch seed after a mutation — start a fresh run id instead.

## Proof and skip reporting

- Evidence location: `plan/verify-hcanvas/<run-id>/` (gitignored; retained).
  The Git Changes proof contains `state-before.json`, `state-after.json`,
  `01-git-changes.png`, `02-semantic-diff.png`, `03-after-commit.png`,
  `result.json`, `session.json`, `server.log`, `seed-status.txt` and
  `cleanup.json`.
- Capture the action and the resulting state, not just the final screen. A proof
  needs a before/after SHA and count check, a second view of the side effect
  (API plus `git -C <project> log -1 --pretty=%s`), screenshots with app identity,
  and zero browser page errors.
- Mutation proof checks the stored value: after a commit, `/api/git/log` says the
  new SHA/subject, `state.counts` is zero, and the CLI agrees. A screenshot alone
  is not proof.
- On failure, save the error (the helper writes `result.json`), keep screenshots
  and logs, run `cleanup`, and report the exact command, selector and unmet
  precondition. If a precondition is missing, say the path was skipped and why;
  never weaken the journey or claim another entry point verified it.
- The helper proves the browser UI against a seeded project only. Electron
  window/installer behavior, LAN auth and packaged builds need their dedicated
  E2E scripts.
- After cleanup, confirm evidence still exists:

  ```bash
  ls plan/verify-hcanvas/"$RUN"
  ```

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the
user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-hcanvas` starts with `Preconditions:` and uses labeled
   bullets that pair each user action with exact selectors/commands and an
   observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation details out of the map. Name only user paths, stable handles,
required state, commands, and observable proof.

## Features

- [Git changes and commit](./git-changes-and-commit.md) covers Git sidebar,
  Changes, staging, worktree/semantic diff, commit, ignore, discard and commit
  guidance.
- [Git history and compare](./git-history-and-compare.md) covers the commit graph,
  commit detail, compare, branches, merge and revert/restore.
- [Documents and pages](./documents-and-pages.md) covers document list, page
  presets, page rename and editing/persistence.
- [Skills panel and guide](./skills-panel.md) covers skill discovery, details and
  the dedicated Skills guide document.
- [Website preview](./site-preview.md) covers exporting and starting a read-only website, local/LAN access, password login, content updates and stopping the service.
