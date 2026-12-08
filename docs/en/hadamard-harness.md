# Hadamard Harness: Standalone Product, Installation and Development

**Hadamard Harness** is the minimal, independently runnable single-agent product in the Hadamard family. It is a focused workspace for delegating one concrete engineering task at a time: inspect a repository, change files, run verification, review a diff, and recover the run after a restart.

> The same npm package also ships the **complete Hadamard SDK and interactive suites** (TUI, GUI, App Server, ACP). The standalone Harness deliberately keeps only the minimum kernel: no Team, Workflow, MCP, Skill, Memory, Bridge, Hcanvas, subagents or remote sessions.

> **Packages:** the Hadamard Harness is part of [`actoviq-agent-sdk`](https://www.npmjs.com/package/actoviq-agent-sdk); the standalone canvas app is published separately as [`hadamard-canvas`](https://www.npmjs.com/package/hadamard-canvas). Product, repository, CLI and config paths use **Hadamard** ([`hadamard-*`](https://github.com/DeconBear/hadamard), `~/.hadamard`, `.hadamard/`).

## Requirements

- Node.js 22.13+ or Node.js 24
- An Anthropic-compatible or OpenAI-compatible model provider configured in `~/.hadamard/settings.json`

## Install

For SDK or CLI usage:

```bash
npm install actoviq-agent-sdk
```

Install globally to put `hadamard`, `hadamard-tui`, `hadamard-gui` and `hadamard-harness` on your `PATH`:

```bash
npm install -g actoviq-agent-sdk
```

Provider settings live at `~/.hadamard/settings.json`. Any Anthropic-compatible or OpenAI-compatible provider works.

## Standalone Harness

### Desktop

```bash
npx hadamard-harness [work-dir]
```

Opens a dedicated Electron window backed by a loopback-only HTTP server. The initial workspace defaults to the current directory; use **Change** in the left rail to switch to another folder at runtime. Run it from the repository after `npm run build` with:

```bash
npm run gui:harness
```

### Web / headless mode

```bash
npx hadamard-harness --web --workdir <dir>
```

This prints one JSON line with `url`, `token` and `uiUrl`, then serves the same UI until interrupted. Useful flags:

- `--port <port>` — bind a fixed local port (default: random)
- `--data-dir <dir>` — override the Harness data root (per-workspace databases and recent workspaces)
- `--permission-mode default|acceptEdits|bypassPermissions` — default task permission mode
- `--fake-provider` — deterministic provider for tests and UI development

### What the minimal kernel includes

- A local workspace picker and one focused agent loop per workspace. Tasks, runs and checkpoints are isolated per folder.
- A model picker for configured default/tier/fallback models; a task keeps its model and runs can switch it explicitly.
- Exactly six tools: `Read`, `Glob`, `Grep`, `Edit`, `Write` and `Bash`.
- `AGENTS.md` as the only project-context injection. No memory, skills, rules or workflow graph. Each new run reloads it; an interrupted run keeps its original agent configuration.
- Real streaming model calls through the configured Hadamard provider, with full-summary compaction when the active context approaches the model window. Original session history stays append-only and compaction usage is reported.
- Approval for mutating tools, Stop/cancel, and an explicit permission mode. If a side-effect tool may have completed before a crash, Harness asks for reconciliation instead of replaying it.
- Durable Session / Task / Run / Event state in SQLite, so a task survives a page reload or a process restart.
- Restart recovery from the persisted run checkpoint, including pending approval and side-effect reconciliation.
- Review drawer with workspace-level git diff, file checkpoints, cancellable host-run verification evidence, and run history. Git diffs may include other tasks and user edits; file checkpoints cover only `Edit`/`Write`, and restoring a run that used Bash requires explicit acknowledgement that Shell changes remain.
- A minimal task-oriented UI plus the Electron shell; the full Hadamard GUI is not imported.

### Workspace selection

Use **Change** in the left rail to open another folder. The dialog accepts a path, quoted Windows paths, and `~` home paths, and the desktop app also offers a native **Browse…** folder picker. Recent workspaces are remembered and the last one is restored on the next local launch when no explicit `--workdir` is given. The recent list is stored in `~/.hadamard/harness/workspaces.json`. Switching workspaces changes the task list and the agent's working directory; existing tasks remain stored under their original workspace.

### Model selection

The composer model picker lists the configured model and any configured `min` / `medium` / `max` tiers or fallback model. A new task uses the selected model. For an existing task, changing the picker and sending/starting another run updates the task model for that run; prior runs keep their original model. Model identifiers are passed through to the configured Hadamard provider.

### Storage

Each workspace gets a data directory under `~/.hadamard/harness/workspaces/<workspace-hash>/` containing `harness.sqlite`, checkpoints and complete command-output artifacts; model/tool previews are bounded separately. The workspace itself is never used as the database location. The recent-workspace index lives at `~/.hadamard/harness/workspaces.json`. Data from the earlier single-workspace layout is migrated automatically when a workspace is reopened. Use `--data-dir` to move this root for isolated testing.

### Security boundary

The standalone Harness is **local-only**; it has no cloud execution mode. It is designed for trusted local work:

- The HTTP server binds to `127.0.0.1` and every API request requires a random per-session token.
- File tools are constrained to the workspace; path escapes are rejected.
- Non-read-only Bash commands require approval. Bash runs with the current user's OS privileges and is **not** OS-sandboxed, so use a disposable workspace when running untrusted code.
- Provider credentials are read from the normal Hadamard settings store and are not exposed to the browser UI.

### Verification commands

A task can optionally define host verification commands (one per line in the New task dialog). After the model finishes, the Harness runs those commands itself and records the command, exit code, duration and bounded output preview. The task is presented for review with the verification result; the model's own claim is never treated as verification. Stop cancels the active verification process as well as the model run. Failed verification blocks acceptance only when **Verification required to accept** is checked.

## Development and verification

```bash
npm run typecheck
npx vitest run harness      # Harness unit/integration tests
npm run build               # clean + compile + UI bundles
npm run build:harness       # rebuild only the Harness UI bundle
npm run test:harness:e2e    # browser E2E with the deterministic fake provider
npm run test:harness:desktop:e2e # real Electron desktop E2E with the same fake provider
```

The Harness source lives in `src/harness/`; its public API/domain contract is in `src/harness/contracts.ts`. Architecture checks require it to stay independent from the full GUI and the advanced Team/Workflow/Bridge modules. Fake-provider E2E verifies the product and failure paths without credentials; a real-provider live smoke is a separate release check, not a substitute for it.

## SDK quick start

The complete Hadamard SDK remains available for custom integrations:

```ts
import { createAgentSdk, loadDefaultHadamardSettings } from 'actoviq-agent-sdk';

await loadDefaultHadamardSettings();
const sdk = await createAgentSdk();

const result = await sdk.run('What is compare-and-swap?');
console.log(result.text);

await sdk.close();
```

Run the repository example with:

```bash
npm run example:hadamard-quickstart
```

## Complete interactive suites

### Terminal UI

```bash
npx hadamard-tui [work-dir]
```

Type a message and press Enter to chat with the agent in a Claude Code-style terminal REPL. `/` opens the slash-command menu (`/team`, `/bridge`, `/plan`, `/mcp`, `/doctor`, ...). Common flags: `--model`, `--permission-mode`, `--resume <session-id>`, `--continue`.

### Desktop GUI

```bash
npx hadamard-gui [work-dir]
```

Opens the complete Electron app (projects, sessions, Agent graph, Team, Workflow, Skills, Memory, MCP and more). The visual Agent graph editor is still iterating; prefer saved teams and `/team` for production workflows.

## Surfaces and modules

The complete app can still launch a dedicated agent-only window through its existing module surface:

```bash
npx hadamard-gui --surface harness [work-dir]
npx hadamard-gui --surface canvas [work-dir]
```

`npx hadamard-harness` is the standalone minimal product described above, not the full-suite module window. Configure **Harness** / **Canvas** modules of the complete app under **Settings → Personalization → Modules**. See [Surfaces and modules](./surfaces-and-modules.md).

The standalone canvas product has its own package:

```bash
npm install -g hadamard-canvas
hcanvas desktop --workspace <dir>
```

## Documentation

- Docs site: https://deconbear.github.io/hadamard/
- Standalone Hadamard Canvas: [Hadamard Canvas (hcanvas)](./hadamard-canvas.md)
- English tutorial: [docs/en/README.md](./README.md) · Chinese tutorial: [docs/zh/README.md](../zh/README.md)
- External CLI bridge guide: [Bridge runtime](./05-bridge-runtime.md)
- Security policy: [SECURITY.md](https://github.com/DeconBear/hadamard/blob/main/SECURITY.md)
