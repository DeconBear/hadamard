# Repository Map

This page is the starting point for understanding the repository layout after the
19 Dec 2026 reorganization. Use it together with [AGENTS.md](https://github.com/DeconBear/hadamard/blob/main/AGENTS.md),
[scripts/README.md](https://github.com/DeconBear/hadamard/blob/main/scripts/README.md)
and [tests/e2e/README.md](https://github.com/DeconBear/hadamard/blob/main/tests/e2e/README.md).

## Top-level layout

| Path | Responsibility |
|---|---|
| `src/` | TypeScript source. `hcanvas/` is the Hcanvas product, `gui/` the Electron GUI, `tui/` the terminal UI, `harness/` the standalone Harness, `runtime/`/`runtime-v2/` the SDK runtime, plus `tools/`, `workflow/`, `parity/`, `keyway/`, `memory/`, `providers-v2/` and related modules. |
| `tests/` | Vitest unit/integration specs (`*.spec.ts`) and fixtures. Product E2E suites live under `tests/e2e/{hcanvas,gui,tui,harness,interop}/`; shared helpers under `tests/e2e/shared/`. |
| `scripts/` | Non-product helpers: `build/`, `checks/`, `dev/`, `lib/`, `media/`, `release/`. There are no executable scripts directly in `scripts/`. See `scripts/README.md`. |
| `docs/` | Public documentation: `en/` and `zh/` guides, `developer/` (English architecture reference), `zh/developer/` (Chinese architecture reference), `adr/`, `blog/`, `assets/`, `.vitepress/`. |
| `packaging/nsis/` | Windows installer include (renamed from `build/nsis`). Build output is never stored here. |
| `packages/hadamard-canvas/` | Tracked npm metadata for the Hcanvas package (`package.json`, README, CHANGELOG). Build staging inside this directory is generated and ignored. |
| `extensions/vscode/`, `plugins/dsh-project/`, `android/` | Independent extension/app projects with their own manifests and lockfiles. |
| `etc/` | Repository guards and contracts: `repo-layout.json`, `public-api.json`, `solid-boundaries.json`. |
| `bench/`, `examples/`, `assets/`, `vendor/`, `bin/` | Benchmarks, runnable examples, shared assets, vendored runtime inputs and CLI entry points. |
| `.agents/`, `.github/`, `.hadamard/` | Tracked agent skills, CI/release workflows, and repository-level router/team/workflow examples. |

## Where to add new work

| Change | Put it in |
|---|---|
| Runtime, SDK, GUI/TUI/Harness feature | `src/<area>/` and matching `tests/<area>*.spec.ts` |
| Hcanvas browser flow | `tests/e2e/hcanvas/`; use the corresponding `npm run test:hcanvas:*` script |
| Other browser/desktop E2E | `tests/e2e/<product>/`; keep the three-level directory depth from the repo root |
| Build, icon or packaging helper | `scripts/build/` |
| Repository/architecture/API check | `scripts/checks/` and `etc/` baseline |
| Local-only helper, smoke runner, PTY probe | `scripts/dev/` |
| Screenshot/tutorial/video capture | `scripts/media/` |
| Release metadata or upstream sync | `scripts/release/` |
| Public guide | `docs/en/` and `docs/zh/` |
| Architecture design or decision record | `docs/developer/`, `docs/zh/developer/`, or `docs/adr/` |
| Time-bound plan, audit or research | `plan/` (local-only, ignored by Git and npm) |

## Common commands

Run commands from the repository root so relative paths and npm scripts resolve
consistently.

| Command | Purpose |
|---|---|
| `npm run check:repo-layout` | Validate the top-level layout, script placement and npm script file paths. |
| `npm run typecheck` | TypeScript check without emitting files. |
| `npm test` | Full Vitest unit/integration suite. |
| `npm run build` | Clean and build SDK, GUI canvas, Hcanvas and Harness bundles. |
| `npm run architecture:check` | Source cycle and SOLID boundary checks. |
| `npm run test:hcanvas:e2e` | Full Hcanvas browser E2E (131 assertions). |
| `npm run test:hcanvas:desktop:e2e` | Windows desktop shell, Notebook and PDF E2E. |
| `npm run test:gui:e2e` / `npm run test:tui:e2e` / `npm run test:harness:e2e` | Other product E2E suites. |
| `npm run docs:build` | Build the VitePress documentation site. |
| `npm run clean:local` | Dry-run listing of obsolete local root directories; add `-- --apply` to move them to `plan/archive/local-root/` (nothing is deleted). |

## Local-only and generated directories

These are ignored by Git and must never be committed or packaged:

- `dist/`, `dist_electron/`, `build-artifacts/`, `coverage/`, `test-results/`, `playwright-report/`
- `plan/` — private work area. Active notes stay at the root of `plan/`;
  completed plans live under `plan/archive/plans/`, legacy artifacts under
  `plan/archive/legacy/`, logs/screenshots/experiments in their own archive
  folders. See `plan/README.md`.
- `node_modules/`, `.hcanvas/`, `.hadamard/screenshots/`, local editor/tool caches

Never run `git clean -fdx` in this repository: it would delete `plan/` and local
Hcanvas state.

## Layout rules enforced in CI

`npm run check:repo-layout` reads `etc/repo-layout.json` and fails when:

- a new top-level tracked file or directory is not in the allow-list;
- a generated/local directory is tracked;
- an executable script is placed directly in `scripts/` or in an unknown subdirectory;
- a browser E2E file is left at `scripts/verify-*.mjs`;
- an npm script points to a missing file;
- an unexpected untracked top-level directory appears in the working tree.

If a new top-level directory is genuinely required, document its owner and add it
to `etc/repo-layout.json` in the same change. For ordinary additions, use one of
the existing areas above.

## Deliberately deferred

This pass focuses on boundaries and entry points. The 533 unit/integration specs
under `tests/` remain flat for now, and large source files such as
`src/hcanvas/client/main.ts` are not split yet. Future work can move unit tests
into `tests/unit/<domain>/` and split oversized modules without changing published
package entry points.
