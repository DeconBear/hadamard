# Repository Map

This page is the starting point for understanding the repository layout after the
19 Dec 2026 reorganization. Use it together with [AGENTS.md](https://github.com/DeconBear/hadamard/blob/main/AGENTS.md),
[scripts/README.md](https://github.com/DeconBear/hadamard/blob/main/scripts/README.md)
and [tests/e2e/README.md](https://github.com/DeconBear/hadamard/blob/main/tests/e2e/README.md).

## Top-level layout

| Path | Responsibility |
|---|---|
| `src/` | TypeScript source. `hadamard/` is the Hadamard product implementation (main loop, ACP, GUI/TUI, providers and workflows), `hcanvas/` is the independent Hcanvas product, `orchadama/` is the independent orchestration editor, and `core/`, `runtime-v2/`, `providers-v2/`, `storage-v2/`, `keyway/`, `integrations/` and `canvas/` are explicitly shared contracts/protocols or primitives. |
| `tests/` | Vitest unit/integration specs (`*.spec.ts`) and fixtures. Product E2E suites live under `tests/e2e/{hcanvas,orchadama,gui,tui,harness,interop}/`; shared helpers under `tests/e2e/shared/`. |
| `scripts/` | Non-product helpers: `build/`, `checks/`, `dev/`, `lib/`, `media/`, `release/`. There are no executable scripts directly in `scripts/`. See `scripts/README.md`. |
| `docs/` | Public documentation: `en/` and `zh/` guides, `developer/` (English architecture reference), `zh/developer/` (Chinese architecture reference), `adr/`, `blog/`, `assets/`, `.vitepress/`. |
| `packaging/nsis/` | Windows installer include (renamed from `build/nsis`). Build output is never stored here. |
| `packages/hadamard-canvas/`, `packages/orchadama/` | Tracked npm metadata for the independent Hcanvas and orchadama packages (`package.json`, README, CHANGELOG; orchadama also keeps its v1 DSL specification in `DSL.md`). Build staging inside these directories is generated and ignored. |
| `extensions/vscode/`, `plugins/dsh-project/`, `android/` | Independent extension/app projects with their own manifests and lockfiles. |
| `etc/` | Repository guards and contracts: `repo-layout.json`, `public-api.json`, `solid-boundaries.json`. |
| `bench/`, `examples/`, `assets/`, `vendor/`, `bin/` | Benchmarks, runnable examples, shared assets, vendored runtime inputs and CLI entry points. |
| `.agents/`, `.github/`, `.hadamard/` | Tracked agent skills, CI/release workflows, and repository-level router/team/workflow examples. |

## Where to add new work

| Change | Put it in |
|---|---|
| Hadamard runtime, SDK, ACP, GUI/TUI/Harness feature | `src/hadamard/<area>/` and matching `tests/<area>*.spec.ts` |
| Hcanvas feature or browser flow | `src/hcanvas/` for product code; `tests/e2e/hcanvas/` for E2E |
| orchadama canvas, DSL, simulator or browser flow | `src/orchadama/` for product code; `tests/e2e/orchadama/` for E2E |
| Shared protocol, provider-neutral primitive, or peer integration | `core/`, `runtime-v2/`, `providers-v2/`, `storage-v2/`, `keyway/`, `integrations/`, or `canvas/` only when the contract is genuinely shared. Generic events/usage/provider wire types live under `core/`; Hadamard's Hcanvas tools and legacy design canvas live under `src/hadamard/integrations/` and `src/hadamard/canvas/`; Keyway adapters that depend on Hadamard runtime live under `src/hadamard/keyway/`. |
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
| `npm run typecheck` | Aggregate TypeScript check without emitting files. |
| `npm run typecheck:hadamard` / `npm run typecheck:hcanvas` | Product-scoped TypeScript checks; Hcanvas uses only its own product plus the neutral shared closure. |
| `npm test` | Full Vitest unit/integration suite. |
| `npm run test:hadamard` / `npm run test:hcanvas` | Product-scoped unit/integration suites; cross-product interop specs live under `tests/interop-hcanvas-*.spec.ts`. |
| `npm run build` | Clean and build Hadamard SDK, GUI canvas and Harness bundles only. |
| `npm run build:hcanvas` | Independently compile Hcanvas into `dist/hcanvas-node` and bundle its UI into `dist/hcanvas`. |
| `npm run architecture:check` | Source cycle and SOLID boundary checks. |
| `npm run test:hcanvas:e2e` | Full Hcanvas browser E2E (131 assertions). |
| `npm run test:orchadama` / `npm run test:orchadama:e2e` | orchadama core/shell tests and real browser canvas/DSL/Test Run/import E2E. |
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


## v0.5.0 module inventory and constraints (moved from AGENTS.md)

### Vendored Keyway TS SDK (`src/keyway/vendor/`)
- In-tree copy of the Keyway TypeScript SDK (from `DeconBear/keyway`, `codex/keyway-ts-sdk` branch, MIT): `vendor/core` (routing/credential/quota contracts), `vendor/gateway` (loopback OpenAI/Anthropic gateway), `vendor/node` (SQLite store + secret stores)
- Zero external dependencies (Node built-ins only); must not import outside `src/keyway/vendor/`; consumed only via `src/keyway/keywayPorts.ts` ports and the loaders in `src/hadamard/keyway/embeddedKeyway.ts` / `src/keyway/keywayLoopbackGateway.ts`
- Tests: `tests/keyway-vendor-*.spec.ts` + always-on `tests/embedded-keyway-smoke.spec.ts`; fixtures in `tests/fixtures/keyway/`
- The standalone Python gateway/desktop product stays in `DeconBear/keyway`; only the TS SDK lives here

### Model Team (`src/team/`)
- `modelTeam.ts` — 4 modes (Panel/Router/Discussion/Executor-Reviewer), all Harness principle: no artificial caps
- `pricing.ts` — 20+ model pricing; user override via `~/.hadamard/pricing.json`
- `agentPool.ts` — global concurrency pool, shared across workflows/teams/swarms
- `teamDefinitions.ts` — save/load from `~/.hadamard/teams/` and `.hadamard/teams/`
- Per-member independent provider config; `$ENV_VAR` apiKey resolution; `createTeamTool()` for agent-callable teams

### Dynamic Workflows (`src/workflow/`)
- `workflowScriptRuntime.ts` — sandboxed JS scripts with `agent()`/`parallel()`/`pipeline()`/`phase()`/`log()`/`budget`/`args`
- `workflowPersistence.ts` — save/load scripts; `HADAMARD_DISABLE_WORKFLOWS` flag
- Cache key normalization (sorted JSON); `Date.now()`/`Math.random()` banned in scripts
- Coexists with DAG `WorkflowEngine` (v0.2.0) — both share same agent pool

### Worktrees (`src/worktree/`, `src/tools/`)
- `worktreeService.ts` — git worktree management (create/enter/exit/list/cleanup)
- `enterWorktree.ts` / `exitWorktree.ts` — core tools with stack-based cwd
- `worktreeHooks.ts` — WorktreeCreate/WorktreeRemove for non-git VCS
- `conversationEngine.ts` — `sessionWorkDir` support; `inheritWorktree` on AgentRunOptions

### Web Search & Fetch (`src/hadamard/search/`)
- `WebSearch`/`WebFetch` prefer provider-native capabilities (DeepSeek Search/Fetch, Anthropic/MiniMax server tools, OpenAI Responses), then optional Tavily/Exa (`webSearchSettings.ts`, configured in Customize > Tools), then DuckDuckGo (`providerWeb.ts`)
- Standalone `TavilySearch`/`ExaSearch` tools and managed plugin entries were removed; legacy `managedPlugins.tavily/exa` settings migrate to `webSearch`

### Standard Benchmark (`bench/standard/`)
- Mixed standard suite: knowledge-style tasks in `bench/cases/standard/` plus agentic fixture tasks in `bench/cases/agentic/`
- Agentic tasks may copy fixtures to isolated temporary workspaces and run verifier commands; keep those mechanics in the harness, not in the agent-visible prompt
- Runner families include Hadamard Single, Hadamard+Team, bridge/official comparison where applicable, and reviewer-oriented tracks
- DeepSeek-v4-pro judge: 1-10 scale, 5-dim weighted scoring
- Results → `bench/results/benchmark-record.json` → `bench/dashboard.html` (both gitignored)
- API keys in `bench/.bench-keys.json` (gitignored, never committed)
- Harness principle: unlimited iterations, no tool truncation, model configs per official docs (DS: 384K, MM: 131K)

### Built-in Extensions (`src/extensions/`)
- `builtInExtensions.ts` — fixed catalog (`security`, `filterOutput` default OFF; `costTracker`, `usageBar`, `notifications` default ON); toggles in `~/.hadamard/settings.json` under `extensions.<id>.enabled` (+ per-id config), SDK override via `CreateAgentSdkOptions.extensions`; `client.builtInExtensions` API (list/isEnabled/setEnabled/getConfig); `/extensions` command on TUI+GUI toggles live and persists
- `securityPolicy.ts` / `filterOutputPolicy.ts` — policy extensions attach to the tool-policy pipeline via `toolPolicyListenerRegistryKey` (`src/runtime/toolPolicyPipeline.ts`); pre listeners hard-deny (monotonic, pre-permission), post listeners redact/truncate final tool results; enabled state is read per run, so toggling needs no restart
- `sessionCostTracker.ts` — shared TUI/GUI session cost accumulator (`estimateCost` pricing) + cross-session JSONL ledger at `~/.hadamard/usage/cost-ledger.jsonl`; `/cost` shows ledger today/total
- `usageBar.ts` — `formatUsageBar` shared by TUI `buildModeLine()` and GUI `#statusbar` (server-preformatted `usageBarText` in `/api/state`)
- `taskNotifications.ts` — background-task settle fan-out via `client.onBackgroundTaskSettled(cb)`; TUI prints an inline notice + terminal bell/OSC 777/OSC 9 (config `bell`/`osc`); GUI reuses the context-rail notification channel (browser Notification + toast)

### Code Intelligence / LSP (`src/codeIntel/`)
- Hand-rolled JSON-RPC stdio client (`lspProcess.ts`); agent tools FindSymbol / GoToDefinition / FindReferences / GetHover / GetDiagnostics; workspace-path-escape guard
- Documents sync on mtime change via full-text `textDocument/didChange`; `didClose` on delete/close
- `languageServerPresets.ts` — auto-detection (default on, `autoDetectLanguageServers` in settings/SDK options) probes PATH for typescript-language-server, pyright-langserver, gopls, rust-analyzer; explicit `languageServers` entries always win
- `/lsp` command (TUI+GUI) shows configured/detected servers, availability, running state

### Standalone Hadamard Harness (`src/harness/`)
- Independent minimal single-agent product; `bin/hadamard-harness.js` starts its own composition root and must not load the full GUI. Team/Workflow/Bridge/MCP/Skills/Memory/Subagents and Hcanvas stay outside this product.
- Model tools are frozen at `Read`, `Glob`, `Grep`, `Edit`, `Write`, `Bash`. Project context is limited to applicable `AGENTS.md`, reloaded for each new run; interrupted runs keep their original agent configuration.
- Reuse `runtime-v2` and Hadamard-owned providers. Optional context compaction preserves append-only session history and emits compaction events/usage; do not add long-term memory injection.
- Side-effect crashes require explicit reconciliation without replay. Verification is cancellable, and `verification.required` controls whether failure blocks acceptance.
- File Checkpoints cover `Edit`/`Write` only. Runs that used Bash require an explicit partial-restore acknowledgement; Git Diff is workspace-level, not task-isolated.
- Tests: `npx vitest run tests/harness-*.spec.ts`, `npm run test:harness:e2e` and `npm run test:harness:desktop:e2e` after `npm run build`. Both E2E paths use the deterministic fake provider and must run in Harness CI; real-provider smoke is a separate release check.

### Hcanvas Managed Agent and Operation Audit
- Hcanvas keeps a headless managed single-agent adapter over `runtime-v2` and Hadamard providers for CLI/API compatibility; it does not embed the standalone Harness product or restore the deleted `agentChat.ts` loop. The desktop UI no longer exposes this adapter: the Hcanvas Agent button opens the standalone Hadamard app, which owns the only interactive agent. Keep the legacy `/api/agent/chat` endpoint as a Task adapter only.
- Agent tools are limited to `document_list`, `document_read`, `document_apply`, `workspace_search`, `notebook_read` and `notebook_apply`. Scope and permission are enforced for Selection/Page/Document/Workspace. Do not add arbitrary JavaScript, Bash, network or filesystem tools to this Agent.
- Tasks use persistent Session/Task/Run/Event records and original AgentSpec snapshots for recovery. Writes require revision/page-token/file-hash checks, approval or explicit scoped permission, Dry Run support, and reconciliation without replaying uncertain side effects.
- Documents stay in `.hcanvas`/project files. Active Agent and audit SQLite state belongs under the user-local Hcanvas config runtime directory, not a cloud-synchronized workspace. Service operations use structured audit metadata; local CLI invocations use redacted JSONL. Never log tokens, API keys, prompts, code, full Ops or document bodies.
- The external `hcanvas agent tree/run` Worker Bridge remains a separate channel from managed `/api/agent/tasks` and `/api/agent/task-events`.
- Tests: `npx vitest run tests/hcanvas-agent-*.spec.ts tests/hcanvas-audit-*.spec.ts tests/interop-hcanvas-integration-tools.spec.ts tests/integration-peers.spec.ts`, plus `npm run test:hcanvas:agent-bridge:e2e`, `npm run test:hcanvas:interop:e2e`, `npm run test:hcanvas:e2e`, `npm run test:hcanvas:settings:e2e` and `npm run test:hcanvas:desktop:e2e` after `npm run build:hcanvas` (interop builds both products).

### Hcanvas ↔ Hadamard Interoperability
- Hcanvas and the standalone Hadamard desktop app are two independent products/installers with independent versions. They auto-connect through token-protected peer manifests under `~/.hadamard/integration/peers`; no pairing confirmation is required.
- Hcanvas publishes its URL, token, workspace and version; Hadamard publishes the same for `hadamard://` focus. `src/integrations/peers.ts` is the shared protocol, `src/integrations/windowsApps.ts` is Windows-first install detection.
- Hadamard owns the interactive Chat UI. When connected, its agent receives `hcanvas_context`, `hcanvas_list`, `hcanvas_read`, `hcanvas_search`, `hcanvas_apply`, `hcanvas_notebook_read` and `hcanvas_notebook_apply` through `src/hadamard/integrations/hcanvasTools.ts` using the shared wire contracts in `src/integrations/hcanvas/contracts.ts`. Hcanvas must not launch its own Agent UI or call back into Harness.
- Hcanvas's **Agent ↗** / selection / Notebook / Library actions open Hadamard, or show the install prompt. Active page, selection and prompt are published to `/api/integration/v1/context`; Hadamard tools read them. These entry points are hidden by default while both products are stabilized separately; set `HCANVAS_AGENT_UI=1` to show them (the Agent-focused E2E scripts set this).
- Peer v1 advertises optional `hcanvas.snapshots.v1` and `hadamard.composer-drafts.v1` capabilities. Hadamard can attach fixed-revision document/page/selection snapshots with bounded chunks; Hcanvas can deliver editable new/existing-session drafts without auto-submitting. Older peers keep the context/clipboard fallback.
- Keep the CLI Worker Bridge, `hcanvas audit`, revision history and Advanced Code. The managed backend may remain headless for CLI/API compatibility; do not reintroduce the removed Hcanvas Agent panel/window/provider settings or `/agent` route.
- Validate with `npx vitest run tests/interop-hcanvas-integration-tools.spec.ts tests/interop-hcanvas-dynamic.spec.ts tests/integration-peers.spec.ts` and `npm run test:hcanvas:interop:e2e` (which builds both products).
