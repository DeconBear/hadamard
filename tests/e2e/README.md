# End-to-end tests

Browser, desktop, CLI and package E2E suites are grouped by product. Run them from
the repository root through their npm scripts so paths and environment variables
are set consistently.

| Directory | Coverage | Example command |
|---|---|---|
| `hcanvas/` | Hcanvas browser, Notebook, extensions, desktop, packaging | `npm run test:hcanvas:e2e` |
| `hcanvas/` | Static website preview dialog, managed service, LAN and password flows | `npm run test:hcanvas:site-preview:e2e` |
| `hcanvas/` | Project/user component library, previews and parameter trials | `npm run test:hcanvas:component-library:e2e` |
| `hcanvas/` | Hadamard AI component drafts, review, save and insertion | `npm run test:hcanvas:component-drafts:e2e` |
| `orchadama/` | orchadama unified canvas, DSL editor and deterministic Test Run | `npm run test:orchadama:e2e` |
| `gui/` | Simplified workspaces, chat/runtime, models, Automation, Capabilities and Devices | `npm run test:gui:e2e` / `npm run test:gui:simplified:e2e` |
| `tui/` | TUI terminal flow | `npm run test:tui:e2e` |
| `harness/` | Standalone Harness browser and desktop flows | `npm run test:harness:e2e` |
| `interop/` | Hcanvas ↔ Hadamard integration | `npm run test:hcanvas:interop:e2e` |
| `shared/` | Shared video helper and CI retry runner | used by the suites above |

Most Hcanvas E2E scripts resolve the repository root from `import.meta.dirname` at
three levels up. Keep the `tests/e2e/<product>/` depth when adding suites.
`npm run check:repo-layout` verifies that no new browser E2E files are left behind
in `scripts/`.
