# Scripts

Scripts are grouped by responsibility. Use npm scripts from the repository root;
do not invoke these files directly unless a document explicitly says so.

| Directory | Responsibility | Examples |
|---|---|---|
| `build/` | Compile, package, icon and generated asset preparation | `npm run build`, `npm run build:hcanvas`, `npm run build:orchadama` |
| `checks/` | Layout, architecture, API and package-contract checks | `npm run check:repo-layout`, `npm run api:check` |
| `dev/` | Local development, smoke runs and experimental PTY harness | `npm run smoke`, `scripts/dev/pty-spike` |
| `lib/` | Shared script helpers | shared config helpers |
| `media/` | Screenshot, tutorial and video capture | `scripts/media/capture-hcanvas-tutorial.mjs` |
| `release/` | Release metadata validation and upstream runtime sync | `scripts/release/validate-gui-update-metadata.mjs` |

Browser and desktop E2E suites live under `tests/e2e/` grouped by product
(`hcanvas`, `orchadama`, `gui`, `tui`, `harness`, `interop`). Shared E2E helpers live in
`tests/e2e/shared/`.

Rules:

- Put new build helpers under `scripts/build/`.
- Put new browser E2E suites under the matching `tests/e2e/<product>/` directory.
- Do not add executable scripts directly under `scripts/` (only this README belongs there).
- Keep npm script names stable; update only the path behind them when files move.
- Run `npm run check:repo-layout` after moving files or adding top-level directories.
